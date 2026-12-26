import { z } from 'zod'
import { sendData } from '../../http/responses.js'
import { allowed, canRead, showBudget } from '../../policies/access.js'
import { isOwner, denied, fail, hash, newId, oid, reply, stamp } from '../weddings/common.js'
import {
  actor,
  album,
  albumAllowed,
  documentAllowed,
  reader,
  ref,
  requestKey,
  signed,
  target,
  write,
} from './access.js'

const kinds = ['albumZip', 'guestsXlsx', 'financePdf', 'giftsXlsx', 'weddingArchive']
const schema = z.strictObject({
  kind: z.enum(kinds),
  albumId: ref.optional(),
  eventId: ref.optional(),
})
const exportable = (req, module) =>
  allowed(req, module) && (isOwner(req) || req.member.exports?.includes(module))
const select = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field]]))
const describe = (row, fields) => ({
  id: String(row._id),
  revision: row.revision,
  ...select(row, fields),
})

// Build an allowlisted manifest at enqueue, generation and download. Hash only
// the projection that is actually exported, never an S3 URL or a raw credential.
export async function manifest(req, job, session) {
  const { kind, eventId, albumId } = job
  const data = { kind, files: [] }
  const rows = (name, query = {}) =>
    req.tenant
      .collection(name)
      .find({ deletedAt: null, ...query }, { session })
      .sort({ _id: 1 })
      .toArray()
  if (req.invitation && kind !== 'albumZip') denied()
  if (kind === 'weddingArchive' && (!isOwner(req) || !allowed(req, 'vault'))) denied()
  if (eventId && !req.invitation && !(await target(req, 'events', eventId, session))) fail()
  const include = async (a) => {
    const media = await rows('media', { albumId: a._id, state: 'published' })
    for (const m of media)
      data.files.push({
        id: String(m._id),
        albumId: a._id,
        objectKey: m.objectKey,
        bytes: m.bytes,
        contentType: m.contentType,
      })
  }
  if (kind === 'albumZip') {
    if (!albumId) fail(422, 'ALBUM_REQUIRED', 'Select an album.')
    const a = await album(req, albumId, session, 'export')
    if (eventId && !eventId.equals(a.eventId)) fail()
    data.album = describe(a, ['name', 'eventId'])
    await include(a)
    return data
  }
  const archive = kind === 'weddingArchive'
  const includeModule = (name, module) => {
    if (kind !== name && !archive) return false
    if (exportable(req, module)) return true
    if (!archive) denied()
    return false
  }
  if (includeModule('guestsXlsx', 'guests')) {
    const assigned = eventId
      ? await rows('invitations', { eventIds: eventId, revokedAt: null })
      : null
    data.guests = (await rows('guestParties'))
      .filter(
        (p) =>
          canRead(req, 'guestParties', p, 'export') &&
          (!assigned || assigned.some((i) => i.partyId.equals(p._id))),
      )
      .map((p) => describe(p, ['displayName', 'side', 'size', 'phone', 'tags', 'dietaryNotes']))
  }
  if (includeModule('giftsXlsx', 'gifts')) {
    data.gifts = (await rows('gifts', eventId ? { eventId } : {}))
      .filter((g) => canRead(req, 'gifts', g, 'export'))
      .map((g) => describe(g, ['side', 'item', 'amountPaise', 'recipientId', 'thanked']))
  }
  if (includeModule('financePdf', 'finance')) {
    const expenses = (await rows('expenses', eventId ? { eventId } : {})).filter((e) =>
      canRead(req, 'expenses', e, 'export'),
    )
    const payments = await rows('payments', {
      expenseId: { $in: expenses.map((e) => e._id) },
      status: 'posted',
    })
    data.expenses = expenses.map((e) => ({
      ...describe(e, ['label', 'category', 'amountPaise', 'dueAt']),
      paidPaise: payments
        .filter((p) => p.expenseId.equals(e._id))
        .reduce((sum, p) => sum + Number(p.amountPaise), 0),
    }))
    if (showBudget(req))
      data.budgets = (await rows('budgets'))
        .filter(
          (b) => canRead(req, 'budgets', b, 'export') && (!eventId || eventId.equals(b.eventId)),
        )
        .map((b) => describe(b, ['scope', 'scopeKey', 'limitPaise']))
  }
  if (archive) {
    data.events = (await rows('events', eventId ? { _id: eventId } : {}))
      .filter((e) => canRead(req, 'events', e, 'export'))
      .map((e) => describe(e, ['name', 'startAt', 'endAt', 'status']))
    for (const a of await rows('albums', eventId ? { eventId } : {}))
      if (await albumAllowed(req, a, session, 'export')) await include(a)
    for (const d of await rows('documents'))
      if (!eventId && (await documentAllowed(req, d, session, 'export')))
        data.files.push(describe(d, ['objectKey', 'bytes', 'contentType']))
    if (!eventId && data.guests) {
      const visible = new Set(data.guests.map((p) => p.id))
      data.wishes = (await rows('wishes', { status: 'visible' }))
        .filter((w) => visible.has(String(w.partyId)))
        .map((w) => describe(w, ['body']))
    }
  }
  return data
}
export const fingerprint = (data) => hash(JSON.stringify(data))
export async function validatedManifest(req, job, session) {
  const data = await manifest(req, job, session)
  if (fingerprint(data) !== job.sourceHash)
    fail(409, 'EXPORT_STALE', 'Export access or contents changed. Create a new export.')
  return data
}
export function exportRoutes(router, path) {
  router.post(path + '/exports', async (req, res) => {
    const body = schema.parse(req.body)
    const result = await write(
      req,
      async (session) => {
        const sourceHash = fingerprint(await manifest(req, body, session))
        const jobs = req.tenant.collection('jobs'),
          requestId = requestKey(req),
          digest = hash(JSON.stringify(body))
        const prior = await jobs.findOne({ requestKey: requestId }, { session })
        if (prior) {
          if (prior.digest !== digest) fail(409, 'KEY_REUSED', 'Export details changed.')
          return prior
        }
        const row = {
          _id: newId(),
          ...actor(req),
          ...body,
          sourceHash,
          digest,
          requestKey: requestId,
          state: 'pending',
          attempts: 0,
          progress: 0,
          ...stamp(),
        }
        await jobs.insertOne(row, { session })
        return row
      },
      true,
    )
    const base = req.invitation ? '/api/v1/guest' : '/api/v1/weddings/' + req.wedding._id
    sendData(
      res,
      { id: String(result._id), state: result.state },
      { status: 202, location: base + '/jobs/' + result._id },
    )
  })
  for (const suffix of ['', '/download'])
    router.get(path + '/jobs/:id' + suffix, async (req, res) => {
      const job = await reader(req, async (session) => {
        const row = await req.tenant
          .collection('jobs')
          .findOne({ _id: oid(req.params.id), ...actor(req), kind: { $in: kinds } }, { session })
        if (!row) fail()
        await validatedManifest(req, row, session)
        return row
      })
      const expired = job.state === 'expired' || job.expiresAt <= new Date()
      if (!suffix)
        return reply(res, {
          id: String(job._id),
          state: expired ? 'expired' : job.state,
          progress: job.progress,
          available: !expired && job.state === 'succeeded',
          errorCode: job.errorCode,
          expiresAt: job.expiresAt,
        })
      if (expired) fail(410, 'EXPIRED', 'The export has expired.')
      if (job.state !== 'succeeded' || !job.resultKey)
        fail(409, 'NOT_READY', 'Export is not ready.')
      reply(res, await signed(req, job.resultKey, job.expiresAt))
    })
}

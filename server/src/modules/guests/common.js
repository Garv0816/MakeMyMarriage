import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { canRead, allowed } from '../../policies/access.js'
import {
  change,
  denied,
  fail,
  hash,
  idString,
  key,
  match,
  membershipFilter,
  oid,
  stale,
} from '../weddings/common.js'

const derive = promisify(scrypt)
export const secret = () => randomBytes(32).toString('base64url')
export async function protect(value, salt = secret()) {
  const bytes = await derive(value, salt, 32)
  return salt + '.' + bytes.toString('base64url')
}
export async function matches(value, encoded) {
  const actual = await protect(value, encoded.split('.')[0])
  return (
    actual.length === encoded.length && timingSafeEqual(Buffer.from(actual), Buffer.from(encoded))
  )
}
export const ref = idString.transform(oid)
export const ids = (max) =>
  z
    .array(idString)
    .max(max)
    .refine((a) => new Set(a).size === a.length)
    .transform((a) => a.map(oid))
export const active = { deletedAt: null, revokedAt: null }
export const pathFor = (req, path) => '/api/v1/weddings/' + req.wedding._id + '/' + path
export function check(req, row) {
  if (match(req) !== row.revision) stale()
}
export async function patch(req, name, row, fields, session) {
  const updated = await req.tenant
    .collection(name)
    .findOneAndUpdate({ _id: row._id, revision: row.revision, deletedAt: null }, change(fields), {
      session,
      returnDocument: 'after',
    })
  if (!updated) stale()
  return updated
}
export async function readable(req, name, id, session) {
  const row = await req.tenant.collection(name).findOne({ _id: id, deletedAt: null }, { session })
  if (!canRead(req, name, row)) fail()
  return row
}
export async function validateEvents(req, eventIds, session) {
  const events = await req.tenant
    .collection('events')
    .find({ _id: { $in: eventIds }, deletedAt: null }, { session })
    .toArray()
  if (events.length !== eventIds.length || events.some((e) => !canRead(req, 'events', e))) fail()
}
export async function invitation(req, id, session) {
  const row = await req.tenant
    .collection('invitations')
    .findOne({ _id: id, ...active }, { session })
  if (!row) fail()
  const party = await readable(req, 'guestParties', row.partyId, session)
  await validateEvents(req, row.eventIds, session)
  return { row, party }
}

// Every mutation shares the planning lock with ceremony cancellations and date changes.
export async function lock(req, session) {
  const { matchedCount } = await req.tenant
    .collection('usage')
    .updateOne({ _id: req.wedding._id }, { $inc: { guestSequence: 1 } }, { session })
  if (!matchedCount) fail(503, 'NOT_READY', 'Wedding setup incomplete.')
}

export async function mutate(req, body, operation) {
  const weddingId = req.wedding._id,
    actor = req.organizer._id
  const requestKey =
    req.method === 'POST'
      ? hash(JSON.stringify([weddingId, actor, req.route.path, req.params, key(req)]))
      : null
  const payload = JSON.stringify(body)
  // A quick request hash must never act as an offline verifier for a short PIN.
  const digest = body?.pin ? await protect(payload) : hash(payload)
  return req.master.transaction(async (session) => {
    const wedding = await req.master
      .collection('weddings')
      .findOneAndUpdate(
        { _id: weddingId, active: true, deletedAt: null },
        { $inc: { accessRevision: 1 } },
        { session },
      )
    if (!wedding) fail(409, 'INACTIVE_WEDDING', 'Wedding is inactive.')
    await lock(req, session)
    const member = await req.master
      .collection('memberships')
      .findOne({ weddingId, userId: actor, ...membershipFilter() }, { session })
    const settings = await req.tenant
      .collection('settings')
      .findOne({ _id: weddingId }, { session })
    if (
      !member ||
      !member._id.equals(req.member._id) ||
      member.revision !== req.member.revision ||
      settings?.revision !== req.settings.revision ||
      !allowed(req, 'guests') ||
      member.scope !== 'all'
    )
      denied()
    const records = req.tenant.collection('guestRequests')
    if (requestKey) {
      const prior = await records.findOne({ _id: requestKey }, { session })
      if (prior) {
        if (!prior.memberId.equals(member._id) || prior.revision !== member.revision) denied()
        const same = prior.digest.includes('.')
          ? await matches(payload, prior.digest)
          : digest === prior.digest
        if (!same) fail(409, 'KEY_REUSED', 'Use a fresh request key.')
        return prior.result
      }
    }
    const result = await operation(session, requestKey)
    if (requestKey) {
      const safe = { ...result }
      delete safe.link
      await records.insertOne(
        {
          _id: requestKey,
          digest,
          memberId: member._id,
          revision: member.revision,
          result: safe,
          createdAt: new Date(),
        },
        { session },
      )
    }
    return result
  })
}

export async function reserve(req, delta, session) {
  const result = await req.tenant
    .collection('usage')
    .updateOne(
      { _id: req.wedding._id, guests: { $lte: 500 - delta, $gte: Math.max(0, -delta) } },
      { $inc: { guests: delta }, $set: { updatedAt: new Date() } },
      { session },
    )
  if (!result.matchedCount) fail(409, 'GUEST_LIMIT', 'A wedding can register up to 500 people.')
}
export async function revoke(req, row, session) {
  const filter = { weddingId: req.wedding._id, invitationId: row._id }
  await req.master.collection('guestRoutes').deleteOne(filter, { session })
  await req.master.collection('guestSessions').deleteMany(filter, { session })
}
export async function removeInvitation(req, row, session) {
  await revoke(req, row, session)
  // The unique partyId index also exists on older tenants. Remove the revoked link,
  // retaining historical responses under the old invitation ID.
  await req.tenant.collection('invitations').deleteOne({ _id: row._id }, { session })
}

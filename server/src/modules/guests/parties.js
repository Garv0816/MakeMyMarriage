import { z } from 'zod'
import { removeBatch } from '../vault/trash.js'
import { canRead, requireLevel } from '../../policies/access.js'
import { denied, fail, list, newId, oid, reply, side, stamp } from '../weddings/common.js'
import { check, mutate, patch, pathFor, readable, revoke, reserve } from './common.js'

export const partySchema = z.strictObject({
  displayName: z.string().trim().min(1).max(150),
  side,
  size: z.int().min(1).max(500),
  phone: z
    .string()
    .trim()
    .max(32)
    .regex(/^\+?[\d ()-]+$/)
    .refine((v) => v.replace(/\D/g, '').length >= 6)
    .nullable()
    .optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  dietaryNotes: z.string().trim().max(1000).optional(),
})
const digits = (v) => v?.replace(/\D/g, '')
export function duplicateIds(row, rows) {
  return rows
    .filter(
      (other) =>
        !other._id.equals(row._id) &&
        ((row.phone && digits(row.phone) === digits(other.phone)) ||
          row.displayName.toLowerCase() === other.displayName.toLowerCase()),
    )
    .map((p) => String(p._id))
}
export async function directory(req, session) {
  const rows = await req.tenant
    .collection('guestParties')
    .find({ deletedAt: null }, { session })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()
  return rows.filter((p) => canRead(req, 'guestParties', p))
}
function view(row, rows) {
  const { _id, displayName, side, size, phone, tags, dietaryNotes, revision } = row
  return {
    id: String(_id),
    displayName,
    side,
    size,
    phone,
    tags: tags ?? [],
    dietaryNotes,
    revision,
    duplicateCandidates: duplicateIds(row, rows),
  }
}
export function partyRoutes(router, path) {
  const url = path + '/parties'
  const level = (l) => requireLevel('guests', l)
  router.get(url, level('view'), async (req, res) => {
    const filter = z
      .object({
        q: z.string().trim().max(150).optional(),
        tag: z.string().optional(),
        side: side.optional(),
      })
      .parse(req.query)
    const rows = await directory(req)
    const selected = rows.filter(
      (p) =>
        (!filter.side || p.side === filter.side) &&
        (!filter.tag || p.tags?.includes(filter.tag)) &&
        (!filter.q ||
          [p.displayName, p.phone].some((v) => v?.toLowerCase().includes(filter.q.toLowerCase()))),
    )
    list(
      req,
      res,
      selected.map((p) => view(p, rows)),
    )
  })
  router.get(url + '/:id', level('view'), async (req, res) => {
    const row = await readable(req, 'guestParties', oid(req.params.id))
    reply(res, view(row, await directory(req)))
  })
  router.post(url, level('edit'), async (req, res) => {
    const body = partySchema.parse(req.body)
    const data = await mutate(req, body, async (session) => {
      const row = { _id: newId(), ...body, ...stamp() }
      if (!canRead(req, 'guestParties', row)) denied()
      await reserve(req, row.size, session)
      await req.tenant.collection('guestParties').insertOne(row, { session })
      return view(row, await directory(req, session))
    })
    reply(res, data, pathFor(req, 'parties/' + data.id))
  })
  router.patch(url + '/:id', level('edit'), async (req, res) => {
    const body = partySchema.partial().parse(req.body)
    if (!Object.keys(body).length) fail(422, 'EMPTY_UPDATE', 'No changes supplied.')
    reply(
      res,
      await mutate(req, body, async (session) => {
        const row = await readable(req, 'guestParties', oid(req.params.id), session)
        check(req, row)
        if (!canRead(req, 'guestParties', { ...row, ...body })) denied()
        if (body.size) await reserve(req, body.size - row.size, session)
        const result = await patch(req, 'guestParties', row, body, session)
        return view(result, await directory(req, session))
      }),
    )
  })
  router.delete(url + '/:id', level('manage'), async (req, res) => {
    await mutate(req, null, async (session) => {
      const row = await readable(req, 'guestParties', oid(req.params.id), session)
      check(req, row)
      const invite = await req.tenant
        .collection('invitations')
        .findOne({ partyId: row._id }, { session })
      if (invite) await revoke(req, invite, session)
      await reserve(req, -row.size, session)
      await removeBatch(req, 'guestParties', row, session)
    })
    res.status(204).end()
  })
}

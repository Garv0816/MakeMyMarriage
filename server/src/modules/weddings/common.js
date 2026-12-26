import mongoose from 'mongoose'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ApiError, sendData } from '../../http/responses.js'

export const idString = z.string().regex(/^[a-f0-9]{24}$/)
export const oid = (value) => new mongoose.Types.ObjectId(idString.parse(value))
export const newId = () => new mongoose.Types.ObjectId()
export const side = z.enum(['bride', 'groom', 'joint'])
export const modules = [
  'events',
  'guests',
  'invitations',
  'tasks',
  'calendar',
  'vendors',
  'finance',
  'gifts',
  'albums',
  'vault',
]
export const accessTime = (req) => (req.accessTime ??= new Date())
export const membershipFilter = (now = new Date()) => ({
  status: 'active',
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
})
export function fail(status = 404, code = 'NOT_FOUND', message = 'Resource not found') {
  throw new ApiError(status, code, message)
}
export function denied() {
  fail(403, 'FORBIDDEN', 'You do not have permission for this action.')
}
export function stale() {
  fail(412, 'STALE_REVISION', 'This record has changed. Reload before saving.')
}
export function match(req) {
  const h = req.get('If-Match')
  if (!h) fail(428, 'REVISION_REQUIRED', 'Provide If-Match.')
  if (!/^"[1-9]\d*"$/.test(h)) stale()
  return Number(h.slice(1, -1))
}
export function key(req) {
  const k = req.get('Idempotency-Key')
  if (!k?.trim() || k.length > 160) fail(400, 'KEY_REQUIRED', 'Supply an Idempotency-Key.')
  return k
}
export const hash = (s) => createHash('sha256').update(s).digest('hex')
export function reply(res, data, location) {
  if (data?.revision) res.set('ETag', '"' + data.revision + '"')
  return sendData(res, data, location ? { status: 201, location } : {})
}
export function list(req, res, rows) {
  const limit = z.coerce.number().int().min(1).max(100).default(20).parse(req.query.limit)
  const start = req.query.cursor ? rows.findIndex((r) => r.id === req.query.cursor) + 1 : 0
  if (req.query.cursor && !start) fail(400, 'INVALID_CURSOR', 'Invalid list cursor.')
  const data = rows.slice(start, start + limit)
  sendData(res, data, { page: { nextCursor: start + limit < rows.length ? data.at(-1).id : null } })
}
export async function lockUser(db, userId, session) {
  const r = await db
    .collection('users')
    .updateOne(
      { _id: userId, status: 'active', $or: [{ emailVerified: true }, { phoneVerified: true }] },
      { $currentDate: { updatedAt: true } },
      { session },
    )
  if (!r.matchedCount) denied()
}
export const stamp = () => ({ createdAt: new Date(), updatedAt: new Date(), revision: 1 })
export const change = (fields) => ({
  $set: { ...fields, updatedAt: new Date() },
  $inc: { revision: 1 },
})
export const isOwner = (req) =>
  req.member?.role === 'owner' &&
  !!req.organizer?._id &&
  req.wedding?.ownerId?.equals(req.organizer._id)
export function owner(req) {
  if (!isOwner(req)) denied()
}
export async function authorize(req, res, next) {
  if (!req.organizer?._id || !req.master) denied()
  const weddingId = oid(req.params.weddingId)
  const member = await req.master
    .collection('memberships')
    .findOne({ weddingId, userId: req.organizer._id, ...membershipFilter(accessTime(req)) })
  if (!member) fail()
  const wedding = await req.master
    .collection('weddings')
    .findOne({ _id: weddingId, deletedAt: null, state: { $ne: 'provisioning' } })
  if (!wedding) fail()
  req.wedding = wedding
  req.member = member
  req.tenant = await req.app.locals.database.resolveWedding(String(weddingId))
  if (!req.tenant) fail(503, 'DATABASE_UNAVAILABLE', 'Wedding database unavailable.')
  req.settings = await req.tenant.collection('settings').findOne({ _id: weddingId })
  if (!req.settings) fail(503, 'NOT_READY', 'Wedding setup incomplete.')
  next()
}

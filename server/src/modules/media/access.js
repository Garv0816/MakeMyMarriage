import { z } from 'zod'
import { allowed, canRead, refreshGrants, resources } from '../../policies/access.js'
import {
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

export const ref = idString.transform(oid)
export const text = z.string().trim().min(1).max(150)
export const ids = z
  .array(idString)
  .min(1)
  .max(500)
  .refine((a) => new Set(a).size === a.length)
  .transform((a) => a.map(oid))
export const actor = (req) =>
  req.invitation ? { invitationId: req.invitation._id } : { userId: req.organizer._id }
export const requestKey = (req) =>
  hash(JSON.stringify([actor(req), req.wedding._id, req.route.path, req.params, key(req)]))
export const location = (req, id) => req.originalUrl.split('?')[0].replace(/\/$/, '') + '/' + id
export function check(req, row) {
  if (match(req) !== row.revision) stale()
}
export async function signed(req, key, expiresAt) {
  const ttl = Math.min(300, expiresAt ? Math.floor((expiresAt - Date.now()) / 1000) : 300)
  if (ttl < 1) fail(410, 'EXPIRED', 'Download expired.')
  return {
    url: await req.app.locals.storage.signGet(req.wedding._id, key, ttl),
    expiresAt: new Date(Date.now() + ttl * 1000),
  }
}
export async function reader(req, action) {
  if (req.guestAccess) return req.guestAccess(action)
  return action()
}
export async function write(req, action, archived = false) {
  if (req.guestAccess) return req.guestAccess(action)
  return req.master.transaction(async (session) => {
    const weddingId = req.wedding._id
    const w = await req.master
      .collection('weddings')
      .findOneAndUpdate(
        { _id: weddingId, deletedAt: null, ...(archived ? {} : { active: true }) },
        { $inc: { accessRevision: 1 } },
        { session },
      )
    if (!w) fail(409, 'ARCHIVED', 'Reopen this wedding to edit it.')
    const lock = await req.tenant
      .collection('usage')
      .updateOne({ _id: weddingId }, { $inc: { mediaSequence: 1 } }, { session })
    if (!lock.matchedCount) fail(503, 'NOT_READY', 'Wedding setup incomplete.')
    const member = await req.master
      .collection('memberships')
      .findOne(
        { weddingId, userId: req.organizer._id, ...membershipFilter(req.accessTime) },
        { session },
      )
    const settings = await req.tenant
      .collection('settings')
      .findOne({ _id: weddingId }, { session })
    if (
      !member ||
      !member._id.equals(req.member._id) ||
      member.revision !== req.member.revision ||
      settings?.revision !== req.settings.revision ||
      !w.ownerId.equals(req.wedding.ownerId)
    )
      denied()
    await refreshGrants(req, session)
    return action(session)
  })
}
// Store identifiers only. Never cache signed links or privileged response bodies.
export async function once(req, session, body, create) {
  const records = req.tenant.collection('mediaRequests')
  const _id = requestKey(req),
    digest = hash(JSON.stringify(body))
  const prior = await records.findOne({ _id }, { session })
  if (prior) {
    if (prior.digest !== digest) fail(409, 'KEY_REUSED', 'Use a fresh request key.')
    return prior.targetId
  }
  const targetId = await create()
  await records.insertOne({ _id, digest, targetId, createdAt: new Date() }, { session })
  return targetId
}
export async function target(req, type, id, session, operation = 'view') {
  if (!Object.hasOwn(resources, type) || req.invitation) return null
  const row = await req.tenant.collection(type).findOne({ _id: id, deletedAt: null }, { session })
  if (!canRead(req, type, row, operation)) return null
  if (row.eventId && !(await target(req, 'events', row.eventId, session))) return null
  return row
}
export async function albumAllowed(req, row, session, operation = 'view') {
  if (!row || row.deletedAt || !req.settings.enabledModules.includes('albums')) return false
  if (!req.invitation) {
    if (!canRead(req, 'albums', row, operation)) return false
    return !row.eventId || !!(await target(req, 'events', row.eventId, session))
  }
  const invite = req.invitation
  if (row.eventId) {
    if (
      !req.settings.enabledModules.includes('events') ||
      !invite.eventIds.some((id) => id.equals(row.eventId))
    )
      return false
    if (
      !(await req.tenant
        .collection('events')
        .findOne({ _id: row.eventId, published: true, deletedAt: null }, { session }))
    )
      return false
  }
  return (
    row.audience?.mode === 'invited' ||
    (row.audience?.mode === 'selected' &&
      row.audience.invitationIds.some((id) => id.equals(invite._id)))
  )
}
export async function album(req, id, session, operation) {
  const row = await req.tenant
    .collection('albums')
    .findOne({ _id: id, deletedAt: null }, { session })
  if (!(await albumAllowed(req, row, session, operation))) fail()
  return row
}
export async function photo(req, id, session) {
  const row = await req.tenant
    .collection('media')
    .findOne({ _id: id, state: 'published', deletedAt: null }, { session })
  if (!row) fail()
  await album(req, row.albumId, session, 'download')
  return row
}
export async function documentAllowed(req, row, session, operation = 'view') {
  return (
    !!row &&
    !row.deletedAt &&
    ['expenses', 'vendors'].includes(row.parentType) &&
    !!(await target(req, row.parentType, row.parentId, session, operation))
  )
}
export function edit(req, module, level = 'edit') {
  if (!allowed(req, module, level)) denied()
}

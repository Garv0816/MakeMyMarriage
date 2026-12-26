import mongoose from 'mongoose'
import { z } from 'zod'
import { canRead, refreshGrants } from '../../policies/access.js'
import {
  change,
  denied,
  fail,
  hash,
  idString,
  key,
  membershipFilter,
  oid,
  stale,
} from '../weddings/common.js'

const { Long } = mongoose.mongo
export const ref = idString.transform(oid)
export const title = z.string().trim().min(1).max(150)
export const paise = z.int().nonnegative()
export function safe(value) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 0)
    fail(422, 'PAISE_RANGE', 'Amount exceeds the safe integer range.')
  return n
}
export const sum = (rows, field) => rows.reduce((n, row) => safe(n + safe(row[field])), 0)
export function money(row, convert) {
  const result = { ...row }
  for (const [field, value] of Object.entries(row)) {
    if (value === undefined) delete result[field]
    else if (field.endsWith('Paise') && value != null) result[field] = convert(safe(value))
  }
  if (row.shares) result.shares = row.shares.map((s) => money(s, convert))
  return result
}
export const stored = (row) => money(row, (n) => Long.fromNumber(n))
export const view = ({ _id, ...row }) => ({ id: String(_id), ...money(row, Number) })
export const url = (req, path) => '/api/v1/weddings/' + req.wedding._id + '/' + path
export async function find(req, name, id, session, operation = 'view') {
  const row = await req.tenant.collection(name).findOne({ _id: id, deletedAt: null }, { session })
  if (!canRead(req, name, row, operation)) fail()
  return row
}
export async function visible(req, name, session, operation = 'view') {
  const rows = await req.tenant
    .collection(name)
    .find({ deletedAt: null }, { session })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()
  return rows.filter((r) => canRead(req, name, r, operation))
}
export async function update(req, name, row, patch, session) {
  const updated = await req.tenant
    .collection(name)
    .findOneAndUpdate(
      { _id: row._id, deletedAt: null, revision: row.revision },
      change(stored(patch)),
      { session, returnDocument: 'after' },
    )
  if (!updated) stale()
  return updated
}

// Use the same directory and usage locks as team changes and scheduling. Drivers
// retry transaction conflicts; the next snapshot then sees the committed request.
export async function mutate(req, resource, body, action, { allowArchived = false } = {}) {
  const actor = req.organizer._id,
    weddingId = req.wedding._id
  const requestKey =
    req.method === 'POST'
      ? hash(JSON.stringify([actor, weddingId, req.route.path, req.params, key(req)]))
      : null
  const digest = hash(JSON.stringify(body))
  return req.master.transaction(async (session) => {
    const wedding = await req.master.collection('weddings').findOneAndUpdate(
      {
        _id: weddingId,
        ...(allowArchived ? { state: { $in: ['planning', 'archived'] } } : { active: true }),
        deletedAt: null,
      },
      { $inc: { accessRevision: 1 } },
      { session, returnDocument: 'after' },
    )
    if (!wedding) fail(409, 'INACTIVE_WEDDING', 'Wedding is inactive.')
    const lock = await req.tenant
      .collection('usage')
      .updateOne({ _id: weddingId }, { $inc: { financeSequence: 1 } }, { session })
    if (!lock.matchedCount) fail(503, 'NOT_READY', 'Wedding setup incomplete.')
    const member = await req.master
      .collection('memberships')
      .findOne({ weddingId, userId: actor, ...membershipFilter(req.accessTime) }, { session })
    const settings = await req.tenant
      .collection('settings')
      .findOne({ _id: weddingId }, { session })
    if (
      !member ||
      !member._id.equals(req.member._id) ||
      member.revision !== req.member.revision ||
      settings?.revision !== req.settings.revision ||
      !wedding.ownerId.equals(req.wedding.ownerId)
    )
      denied()
    await refreshGrants(req, session)
    const requests = req.tenant.collection('financeRequests')
    const prior = requestKey && (await requests.findOne({ _id: requestKey }, { session }))
    if (prior) {
      // A grant may have been revoked since the original POST.
      await find(req, prior.resource, prior.resourceId, session)
      if (prior.digest !== digest)
        fail(409, 'KEY_REUSED', 'Request key already used with different details.')
      return money(prior.result, Number)
    }
    const result = await action(session, requestKey)
    if (requestKey) {
      await requests.insertOne(
        {
          _id: requestKey,
          digest,
          resource,
          resourceId: result.expenseId ?? oid(result.id),
          result: stored(result),
          createdAt: new Date(),
        },
        { session },
      )
    }
    return result
  })
}

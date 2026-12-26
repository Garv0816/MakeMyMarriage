import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { permissions, roles, levels, teamAdmin } from '../../policies/access.js'
import {
  hash,
  oid,
  idString,
  key,
  modules,
  side,
  fail,
  denied,
  membershipFilter,
  change,
  stamp,
  lockUser,
  stale,
} from '../weddings/common.js'

const future = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .refine((d) => d > new Date(), 'Choose a future date.')
export const expiry = future.nullable().optional()
const fields = {
  role: z.enum(roles.slice(1)),
  scope: z.enum(['all', 'selected']),
  eventIds: z.array(idString).max(30),
  permissions: z.partialRecord(z.enum(modules), z.enum(levels)),
  exports: z.array(z.enum(modules)).max(modules.length),
}
export const editMember = z
  .strictObject({ ...fields, accessExpiresAt: expiry })
  .partial()
  .refine((v) => Object.keys(v).length > 0)
export const invite = z.strictObject({
  ...fields,
  side,
  email: z.email().toLowerCase(),
  accessExpiresAt: expiry,
  scope: fields.scope.default('all'),
  eventIds: fields.eventIds.default([]),
  permissions: fields.permissions.default({}),
  exports: fields.exports.default([]),
})
export const membership = (db, weddingId, userId, session) =>
  db.collection('memberships').findOne({ weddingId, userId, ...membershipFilter() }, { session })

export async function assignment(req, values, current = {}) {
  const role = values.role || current.role
  const scope = values.scope || current.scope
  const eventIds = scope === 'all' ? [] : (values.eventIds?.map(oid) ?? current.eventIds ?? [])
  const expiresAt =
    values.accessExpiresAt === undefined ? (current.expiresAt ?? null) : values.accessExpiresAt
  const reset = role !== current.role
  const data = {
    role,
    side: current.side || values.side,
    scope,
    eventIds,
    expiresAt,
    permissions: values.permissions ?? (reset ? {} : current.permissions),
    exports: values.exports ?? (reset ? [] : current.exports),
  }
  if (
    eventIds.length &&
    (await req.tenant
      .collection('events')
      .countDocuments({ _id: { $in: eventIds }, deletedAt: null })) !== eventIds.length
  )
    fail(422, 'INVALID_EVENTS', 'Select events in this wedding.')
  if (req.member.role === 'co-owner') {
    const from = req.member
    if (role === 'co-owner' || from.side !== data.side || from.scope !== 'all' || from.expiresAt)
      denied()
    const allowed = permissions(from),
      target = permissions(data)
    if (
      modules.some((k) => levels.indexOf(target[k]) > levels.indexOf(allowed[k])) ||
      data.exports.some((k) => !from.exports?.includes(k))
    )
      denied()
  }
  return data
}

export async function countTeam(db, tenant, weddingId, session) {
  const n = await db
    .collection('memberships')
    .countDocuments({ weddingId, ...membershipFilter() }, { session })
  if (n > 20) fail(409, 'TEAM_FULL', 'This wedding already has 20 organizers.')
  await tenant
    .collection('usage')
    .updateOne({ _id: weddingId }, { $set: { organizers: n, updatedAt: new Date() } }, { session })
  return n
}

// Serialize team writes against the same directory entry and recheck the actor.
export async function mutate(req, action, { allowArchived = false } = {}) {
  const db = req.master,
    w = req.wedding,
    actor = req.organizer._id
  const post = req.method === 'POST'
  const requestKey = post ? hash([actor, w._id, req.path, key(req)].join('|')) : null
  const digest = hash(JSON.stringify(req.body ?? {}))
  try {
    return await db.transaction(async (session) => {
      const lock = await db
        .collection('weddings')
        .findOneAndUpdate(
          { _id: w._id, deletedAt: null, ...(allowArchived ? {} : { active: true }) },
          { $inc: { accessRevision: 1 } },
          { session, returnDocument: 'after' },
        )
      if (!lock) fail(409, 'ARCHIVED', 'Wedding is unavailable for editing.')
      const fresh = await membership(db, w._id, actor, session)
      if (!fresh || fresh.revision !== req.member.revision || fresh.role !== req.member.role)
        denied()
      if (post) {
        const replay = await db.collection('teamRequests').findOne({ _id: requestKey }, { session })
        if (replay) {
          if (replay.digest !== digest) fail(409, 'KEY_REUSED', 'Use a fresh request key.')
          return replay.result
        }
      }
      const result = await action(session, lock)
      if (post) {
        const safe = { ...result }
        delete safe.link
        await db
          .collection('teamRequests')
          .insertOne({ _id: requestKey, digest, result: safe, createdAt: new Date() }, { session })
      }
      return result
    })
  } catch (e) {
    if (e.code === 11000)
      fail(409, 'CONFLICT', 'An active ownership, transfer or invitation already exists.')
    throw e
  }
}

export async function issue(req) {
  if (!teamAdmin(req)) denied()
  const values = invite.parse(req.body)
  const settings = await assignment(req, values)
  const token = randomBytes(32).toString('base64url')
  const weddingId = req.wedding._id
  const normalizedEmail = values.email
  if (normalizedEmail === req.organizer.email) denied()
  return mutate(req, async (session) => {
    const invites = req.master.collection('organizerInvites')
    const pending = { weddingId, normalizedEmail, status: 'pending' }
    await invites.updateMany(
      { ...pending, expiresAt: { $lte: new Date() } },
      change({ status: 'expired' }),
      { session },
    )
    const meta = stamp(),
      expiresAt = new Date(meta.createdAt.getTime() + 7 * 86400000)
    const record = {
      ...pending,
      ...settings,
      accessExpiresAt: settings.expiresAt,
      expiresAt,
      invitedBy: req.organizer._id,
      tokenDigest: hash(token),
      ...meta,
    }
    const { insertedId } = await invites.insertOne(record, { session })
    await req.tenant.collection('activityLogs').insertOne(
      {
        actorRef: req.organizer._id,
        targetType: 'team',
        action: 'invited',
        targetId: insertedId,
        ...stamp(),
      },
      { session },
    )
    return {
      id: String(insertedId),
      expiresAt,
      revision: 1,
      link: req.app.locals.clientOrigin + '/join#' + token,
    }
  })
}

export async function respond(req, accept) {
  const { token } = z.strictObject({ token: z.string().length(43) }).parse(req.body)
  const db = req.master,
    invites = db.collection('organizerInvites'),
    userId = req.organizer._id
  const requestHash = hash([userId, req.path, key(req)].join('|'))
  if (!req.identity.emailVerified || !req.identity.email) denied()
  return db.transaction(async (session) => {
    const i = await invites.findOne({ tokenDigest: hash(token) }, { session })
    if (!i || i.normalizedEmail !== req.identity.email.toLowerCase()) fail()
    if (i.responseKey === requestHash && i.respondedBy?.equals(userId)) {
      if (accept && !(await membership(db, i.weddingId, userId, session))) denied()
      return { weddingId: i.weddingId, status: i.status }
    }
    if (
      i.status !== 'pending' ||
      i.expiresAt <= new Date() ||
      (i.accessExpiresAt && i.accessExpiresAt <= new Date())
    )
      fail(410, 'INVITE_EXPIRED', 'This invitation is no longer active.')
    const weddingId = i.weddingId
    const w = await db
      .collection('weddings')
      .findOneAndUpdate(
        { _id: weddingId, active: true, deletedAt: null },
        { $inc: { accessRevision: 1 } },
        { session },
      )
    if (!w) fail()
    const inviter = await membership(db, weddingId, i.invitedBy, session)
    if (!inviter || !['owner', 'co-owner'].includes(inviter.role)) denied()
    const status = accept ? 'accepted' : 'declined'
    const result = await invites.updateOne(
      { _id: i._id, status: 'pending', expiresAt: { $gt: new Date() } },
      change({ status, responseKey: requestHash, respondedBy: userId }),
      { session },
    )
    if (!result.matchedCount) stale()
    if (accept) {
      await lockUser(db, userId, session)
      const members = db.collection('memberships')
      if (await membership(db, weddingId, userId, session))
        fail(409, 'ALREADY_MEMBER', 'You already belong to this wedding.')
      const { role, side, scope, eventIds, permissions, exports: exportList } = i
      const tenant = await req.app.locals.database.resolveWedding(String(weddingId))
      await tenant
        .collection('accessGrants')
        .updateMany({ userId, revokedAt: null }, change({ revokedAt: new Date() }), { session })
      await members.updateOne(
        { weddingId, userId },
        {
          ...change({
            role,
            side,
            scope,
            eventIds,
            permissions,
            exports: exportList,
            status: 'active',
            expiresAt: i.accessExpiresAt ?? null,
          }),
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true, session },
      )
      await countTeam(db, tenant, weddingId, session)
      await tenant.collection('activityLogs').insertOne(
        {
          actorRef: userId,
          targetType: 'team',
          action: 'accepted',
          targetId: userId,
          ...stamp(),
        },
        { session },
      )
    }
    return { status, weddingId }
  })
}

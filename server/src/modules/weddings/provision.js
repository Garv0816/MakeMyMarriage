import { newId, stamp, key, fail, hash, lockUser, oid } from './common.js'
import { ApiError } from '../../http/responses.js'
import mongoose from 'mongoose'
import { modules } from './common.js'
const { Long } = mongoose.mongo

const initialized = new WeakMap()
export async function prepare(db) {
  if (!initialized.has(db))
    initialized.set(
      db,
      (async () => {
        const weddings = db.collection('weddings')
        await weddings.createIndex({ dbName: 1 }, { unique: true })
        await weddings.createIndex(
          { ownerId: 1 },
          { unique: true, partialFilterExpression: { active: true } },
        )
        await weddings.createIndex(
          { creatorId: 1, requestKey: 1 },
          { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } },
        )
        await db
          .collection('memberships')
          .createIndex({ weddingId: 1, userId: 1 }, { unique: true })
        await db.collection('memberships').createIndex({ userId: 1, status: 1 })
        await db.collection('organizerInvites').createIndex({ tokenDigest: 1 }, { unique: true })
        await db.collection('guestRoutes').createIndex({ tokenDigest: 1 }, { unique: true })
        await db
          .collection('guestRoutes')
          .createIndex({ weddingId: 1, invitationId: 1 }, { unique: true })
        await db.collection('guestSessions').createIndex({ weddingId: 1, invitationId: 1 })
        for (const name of ['guestSessions', 'guestAttempts'])
          await db.collection(name).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
        await db
          .collection('organizerInvites')
          .createIndex(
            { weddingId: 1, normalizedEmail: 1 },
            { unique: true, partialFilterExpression: { status: 'pending' } },
          )
        await db
          .collection('transfers')
          .createIndex(
            { weddingId: 1 },
            { unique: true, partialFilterExpression: { status: 'pending' } },
          )
        await db
          .collection('teamRequests')
          .createIndex({ createdAt: 1 }, { expireAfterSeconds: 604800 })
        await db.collection('weddingDrafts').createIndex({ creatorId: 1, updatedAt: -1 })
        await db
          .collection('weddingDrafts')
          .createIndex({ creatorId: 1, requestKey: 1 }, { unique: true })
      })().catch((err) => {
        initialized.delete(db)
        throw err
      }),
    )
  return initialized.get(db)
}

const indexes = {
  settings: [],
  usage: [],
  planningRequests: [],
  venues: [{ name: 1 }],
  events: [
    { venueId: 1, startAt: 1 },
    { published: 1, startAt: 1 },
  ],
  tasks: [
    { assigneeId: 1, status: 1, dueAt: 1 },
    { eventId: 1, status: 1 },
  ],
  timeline: [{ eventId: 1, order: 1 }],
  taskComments: [{ taskId: 1, createdAt: 1 }],
  guestParties: [{ side: 1, displayName: 1 }],
  guestRequests: [],
  importUploads: [],
  invitations: [{ eventIds: 1 }],
  rsvps: [{ eventId: 1, response: 1 }],
  financeRequests: [],
  vendors: [{ eventIds: 1 }, { category: 1, name: 1 }],
  expenses: [
    { vendorId: 1, dueAt: 1 },
    { eventId: 1, category: 1 },
  ],
  payments: [{ expenseId: 1, paidAt: 1 }],
  gifts: [{ side: 1, thanked: 1 }],
  documents: [{ parentType: 1, parentId: 1 }],
  albums: [{ eventId: 1 }],
  mediaRequests: [],
  trash: [{ purgeAt: 1 }],
  media: [{ albumId: 1, state: 1, createdAt: -1 }],
  mediaReports: [
    { mediaId: 1, state: 1 },
    { state: 1, createdAt: -1 },
  ],
  wishes: [{ status: 1, createdAt: -1 }],
  jobs: [
    { state: 1, updatedAt: 1 },
    { state: 1, expiresAt: 1 },
  ],
  notifications: [{ userId: 1, readAt: 1, dueAt: 1 }],
  activityLogs: [{ targetId: 1, createdAt: -1 }],
  accessGrants: [{ userId: 1, resourceType: 1, resourceId: 1 }],
  budgets: [],
  importBatches: [],
  reminders: [{ dueAt: 1 }],
}
const uniques = {
  invitations: { partyId: 1 },
  rsvps: { invitationId: 1, eventId: 1 },
  budgets: { scope: 1, scopeKey: 1 },
  payments: { requestKey: 1 },
  media: { objectKey: 1 },
  documents: { objectKey: 1 },
  jobs: { requestKey: 1 },
  importBatches: { requestKey: 1 },
}

async function initialize(tenant) {
  const entries = Object.entries(indexes)
  for (let i = 0; i < entries.length; i += 5)
    await Promise.all(
      entries.slice(i, i + 5).map(async ([name, keys]) => {
        try {
          await tenant.db.createCollection(name)
        } catch (e) {
          if (e.code !== 48) throw e
        }
        const specs = keys.map((key) => ({ key }))
        if (name === 'importUploads') specs.push({ key: { expiresAt: 1 }, expireAfterSeconds: 0 })
        if (uniques[name]) specs.push({ key: uniques[name], unique: true })
        if (specs.length) await tenant.db.collection(name).createIndexes(specs)
      }),
    )
}

export async function provision(req, body) {
  const db = req.master,
    creatorId = req.organizer._id
  const weddings = db.collection('weddings')
  const query = { creatorId, requestKey: key(req) }
  const { draftId, estimatedBudgetPaise, ...form } = body
  if (
    estimatedBudgetPaise !== undefined &&
    (!Number.isSafeInteger(estimatedBudgetPaise) || estimatedBudgetPaise < 0)
  )
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      'Expected non-negative safe integer paise.',
      'estimatedBudgetPaise',
    )
  // Keep the defaulted zone in the same position as an explicit zone.
  const digest = hash(JSON.stringify({ ...form, draftId, estimatedBudgetPaise }))
  const displayName = form.brideName + ' & ' + form.groomName
  let w = await weddings.findOne(query)
  if (!w) {
    const _id = newId()
    w = {
      ...query,
      _id,
      ownerId: creatorId,
      requestHash: digest,
      dbName: 'mmm_' + _id,
      active: true,
      state: 'provisioning',
      schemaVersion: 1,
      displayName,
      ...stamp(),
    }
    try {
      w = await db.transaction(async (session) => {
        await lockUser(db, creatorId, session)
        // Another request may have finished and consumed the draft while we waited.
        const existing = await weddings.findOne(query, { session })
        if (existing) return existing
        if (await weddings.findOne({ ownerId: creatorId, active: true }, { session }))
          fail(409, 'ACTIVE_WEDDING', 'You already own an active wedding.')
        if (
          draftId &&
          !(await db
            .collection('weddingDrafts')
            .findOne({ _id: oid(draftId), creatorId }, { session }))
        )
          fail()
        await weddings.insertOne(w, { session })
        return w
      })
    } catch (e) {
      if (e.code !== 11000) throw e
      w = await weddings.findOne(query)
      if (!w) {
        if (await weddings.findOne({ ownerId: creatorId, active: true }))
          fail(409, 'ACTIVE_WEDDING', 'You already own an active wedding.')
        throw e
      }
    }
  }
  if (w.requestHash !== digest && w.requestHash !== hash(JSON.stringify(body))) {
    // Older requests that omitted the zone appended it after the optional fields.
    const { zone, ...rest } = body
    if (zone !== 'Asia/Kolkata' || w.requestHash !== hash(JSON.stringify({ ...rest, zone })))
      fail(409, 'KEY_REUSED', 'The request key was already used with different details.')
  }
  if (w.deletedAt || !w.ownerId.equals(creatorId)) fail()
  // Replay the creation response even if the wedding has since been edited.
  const created = { _id: w._id, displayName, state: 'planning', revision: 1 }
  if (w.state !== 'provisioning') return created
  if (!w.active) fail()
  // Only the original creator may finish this server-reserved database.
  try {
    const tenant = await req.app.locals.database.resolveWedding(String(w._id))
    await initialize(tenant)
    await db.transaction(async (session) => {
      const updated = await weddings.updateOne(
        { _id: w._id, ownerId: creatorId, active: true, deletedAt: null, state: 'provisioning' },
        { $set: { state: 'planning', updatedAt: new Date() } },
        { session },
      )
      if (!updated.matchedCount) return
      await lockUser(db, creatorId, session)
      await db.collection('memberships').insertOne(
        {
          weddingId: w._id,
          userId: creatorId,
          status: 'active',
          role: 'owner',
          side: form.side,
          scope: 'all',
          eventIds: [],
          permissions: {},
          ...stamp(),
        },
        { session },
      )
      await tenant.collection('settings').insertOne(
        {
          _id: w._id,
          ...form,
          theme: 'minimal-ivory',
          enabledModules: modules,
          budgetVisibility: 'owner',
          ...stamp(),
        },
        { session },
      )
      await tenant.collection('usage').insertOne(
        {
          _id: w._id,
          organizers: 1,
          guests: 0,
          events: 0,
          usedBytes: 0,
          reservedBytes: 0,
          ...stamp(),
        },
        { session },
      )
      if (estimatedBudgetPaise != null)
        await tenant.collection('budgets').insertOne(
          {
            scope: 'wedding',
            scopeKey: 'wedding',
            limitPaise: Long.fromNumber(estimatedBudgetPaise),
            visibility: 'owner',
            ...stamp(),
          },
          { session },
        )
      if (draftId)
        await db
          .collection('weddingDrafts')
          .deleteOne({ _id: oid(draftId), creatorId }, { session })
    })
    const ready = await weddings.findOne({ _id: w._id })
    if (!ready || ready.deletedAt || !ready.ownerId.equals(creatorId)) fail()
    if (ready.state === 'provisioning')
      fail(503, 'SETUP_PENDING', 'Retry with the same details and request key.')
    return created
  } catch (e) {
    if (e instanceof ApiError) throw e
    fail(
      503,
      'SETUP_PENDING',
      'Setup was interrupted. Retry with the same details and request key.',
    )
  }
}

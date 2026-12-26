import { allowed, canRead, resources } from '../../policies/access.js'
import { change, fail, list, match, newId, oid, reply, stale } from '../weddings/common.js'
import { albumAllowed, once, write } from '../media/access.js'

export const retention = 30 * 86400000
const recoverable = ['events', 'tasks', 'guestParties', 'expenses', 'albums', 'media']
const conflict = () =>
  fail(409, 'RESTORE_CONFLICT', 'Check capacity, uniqueness and parent state before restoring.')
export function deletion(actor) {
  const deletedAt = new Date()
  return {
    deletedAt,
    deletedById: actor,
    deletionBatchId: newId(),
    purgeAt: new Date(+deletedAt + retention),
  }
}
export async function removeBatch(req, type, row, session) {
  const db = req.tenant,
    meta = deletion(req.organizer._id)
  const filter = { deletionBatchId: meta.deletionBatchId }
  const children = []
  async function mark(name, query) {
    const result = await db
      .collection(name)
      .updateMany({ ...query, deletedAt: null }, change(meta), { session })
    if (result.matchedCount) children.push(name)
  }
  const ids = async (name) =>
    (
      await db
        .collection(name)
        .find(filter, { session, projection: { _id: 1 } })
        .toArray()
    ).map((r) => r._id)
  await mark(type, { _id: row._id })
  if (!children.length) stale()
  let assignments = []
  if (type === 'events') {
    assignments = (
      await db
        .collection('invitations')
        .find(
          { eventIds: row._id, deletedAt: null, revokedAt: null },
          { session, projection: { _id: 1 } },
        )
        .toArray()
    ).map((i) => i._id)
    await mark('timeline', { eventId: row._id })
    await mark('tasks', { eventId: row._id })
    await mark('albums', { eventId: row._id })
  }
  if (children.includes('tasks'))
    await mark('taskComments', { taskId: { $in: await ids('tasks') } })
  if (children.includes('albums')) await mark('media', { albumId: { $in: await ids('albums') } })
  if (type === 'expenses') await mark('documents', { parentType: 'expenses', parentId: row._id })
  if (type === 'guestParties') {
    await mark('invitations', { partyId: row._id })
    await mark('wishes', { partyId: row._id, status: 'visible' })
  }
  let bytes = 0
  for (const collection of ['media', 'documents'])
    if (children.includes(collection)) {
      const files = await db.collection(collection).find(filter, { session }).toArray()
      bytes += files.reduce((n, f) => n + Number(f.bytes), 0)
    }
  if (bytes)
    await db
      .collection('usage')
      .updateOne({ _id: req.wedding._id }, { $inc: { usedBytes: -bytes } }, { session })
  await db
    .collection('trash')
    .insertOne(
      { _id: row._id, type, children, bytes, assignments, revision: row.revision + 1, ...meta },
      { session },
    )
}
async function root(req, item, session) {
  if (!recoverable.includes(item.type)) return null
  const row = await req.tenant
    .collection(item.type)
    .findOne({ _id: item._id, deletionBatchId: item.deletionBatchId }, { session })
  if (!row?.deletedAt) return null
  if (row.eventId) {
    const event = await req.tenant.collection('events').findOne({ _id: row.eventId }, { session })
    if (!event || !canRead(req, 'events', { ...event, deletedAt: null })) return null
  }
  if (item.type === 'media') {
    const album = await req.tenant.collection('albums').findOne({ _id: row.albumId }, { session })
    if (!allowed(req, 'albums', 'manage') || !(await albumAllowed(req, album, session))) return null
  } else if (
    !allowed(req, resources[item.type], 'manage') ||
    !canRead(req, item.type, { ...row, deletedAt: null })
  )
    return null
  return row
}
export function trashRoutes(router, path) {
  router.get(path + '/trash', async (req, res) => {
    const rows = await req.tenant
      .collection('trash')
      .find({ purgeAt: { $gt: new Date() } })
      .sort({ deletedAt: -1 })
      .toArray()
    const items = []
    for (const item of rows) {
      const row = await root(req, item)
      if (row)
        items.push({
          id: String(item._id),
          type: item.type,
          deletedAt: item.deletedAt,
          purgeAt: item.purgeAt,
          revision: item.revision,
          label: row.title || row.name || row.label || row.displayName,
        })
    }
    list(req, res, items)
  })
  router.post(path + '/trash/:id/restore', async (req, res) => {
    const id = oid(req.params.id)
    await write(req, async (session) => {
      const db = req.tenant
      await once(req, session, {}, async () => {
        const item = await db.collection('trash').findOne({ _id: id }, { session })
        if (!item) fail()
        const row = await root(req, item, session)
        if (!row) fail()
        if (item.purgeAt <= new Date() || Date.now() - row.deletedAt >= retention)
          fail(410, 'EXPIRED', 'The recovery period has ended.')
        if (req.get('If-Match') && match(req) !== item.revision) stale()
        if (row.eventId) {
          const event = await db
            .collection('events')
            .findOne({ _id: row.eventId, deletedAt: null }, { session })
          if (!event || event.status === 'cancelled' || !canRead(req, 'events', event)) conflict()
        }
        if (
          row.venueId &&
          !(await db
            .collection('venues')
            .findOne({ _id: row.venueId, deletedAt: null }, { session }))
        )
          conflict()
        if (item.type === 'events') {
          if (
            row.main &&
            (await db
              .collection('events')
              .findOne({ main: true, status: { $ne: 'cancelled' }, deletedAt: null }, { session }))
          )
            conflict()
          const inv = db.collection('invitations')
          const query = { _id: { $in: item.assignments }, deletedAt: null, revokedAt: null }
          if (await inv.findOne({ ...query, 'eventIds.29': { $exists: true } }, { session }))
            conflict()
          await inv.updateMany(query, { ...change({}), $addToSet: { eventIds: id } }, { session })
        }
        if (
          item.type === 'guestParties' &&
          (await db
            .collection('invitations')
            .findOne({ partyId: id, deletedAt: null }, { session }))
        )
          conflict()
        const usage = await db.collection('usage').findOne({ _id: req.wedding._id }, { session })
        const guests = item.type === 'guestParties' ? row.size : 0,
          events = item.type === 'events' ? 1 : 0
        if (
          usage.guests + guests > 500 ||
          usage.events + events > 30 ||
          Number(usage.usedBytes) + Number(usage.reservedBytes) + item.bytes > 500000000
        )
          conflict()
        await db
          .collection('usage')
          .updateOne(
            { _id: req.wedding._id },
            { $inc: { guests, events, usedBytes: item.bytes } },
            { session },
          )
        for (const name of item.children)
          await db.collection(name).updateMany(
            { deletionBatchId: item.deletionBatchId, deletedAt: { $ne: null } },
            {
              ...change({}),
              $unset: { deletedAt: 1, deletedById: 1, deletionBatchId: 1, purgeAt: 1 },
            },
            { session },
          )
        await db.collection('trash').deleteOne({ _id: id }, { session })
        return id
      })
    })
    reply(res, { id: req.params.id, restored: true })
  })
}

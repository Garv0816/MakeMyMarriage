import { financeSummary } from '../finance/summary.js'
import {
  allowed,
  canRead,
  eventAllowed,
  showBudget,
  teamAdmin,
  permissions,
  resources,
  privateSide,
} from '../../policies/access.js'
import {
  isOwner,
  reply,
  list,
  membershipFilter,
  oid,
  match,
  stale,
  change,
  fail,
} from './common.js'

const collection = (req, name, filter = {}) =>
  req.tenant
    .collection(name)
    .find({ deletedAt: null, ...filter })
    .toArray()
const readable = async (req, name) =>
  (await collection(req, name)).filter((row) => canRead(req, name, row))
async function attendance(req, events) {
  const parties = await collection(req, 'guestParties')
  const directory = new Map(parties.map((p) => [String(p._id), p]))
  const invitations = (await collection(req, 'invitations', { revokedAt: null })).filter((i) =>
    directory.has(String(i.partyId)),
  )
  const replies = await collection(req, 'rsvps')
  const counts = events.map((event) => {
    const invited = invitations.filter((i) => i.eventIds?.some((id) => event._id.equals(id)))
    const stats = {
      eventId: event._id,
      name: event.name,
      attending: 0,
      maybe: 0,
      declined: 0,
      pending: 0,
    }
    for (const i of invited) {
      const reply = replies.find((r) => i._id.equals(r.invitationId) && event._id.equals(r.eventId))
      const size = directory.get(String(i.partyId)).size
      if (!reply) stats.pending += size
      else if (reply.response === 'declined') stats.declined += size
      else if (['attending', 'maybe'].includes(reply.response))
        stats[reply.response] += reply.attendees
    }
    return stats
  })
  return {
    registered: req.member.scope === 'all' ? parties.reduce((n, p) => n + p.size, 0) : null,
    events: counts,
  }
}
async function money(req) {
  const { budgetPaise, committedPaise, paidPaise } = await financeSummary(req)
  return { limitPaise: budgetPaise, committedPaise, paidPaise }
}
async function visibleFeed(req, notifications = false) {
  const rows = await req.tenant
    .collection(notifications ? 'notifications' : 'activityLogs')
    .find(
      notifications
        ? { userId: req.organizer._id, $or: [{ dueAt: null }, { dueAt: { $lte: new Date() } }] }
        : {},
    )
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .toArray()

  const transferIds = []
  const idsByType = new Map()
  for (const row of rows) {
    const type = row.targetType
    if (!row.targetId) continue
    if (type === 'transfer' && notifications) {
      transferIds.push(row.targetId)
      continue
    }
    if (Object.hasOwn(resources, type) && !req.invitation) {
      let bucket = idsByType.get(type)
      if (!bucket) {
        bucket = new Map()
        idsByType.set(type, bucket)
      }
      bucket.set(String(row.targetId), row.targetId)
    }
  }

  const pendingTransfers = new Set()
  const docsByType = new Map()
  await Promise.all([
    transferIds.length
      ? req.master
          .collection('transfers')
          .find({
            _id: { $in: transferIds },
            weddingId: req.wedding._id,
            toId: req.organizer._id,
            status: 'pending',
          })
          .toArray()
          .then((docs) => docs.forEach((d) => pendingTransfers.add(String(d._id))))
      : null,
    ...[...idsByType.entries()].map(async ([type, map]) => {
      const docs = await req.tenant
        .collection(type)
        .find({ _id: { $in: [...map.values()] }, deletedAt: null })
        .toArray()
      docsByType.set(type, new Map(docs.map((d) => [String(d._id), d])))
    }),
  ])

  const eventsMap = docsByType.get('events') || new Map()
  const missingEventIds = new Map()
  for (const [type, map] of docsByType.entries()) {
    if (type === 'events') continue
    for (const doc of map.values()) {
      if (doc.eventId && !eventsMap.has(String(doc.eventId))) {
        missingEventIds.set(String(doc.eventId), doc.eventId)
      }
    }
  }
  if (missingEventIds.size) {
    const extraEvents = await req.tenant
      .collection('events')
      .find({ _id: { $in: [...missingEventIds.values()] }, deletedAt: null })
      .toArray()
    for (const ev of extraEvents) eventsMap.set(String(ev._id), ev)
    docsByType.set('events', eventsMap)
  }

  const output = []
  for (const row of rows) {
    const type = row.targetType
    if (type === 'team' && teamAdmin(req) && !notifications) {
      const message = {
        invited: 'Organizer invitation created',
        accepted: 'Organizer joined',
        changed: 'Team access updated',
        transfer: 'Ownership changed',
      }[row.action]
      if (message) output.push({ id: String(row._id), createdAt: row.createdAt, message })
      continue
    }
    if (type === 'transfer' && notifications) {
      if (row.targetId && pendingTransfers.has(String(row.targetId)))
        output.push({
          id: String(row._id),
          createdAt: row.createdAt,
          message: 'Ownership transfer awaiting your response',
          revision: row.revision,
          read: !!row.readAt,
        })
      continue
    }
    if (!Object.hasOwn(resources, type) || !row.targetId || req.invitation) continue
    const target = docsByType.get(type)?.get(String(row.targetId))
    if (!target || !canRead(req, type, target, 'view')) continue
    if (target.eventId) {
      const ev = eventsMap.get(String(target.eventId))
      if (!ev || !canRead(req, 'events', ev, 'view')) continue
    }
    if (row.reminderId && target.status === 'cancelled') continue
    if (row.visibility === 'private' && !req.organizer._id.equals(row.actorRef)) continue
    if (row.visibility && !['shared', 'joint', 'private', req.member.side].includes(row.visibility))
      continue
    const action = [
      'created',
      'updated',
      'confirmed',
      'completed',
      'published',
      'cancelled',
    ].includes(row.action)
      ? row.action
      : 'updated'
    output.push({
      id: String(row._id),
      createdAt: row.createdAt,
      revision: row.revision,
      read: row.readAt != null,
      message: notifications ? 'Reminder · ' + type : type + ' · ' + action,
    })
  }
  return output
}
export function dashboardRoutes(router, path) {
  router.get(path + '/activity', async (req, res) => list(req, res, await visibleFeed(req)))
  router.get(path + '/notifications', async (req, res) =>
    list(req, res, await visibleFeed(req, true)),
  )
  router.patch(path + '/notifications/:id', async (req, res) => {
    if (req.body?.read !== true) fail(422, 'INVALID_READ', 'Set read to true.')
    if (!(await visibleFeed(req, true)).some((n) => n.id === req.params.id)) fail()
    const updated = await req.tenant
      .collection('notifications')
      .findOneAndUpdate(
        { _id: oid(req.params.id), userId: req.organizer._id, revision: match(req) },
        change({ readAt: new Date() }),
        { returnDocument: 'after' },
      )
    if (!updated) stale()
    reply(res, { id: req.params.id, read: true, revision: updated.revision })
  })
  router.get(path + '/dashboard', async (req, res) => {
    const s = req.settings,
      w = req.wedding,
      m = req.member
    const events = allowed(req, 'events')
      ? (await readable(req, 'events')).filter((e) => e.status !== 'cancelled')
      : []
    const upcoming = events
      .filter((e) => e.startAt && new Date(e.endAt || e.startAt) >= new Date())
      .sort((a, b) => a.startAt - b.startAt)
      .slice(0, 5)
    const tasks = allowed(req, 'tasks')
      ? (await readable(req, 'tasks')).filter(
          (t) =>
            !['done', 'completed', 'cancelled'].includes(t.status) &&
            (!t.eventId || events.some((e) => e._id.equals(t.eventId))),
        )
      : null
    const usage =
      allowed(req, 'albums') && m.scope === 'all'
        ? await req.tenant.collection('usage').findOne({ _id: w._id })
        : null
    const transfer = await req.master
      .collection('transfers')
      .findOne({ weddingId: w._id, status: 'pending', toId: m.userId })
    const teamSize = teamAdmin(req)
      ? await req.master
          .collection('memberships')
          .countDocuments({ weddingId: w._id, ...membershipFilter() })
      : null
    const grantOptions = [],
      issuedGrants = []
    if (teamAdmin(req) && m.side !== 'joint') {
      for (const [type, module] of Object.entries(resources)) {
        if (!allowed(req, module, 'manage')) continue
        const rows = await readable(req, type)
        for (const r of rows)
          if (privateSide(r) === m.side)
            grantOptions.push({
              type,
              id: r._id,
              label: r.displayName || r.label || r.name || r.title || String(r._id).slice(-6),
            })
      }
      const grants = await collection(req, 'accessGrants', { side: m.side, revokedAt: null })
      for (const g of grants)
        if (grantOptions.some((o) => o.type === g.resourceType && o.id.equals(g.resourceId)))
          issuedGrants.push({
            id: g._id,
            resourceType: g.resourceType,
            userId: g.userId,
            revision: g.revision,
          })
    }
    reply(res, {
      grantOptions,
      issuedGrants,
      eventOptions: teamAdmin(req) ? events.map((e) => ({ id: e._id, name: e.name })) : [],
      id: String(w._id),
      displayName: w.displayName,
      revision: w.revision,
      state: w.state,
      date: s.date,
      zone: s.zone,
      venue: s.venue,
      hashtag: s.hashtag,
      role: m.role,
      side: m.side,
      owner: isOwner(req),
      teamAdmin: teamAdmin(req),
      teamSize,
      transferId: transfer ? String(transfer._id) : null,
      enabledModules: s.enabledModules.filter((mod) => allowed(req, mod)),
      permissions: permissions(m),
      expiresAt: m.expiresAt,
      upcoming: upcoming
        .filter((e) => eventAllowed(m, e._id))
        .map((e) => ({ id: e._id, name: e.name, startAt: e.startAt })),
      guests: allowed(req, 'guests') ? await attendance(req, events) : null,
      tasks: tasks
        ? {
            pending: tasks.length,
            items: tasks.slice(0, 5).map((t) => ({ id: t._id, title: t.title, dueAt: t.dueAt })),
          }
        : null,
      budget: showBudget(req) ? await money(req) : null,
      storage: usage ? { usedBytes: Number(usage.usedBytes), limitBytes: 500000000 } : null,
      notifications: (await visibleFeed(req, true)).slice(0, 5),
      activity: (await visibleFeed(req)).slice(0, 5),
    })
  })
}

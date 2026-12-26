import { z } from 'zod'
import { removeBatch } from '../vault/trash.js'
import { allowed, canRead, requireLevel } from '../../policies/access.js'
import {
  change,
  denied,
  fail,
  hash,
  idString,
  key,
  list,
  match,
  membershipFilter,
  newId,
  oid,
  reply,
  side,
  stale,
  stamp,
} from './common.js'
import { calendar } from './calendar.js'
import { instant, scheduleRoutes, validTimes, warnings, zone } from './schedule.js'

const title = z.string().trim().min(1).max(150)
const text = z.string().trim().max(2000)
const link = z.url({ protocol: /^https?$/ })
const ref = idString.transform(oid)
const capacity = z.int().positive().nullable().optional()
const venues = z.strictObject({
  name: title,
  address: text.optional(),
  mapsUrl: link.optional(),
  hall: title.optional(),
  directions: text.optional(),
  parking: text.optional(),
  capacity,
})
const events = z.strictObject({
  name: title,
  type: title,
  side,
  zone: zone.optional(),
  startAt: instant.nullable().optional(),
  endAt: instant.nullable().optional(),
  venueId: ref.nullable().optional(),
  capacity,
  organizerIds: z.array(ref).max(20).optional(),
  dress: z.record(z.string().regex(/^[a-zA-Z]+$/), text).optional(),
  coverKey: title.optional(),
  color: title.optional(),
  streamUrl: link.optional(),
  main: z.boolean().optional(),
})
const checklist = z.array(z.strictObject({ title, done: z.boolean().default(false) })).max(100)
const tasks = z.strictObject({
  title,
  eventId: ref.nullable().optional(),
  assigneeId: ref.nullable().optional(),
  zone: zone.optional(),
  dueAt: instant.nullable().optional(),
  priority: z.enum(['low', 'normal', 'medium', 'high', 'urgent']).optional(),
  status: z.enum(['pending', 'in-progress', 'done', 'completed', 'cancelled']).optional(),
  subtasks: checklist.optional(),
  checklist: checklist.optional(),
})
const timeline = z.strictObject({
  title,
  order: z.int().nonnegative(),
  startAt: instant.nullable().optional(),
  assigneeId: ref.nullable().optional(),
  guestVisible: z.boolean().optional(),
})
const comment = z.strictObject({ body: text.min(1) })
const copies = z.strictObject({
  name: title,
  side,
  copyFields: z.array(z.enum(['venue', 'dress', 'tasks', 'vendors', 'timeline'])).default([]),
})
const transitions = {
  planned: ['postponed', 'completed'],
  postponed: ['planned'],
  cancelled: [],
  completed: [],
}
const view = ({ _id, ...fields }) => ({ id: String(_id), ...fields })
const location = (req, id) => req.originalUrl.split('?')[0].replace(/\/$/, '') + '/' + id
const hidden = (req, name, row) =>
  name === 'venues'
    ? req.member.scope !== 'all' && !req.visibleVenues?.has(String(row._id))
    : !canRead(req, name, row)

async function venueScope(req, res, next) {
  if (req.member.scope !== 'all') {
    // A shared venue edit could affect ceremonies outside the member's assignment.
    if (!['GET', 'HEAD'].includes(req.method)) denied()
    const assigned = await req.tenant
      .collection('events')
      .find({
        _id: { $in: req.member.eventIds || [] },
        deletedAt: null,
        venueId: { $ne: null },
      })
      .toArray()
    req.visibleVenues = new Set(
      assigned.filter((e) => canRead(req, 'events', e)).map((e) => String(e.venueId)),
    )
  }
  next()
}
async function find(req, name, id, session) {
  const row = await req.tenant.collection(name).findOne({ _id: id, deletedAt: null }, { session })
  if (!row || hidden(req, name, row)) fail()
  if (name === 'tasks' && row.eventId) await find(req, 'events', row.eventId, session)
  return row
}
function check(req, row) {
  if (match(req) !== row.revision) stale()
}
async function update(req, name, row, patch, session) {
  const result = await req.tenant
    .collection(name)
    .updateOne({ _id: row._id, revision: row.revision, deletedAt: null }, change(patch), {
      session,
    })
  if (!result.matchedCount) stale()
  return req.tenant.collection(name).findOne({ _id: row._id }, { session })
}

// Serialize planning mutations on the wedding's usage row. Cross-collection checks
// (venue removal, cancellation vs RSVP) must not both pass on old snapshots.
async function write(req, res, body, operation) {
  const db = req.tenant
  const requestId =
    req.method === 'POST'
      ? hash(
          JSON.stringify([
            req.organizer._id,
            req.wedding._id,
            req.route.path,
            req.params,
            key(req),
          ]),
        )
      : null
  const digest = hash(JSON.stringify(body))
  const result = await req.master.transaction(async (session) => {
    const filter = { _id: req.wedding._id }
    const records = db.collection('planningRequests')
    if (requestId) {
      const prior = await records.findOne({ _id: requestId }, { session })
      if (prior) {
        if (prior.digest !== digest)
          fail(409, 'KEY_REUSED', 'Request key already used with different details.')
        if (prior.membership !== String(req.member._id) || prior.revision !== req.member.revision)
          denied()
        if (req.params.id) {
          const type = req.route.path.includes('/tasks/') ? 'tasks' : 'events'
          await find(req, type, oid(req.params.id), session)
        }
        // A linked event can become private without changing the caller's membership.
        if (req.route.path.endsWith('/tasks') && prior.result.data.eventId)
          await find(req, 'events', prior.result.data.eventId, session)
        return prior.result
      }
    }
    const lock = await db
      .collection('usage')
      .updateOne(filter, { $inc: { planningSequence: 1 } }, { session })
    if (!lock.matchedCount) fail(503, 'NOT_READY', 'Wedding setup incomplete.')
    const wedding = await req.master
      .collection('weddings')
      .findOne({ ...filter, active: true, deletedAt: null }, { session })
    if (!wedding) fail(409, 'INACTIVE_WEDDING', 'Wedding is inactive.')
    const result = await operation(session)
    if (requestId)
      await records.insertOne(
        {
          _id: requestId,
          digest,
          result,
          membership: String(req.member._id),
          revision: req.member.revision,
          createdAt: new Date(),
        },
        { session },
      )
    return result
  })
  if (!result) return res.status(204).end()
  return reply(res, result.data, result.location)
}
async function validate(req, name, row, session) {
  if (hidden(req, name, row)) denied()
  if (name === 'events') {
    validTimes(row)
    if (row.venueId) {
      if (req.member.scope !== 'all') {
        const assigned = await req.tenant
          .collection('events')
          .findOne({ _id: row._id, venueId: row.venueId, deletedAt: null }, { session })
        if (!assigned) denied()
        req.visibleVenues = new Set([String(row.venueId)])
      }
      await find(req, 'venues', row.venueId, session)
    }
    if (
      row.main &&
      (await req.tenant
        .collection('events')
        .findOne(
          { _id: { $ne: row._id }, main: true, deletedAt: null, status: { $ne: 'cancelled' } },
          { session },
        ))
    )
      fail(409, 'MAIN_EXISTS', 'A main ceremony is already selected.')
  }
  if (name === 'tasks' && row.eventId) await find(req, 'events', row.eventId, session)
  await validateAssignments(req, name, row, session)
}
async function validateAssignments(req, name, row, session) {
  const ids = row.organizerIds || (row.assigneeId ? [row.assigneeId] : [])
  if (ids.length) {
    const members = await req.master
      .collection('memberships')
      .find(
        { weddingId: req.wedding._id, userId: { $in: ids }, ...membershipFilter(req.accessTime) },
        { session },
      )
      .toArray()
    if (
      members.length !== ids.length ||
      members.some(
        (m) =>
          m.scope !== 'all' &&
          !m.eventIds?.some((id) => id.equals(name === 'events' ? row._id : row.eventId)),
      )
    )
      fail(422, 'INVALID_ASSIGNMENT', 'Select active members with access to this event.')
  }
}
async function insert(req, name, data, session) {
  const row = { _id: newId(), ...data, ...stamp() }
  if (name === 'events') {
    Object.assign(row, { published: false, status: 'planned', main: data.main ?? false })
    const usage = await req.tenant
      .collection('usage')
      .updateOne(
        { _id: req.wedding._id, events: { $lt: 30 } },
        { $inc: { events: 1 } },
        { session },
      )
    if (!usage.matchedCount) fail(409, 'EVENT_LIMIT', 'This wedding already has 30 ceremonies.')
  }
  if (name === 'tasks') row.status ??= 'pending'
  await validate(req, name, row, session)
  await req.tenant.collection(name).insertOne(row, { session })
  return row
}
async function output(req, name, row, session) {
  const data = view(row)
  if (name === 'events') {
    const all = await req.tenant
      .collection('events')
      .find({ deletedAt: null }, { session })
      .toArray()
    data.conflicts = (
      await warnings(
        req,
        all.filter((e) => canRead(req, 'events', e)),
        session,
      )
    ).filter((w) => w.eventIds.includes(data.id))
  }
  return data
}
const querySchema = z.object({
  side: side.optional(),
  status: title.optional(),
  eventId: ref.optional(),
  assigneeId: ref.optional(),
  from: instant.optional(),
  to: instant.optional(),
})
async function listing(req, res, name) {
  const { side, status, eventId, assigneeId, from, to } = querySchema.parse(req.query)
  const query = { deletedAt: null }
  if (name !== 'venues') {
    const filters = name === 'events' ? { side, status } : { eventId, assigneeId, status }
    for (const [k, v] of Object.entries(filters)) if (v) query[k] = v
    if (from || to)
      query[name === 'events' ? 'startAt' : 'dueAt'] = {
        ...(from && { $gte: from }),
        ...(to && { $lte: to }),
      }
  }
  const rows = await req.tenant
    .collection(name)
    .find(query)
    .sort({ createdAt: 1, _id: 1 })
    .toArray()
  let visible = rows.filter((r) => !hidden(req, name, r))
  if (name === 'tasks') {
    const parents = await req.tenant.collection('events').find({ deletedAt: null }).toArray()
    const ids = new Set(parents.filter((e) => canRead(req, 'events', e)).map((e) => String(e._id)))
    visible = visible.filter((t) => !t.eventId || ids.has(String(t.eventId)))
  }
  list(req, res, visible.map(view))
}
async function suppress(req, id, session) {
  const expenses = await req.tenant
    .collection('expenses')
    .distinct('_id', { eventId: id }, { session })
  const tasks = await req.tenant
    .collection('tasks')
    .find({ eventId: id }, { session, projection: { _id: 1 } })
    .toArray()
  const timeline = await req.tenant
    .collection('timeline')
    .find({ eventId: id }, { session, projection: { _id: 1 } })
    .toArray()
  await req.tenant.collection('reminders').updateMany(
    {
      status: 'pending',
      $or: [
        { targetType: 'event', targetId: id },
        { targetType: 'expense', targetId: { $in: expenses } },
        { targetType: 'task', targetId: { $in: tasks.map((t) => t._id) } },
        { targetType: 'timeline', targetId: { $in: timeline.map((r) => r._id) } },
      ],
    },
    change({ status: 'cancelled' }),
    { session },
  )
}
function crud(router, path, name, schema) {
  const base = path + '/' + name,
    item = base + '/:id'
  const parse = (schema, body) => {
    const data = schema.parse(body)
    if (name === 'tasks' && data.checklist) {
      if (data.subtasks) fail(422, 'DUPLICATE_CHECKLIST', 'Supply either checklist or subtasks.')
      data.subtasks = data.checklist
      delete data.checklist
    }
    return data
  }
  const level = (l) => requireLevel(name === 'venues' ? 'events' : name, l)
  router.get(base, level('view'), (req, res) => listing(req, res, name))
  router.get(item, level('view'), async (req, res) =>
    reply(res, await output(req, name, await find(req, name, oid(req.params.id)))),
  )
  router.post(base, level('edit'), async (req, res) => {
    const body = parse(schema, req.body)
    await write(req, res, body, async (session) => {
      const row = await insert(req, name, body, session)
      return { data: await output(req, name, row, session), location: location(req, row._id) }
    })
  })
  router.patch(item, level('edit'), async (req, res) => {
    const patch = parse(schema.partial(), req.body)
    if (!Object.keys(patch).length) fail(422, 'EMPTY_UPDATE', 'No changes provided.')
    await write(req, res, patch, async (session) => {
      const row = await find(req, name, oid(req.params.id), session)
      check(req, row)
      await validate(req, name, { ...row, ...patch }, session)
      return {
        data: await output(req, name, await update(req, name, row, patch, session), session),
      }
    })
  })
  router.delete(item, level('manage'), async (req, res) => {
    await write(req, res, null, async (session) => {
      const row = await find(req, name, oid(req.params.id), session)
      check(req, row)
      if (
        name === 'venues' &&
        (await req.tenant
          .collection('events')
          .findOne(
            { venueId: row._id, deletedAt: null, status: { $nin: ['cancelled', 'completed'] } },
            { session },
          ))
      )
        fail(409, 'VENUE_IN_USE', 'An active event uses this venue.')
      if (name === 'events') {
        await removeBatch(req, name, row, session)
        await suppress(req, row._id, session)
        await req.tenant
          .collection('invitations')
          .updateMany(
            { eventIds: row._id, deletedAt: null, revokedAt: null },
            { ...change({}), $pull: { eventIds: row._id } },
            { session },
          )
        await req.tenant
          .collection('usage')
          .updateOne({ _id: req.wedding._id }, { $inc: { events: -1 } }, { session })
      }
      if (name === 'tasks') await removeBatch(req, name, row, session)
      if (name === 'venues') await update(req, name, row, { deletedAt: new Date() }, session)
    })
  })
}
async function duplicate(req, source, body, session) {
  const copy = { name: body.name, side: body.side, type: source.type }
  const include = (field) => body.copyFields.includes(field)
  if (include('venue') && source.venueId) copy.venueId = source.venueId
  if (include('dress') && source.dress) copy.dress = source.dress
  const event = await insert(req, 'events', copy, session)
  if (include('tasks')) {
    if (!allowed(req, 'tasks', 'edit')) denied()
    const rows = await req.tenant
      .collection('tasks')
      .find({ eventId: source._id, deletedAt: null }, { session })
      .toArray()
    for (const row of rows)
      if (canRead(req, 'tasks', row)) {
        const data = { title: row.title, eventId: event._id }
        if (row.priority) data.priority = row.priority
        if (row.subtasks) data.subtasks = row.subtasks.map((s) => ({ title: s.title, done: false }))
        await insert(req, 'tasks', data, session)
      }
  }
  if (include('timeline')) {
    const timeline = req.tenant.collection('timeline')
    const rows = await timeline
      .find({ eventId: source._id, deletedAt: null }, { session })
      .toArray()
    for (const { title, order } of rows)
      await timeline.insertOne(
        { eventId: event._id, title, order, guestVisible: false, ...stamp() },
        { session },
      )
  }
  if (include('vendors')) {
    if (!allowed(req, 'vendors', 'edit')) denied()
    const vendors = req.tenant.collection('vendors')
    const rows = await vendors
      .find({ eventIds: source._id, deletedAt: null }, { session })
      .toArray()
    for (const row of rows)
      if (canRead(req, 'vendors', row))
        await vendors.updateOne(
          { _id: row._id },
          { ...change({}), $addToSet: { eventIds: event._id } },
          { session },
        )
  }
  return {
    data: view(event),
    location: '/api/v1/weddings/' + req.wedding._id + '/events/' + event._id,
  }
}
function eventActions(router, path) {
  const schemas = {
    duplicate: copies,
    publish: z.strictObject({}),
    cancel: z.strictObject({}),
    status: z.strictObject({ status: title }),
  }
  for (const [action, schema] of Object.entries(schemas)) {
    router.post(
      path + '/events/:id/' + action,
      requireLevel('events', action === 'duplicate' ? 'edit' : 'manage'),
      async (req, res) => {
        const body = schema.parse(req.body ?? {})
        match(req)
        await write(req, res, body, async (session) => {
          const row = await find(req, 'events', oid(req.params.id), session)
          check(req, row)
          if (action === 'duplicate') return duplicate(req, row, body, session)
          const terminal = ['cancelled', 'completed'].includes(row.status)
          if (
            terminal ||
            (action === 'publish' && row.published) ||
            (action === 'status' && !transitions[row.status]?.includes(body.status))
          )
            fail(409, 'INVALID_TRANSITION', 'This event cannot make that transition.')
          const patch =
            action === 'publish'
              ? { published: true }
              : action === 'cancel'
                ? { status: 'cancelled' }
                : body
          if (action === 'cancel') await suppress(req, row._id, session)
          return { data: view(await update(req, 'events', row, patch, session)) }
        })
      },
    )
  }
}
// Both collections inherit visibility and event scope from the parent on every request.
function children(router, path, parent, name, schema) {
  const activity = name === 'timeline'
  const foreignKey = activity ? 'eventId' : 'taskId'
  const url = path + '/' + parent + '/:id/' + (activity ? 'timeline' : 'comments')
  const item = url + '/:childId'
  const level = (l) => requireLevel(parent, l)
  async function parentFilter(req, session) {
    const row = await find(req, parent, oid(req.params.id), session)
    return { [foreignKey]: row._id, deletedAt: null }
  }
  async function child(req, session) {
    const filter = await parentFilter(req, session)
    const row = await req.tenant
      .collection(name)
      .findOne({ ...filter, _id: oid(req.params.childId) }, { session })
    if (!row) fail()
    return row
  }
  router.get(url, level('view'), async (req, res) => {
    const filter = await parentFilter(req)
    const rows = await req.tenant
      .collection(name)
      .find(filter)
      .sort(activity ? { order: 1, _id: 1 } : { createdAt: 1, _id: 1 })
      .toArray()
    list(req, res, rows.map(view))
  })
  router.get(item, level('view'), async (req, res) => reply(res, view(await child(req))))
  router.post(url, level('edit'), async (req, res) => {
    const body = schema.parse(req.body)
    await write(req, res, body, async (session) => {
      const row = { _id: newId(), ...(await parentFilter(req, session)), ...body, ...stamp() }
      if (activity) {
        row.guestVisible ??= false
        await validateAssignments(req, name, row, session)
      } else row.authorId = req.organizer._id
      await req.tenant.collection(name).insertOne(row, { session })
      return { data: view(row), location: location(req, row._id) }
    })
  })
  router.patch(item, level('edit'), async (req, res) => {
    const patch = schema.partial().parse(req.body)
    if (!Object.keys(patch).length) fail(422, 'EMPTY_UPDATE', 'No changes provided.')
    await write(req, res, patch, async (session) => {
      const row = await child(req, session)
      if (!activity && !row.authorId.equals(req.organizer._id)) denied()
      check(req, row)
      if (activity) await validateAssignments(req, name, { ...row, ...patch }, session)
      return { data: view(await update(req, name, row, patch, session)) }
    })
  })
  router.delete(item, level(activity ? 'manage' : 'edit'), async (req, res) => {
    await write(req, res, null, async (session) => {
      const row = await child(req, session)
      if (!activity && !row.authorId.equals(req.organizer._id) && !allowed(req, parent, 'manage'))
        denied()
      check(req, row)
      await update(req, name, row, { deletedAt: new Date() }, session)
    })
  })
}

export function planningRoutes(router, path) {
  router.use(path + '/venues', requireLevel('events', 'view'), venueScope)
  crud(router, path, 'venues', venues)
  crud(router, path, 'events', events)
  crud(router, path, 'tasks', tasks)
  eventActions(router, path)
  children(router, path, 'events', 'timeline', timeline)
  children(router, path, 'tasks', 'taskComments', comment)
  router.get(path + '/calendar', requireLevel('calendar', 'view'), calendar)
  scheduleRoutes(router, path, write)
}

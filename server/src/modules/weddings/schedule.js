import { DateTime, IANAZone } from 'luxon'
import { z } from 'zod'
import { allowed, canRead, requireLevel } from '../../policies/access.js'
import {
  change,
  denied,
  fail,
  hash,
  idString,
  match,
  membershipFilter,
  oid,
  owner,
  reply,
  stale,
} from './common.js'

export const zone = z
  .string()
  .max(100)
  .refine((v) => !/^[+-]/.test(v) && IANAZone.isValidZone(v))
export const instant = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .pipe(z.date())
const ids = z
  .array(idString)
  .max(30)
  .refine((a) => new Set(a).size === a.length)
const proposal = z.strictObject({ date: z.iso.date(), eventIds: ids })
const approval = z.strictObject({
  previewId: z.string().max(4096),
  eventIds: ids.optional(),
  taskIds: z.array(idString).optional(),
})
const outdated = () => fail(409, 'PREVIEW_STALE', 'The schedule changed. Preview it again.')
const intersects = (a, b) => a?.some((x) => b?.some((y) => String(x) === String(y)))
const active = (e) => e.startAt && !['completed', 'cancelled'].includes(e.status)
export function validTimes(event) {
  if (event.endAt && (!event.startAt || event.endAt <= event.startAt))
    fail(422, 'INVALID_INTERVAL', 'End time must follow the start time.')
}

// Only return warning categories. Never disclose another family's guest or vendor details.
export async function warnings(req, events, session) {
  const db = req.tenant
  const photographers = await req.master
    .collection('memberships')
    .find(
      {
        weddingId: req.wedding._id,
        role: 'photographer',
        ...membershipFilter(req.accessTime),
      },
      { session },
    )
    .toArray()
  const photographersById = new Set(photographers.map((m) => String(m.userId)))
  const rows = (name) =>
    db.collection(name).find({ deletedAt: null, revokedAt: null }, { session }).toArray()
  const invitations = await rows('invitations')
  const vendors = await rows('vendors')
  const photoVendors = vendors.filter((v) => /photograph/i.test(v.category || ''))
  const assignments = new Map(
    invitations.map((i) => [String(i._id), new Set(i.eventIds.map(String))]),
  )
  const replies = (await rows('rsvps')).filter((r) =>
    assignments.get(String(r.invitationId))?.has(String(r.eventId)),
  )
  const venues = await rows('venues')
  const result = []
  for (const [i, a] of events.entries()) {
    if (a.status === 'cancelled') continue
    const venue = venues.find((v) => v._id.equals(a.venueId))
    const capacity = Math.min(a.capacity ?? Infinity, venue?.capacity ?? Infinity)
    const count = replies
      .filter((r) => a._id.equals(r.eventId) && r.response === 'attending')
      .reduce((sum, r) => sum + r.attendees, 0)
    if (count > capacity) result.push({ code: 'CAPACITY', eventIds: [String(a._id)] })
    if (!active(a)) continue
    const assigned = a.organizerIds?.filter((id) => photographersById.has(String(id)))
    for (const b of events.slice(i + 1)) {
      if (
        !active(b) ||
        (+a.startAt !== +b.startAt &&
          (a.startAt >= (b.endAt || b.startAt) || b.startAt >= (a.endAt || a.startAt)))
      )
        continue
      const shared = (rows) =>
        rows.some(
          (r) =>
            r.eventIds?.some((id) => a._id.equals(id)) && r.eventIds.some((id) => b._id.equals(id)),
        )
      const codes = []
      if (a.venueId?.equals(b.venueId)) codes.push('VENUE')
      if (intersects(a.organizerIds, b.organizerIds)) codes.push('ORGANIZER')
      if (shared(invitations)) codes.push('GUEST')
      if (shared(vendors)) codes.push('VENDOR')
      if (intersects(assigned, b.organizerIds) || shared(photoVendors)) codes.push('PHOTOGRAPHER')
      for (const code of codes) result.push({ code, eventIds: [String(a._id), String(b._id)] })
    }
  }
  return result
}

function shift(value, days, zone) {
  if (!value) return value
  const shifted = DateTime.fromJSDate(value, { zone }).plus({ days })
  if (!shifted.isValid) fail(422, 'INVALID_ZONE', 'Choose a valid IANA time zone.')
  return shifted.toJSDate()
}
function delta(row, fields, days, zone) {
  const before = {},
    after = {}
  for (const field of fields)
    if (row[field]) {
      before[field] = row[field]
      after[field] = shift(row[field], days, zone)
    }
  return { id: String(row._id), revision: row.revision, before, after }
}
async function preview(req, input, session, applying = false) {
  const db = req.tenant
  const settings = await db.collection('settings').findOne({ _id: req.wedding._id }, { session })
  const oldDate = settings.date ?? null
  const days = oldDate
    ? DateTime.fromISO(input.date, { zone: 'utc' }).diff(
        DateTime.fromISO(oldDate, { zone: 'utc' }),
        'days',
      ).days
    : 0
  const read = (name, query = {}) =>
    db
      .collection(name)
      .find({ ...query, deletedAt: null }, { session })
      .sort({ _id: 1 })
      .toArray()
  const all = (await read('events')).filter((e) => canRead(req, 'events', e))
  const selected = all.filter((e) => input.eventIds.includes(String(e._id)))
  if (selected.length !== input.eventIds.length) {
    if (applying) outdated()
    fail()
  }
  const events = [],
    tasks = [],
    reminders = []
  const eventZones = new Map()
  for (const event of selected) {
    if (['cancelled', 'completed'].includes(event.status)) {
      if (applying) outdated()
      fail(409, 'INVALID_STATE', 'Only open ceremonies can move.')
    }
    const tz = event.zone || settings.zone
    eventZones.set(String(event._id), tz)
    const item = delta(event, ['startAt', 'endAt'], days, tz)
    validTimes(item.after)
    events.push(item)
  }
  const related = await read('tasks', {
    eventId: { $in: selected.map((e) => e._id) },

    status: { $nin: ['completed', 'done', 'cancelled'] },
  })
  const targets = new Map(),
    attached = new Map()
  for (const expense of await read('expenses', { eventId: { $in: selected.map((e) => e._id) } })) {
    if (!canRead(req, 'expenses', expense)) continue
    const key = 'expense:' + expense._id
    attached.set(key, String(expense.eventId))
    targets.set(key, eventZones.get(String(expense.eventId)))
  }
  for (const e of selected) targets.set('event:' + e._id, eventZones.get(String(e._id)))
  const timeline = []
  for (const row of await read('timeline', {
    eventId: { $in: selected.map((e) => e._id) },
  })) {
    const tz = eventZones.get(String(row.eventId))
    if (!row.startAt) attached.set('timeline:' + row._id, String(row.eventId))
    else timeline.push({ ...delta(row, ['startAt'], days, tz), eventId: String(row.eventId) })
    targets.set('timeline:' + row._id, tz)
  }
  for (const t of related) {
    if (!canRead(req, 'tasks', t)) continue
    const tz = t.zone || eventZones.get(String(t.eventId))
    if (!t.dueAt) attached.set('task:' + t._id, String(t.eventId))
    else tasks.push({ ...delta(t, ['dueAt'], days, tz), eventId: String(t.eventId) })
    targets.set('task:' + t._id, tz)
  }
  for (const r of await read('reminders', { status: 'pending' })) {
    const tz = targets.get(r.targetType + ':' + r.targetId)
    if (tz)
      reminders.push({
        ...delta(r, ['dueAt'], days, tz),
        eventId: attached.get(r.targetType + ':' + r.targetId) ?? null,
        targetType: r.targetType,
        targetId: String(r.targetId),
      })
  }
  const plan = {
    oldDate,
    newDate: input.date,
    timeline,
    date: input.date,
    zone: settings.zone,
    revision: settings.revision,
    events,
    tasks,
    reminders,
  }
  // Recompute the complete snapshot on approval. The token carries no trusted updates.
  const digest = hash(JSON.stringify([req.wedding._id, req.organizer._id, plan]))
  const previewId = Buffer.from(JSON.stringify([input, digest])).toString('base64url')
  return { plan: { ...plan, previewId }, all }
}
function decode(value) {
  try {
    const [input] = JSON.parse(Buffer.from(value, 'base64url').toString())
    return proposal.parse(input)
  } catch {
    fail(422, 'INVALID_PREVIEW', 'Invalid preview ID.')
  }
}
async function conflicts(req, all, events, session) {
  const simulated = all.map((e) => ({ ...e, ...events.find((c) => c.id === String(e._id))?.after }))
  return (await warnings(req, simulated, session)).filter((w) =>
    w.eventIds.some((id) => events.some((e) => e.id === id)),
  )
}
export function scheduleRoutes(router, path, write) {
  router.post(path + '/reschedule-preview', requireLevel('events', 'manage'), async (req, res) => {
    owner(req)
    const input = proposal.parse(req.body)
    const result = await req.master.transaction(async (session) => {
      const { plan, all } = await preview(req, input, session)
      return { ...plan, conflicts: await conflicts(req, all, plan.events, session) }
    })
    reply(res, result)
  })
  router.post(path + '/reschedule', requireLevel('events', 'manage'), async (req, res) => {
    owner(req)
    const body = approval.parse(req.body)
    const rev = match(req)
    await write(req, res, body, async (session) => {
      const { plan, all } = await preview(req, decode(body.previewId), session, true)
      if (plan.previewId !== body.previewId) outdated()
      if (plan.revision !== rev) stale()
      const events = plan.events.filter((e) => !body.eventIds || body.eventIds.includes(e.id))
      const tasks = plan.tasks.filter(
        (t) =>
          events.some((e) => e.id === t.eventId) && (!body.taskIds || body.taskIds.includes(t.id)),
      )
      if (
        body.eventIds?.some((id) => !events.some((e) => e.id === id)) ||
        body.taskIds?.some((id) => !tasks.some((t) => t.id === id))
      )
        fail(422, 'INVALID_SELECTION', 'Select only previewed changes.')
      if (tasks.length && !allowed(req, 'tasks', 'edit')) denied()
      const timeline = plan.timeline.filter((row) => events.some((e) => e.id === row.eventId))
      const targets = { event: events, task: tasks, timeline }
      const reminders = plan.reminders.filter((r) =>
        r.eventId
          ? events.some((e) => e.id === r.eventId)
          : targets[r.targetType]?.some((t) => t.id === r.targetId),
      )
      const apply = async (name, id, revision, fields) => {
        const result = await req.tenant
          .collection(name)
          .updateOne({ _id: oid(id), revision, deletedAt: null }, change(fields), { session })
        if (!result.matchedCount) outdated()
      }
      await apply('settings', String(req.wedding._id), rev, { date: plan.date })
      // GET /weddings/:id includes the date and uses the directory revision as its ETag.
      const wedding = await req.master
        .collection('weddings')
        .updateOne(
          { _id: req.wedding._id, ownerId: req.organizer._id, active: true, deletedAt: null },
          change({}),
          { session },
        )
      if (!wedding.matchedCount) outdated()
      for (const [name, items] of Object.entries({ events, tasks, timeline, reminders }))
        for (const item of items) {
          const changed = Object.keys(item.after).some((k) => +item.before[k] !== +item.after[k])
          if (changed) await apply(name, item.id, item.revision, item.after)
        }
      return {
        data: {
          date: plan.date,
          revision: rev + 1,
          events,
          tasks,
          reminders,
          timeline,
          conflicts: await conflicts(req, all, events, session),
        },
      }
    })
  })
}

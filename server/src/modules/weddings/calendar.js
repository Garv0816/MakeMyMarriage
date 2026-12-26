import { DateTime } from 'luxon'
import { z } from 'zod'
import { allowed, canRead } from '../../policies/access.js'
import { fail, list } from './common.js'
import { instant } from './schedule.js'

const boundary = z.union([z.iso.date(), instant])
const range = z.object({ from: boundary, to: boundary })

// Date-only bounds include the whole local day, including short and long DST days.
function bound(value, zone, end) {
  if (value instanceof Date) return value
  const local = DateTime.fromISO(value, { zone })
  if (!local.isValid) fail(422, 'INVALID_RANGE', 'Invalid calendar date.')
  return (end ? local.endOf('day') : local).toJSDate()
}
export async function calendar(req, res) {
  const query = range.parse(req.query)
  const zone = req.settings.zone || 'Asia/Kolkata'
  const from = bound(query.from, zone, false)
  const to = bound(query.to, zone, true)
  if (to < from) fail(422, 'INVALID_RANGE', 'Calendar end must follow the start.')
  const read = (name, filter) =>
    req.tenant
      .collection(name)
      .find({ deletedAt: null, ...filter })
      .toArray()
  const events = allowed(req, 'events')
    ? (await read('events', {})).filter((e) => canRead(req, 'events', e))
    : []
  const parents = new Map(events.map((e) => [String(e._id), e]))
  const entries = []
  for (const event of events) {
    if (!event.startAt || event.startAt > to || (event.endAt || event.startAt) < from) continue
    entries.push({
      id: String(event._id),
      type: 'event',
      title: event.name,
      startAt: event.startAt,
      endAt: event.endAt,
      status: event.status,
      published: event.published,
      zone: event.zone || zone,
      revision: event.revision,
    })
  }
  const window = { $gte: from, $lte: to }
  if (events.length) {
    const timeline = await read('timeline', {
      eventId: { $in: events.map((e) => e._id) },
      startAt: window,
    })
    for (const row of timeline) {
      const event = parents.get(String(row.eventId))
      if (!event || event.status === 'cancelled') continue
      entries.push({
        id: String(row._id),
        eventId: String(row.eventId),
        type: 'timeline',
        title: row.title,
        startAt: row.startAt,
        zone: event.zone || zone,
        revision: row.revision,
      })
    }
  }
  for (const [name, module, type] of [
    ['tasks', 'tasks', 'task'],
    ['expenses', 'finance', 'deadline'],
  ]) {
    if (!allowed(req, module)) continue
    for (const row of await read(name, { dueAt: window })) {
      const event = parents.get(String(row.eventId))
      if ((row.eventId && !event) || !canRead(req, name, row)) continue
      entries.push({
        id: String(row._id),
        eventId: row.eventId,
        type,
        title: row.title || row.label,
        dueAt: row.dueAt,
        status: row.status,
        zone: row.zone || event?.zone || zone,
        revision: row.revision,
      })
    }
  }
  entries.sort(
    (a, b) => (a.startAt || a.dueAt) - (b.startAt || b.dueAt) || a.id.localeCompare(b.id),
  )
  list(req, res, entries)
}

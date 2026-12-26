import { z } from 'zod'
import { requireLevel } from '../../policies/access.js'
import { fail, newId, oid, reply, stale, stamp } from '../weddings/common.js'
import { active, check, mutate, patch, readable } from './common.js'
import { directory } from './parties.js'

const meal = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/)
  .refine((k) => !Object.hasOwn(Object.prototype, k))
export const response = z.strictObject({
  response: z.enum(['attending', 'maybe', 'declined']),
  attendees: z.int().min(0).max(1000),
  meals: z.record(meal, z.int().min(0).max(1000)).default({}),
})
const fields = (row) => ({
  id: String(row._id),
  eventId: row.eventId,
  response: row.response,
  attendees: row.attendees,
  meals: row.meals ?? {},
  revision: row.revision,
})
export async function saveReply(req, body, event, invite, party, session) {
  if (!invite.eventIds.some((id) => id.equals(event._id)) || !event.published || event.deletedAt)
    fail()
  if (event.status !== 'planned' || (invite.deadline && invite.deadline <= new Date()))
    fail(409, 'RSVP_CLOSED', 'This ceremony is not accepting replies.')
  if (
    (body.response === 'declined') !== (body.attendees === 0) ||
    body.attendees > party.size + (invite.extraLimit ?? 0)
  )
    fail(422, 'INVALID_ATTENDANCE', 'Check the party allowance.')
  if (Object.values(body.meals).reduce((sum, n) => sum + n, 0) > body.attendees)
    fail(422, 'INVALID_MEALS', 'Meal counts exceed attendance.')
  const filter = { eventId: event._id, invitationId: invite._id }
  const replies = req.tenant.collection('rsvps')
  const previous = await replies.findOne(filter, { session })
  const source = req.organizer ? 'organizer' : 'guest'
  const actorId = req.organizer?._id ?? invite._id
  const values = { ...body, source, actorId }
  let row
  if (previous) {
    if (req.get('If-None-Match') === '*') stale()
    check(req, previous)
    row = await patch(req, 'rsvps', previous, values, session)
  } else {
    if (req.get('If-Match')) stale()
    if (!req.get('If-None-Match')) fail(428, 'REVISION_REQUIRED', 'Provide If-None-Match: *.')
    if (req.get('If-None-Match') !== '*') stale()
    row = { _id: newId(), ...filter, ...values, ...stamp() }
    await replies.insertOne(row, { session })
  }
  await req.tenant.collection('activityLogs').insertOne(
    {
      action: 'rsvp',
      targetType: 'rsvps',
      targetId: row._id,
      actorId,
      source,
      revision: row.revision,
      createdAt: new Date(),
    },
    { session },
  )
  const venue =
    event.venueId &&
    (await req.tenant
      .collection('venues')
      .findOne({ _id: event.venueId, deletedAt: null }, { session }))
  const capacity = Math.min(event.capacity ?? Infinity, venue?.capacity ?? Infinity)
  const conflicts = []
  if (Number.isFinite(capacity)) {
    const invited = await req.tenant
      .collection('invitations')
      .distinct('_id', { ...active, eventIds: event._id }, { session })
    const confirmed = await replies
      .find(
        { eventId: event._id, invitationId: { $in: invited }, response: 'attending' },
        { session },
      )
      .toArray()
    if (confirmed.reduce((n, r) => n + r.attendees, 0) > capacity)
      conflicts.push({ code: 'CAPACITY', eventIds: [String(event._id)] })
  }
  return {
    data: { ...fields(row), conflicts },
    location: previous ? undefined : req.originalUrl.split('?')[0],
  }
}

export function organizerRsvps(router, path) {
  router.put(
    path + '/invitations/:id/rsvps/:eventId',
    requireLevel('guests', 'edit'),
    async (req, res) => {
      const body = response.parse(req.body)
      const result = await mutate(req, body, async (session) => {
        const event = await readable(req, 'events', oid(req.params.eventId), session)
        const invite = await req.tenant
          .collection('invitations')
          .findOne({ ...active, _id: oid(req.params.id), eventIds: event._id }, { session })
        if (!invite) fail()
        const party = await readable(req, 'guestParties', invite.partyId, session)
        return saveReply(req, body, event, invite, party, session)
      })
      reply(res, result.data, result.location)
    },
  )
  router.get(path + '/events/:id/rsvps', requireLevel('guests', 'view'), async (req, res) => {
    const event = await readable(req, 'events', oid(req.params.id))
    const parties = new Map((await directory(req)).map((p) => [String(p._id), p]))
    const invites = await req.tenant
      .collection('invitations')
      .find({ ...active, eventIds: event._id })
      .toArray()
    const answers = await req.tenant.collection('rsvps').find({ eventId: event._id }).toArray()
    const replies = new Map(answers.map((r) => [String(r.invitationId), r]))
    const counts = { confirmed: 0, tentative: 0, declined: 0, pending: 0 },
      meals = {},
      rows = []
    for (const invite of invites) {
      const party = parties.get(String(invite.partyId))
      if (!party) continue
      const answer = replies.get(String(invite._id))
      if (!answer) counts.pending += party.size
      else if (answer.response === 'declined') counts.declined += party.size
      else if (answer.response === 'maybe') counts.tentative += answer.attendees
      else if (answer.response === 'attending') {
        counts.confirmed += answer.attendees
        for (const [key, n] of Object.entries(answer.meals ?? {}))
          meals[key] = (meals[key] ?? 0) + n
      }
      rows.push({
        partyId: party._id,
        displayName: party.displayName,
        dietaryNotes: party.dietaryNotes || 'unknown',
        invitationId: invite._id,
        ...(answer
          ? { ...fields(answer), source: answer.source, actorId: answer.actorId }
          : { response: 'pending' }),
      })
    }
    reply(res, { counts, meals, rows })
  })
}

import { z } from 'zod'
import { requireLevel, canRead } from '../../policies/access.js'
import { fail, hash, list, newId, oid, reply, stamp } from '../weddings/common.js'
import { instant } from '../weddings/schedule.js'
import {
  active,
  check,
  ids,
  invitation,
  mutate,
  patch,
  pathFor,
  protect,
  readable,
  ref,
  removeInvitation,
  revoke,
  secret,
  validateEvents,
} from './common.js'
import { directory } from './parties.js'

const options = z.strictObject({
  eventIds: ids(30),
  extraLimit: z.int().min(0).max(500).optional(),
  template: z.string().trim().min(1).max(80),
  coverKey: z.string().trim().min(1).max(250).nullable().optional(),
  pin: z
    .string()
    .regex(/^\d{4,12}$/)
    .nullable()
    .optional(),
  deadline: instant.nullable().optional(),
  uploadsEnabled: z.boolean().optional(),
})
const create = options.extend({ partyId: ref })
function view(row) {
  const { _id, partyId, eventIds, extraLimit, template, coverKey, deadline, revision } = row
  return {
    id: String(_id),
    partyId,
    eventIds,
    extraLimit,
    template,
    coverKey,
    deadline,
    revision,
    hasPin: Boolean(row.pinHash),
    uploadsEnabled: row.uploadsEnabled !== false,
  }
}
async function issue(req, row, session) {
  const token = secret()
  await req.master.collection('guestRoutes').insertOne(
    {
      tokenDigest: hash(token),
      weddingId: req.wedding._id,
      invitationId: row._id,
    },
    { session },
  )
  return { ...view(row), link: req.app.locals.clientOrigin + '/guest#' + token }
}
async function values(body) {
  const { pin, ...fields } = body
  if (pin !== undefined) fields.pinHash = pin ? await protect(pin) : null
  return fields
}
export function invitations(router, path) {
  const url = path + '/invitations'
  const level = (l) => requireLevel('invitations', l)
  router.get(url, level('view'), async (req, res) => {
    const parties = await directory(req)
    const events = await req.tenant.collection('events').find({ deletedAt: null }).toArray()
    const visible = new Set(
      events.filter((e) => canRead(req, 'events', e)).map((e) => String(e._id)),
    )
    const items = await req.tenant
      .collection('invitations')
      .find({ ...active, partyId: { $in: parties.map((p) => p._id) } })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    list(req, res, items.filter((i) => i.eventIds.every((id) => visible.has(String(id)))).map(view))
  })
  router.get(url + '/:id', level('view'), async (req, res) =>
    reply(res, view((await invitation(req, oid(req.params.id))).row)),
  )
  router.post(url, level('edit'), async (req, res) => {
    const body = create.parse(req.body)
    const fields = await values(body)
    const result = await mutate(req, body, async (session) => {
      await readable(req, 'guestParties', body.partyId, session)
      await validateEvents(req, body.eventIds, session)
      const invites = req.tenant.collection('invitations')
      if (await invites.findOne({ partyId: body.partyId }, { session }))
        fail(409, 'ALREADY_INVITED', 'This party already has an invitation.')
      const row = { _id: newId(), extraLimit: 0, ...fields, ...stamp() }
      await invites.insertOne(row, { session })
      return issue(req, row, session)
    })
    reply(res, result, pathFor(req, 'invitations/' + result.id))
  })
  router.patch(url + '/:id', level('edit'), async (req, res) => {
    const body = options.partial().parse(req.body)
    if (!Object.keys(body).length) fail(422, 'EMPTY_UPDATE', 'No changes supplied.')
    const fields = await values(body)
    reply(
      res,
      await mutate(req, body, async (session) => {
        const { row } = await invitation(req, oid(req.params.id), session)
        check(req, row)
        if (fields.eventIds) await validateEvents(req, fields.eventIds, session)
        if (body.pin !== undefined)
          await req.master
            .collection('guestSessions')
            .deleteMany({ weddingId: req.wedding._id, invitationId: row._id }, { session })
        return view(await patch(req, 'invitations', row, fields, session))
      }),
    )
  })
  router.delete(url + '/:id', level('manage'), async (req, res) => {
    await mutate(req, null, async (session) => {
      const { row } = await invitation(req, oid(req.params.id), session)
      check(req, row)
      await removeInvitation(req, row, session)
    })
    res.status(204).end()
  })
  router.post(url + '/:id/rotate', level('edit'), async (req, res) => {
    const body = z.strictObject({}).parse(req.body ?? {})
    reply(
      res,
      await mutate(req, body, async (session) => {
        const { row } = await invitation(req, oid(req.params.id), session)
        check(req, row)
        await revoke(req, row, session)
        const updated = await patch(req, 'invitations', row, { rotatedAt: new Date() }, session)
        return issue(req, updated, session)
      }),
    )
  })
  router.get(url + '/:id/preview', level('view'), async (req, res) => {
    const { row, party } = await invitation(req, oid(req.params.id))
    reply(res, await recipient(req, row, party))
  })
  router.post(path + '/assignments', level('edit'), async (req, res) => {
    const body = z
      .strictObject({ action: z.enum(['add', 'remove']), partyIds: ids(500), eventIds: ids(30) })
      .parse(req.body)
    if (!body.partyIds.length || !body.eventIds.length)
      fail(422, 'EMPTY_SELECTION', 'Select parties and events.')
    reply(
      res,
      await mutate(req, body, async (session) => {
        await validateEvents(req, body.eventIds, session)
        const invites = await req.tenant
          .collection('invitations')
          .find({ ...active, partyId: { $in: body.partyIds } }, { session })
          .toArray()
        if (invites.length !== body.partyIds.length) fail()
        let changed = 0,
          assignmentsChanged = 0
        for (const row of invites) {
          await invitation(req, row._id, session)
          const set = new Set(row.eventIds.map(String))
          for (const id of body.eventIds)
            body.action === 'add' ? set.add(String(id)) : set.delete(String(id))
          if (set.size > 30)
            fail(409, 'EVENT_LIMIT', 'An invitation can include at most 30 events.')
          if (set.size === row.eventIds.length) continue
          await patch(req, 'invitations', row, { eventIds: Array.from(set, oid) }, session)
          changed++
          assignmentsChanged += Math.abs(set.size - row.eventIds.length)
        }
        return { changed, assignmentsChanged }
      }),
    )
  })
  router.post(path + '/announcements/preview', level('edit'), async (req, res) => {
    const { eventId, message } = z
      .strictObject({ eventId: ref, message: z.string().trim().min(1).max(2000) })
      .parse(req.body)
    const event = await readable(req, 'events', eventId)
    const parties = await directory(req)
    const eligibleCount = event.published
      ? await req.tenant.collection('invitations').countDocuments({
          ...active,
          eventIds: eventId,
          partyId: { $in: parties.filter((p) => p.phone).map((p) => p._id) },
        })
      : 0
    reply(res, { eligibleCount, draft: message })
  })
}

// Explicit recipient projection, shared by the guest page and the organizer preview.
export async function recipient(req, row, party, session) {
  const read = (name, filter, projection) =>
    req.tenant
      .collection(name)
      .find({ ...filter, deletedAt: null }, { session, projection })
      .toArray()
  const ceremonies = await read(
    'events',
    {
      _id: { $in: req.settings.enabledModules.includes('events') ? row.eventIds : [] },
      published: true,
    },
    {
      name: 1,
      type: 1,
      side: 1,
      startAt: 1,
      endAt: 1,
      zone: 1,
      status: 1,
      dress: 1,
      coverKey: 1,
      color: 1,
      streamUrl: 1,
      venueId: 1,
    },
  )
  const eventIds = ceremonies.map((e) => e._id)
  const venues = await read(
    'venues',
    { _id: { $in: ceremonies.map((e) => e.venueId).filter(Boolean) } },
    { _id: 1, name: 1, address: 1, mapsUrl: 1, hall: 1, directions: 1, parking: 1 },
  )
  const items = await read(
    'timeline',
    { eventId: { $in: eventIds }, guestVisible: true },
    { eventId: 1, title: 1, startAt: 1, order: 1 },
  )
  const replies = await read(
    'rsvps',
    { invitationId: row._id, eventId: { $in: eventIds } },
    { eventId: 1, response: 1, attendees: 1, meals: 1, revision: 1 },
  )
  return {
    weddingId: String(req.wedding._id),
    greeting: party.displayName,
    uploadsEnabled: row.uploadsEnabled !== false,
    size: party.size,
    extraLimit: row.extraLimit ?? 0,
    template: row.template,
    coverKey: row.coverKey,
    deadline: row.deadline,
    events: ceremonies.map(({ _id, venueId, ...event }) => ({
      id: String(_id),
      ...event,
      zone: event.zone ?? req.settings.zone,
      venue: venues.find((v) => v._id.equals(venueId)),
      timeline: items
        .filter((i) => i.eventId.equals(_id))
        .sort((a, b) => a.order - b.order)
        .map((i) => ({ id: String(i._id), title: i.title, startAt: i.startAt, order: i.order })),
      rsvp: replies.find((r) => r.eventId.equals(_id)) ?? null,
    })),
  }
}

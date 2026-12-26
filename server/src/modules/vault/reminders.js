import { z } from 'zod'
import { allowed, resources } from '../../policies/access.js'
import {
  change,
  denied,
  fail,
  list,
  membershipFilter,
  newId,
  oid,
  reply,
  stamp,
} from '../weddings/common.js'
import { instant } from '../weddings/schedule.js'
import { check, ids, location, once, ref, target, write } from '../media/access.js'

const types = {
  event: 'events',
  task: 'tasks',
  expense: 'expenses',
  vendor: 'vendors',
  timeline: 'events',
}
const schema = z.strictObject({
  targetType: z.enum(Object.keys(types)),
  targetId: ref,
  dueAt: instant,
  recipientIds: ids,
})
const view = (row) => ({
  id: String(row._id),
  targetType: row.targetType,
  targetId: row.targetId,
  dueAt: row.dueAt,
  recipientIds: row.recipientIds,
  status: row.status,
  revision: row.revision,
})
export async function reminderTarget(req, row, session) {
  const type = types[row.targetType]
  if (!type) return null
  let id = row.targetId
  if (row.targetType === 'timeline') {
    const item = await req.tenant
      .collection('timeline')
      .findOne({ _id: id, deletedAt: null }, { session })
    if (!item) return null
    id = item.eventId
  }
  const parent = await target(req, type, id, session)
  if (!parent) return null
  return { type, parent }
}
async function validate(req, row, session) {
  const result = await reminderTarget(req, row, session)
  if (!result) fail()
  const { type, parent } = result
  if (!allowed(req, resources[type], 'edit')) denied()
  if (parent.status === 'cancelled') fail(409, 'CANCELLED', 'Target is cancelled.')
  if (
    parent.eventId &&
    (await req.tenant
      .collection('events')
      .findOne({ _id: parent.eventId, status: 'cancelled' }, { session }))
  )
    fail(409, 'CANCELLED', 'Ceremony is cancelled.')
  const n = await req.master.collection('memberships').countDocuments(
    {
      weddingId: req.wedding._id,
      userId: { $in: row.recipientIds },
      ...membershipFilter(req.accessTime),
    },
    { session },
  )
  if (n !== row.recipientIds.length) fail(422, 'INVALID_RECIPIENT', 'Choose active team members.')
}
export function reminderRoutes(router, path) {
  const base = path + '/reminders'
  const owned = (req) => ({ createdById: req.organizer._id, deletedAt: null })
  async function get(req, id, session) {
    const row = await req.tenant
      .collection('reminders')
      .findOne({ ...owned(req), _id: id }, { session })
    if (!row || !(await reminderTarget(req, row, session))) fail()
    return row
  }
  router.get(base, async (req, res) => {
    const rows = await req.tenant
      .collection('reminders')
      .find(owned(req))
      .sort({ dueAt: 1, _id: 1 })
      .toArray()
    const items = []
    for (const row of rows) if (await reminderTarget(req, row)) items.push(view(row))
    list(req, res, items)
  })
  router.get(base + '/:id', async (req, res) =>
    reply(res, view(await get(req, oid(req.params.id)))),
  )
  router.post(base, async (req, res) => {
    const body = schema.parse(req.body)
    const result = await write(req, async (session) => {
      await validate(req, body, session)
      const id = await once(req, session, body, async () => {
        const row = {
          ...body,
          _id: newId(),
          createdById: req.organizer._id,
          status: 'pending',
          ...stamp(),
        }
        await req.tenant.collection('reminders').insertOne(row, { session })
        return row._id
      })
      return view(await get(req, id, session))
    })
    reply(res, result, location(req, result.id))
  })
  router.patch(base + '/:id', async (req, res) => {
    const body = schema.partial().parse(req.body)
    if (!Object.keys(body).length) fail(422, 'EMPTY_UPDATE', 'No changes provided.')
    reply(
      res,
      await write(req, async (session) => {
        const row = await get(req, oid(req.params.id), session)
        check(req, row)
        if (row.status !== 'pending') fail(409, 'NOT_PENDING', 'Only pending reminders can change.')
        await validate(req, { ...row, ...body }, session)
        return view(
          await req.tenant
            .collection('reminders')
            .findOneAndUpdate({ _id: row._id }, change(body), { session, returnDocument: 'after' }),
        )
      }),
    )
  })
  router.delete(base + '/:id', async (req, res) => {
    await write(req, async (session) => {
      const row = await get(req, oid(req.params.id), session)
      check(req, row)
      await req.tenant
        .collection('reminders')
        .updateOne({ _id: row._id }, change({ deletedAt: new Date(), status: 'cancelled' }), {
          session,
        })
    })
    res.status(204).end()
  })
}

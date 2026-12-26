import { z } from 'zod'
import { removeBatch } from '../vault/trash.js'
import { canRead, privateSide, requireLevel, resources, showBudget } from '../../policies/access.js'
import {
  denied,
  fail,
  idString,
  isOwner,
  list,
  match,
  membershipFilter,
  newId,
  oid,
  reply,
  side,
  stale,
  stamp,
} from '../weddings/common.js'
import { instant } from '../weddings/schedule.js'
import {
  find,
  mutate,
  paise,
  ref,
  safe,
  stored,
  sum,
  title,
  update,
  url,
  view,
  visible,
} from './common.js'
import { paymentRoutes, posted } from './payments.js'
import { summaryRoute } from './summary.js'

const category = title
const eventIds = z
  .array(idString)
  .max(30)
  .refine((ids) => new Set(ids).size === ids.length)
  .transform((ids) => ids.map(oid))
const schemas = {
  vendors: z.strictObject({
    name: title,
    category,
    contact: z.string().trim().max(300).optional(),
    eventIds: eventIds.optional(),
    status: title.optional(),
    agreedPaise: paise.optional(),
    notes: z.string().max(4000).optional(),
  }),
  budgets: z.strictObject({
    scope: z.enum(['wedding', 'category', 'event']),
    scopeKey: title,
    limitPaise: paise,
  }),
  expenses: z.strictObject({
    category,
    label: title,
    amountPaise: paise,
    vendorId: ref.nullable().optional(),
    eventId: ref.nullable().optional(),
    dueAt: instant.nullable().optional(),
    side: side.optional(),
    visibility: z.enum(['shared', 'joint', 'bride', 'groom', 'private', 'owner']).optional(),
    shares: z
      .array(z.strictObject({ payerKey: title, amountPaise: paise }))
      .max(100)
      .optional(),
  }),
  gifts: z.strictObject({
    partyId: ref.nullable().optional(),
    recipientId: ref,
    side: z.enum(['bride', 'groom']),
    thanked: z.boolean().optional(),
    item: title.nullable().optional(),
    amountPaise: paise.positive().nullable().optional(),
  }),
}
const defaults = {
  vendors: { eventIds: [], status: 'enquiry', visibility: 'shared' },
  budgets: { visibility: 'shared' },
  expenses: { visibility: 'shared', shares: [] },
  gifts: { thanked: false },
}

function ownSide(req, row) {
  const family = privateSide(row)
  if (['bride', 'groom'].includes(family) && req.member.side !== family) denied()
}
async function validate(req, name, row, session, previous) {
  const db = req.tenant
  if (name === 'budgets') {
    if (row.scope === 'wedding' && row.scopeKey !== 'wedding')
      fail(422, 'INVALID_SCOPE', 'Use wedding as the wedding budget key.')
    row.eventId = row.scope === 'event' ? oid(row.scopeKey) : null
    const duplicate = await db
      .collection('budgets')
      .findOne({ _id: { $ne: row._id }, scope: row.scope, scopeKey: row.scopeKey }, { session })
    if (duplicate) fail(409, 'BUDGET_EXISTS', 'A budget already exists for this scope.')
  }
  if (name === 'expenses') {
    if (row.visibility === 'private' && !['bride', 'groom'].includes(row.side))
      fail(422, 'SIDE_REQUIRED', 'Select a family for private spending.')
    if (['bride', 'groom'].includes(row.visibility) && row.side && row.side !== row.visibility)
      fail(422, 'INVALID_SIDE', 'Visibility and family side must agree.')
    if (sum(row.shares ?? [], 'amountPaise') > safe(row.amountPaise))
      fail(422, 'EXCESS_ALLOCATION', 'Planned shares exceed the bill.')
    if (previous && safe(row.amountPaise) < (await posted(db, row._id, session)))
      fail(409, 'BELOW_PAID', 'The bill cannot be reduced below posted payments.')
    if (row.vendorId && !row.vendorId.equals(previous?.vendorId))
      await find(req, 'vendors', row.vendorId, session)
  }
  if (name === 'gifts') {
    if (!row.item && !row.amountPaise)
      fail(422, 'GIFT_REQUIRED', 'Supply an item or a positive amount.')
    if (row.partyId && !row.partyId.equals(previous?.partyId))
      await find(req, 'guestParties', row.partyId, session)
    if (
      !row.recipientId.equals(previous?.recipientId) &&
      !(await req.master.collection('memberships').findOne(
        {
          weddingId: req.wedding._id,
          userId: row.recipientId,
          ...membershipFilter(req.accessTime),
        },
        { session },
      ))
    )
      fail(422, 'INVALID_RECIPIENT', 'Select a recipient in this wedding.')
  }
  if (row.eventId) await find(req, 'events', row.eventId, session)
  if (name === 'vendors' && row.eventIds.length) {
    const events = await db
      .collection('events')
      .find({ _id: { $in: row.eventIds }, deletedAt: null }, { session })
      .toArray()
    if (events.length !== row.eventIds.length || events.some((e) => !canRead(req, 'events', e)))
      fail()
  }
  ownSide(req, row)
  if (!canRead(req, name, row)) denied()
}
function crud(router, path, name, schema) {
  const base = path + '/' + name,
    item = base + '/:id'
  const level = (l) => requireLevel(resources[name], l)
  if (name === 'budgets')
    router.use(base, (req, res, next) => {
      if (!showBudget(req)) denied()
      next()
    })
  router.get(base, level('view'), async (req, res) => {
    const rows = await visible(req, name)
    list(req, res, rows.map(view))
  })
  router.get(item, level('view'), async (req, res) => {
    const id = oid(req.params.id)
    if (name !== 'expenses') return reply(res, view(await find(req, name, id)))
    // The ETag and the outstanding balance must describe the same snapshot.
    const result = await req.master.transaction(async (session) => {
      const row = await find(req, name, id, session)
      const data = view(row)
      data.paidPaise = await posted(req.tenant, row._id, session)
      data.duePaise = data.amountPaise - data.paidPaise
      data.unallocatedPaise = data.amountPaise - sum(data.shares ?? [], 'amountPaise')
      return data
    })
    reply(res, result)
  })
  router.post(base, level('edit'), async (req, res) => {
    const body = schema.parse(req.body)
    const data = await mutate(req, name, body, async (session) => {
      const row = { _id: newId(), ...defaults[name], ...body, ...stamp() }
      await validate(req, name, row, session)
      await req.tenant.collection(name).insertOne(stored(row), { session })
      return view(row)
    })
    reply(res, data, url(req, name + '/' + data.id))
  })
  router.patch(item, level('edit'), async (req, res) => {
    const patch = schema.partial().parse(req.body)
    if (!Object.keys(patch).length) fail(422, 'EMPTY_UPDATE', 'No changes supplied.')
    const rev = match(req)
    reply(
      res,
      await mutate(req, name, patch, async (session) => {
        const row = await find(req, name, oid(req.params.id), session)
        ownSide(req, row)
        if (row.revision !== rev) stale()
        const merged = { ...row, ...patch }
        await validate(req, name, merged, session, row)
        const fields = name === 'budgets' ? { ...patch, eventId: merged.eventId } : patch
        return view(await update(req, name, row, fields, session))
      }),
    )
  })
  router.delete(item, level('manage'), async (req, res) => {
    const rev = match(req)
    await mutate(req, name, null, async (session) => {
      const row = await find(req, name, oid(req.params.id), session)
      ownSide(req, row)
      if (row.revision !== rev) stale()
      if (name === 'expenses' && (await posted(req.tenant, row._id, session)) > 0)
        fail(409, 'POSTED_PAYMENTS', 'Void posted payments before deleting this expense.')
      if (name === 'expenses') return removeBatch(req, name, row, session)
      // Keep settled bills linked to the original vendor. Release deleted budget
      // keys without colliding with any valid (string) scopeKey.
      const fields = { deletedAt: new Date() }
      if (name === 'budgets')
        Object.assign(fields, { deletedScopeKey: row.scopeKey, scopeKey: row._id })
      await update(req, name, row, fields, session)
    })
    res.status(204).end()
  })
}
export function financeRoutes(router, path) {
  router.get(path + '/gifts/export', requireLevel('gifts', 'view'), async (req, res) => {
    if (!isOwner(req) && !req.member.exports?.includes('gifts')) denied()
    const rows = await visible(req, 'gifts', undefined, 'export')
    reply(res, rows.map(view))
  })
  for (const [name, schema] of Object.entries(schemas)) crud(router, path, name, schema)
  paymentRoutes(router, path)
  summaryRoute(router, path)
}

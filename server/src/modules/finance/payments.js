import { z } from 'zod'
import { requireLevel } from '../../policies/access.js'
import { fail, list, match, newId, oid, reply, stale, stamp } from '../weddings/common.js'
import { instant } from '../weddings/schedule.js'
import { find, mutate, paise, ref, safe, stored, sum, title, update, url, view } from './common.js'

const payment = z.strictObject({
  payerKey: title,
  amountPaise: paise.positive(),
  paidAt: instant,
  receiptId: ref.optional(),
})
const cancellation = z.strictObject({ reason: z.string().trim().min(1).max(1000) })
function paymentView(row) {
  const {
    _id,
    expenseId,
    payerKey,
    amountPaise,
    paidAt,
    receiptId,
    actorId,
    status,
    revision,
    voidedAt,
    voidedById,
    reason,
  } = row
  return view({
    _id,
    expenseId,
    payerKey,
    amountPaise,
    paidAt,
    receiptId,
    actorId,
    status,
    revision,
    voidedAt,
    voidedById,
    reason,
  })
}
export async function posted(db, expenseId, session) {
  const rows = await db
    .collection('payments')
    .find({ expenseId, status: 'posted' }, { session, projection: { amountPaise: 1 } })
    .toArray()
  return sum(rows, 'amountPaise')
}
function balance(row, expense, paidPaise) {
  return {
    ...paymentView(row),
    expenseRevision: expense.revision,
    paidPaise,
    duePaise: safe(expense.amountPaise) - paidPaise,
  }
}
export function paymentRoutes(router, path) {
  const base = path + '/expenses/:id/payments'
  router.get(base, requireLevel('finance', 'view'), async (req, res) => {
    const { expense, rows } = await req.master.transaction(async (session) => {
      const expense = await find(req, 'expenses', oid(req.params.id), session)
      const rows = await req.tenant
        .collection('payments')
        .find({ expenseId: expense._id }, { session })
        .sort({ paidAt: 1, _id: 1 })
        .toArray()
      return { expense, rows }
    })
    res.set('ETag', '"' + expense.revision + '"')
    list(req, res, rows.map(paymentView))
  })
  router.post(base, requireLevel('finance', 'edit'), async (req, res) => {
    const body = payment.parse(req.body)
    const rev = match(req)
    const data = await mutate(
      req,
      'expenses',
      body,
      async (session, requestKey) => {
        const expense = await find(req, 'expenses', oid(req.params.id), session)
        if (rev !== expense.revision) stale()
        if (
          body.receiptId &&
          !(await req.tenant.collection('documents').findOne(
            {
              _id: body.receiptId,
              parentId: expense._id,
              deletedAt: null,
            },
            { session },
          ))
        )
          fail()
        const paid = await posted(req.tenant, expense._id, session)
        if (body.amountPaise > safe(expense.amountPaise) - paid)
          fail(409, 'OVERPAYMENT', 'Payment exceeds the outstanding balance.')
        const revised = await update(req, 'expenses', expense, {}, session)
        const row = {
          _id: newId(),
          expenseId: expense._id,
          ...body,
          actorId: req.organizer._id,
          status: 'posted',
          requestKey,
          ...stamp(),
        }
        await req.tenant.collection('payments').insertOne(stored(row), { session })
        return balance(row, revised, paid + body.amountPaise)
      },
      { allowArchived: true },
    )
    reply(res, data, url(req, 'expenses/' + req.params.id + '/payments/' + data.id))
  })
  router.post(path + '/payments/:id/void', requireLevel('finance', 'manage'), async (req, res) => {
    const body = cancellation.parse(req.body)
    const data = await mutate(
      req,
      'expenses',
      body,
      async (session) => {
        const row = await req.tenant
          .collection('payments')
          .findOne({ _id: oid(req.params.id) }, { session })
        if (!row) fail()
        const expense = await find(req, 'expenses', row.expenseId, session)
        if (row.status !== 'posted') fail(409, 'ALREADY_VOIDED', 'Payment has already been voided.')
        if (req.get('If-Match') && match(req) !== row.revision) stale()
        const voided = await update(
          req,
          'payments',
          row,
          {
            status: 'voided',
            voidedAt: new Date(),
            voidedById: req.organizer._id,
            reason: body.reason,
          },
          session,
        )
        const revised = await update(req, 'expenses', expense, {}, session)
        return balance(voided, revised, await posted(req.tenant, expense._id, session))
      },
      { allowArchived: true },
    )
    reply(res, data)
  })
}

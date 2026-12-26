import { z } from 'zod'
import { privateSide, requireLevel, showBudget } from '../../policies/access.js'
import { reply, side } from '../weddings/common.js'
import { ref, safe, sum, title, visible } from './common.js'

const filters = z.strictObject({
  eventId: ref.optional(),
  category: title.optional(),
  side: side.optional(),
})
const family = (row) => privateSide(row) ?? 'joint'
const matches = (budget, row) =>
  budget.scope === 'wedding' ||
  (budget.scope === 'event' && String(row.eventId) === budget.scopeKey) ||
  (budget.scope === 'category' && row.category === budget.scopeKey)

// Budgets are overlapping limits, never additive. Compare each limit only
// against the caller's visible commitments within its own scope.
export async function financeSummary(req, filter = {}) {
  return req.master.transaction(async (session) => {
    const expenses = (await visible(req, 'expenses', session)).filter(
      (row) =>
        (!filter.eventId || filter.eventId.equals(row.eventId)) &&
        (!filter.category || row.category === filter.category) &&
        (!filter.side || family(row) === filter.side),
    )
    const payments = await req.tenant
      .collection('payments')
      .find(
        {
          expenseId: { $in: expenses.map((e) => e._id) },
          status: 'posted',
        },
        { session, projection: { amountPaise: 1 } },
      )
      .toArray()
    const committedPaise = sum(expenses, 'amountPaise')
    const paidPaise = sum(payments, 'amountPaise')
    const allocated = sum(
      expenses.flatMap((e) => e.shares ?? []),
      'amountPaise',
    )
    const result = {
      budgetPaise: null,
      committedPaise,
      paidPaise,
      duePaise: committedPaise - paidPaise,
      unallocatedPaise: committedPaise - allocated,
      overruns: [],
    }
    if (!showBudget(req)) return result
    const budgets = await visible(req, 'budgets', session)
    const scope = filter.eventId ? 'event' : filter.category ? 'category' : 'wedding'
    const key = String(filter.eventId ?? filter.category ?? 'wedding')
    for (const budget of budgets) {
      const limit = safe(budget.limitPaise)
      if (budget.scope === scope && budget.scopeKey === key) result.budgetPaise = limit
      const amount = sum(
        expenses.filter((e) => matches(budget, e)),
        'amountPaise',
      )
      if (amount > limit)
        result.overruns.push({
          scope: budget.scope,
          scopeKey: budget.scopeKey,
          overrunPaise: amount - limit,
        })
    }
    return result
  })
}
export function summaryRoute(router, path) {
  router.get(path + '/finance-summary', requireLevel('finance', 'view'), async (req, res) => {
    reply(res, await financeSummary(req, filters.parse(req.query)))
  })
}

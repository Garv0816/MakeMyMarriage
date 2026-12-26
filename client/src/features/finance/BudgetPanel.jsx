import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  Receipt,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/button'
import { useAllData, useData, useRequest } from '../weddings/api'
import {
  Drawer,
  Notice,
  formatINR,
  formatShortDate,
  sideLabels,
  toIsoFromLocal,
  toLocalDateTimeInput,
} from '../planning/shared'

const categoryPresets = [
  'Venue & Hospitality',
  'Catering & Sweets',
  'Photography & Film',
  'Decor & Florals',
  'Makeup & Hair',
  'Music & DJ',
  'Attire & Jewellery',
  'Invitations',
  'Transport',
  'Miscellaneous',
]

function visibilityLabel(row) {
  if (row.visibility === 'owner') return ['Owner Only', 'bg-surface-container text-on-surface']
  if (row.visibility === 'bride' || row.side === 'bride')
    return ["Bride's Private", 'bg-warning-container text-on-warning-container']
  if (row.visibility === 'groom' || row.side === 'groom')
    return ["Groom's Private", 'bg-surface-container text-on-surface']
  if (row.visibility === 'joint') return ['Joint', 'bg-primary-container text-on-primary-container']
  return ['Shared', 'bg-success-container text-on-success-container']
}

function PaymentsDrawer({ base, expense, canEdit, canManage, zone, onClose, onChanged }) {
  const detail = useData(expense ? `${base}/expenses/${expense.id}` : '')
  const paymentsData = useData(expense ? `${base}/expenses/${expense.id}/payments?limit=100` : '')
  const request = useRequest()

  const [payerKey, setPayerKey] = useState('')
  const [amountRupees, setAmountRupees] = useState('')
  const [paidAt, setPaidAt] = useState(() => toLocalDateTimeInput(new Date().toISOString()))
  const [voidingId, setVoidingId] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  const current = detail.data || expense
  const paidPaise = detail.data?.paidPaise ?? 0
  const duePaise = current ? Math.max(0, (current.amountPaise || 0) - paidPaise) : 0

  async function recordPayment(e) {
    e.preventDefault()
    if (!current || !payerKey.trim() || !amountRupees) return
    setBusy(true)
    setNotice(null)
    try {
      await request(
        `${base}/expenses/${current.id}/payments`,
        'POST',
        {
          payerKey: payerKey.trim(),
          amountPaise: Math.round(Number(amountRupees) * 100),
          paidAt: toIsoFromLocal(paidAt) || new Date().toISOString(),
        },
        current.revision,
      )
      setPayerKey('')
      setAmountRupees('')
      detail.refresh()
      paymentsData.refresh()
      onChanged()
      setNotice({ tone: 'success', text: 'Payment recorded.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function confirmVoid(payment) {
    if (!voidReason.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      await request(
        `${base}/payments/${payment.id}/void`,
        'POST',
        { reason: voidReason.trim() },
        payment.revision,
      )
      setVoidingId('')
      setVoidReason('')
      detail.refresh()
      paymentsData.refresh()
      onChanged()
      setNotice({ tone: 'success', text: 'Payment voided.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={Boolean(expense)}
      title={expense ? `Payments · ${expense.label}` : 'Payments'}
      subtitle={expense?.category || ''}
      onClose={onClose}
    >
      {expense && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-outline-variant bg-surface p-4">
            <div>
              <p className="text-[11px] font-semibold text-on-surface-variant">Committed</p>
              <p className="mt-0.5 font-headline text-xl font-semibold text-on-surface tabular-nums">
                {formatINR(current?.amountPaise)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-on-surface-variant">Paid</p>
              <p className="mt-0.5 font-headline text-xl font-semibold text-primary tabular-nums">
                {formatINR(paidPaise)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-on-surface-variant">Due</p>
              <p className="mt-0.5 font-headline text-xl font-semibold text-on-surface tabular-nums">
                {formatINR(duePaise)}
              </p>
            </div>
          </div>

          {notice && <Notice tone={notice.tone} text={notice.text} />}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-on-surface">Installment History</h3>
            {paymentsData.error ? (
              <Notice tone="error" text={paymentsData.error} />
            ) : !paymentsData.data ? (
              <p className="text-xs text-on-surface-variant">Loading payments…</p>
            ) : paymentsData.data.length === 0 ? (
              <p className="rounded-lg border border-outline-variant bg-surface p-4 text-xs text-on-surface-variant">
                No payments recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-outline-variant rounded-xl border border-outline-variant bg-surface-container-lowest">
                {paymentsData.data.map((p) => (
                  <li key={p.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-on-surface">{p.payerKey}</p>
                        <p className="text-xs text-on-surface-variant tabular-nums">
                          {formatShortDate(p.paidAt, zone)}
                        </p>
                        {p.status === 'voided' && p.reason && (
                          <p className="mt-1 text-xs text-on-error-container">Reason: {p.reason}</p>
                        )}
                      </div>
                      <div className="text-right">
                        <p
                          className={`font-headline text-xl font-semibold tabular-nums ${
                            p.status === 'voided'
                              ? 'text-on-surface-variant line-through'
                              : 'text-primary'
                          }`}
                        >
                          {formatINR(p.amountPaise)}
                        </p>
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            p.status === 'voided'
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-success-container text-on-success-container'
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                    </div>
                    {canManage && p.status === 'posted' && voidingId !== p.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidingId(p.id)
                          setVoidReason('')
                        }}
                        className="cursor-pointer text-xs font-semibold text-error hover:underline"
                      >
                        Void payment
                      </button>
                    )}
                    {voidingId === p.id && (
                      <div className="space-y-2 rounded-lg bg-surface-container-low p-3">
                        <input
                          type="text"
                          placeholder="Reason for voiding…"
                          className="field mt-0"
                          value={voidReason}
                          onChange={(e) => setVoidReason(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            disabled={busy || !voidReason.trim()}
                            onClick={() => confirmVoid(p)}
                            className="min-h-9 bg-error px-3 py-1.5 text-xs text-on-error hover:bg-error/90"
                          >
                            Confirm Void
                          </Button>
                          <button
                            type="button"
                            onClick={() => setVoidingId('')}
                            className="cursor-pointer px-2 text-xs font-semibold text-on-surface-variant"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {canEdit && duePaise > 0 && (
            <form
              onSubmit={recordPayment}
              className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4"
            >
              <h3 className="text-sm font-semibold text-on-surface">Record Payment</h3>
              <label className="block text-xs font-semibold text-on-surface">
                Payer Name / Side
                <input
                  type="text"
                  required
                  placeholder="e.g., Bride's Family, Shared Account"
                  className="field"
                  value={payerKey}
                  onChange={(e) => setPayerKey(e.target.value)}
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-on-surface">
                  Amount (₹)
                  <input
                    type="number"
                    required
                    min="0.01"
                    max={duePaise / 100}
                    step="0.01"
                    placeholder={String(Math.round(duePaise / 100))}
                    className="field tabular-nums"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-on-surface">
                  Payment Date
                  <input
                    type="datetime-local"
                    required
                    className="field"
                    value={paidAt}
                    onChange={(e) => setPaidAt(e.target.value)}
                  />
                </label>
              </div>
              <Button type="submit" disabled={busy} className="w-full">
                Record Payment
              </Button>
            </form>
          )}
        </div>
      )}
    </Drawer>
  )
}

export default function BudgetPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const summaryData = useData(base + '/finance-summary')
  const expensesData = useAllData(base + '/expenses?limit=100')
  const budgetsData = useAllData(d.budget ? base + '/budgets?limit=100' : '')
  const vendorsData = useAllData(
    d.enabledModules?.includes('vendors') ? base + '/vendors?limit=100' : '',
  )
  const eventsData = useAllData(
    d.enabledModules?.includes('events') ? base + '/events?limit=100' : '',
  )
  const request = useRequest()

  const perm = d.permissions?.finance || 'none'
  const canEdit = d.owner || ['edit', 'manage'].includes(perm)
  const canManage = d.owner || perm === 'manage'
  const canSeeBudgets = Boolean(d.budget)

  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [eventFilter, setEventFilter] = useState('all')
  const [sideFilter, setSideFilter] = useState('all')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  // Expense drawer state
  const [expenseOpen, setExpenseOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState(null)
  const [label, setLabel] = useState('')
  const [category, setCategory] = useState('Venue & Hospitality')
  const [amountRupees, setAmountRupees] = useState('')
  const [vendorId, setVendorId] = useState('')
  const [eventId, setEventId] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [visibility, setVisibility] = useState('shared')
  const [shares, setShares] = useState([])

  // Budget drawer state
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [editingBudget, setEditingBudget] = useState(null)
  const [bScope, setBScope] = useState('wedding')
  const [bScopeKey, setBScopeKey] = useState('wedding')
  const [bLimitRupees, setBLimitRupees] = useState('')

  // Payments drawer
  const [paymentExpense, setPaymentExpense] = useState(null)

  const expenses = expensesData.data || []
  const budgets = budgetsData.data || []
  const vendors = vendorsData.data || []
  const events = eventsData.data || []
  const summary = summaryData.data

  const vendorsById = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors])
  const eventsById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events])

  const categories = useMemo(() => {
    const set = new Set()
    for (const e of expenses) if (e.category) set.add(e.category)
    return [...set].sort()
  }, [expenses])

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase()
    return expenses.filter((e) => {
      if (catFilter !== 'all' && e.category !== catFilter) return false
      if (eventFilter !== 'all' && String(e.eventId || '') !== eventFilter) return false
      if (sideFilter !== 'all' && (e.side || 'joint') !== sideFilter) return false
      if (q && !`${e.label} ${e.category}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [expenses, search, catFilter, eventFilter, sideFilter])

  const categoryChartData = useMemo(() => {
    const spent = new Map()
    for (const e of expenses) {
      spent.set(e.category, (spent.get(e.category) || 0) + (e.amountPaise || 0))
    }
    const limits = new Map()
    for (const b of budgets) {
      if (b.scope === 'category') limits.set(b.scopeKey, b.limitPaise || 0)
    }
    return [...spent.entries()]
      .map(([cat, paise]) => {
        const limit = limits.get(cat) || 0
        return {
          name: cat.length > 18 ? cat.slice(0, 17) + '…' : cat,
          fullName: cat,
          committed: Math.round(paise / 100),
          limit: limit ? Math.round(limit / 100) : 0,
          overrun: limit > 0 && paise > limit,
        }
      })
      .sort((a, b) => b.committed - a.committed)
      .slice(0, 6)
  }, [expenses, budgets])

  const refreshAll = () => {
    summaryData.refresh()
    expensesData.refresh()
    if (canSeeBudgets) budgetsData.refresh()
    refresh()
  }

  function openCreateExpense() {
    setEditingExpense(null)
    setLabel('')
    setCategory('Venue & Hospitality')
    setAmountRupees('')
    setVendorId('')
    setEventId('')
    setDueAt('')
    setVisibility('shared')
    setShares([])
    setExpenseOpen(true)
  }

  function openEditExpense(exp) {
    setEditingExpense(exp)
    setLabel(exp.label || '')
    setCategory(exp.category || 'Venue & Hospitality')
    setAmountRupees(exp.amountPaise != null ? String(exp.amountPaise / 100) : '')
    setVendorId(exp.vendorId ? String(exp.vendorId) : '')
    setEventId(exp.eventId ? String(exp.eventId) : '')
    setDueAt(toLocalDateTimeInput(exp.dueAt))
    setVisibility(
      exp.visibility === 'private' && ['bride', 'groom'].includes(exp.side)
        ? exp.side
        : exp.visibility || 'shared',
    )
    setShares(
      (exp.shares || []).map((s) => ({
        payerKey: s.payerKey,
        amountRupees: String((s.amountPaise || 0) / 100),
      })),
    )
    setExpenseOpen(true)
  }

  function openBudgetModal(budget = null) {
    setEditingBudget(budget)
    if (budget) {
      setBScope(budget.scope)
      setBScopeKey(budget.scopeKey)
      setBLimitRupees(String((budget.limitPaise || 0) / 100))
    } else {
      const hasWedding = budgets.some((b) => b.scope === 'wedding')
      setBScope(hasWedding ? 'category' : 'wedding')
      setBScopeKey(hasWedding ? 'Venue & Hospitality' : 'wedding')
      setBLimitRupees('')
    }
    setBudgetOpen(true)
  }

  async function saveExpense(e) {
    e.preventDefault()
    if (!label.trim() || !category.trim() || amountRupees === '') return
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        label: label.trim(),
        category: category.trim(),
        amountPaise: Math.round(Number(amountRupees) * 100),
        vendorId: vendorId || null,
        eventId: eventId || null,
        dueAt: toIsoFromLocal(dueAt),
        visibility,
        side: ['bride', 'groom'].includes(visibility) ? visibility : 'joint',
        shares: shares
          .filter((s) => s.payerKey.trim() && s.amountRupees !== '')
          .map((s) => ({
            payerKey: s.payerKey.trim(),
            amountPaise: Math.round(Number(s.amountRupees) * 100),
          })),
      }
      if (editingExpense) {
        await request(
          `${base}/expenses/${editingExpense.id}`,
          'PATCH',
          payload,
          editingExpense.revision,
        )
      } else {
        await request(`${base}/expenses`, 'POST', payload)
      }
      refreshAll()
      setExpenseOpen(false)
      setNotice({ tone: 'success', text: editingExpense ? 'Expense updated.' : 'Expense added.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function deleteExpense(exp) {
    if (!window.confirm(`Delete expense "${exp.label}"? Void any posted payments first.`)) return
    setBusy(true)
    setNotice(null)
    try {
      await request(`${base}/expenses/${exp.id}`, 'DELETE', undefined, exp.revision)
      refreshAll()
      setExpenseOpen(false)
      setNotice({ tone: 'success', text: 'Expense removed.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function saveBudget(e) {
    e.preventDefault()
    if (!bLimitRupees || !bScopeKey.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        scope: bScope,
        scopeKey: bScope === 'wedding' ? 'wedding' : bScopeKey.trim(),
        limitPaise: Math.round(Number(bLimitRupees) * 100),
      }
      if (editingBudget) {
        await request(
          `${base}/budgets/${editingBudget.id}`,
          'PATCH',
          payload,
          editingBudget.revision,
        )
      } else {
        await request(`${base}/budgets`, 'POST', payload)
      }
      refreshAll()
      setBudgetOpen(false)
      setNotice({ tone: 'success', text: editingBudget ? 'Budget limit updated.' : 'Budget set.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function deleteBudget(b) {
    if (!window.confirm('Remove this budget limit?')) return
    setBusy(true)
    setNotice(null)
    try {
      await request(`${base}/budgets/${b.id}`, 'DELETE', undefined, b.revision)
      refreshAll()
      setBudgetOpen(false)
      setNotice({ tone: 'success', text: 'Budget limit removed.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const budgetPaise = summary?.budgetPaise ?? null
  const committedPaise = summary?.committedPaise ?? 0
  const paidPaise = summary?.paidPaise ?? 0
  const duePaise = summary?.duePaise ?? 0
  const overruns = summary?.overruns || []
  const committedPct = budgetPaise ? Math.round((committedPaise * 100) / budgetPaise) : null
  const paidPct = committedPaise ? Math.round((paidPaise * 100) / committedPaise) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
              Budget &amp; Expenses
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container px-2.5 py-1 text-xs font-semibold text-on-surface">
              <Lock className="size-3.5 text-primary" aria-hidden="true" />
              {d.owner ? 'Owner Access' : 'Scoped Access'}
            </span>
          </div>
          <p className="mt-1 text-sm text-on-surface-variant">
            Track committed vendor contracts, installment payments, and shared or private family
            splits in Indian Rupees.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canSeeBudgets && canEdit && (
            <button
              type="button"
              onClick={() => openBudgetModal(null)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
            >
              <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
              Set Budget
            </button>
          )}
          {canEdit && (
            <Button onClick={openCreateExpense} className="min-h-10 px-4 py-2">
              <Plus className="size-4" aria-hidden="true" />
              Add Expense
            </Button>
          )}
        </div>
      </div>

      {notice && <Notice tone={notice.tone} text={notice.text} />}

      <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Total Budget</span>
            <Banknote className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {formatINR(budgetPaise)}
          </p>
          <p className="text-xs text-on-surface-variant">
            {budgetPaise != null
              ? 'Overall wedding target'
              : canSeeBudgets
                ? 'No overall limit set'
                : 'Hidden by settings'}
          </p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Committed</span>
            <Receipt className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {formatINR(committedPaise)}
          </p>
          <p className="text-xs text-on-surface-variant tabular-nums">
            {committedPct != null
              ? `${committedPct}% of total budget`
              : `${expenses.length} active expenses`}
          </p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Paid</span>
            <CheckCircle2 className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-primary tabular-nums md:text-[34px]">
            {formatINR(paidPaise)}
          </p>
          <p className="text-xs text-on-surface-variant tabular-nums">
            {paidPct != null ? `${paidPct}% of committed` : 'Posted installments'}
          </p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Remaining Due</span>
            <Clock className="size-5 text-accent" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {formatINR(duePaise)}
          </p>
          <p className="text-xs text-on-surface-variant">Unpaid committed balance</p>
        </article>
      </section>

      {overruns.length > 0 && (
        <section
          role="status"
          className="flex flex-col justify-between gap-3 rounded-xl border border-terracotta/40 bg-terracotta-container px-5 py-3.5 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3 sm:items-center">
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0 text-on-terracotta-container sm:mt-0"
              aria-hidden="true"
            />
            <p className="text-sm text-on-terracotta-container">
              <span className="font-semibold">Budget limit exceeded:</span>{' '}
              {overruns
                .map((o) => {
                  const label =
                    o.scope === 'event' ? eventsById.get(o.scopeKey)?.name || 'Event' : o.scopeKey
                  return `${label} (+${formatINR(o.overrunPaise)})`
                })
                .join(' · ')}
            </p>
          </div>
          {canSeeBudgets && canEdit && (
            <button
              type="button"
              onClick={() => openBudgetModal(null)}
              className="min-h-9 shrink-0 cursor-pointer rounded-lg border border-terracotta/40 bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-on-terracotta-container hover:bg-surface"
            >
              Adjust Limit
            </button>
          )}
        </section>
      )}

      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 lg:col-span-7">
          <div>
            <h2 className="font-sans text-lg font-semibold text-on-surface">
              Category Spend Breakdown
            </h2>
            <p className="text-xs text-on-surface-variant">
              Committed spend across top expense categories (₹)
            </p>
          </div>
          {categoryChartData.length === 0 ? (
            <p className="py-12 text-center text-sm text-on-surface-variant">
              Add expenses to see your category spend chart.
            </p>
          ) : (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 24, bottom: 4, left: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2dcd2" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: '#6b645c', fontSize: 11 }}
                    tickFormatter={(v) =>
                      v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : `₹${v.toLocaleString('en-IN')}`
                    }
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    tick={{ fill: '#302d29', fontSize: 12 }}
                  />
                  <Tooltip
                    formatter={(val) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Committed']}
                    contentStyle={{
                      backgroundColor: '#faf8f3',
                      borderColor: '#e2dcd2',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="committed" radius={[0, 6, 6, 0]} barSize={20}>
                    {categoryChartData.map((entry) => (
                      <Cell key={entry.fullName} fill={entry.overrun ? '#bd8069' : '#465846'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-sans text-lg font-semibold text-on-surface">Budget Limits</h2>
              <p className="text-xs text-on-surface-variant">
                Overall, category, and ceremony targets
              </p>
            </div>
            {canSeeBudgets && canEdit && (
              <button
                type="button"
                onClick={() => openBudgetModal(null)}
                className="cursor-pointer text-xs font-semibold text-primary hover:underline"
              >
                + Add Limit
              </button>
            )}
          </div>
          {!canSeeBudgets ? (
            <p className="text-sm text-on-surface-variant">
              Budget limits are hidden by your wedding’s budget visibility settings.
            </p>
          ) : budgets.length === 0 ? (
            <p className="py-6 text-sm text-on-surface-variant">
              No budget limits configured yet. Set an overall wedding budget or category caps.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {budgets.map((b) => {
                const title =
                  b.scope === 'wedding'
                    ? 'Overall Wedding Budget'
                    : b.scope === 'event'
                      ? eventsById.get(b.scopeKey)?.name || 'Ceremony'
                      : b.scopeKey
                const spentForScope = expenses
                  .filter(
                    (e) =>
                      b.scope === 'wedding' ||
                      (b.scope === 'event' && String(e.eventId) === b.scopeKey) ||
                      (b.scope === 'category' && e.category === b.scopeKey),
                  )
                  .reduce((sum, e) => sum + (e.amountPaise || 0), 0)
                const pct = b.limitPaise
                  ? Math.min(100, Math.round((spentForScope * 100) / b.limitPaise))
                  : 0
                const over = spentForScope > b.limitPaise
                return (
                  <li key={b.id} className="space-y-2 py-3.5 first:pt-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-on-surface">{title}</p>
                        <p className="text-[11px] capitalize text-on-surface-variant tabular-nums">
                          {b.scope} · {formatINR(spentForScope)} / {formatINR(b.limitPaise)}
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openBudgetModal(b)}
                          className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-container">
                      <div
                        className={`h-full rounded-full ${over ? 'bg-terracotta' : 'bg-primary'}`}
                        style={{ width: pct + '%' }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
        <label className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-on-surface-variant"
            aria-hidden="true"
          />
          <input
            type="search"
            placeholder="Search expenses…"
            className="min-h-10 w-full rounded-lg border border-outline-variant bg-surface py-2 pr-3 pl-9 text-sm text-on-surface focus:border-primary focus:outline-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter by category"
          className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface"
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {events.length > 0 && (
          <select
            aria-label="Filter by ceremony"
            className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface"
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
          >
            <option value="all">All Ceremonies</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Filter by side"
          className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface"
          value={sideFilter}
          onChange={(e) => setSideFilter(e.target.value)}
        >
          <option value="all">All Sides</option>
          <option value="bride">Bride’s Side</option>
          <option value="groom">Groom’s Side</option>
          <option value="joint">Both Families</option>
        </select>
      </section>

      {expensesData.error ? (
        <Notice tone="error" text={expensesData.error} />
      ) : !expensesData.data ? (
        <p className="text-sm text-on-surface-variant">Loading expenses…</p>
      ) : filteredExpenses.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <Receipt className="mx-auto size-8 text-primary/70" aria-hidden="true" />
          <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
            No expenses recorded yet
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Log venue contracts, caterer quotes, and shared bills to track every rupee.
          </p>
          {canEdit && (
            <Button onClick={openCreateExpense} className="mt-5">
              <Plus className="size-4" aria-hidden="true" />
              Add First Expense
            </Button>
          )}
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
          <table className="w-full border-collapse text-left">
            <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
              <tr>
                <th className="px-5 py-3.5">Expense &amp; Category</th>
                <th className="px-5 py-3.5">Linked To</th>
                <th className="px-5 py-3.5">Visibility</th>
                <th className="px-5 py-3.5 text-right">Committed</th>
                <th className="px-5 py-3.5">Due Date</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant text-sm">
              {filteredExpenses.map((exp) => {
                const [vLabel, vCls] = visibilityLabel(exp)
                const linkedVendor = exp.vendorId ? vendorsById.get(String(exp.vendorId))?.name : ''
                const linkedEvent = exp.eventId ? eventsById.get(String(exp.eventId))?.name : ''
                return (
                  <tr key={exp.id} className="hover:bg-surface/60">
                    <td className="px-5 py-4">
                      <p className="font-semibold text-on-surface">{exp.label}</p>
                      <p className="text-xs text-on-surface-variant">{exp.category}</p>
                    </td>
                    <td className="px-5 py-4 text-xs text-on-surface-variant">
                      {[linkedVendor, linkedEvent].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block rounded px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${vCls}`}
                      >
                        {vLabel}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right font-semibold text-on-surface tabular-nums">
                      {formatINR(exp.amountPaise)}
                    </td>
                    <td className="px-5 py-4 text-xs text-on-surface-variant tabular-nums">
                      {exp.dueAt ? formatShortDate(exp.dueAt, d.zone) : '—'}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setPaymentExpense(exp)}
                          className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                        >
                          Payments
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditExpense(exp)}
                          className="cursor-pointer text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:underline"
                        >
                          {canEdit ? 'Manage' : 'View'}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}

      <Drawer
        open={expenseOpen}
        title={editingExpense ? (canEdit ? 'Edit Expense' : editingExpense.label) : 'Add Expense'}
        subtitle="Track committed contracts, linked vendors, and family split allocations."
        onClose={() => setExpenseOpen(false)}
      >
        <form onSubmit={saveExpense} className="flex flex-col gap-4">
          <fieldset disabled={!canEdit || busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Expense Label
              <input
                type="text"
                required
                maxLength={150}
                placeholder="e.g., Royal Palace Venue Contract"
                className="field"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Category
                <input
                  type="text"
                  required
                  list="expense-categories"
                  className="field"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
                <datalist id="expense-categories">
                  {categoryPresets.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Committed Amount (₹)
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  className="field tabular-nums"
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Linked Vendor (optional)
                <select
                  className="field"
                  value={vendorId}
                  onChange={(e) => setVendorId(e.target.value)}
                >
                  <option value="">None</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Linked Ceremony (optional)
                <select
                  className="field"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                >
                  <option value="">General wedding</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Visibility
                <select
                  className="field"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value)}
                >
                  <option value="shared">Shared (both families)</option>
                  <option value="joint">Joint</option>
                  {d.owner && <option value="owner">Owner only</option>}
                  {d.side === 'bride' && <option value="bride">Bride’s Private</option>}
                  {d.side === 'groom' && <option value="groom">Groom’s Private</option>}
                </select>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Due Date (optional)
                <input
                  type="datetime-local"
                  className="field"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </label>
            </div>

            <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-on-surface">
                  Planned Split Shares (optional)
                </span>
                <button
                  type="button"
                  onClick={() => setShares((prev) => [...prev, { payerKey: '', amountRupees: '' }])}
                  className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                >
                  + Add Share
                </button>
              </div>
              {shares.map((s, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Payer (e.g., Bride's Family)"
                    className="field mt-0 flex-1"
                    value={s.payerKey}
                    onChange={(e) =>
                      setShares((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, payerKey: e.target.value } : row,
                        ),
                      )
                    }
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="₹"
                    className="field mt-0 w-28 tabular-nums"
                    value={s.amountRupees}
                    onChange={(e) =>
                      setShares((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, amountRupees: e.target.value } : row,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    aria-label="Remove share"
                    onClick={() => setShares((prev) => prev.filter((_, i) => i !== idx))}
                    className="cursor-pointer rounded p-1.5 text-on-surface-variant hover:text-error"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </fieldset>

          {canEdit && (
            <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
              {editingExpense && canManage ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => deleteExpense(editingExpense)}
                  className="cursor-pointer text-xs font-semibold text-error hover:underline"
                >
                  Delete Expense
                </button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={busy}>
                {editingExpense ? 'Save Changes' : 'Add Expense'}
              </Button>
            </div>
          )}
        </form>
      </Drawer>

      <Drawer
        open={budgetOpen}
        title={editingBudget ? 'Edit Budget Limit' : 'Set Budget Limit'}
        subtitle="Configure an overall wedding budget, category cap, or ceremony limit."
        onClose={() => setBudgetOpen(false)}
      >
        <form onSubmit={saveBudget} className="flex flex-col gap-4">
          <fieldset disabled={busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Scope
              <select
                className="field"
                disabled={Boolean(editingBudget)}
                value={bScope}
                onChange={(e) => {
                  const next = e.target.value
                  setBScope(next)
                  setBScopeKey(
                    next === 'wedding'
                      ? 'wedding'
                      : next === 'event'
                        ? events[0]?.id || ''
                        : 'Venue & Hospitality',
                  )
                }}
              >
                <option value="wedding">Overall Wedding Budget</option>
                <option value="category">Category Budget</option>
                {events.length > 0 && <option value="event">Ceremony Budget</option>}
              </select>
            </label>

            {bScope === 'category' && (
              <label className="text-xs font-semibold text-on-surface">
                Category Name
                <input
                  type="text"
                  required
                  disabled={Boolean(editingBudget)}
                  list="budget-categories"
                  className="field"
                  value={bScopeKey}
                  onChange={(e) => setBScopeKey(e.target.value)}
                />
                <datalist id="budget-categories">
                  {categoryPresets.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            )}

            {bScope === 'event' && (
              <label className="text-xs font-semibold text-on-surface">
                Ceremony
                <select
                  className="field"
                  required
                  disabled={Boolean(editingBudget)}
                  value={bScopeKey}
                  onChange={(e) => setBScopeKey(e.target.value)}
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({sideLabels[ev.side] || ev.side})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="text-xs font-semibold text-on-surface">
              Limit Amount (₹)
              <input
                type="number"
                required
                min="0"
                step="0.01"
                placeholder="1500000"
                className="field tabular-nums"
                value={bLimitRupees}
                onChange={(e) => setBLimitRupees(e.target.value)}
              />
            </label>
          </fieldset>

          <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
            {editingBudget && canManage ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => deleteBudget(editingBudget)}
                className="cursor-pointer text-xs font-semibold text-error hover:underline"
              >
                Remove Limit
              </button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={busy}>
              {editingBudget ? 'Update Limit' : 'Save Limit'}
            </Button>
          </div>
        </form>
      </Drawer>

      <PaymentsDrawer
        base={base}
        expense={paymentExpense}
        canEdit={canEdit}
        canManage={canManage}
        zone={d.zone}
        onClose={() => setPaymentExpense(null)}
        onChanged={refreshAll}
      />
    </div>
  )
}

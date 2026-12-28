import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Archive,
  BellRing,
  BookOpen,
  Clock,
  Download,
  FileText,
  HardDrive,
  Images,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAllData, useData, useRequest } from '../weddings/api'
import {
  Drawer,
  Notice,
  formatINR,
  formatShortDate,
  toIsoFromLocal,
  toLocalDateTimeInput,
} from '../planning/shared'

const trashTypeMeta = {
  events: ['Ceremony', 'bg-primary-container text-on-primary-container'],
  tasks: ['Task', 'bg-surface-container text-on-surface'],
  guestParties: ['Guest Party', 'bg-warning-container text-on-warning-container'],
  expenses: ['Expense', 'bg-terracotta-container text-on-terracotta-container'],
  albums: ['Album', 'bg-success-container text-on-success-container'],
  media: ['Photo', 'bg-surface-container text-on-surface'],
}

const reminderTypeLabels = {
  event: 'Ceremony',
  task: 'Task',
  expense: 'Expense',
  vendor: 'Vendor',
  timeline: 'Timeline Step',
}

const exportCatalog = [
  {
    kind: 'weddingArchive',
    title: 'Full Wedding Archive',
    description:
      'Complete snapshot of ceremonies, guests, expenses, albums, documents, and wishes.',
    ownerOnly: true,
  },
  {
    kind: 'guestsXlsx',
    title: 'Guest Directory (XLSX)',
    description: 'Registered households, family sides, headcounts, tags, and dietary notes.',
    module: 'guests',
  },
  {
    kind: 'giftsXlsx',
    title: 'Shagun & Gifts (XLSX)',
    description: 'Cash shagun totals, physical gifts, recipients, and thank-you status.',
    module: 'gifts',
  },
  {
    kind: 'financePdf',
    title: 'Finance Summary (PDF)',
    description: 'Committed contracts, posted payments, due balances, and visible budget limits.',
    module: 'finance',
  },
]

function daysRemaining(purgeAt) {
  if (!purgeAt) return null
  const ms = Date.parse(purgeAt) - Date.now()
  if (Number.isNaN(ms)) return null
  return Math.max(0, Math.ceil(ms / 86400000))
}

function formatBytes(bytes) {
  const n = Number(bytes || 0)
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)} MB`
  if (n >= 1000) return `${Math.round(n / 1000)} KB`
  return `${n} B`
}

export default function VaultPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const isArchived = d.state === 'archived'
  const request = useRequest()

  const trashData = useAllData(base + '/trash?limit=100')
  const remindersData = useAllData(base + '/reminders?limit=100')
  const vaultData = useData(isArchived ? base + '/vault' : '')

  // Editable target sources for reminders
  const editableReminderTypes = useMemo(() => {
    const canEditModule = (mod) =>
      Boolean(d.enabledModules?.includes(mod)) &&
      (d.owner || ['edit', 'manage'].includes(d.permissions?.[mod] || 'none'))
    return [
      ['event', 'events'],
      ['task', 'tasks'],
      ['expense', 'finance'],
      ['vendor', 'vendors'],
    ]
      .filter(([, mod]) => canEditModule(mod))
      .map(([type]) => type)
  }, [d.enabledModules, d.owner, d.permissions])

  const eventsData = useAllData(
    d.enabledModules?.includes('events') ? base + '/events?limit=100' : '',
  )
  const tasksData = useAllData(d.enabledModules?.includes('tasks') ? base + '/tasks?limit=100' : '')
  const expensesData = useAllData(
    d.enabledModules?.includes('finance') ? base + '/expenses?limit=100' : '',
  )
  const vendorsData = useAllData(
    d.enabledModules?.includes('vendors') ? base + '/vendors?limit=100' : '',
  )
  const membersData = useAllData(
    editableReminderTypes.length > 0 || d.teamAdmin ? base + '/members?limit=100' : '',
  )

  const [tab, setTab] = useState(isArchived ? 'vault' : 'trash')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [notice, setNotice] = useState(null)
  const [busyId, setBusyId] = useState('')

  // Reminder drawer state
  const [remOpen, setRemOpen] = useState(false)
  const [editingRem, setEditingRem] = useState(null)
  const [remType, setRemType] = useState(editableReminderTypes[0] || 'event')
  const [remTargetId, setRemTargetId] = useState('')
  const [remDueAt, setRemDueAt] = useState(() => {
    const soon = new Date(Date.now() + 86400000)
    return toLocalDateTimeInput(soon.toISOString())
  })
  const [remRecipients, setRemRecipients] = useState([])
  const [remBusy, setRemBusy] = useState(false)

  // Session-local export job tracker
  const [exportJobs, setExportJobs] = useState([])
  const [exportBusy, setExportBusy] = useState('')

  const trashItems = trashData.data || []
  const reminders = remindersData.data || []
  const events = eventsData.data || []
  const tasks = tasksData.data || []
  const expenses = expensesData.data || []
  const vendors = vendorsData.data || []
  const members = membersData.data || []

  const targetsByType = useMemo(
    () => ({
      event: events
        .filter((e) => e.status !== 'cancelled')
        .map((e) => ({ id: e.id, label: e.name })),
      task: tasks.map((t) => ({ id: t.id, label: t.title })),
      expense: expenses.map((e) => ({ id: e.id, label: e.label })),
      vendor: vendors.map((v) => ({ id: v.id, label: v.name })),
    }),
    [events, tasks, expenses, vendors],
  )

  const targetName = (type, id) => {
    const key = String(id)
    const match = (targetsByType[type] || []).find((row) => String(row.id) === key)
    return match?.label || `${reminderTypeLabels[type] || type} #${key.slice(-6)}`
  }

  const membersByUserId = useMemo(
    () => new Map(members.map((m) => [String(m.userId), m])),
    [members],
  )

  const filteredTrash = useMemo(() => {
    const q = search.trim().toLowerCase()
    return trashItems.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false
      if (q) {
        const metaLabel = trashTypeMeta[item.type]?.[0] || item.type
        if (!`${item.label || ''} ${metaLabel}`.toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [trashItems, typeFilter, search])

  const expiringSoon = trashItems.filter((i) => {
    const days = daysRemaining(i.purgeAt)
    return days != null && days <= 7
  }).length

  const pendingReminders = reminders.filter((r) => r.status === 'pending').length

  const usedBytes = d.storage?.usedBytes ?? 0
  const limitBytes = d.storage?.limitBytes ?? 500000000
  const storagePct = Math.min(100, Math.round((usedBytes * 100) / limitBytes))

  async function restoreItem(item) {
    setBusyId(item.id)
    setNotice(null)
    try {
      await request(`${base}/trash/${item.id}/restore`, 'POST', {}, item.revision)
      trashData.refresh()
      eventsData.refresh()
      tasksData.refresh()
      expensesData.refresh()
      refresh()
      setNotice({
        tone: 'success',
        text: `Restored "${item.label || 'item'}" back to your workspace.`,
      })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusyId('')
    }
  }

  function openCreateReminder() {
    const initialType = editableReminderTypes[0] || 'event'
    setEditingRem(null)
    setRemType(initialType)
    setRemTargetId(targetsByType[initialType]?.[0]?.id || '')
    setRemDueAt(toLocalDateTimeInput(new Date(Date.now() + 86400000).toISOString()))
    setRemRecipients(members[0]?.userId ? [String(members[0].userId)] : [])
    setRemOpen(true)
  }

  function openEditReminder(rem) {
    setEditingRem(rem)
    setRemType(rem.targetType)
    setRemTargetId(String(rem.targetId))
    setRemDueAt(toLocalDateTimeInput(rem.dueAt))
    setRemRecipients((rem.recipientIds || []).map(String))
    setRemOpen(true)
  }

  async function saveReminder(e) {
    e.preventDefault()
    if (!remTargetId || !remDueAt || remRecipients.length === 0) {
      setNotice({
        tone: 'error',
        text: 'Select a target item, reminder date/time, and at least one team recipient.',
      })
      return
    }
    const iso = toIsoFromLocal(remDueAt)
    if (!iso) {
      setNotice({ tone: 'error', text: 'Enter a valid reminder date and time.' })
      return
    }
    setRemBusy(true)
    setNotice(null)
    try {
      const payload = {
        targetType: remType,
        targetId: remTargetId,
        dueAt: iso,
        recipientIds: remRecipients,
      }
      if (editingRem) {
        await request(`${base}/reminders/${editingRem.id}`, 'PATCH', payload, editingRem.revision)
      } else {
        await request(`${base}/reminders`, 'POST', payload)
      }
      remindersData.refresh()
      setRemOpen(false)
      setNotice({
        tone: 'success',
        text: editingRem ? 'Reminder updated.' : 'Reminder scheduled.',
      })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setRemBusy(false)
    }
  }

  async function deleteReminder(rem) {
    if (!window.confirm('Cancel and remove this reminder?')) return
    setBusyId(rem.id)
    setNotice(null)
    try {
      await request(`${base}/reminders/${rem.id}`, 'DELETE', undefined, rem.revision)
      remindersData.refresh()
      setRemOpen(false)
      setNotice({ tone: 'success', text: 'Reminder removed.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusyId('')
    }
  }

  async function requestExport(kind, title) {
    setExportBusy(kind)
    setNotice(null)
    try {
      const job = await request(`${base}/exports`, 'POST', { kind })
      setExportJobs((prev) => [
        {
          id: job.id,
          kind,
          title,
          state: job.state || 'pending',
          requestedAt: new Date().toISOString(),
        },
        ...prev,
      ])
      setNotice({
        tone: 'success',
        text: `${title} queued. Background workers process export files asynchronously.`,
      })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setExportBusy('')
    }
  }

  async function checkExportJob(job) {
    setBusyId(job.id)
    setNotice(null)
    try {
      const status = await request(`${base}/jobs/${job.id}`)
      setExportJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, ...status } : j)))
      if (status.available) {
        const dl = await request(`${base}/jobs/${job.id}/download`)
        if (dl?.url) window.open(dl.url, '_blank', 'noopener,noreferrer')
      } else {
        setNotice({
          tone: 'success',
          text: `Export status: ${status.state}. Check again once processing finishes.`,
        })
      }
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusyId('')
    }
  }

  const vault = vaultData.data

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
              Wedding Vault
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-semibold ${
                isArchived
                  ? 'border-primary/40 bg-primary-container text-on-primary-container'
                  : 'border-outline-variant bg-surface-container text-on-surface'
              }`}
            >
              <Lock className="size-3.5 text-primary" aria-hidden="true" />
              {isArchived ? 'Archived Keepsake' : 'Live Workspace'}
            </span>
          </div>
          <p className="mt-1 text-sm text-on-surface-variant">
            Recover deleted items for 30 days, schedule organizer reminders, and manage your
            keepsake archive and exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {d.owner && (
            <Link
              to={`${'/weddings/' + d.id}/settings`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
            >
              <Archive className="size-4 text-primary" aria-hidden="true" />
              {isArchived ? 'Manage Archive' : 'Archive Settings'}
            </Link>
          )}
          {!isArchived && editableReminderTypes.length > 0 && (
            <Button onClick={openCreateReminder} className="min-h-10 px-4 py-2">
              <Plus className="size-4" aria-hidden="true" />
              New Reminder
            </Button>
          )}
        </div>
      </div>

      {notice && <Notice tone={notice.tone} text={notice.text} />}

      <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">30-Day Trash</span>
            <Trash2 className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {trashItems.length}
          </p>
          <p className="text-xs text-on-surface-variant">Recoverable items</p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Expiring Soon</span>
            <Clock
              className={`size-5 ${expiringSoon > 0 ? 'text-terracotta' : 'text-accent'}`}
              aria-hidden="true"
            />
          </div>
          <p
            className={`font-headline text-3xl font-semibold tabular-nums md:text-[34px] ${
              expiringSoon > 0 ? 'text-terracotta' : 'text-on-surface'
            }`}
          >
            {expiringSoon}
          </p>
          <p className="text-xs text-on-surface-variant">7 days or fewer left</p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Active Reminders</span>
            <BellRing className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {pendingReminders}
          </p>
          <p className="text-xs text-on-surface-variant">Scheduled by you</p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Storage Used</span>
            <HardDrive className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {d.storage ? formatBytes(usedBytes) : '—'}
          </p>
          <p className="text-xs text-on-surface-variant tabular-nums">
            {d.storage ? `${storagePct}% of ${formatBytes(limitBytes)}` : 'Quota unavailable'}
          </p>
        </article>
      </section>

      <div
        role="tablist"
        aria-label="Wedding Vault sections"
        className="flex flex-wrap gap-2 border-b border-outline-variant pb-3"
      >
        {[
          { id: 'trash', label: `30-Day Trash (${trashItems.length})`, icon: Trash2 },
          { id: 'vault', label: 'Keepsake Vault', icon: Archive },
          { id: 'reminders', label: `Reminders (${reminders.length})`, icon: BellRing },
          { id: 'exports', label: 'Exports', icon: Download },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              tab === id
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
            }`}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'trash' && (
        <div className="space-y-4">
          <section className="flex flex-wrap items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
            <label className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-on-surface-variant"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Search deleted items…"
                className="min-h-10 w-full rounded-lg border border-outline-variant bg-surface py-2 pr-3 pl-9 text-sm text-on-surface focus:border-primary focus:outline-none"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Filter deleted items by type"
              className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="all">All Types</option>
              {Object.entries(trashTypeMeta).map(([key, [label]]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => trashData.refresh()}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-low"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Refresh
            </button>
          </section>

          {trashData.error ? (
            <Notice tone="error" text={trashData.error} />
          ) : !trashData.data ? (
            <p className="text-sm text-on-surface-variant">Loading 30-day trash…</p>
          ) : filteredTrash.length === 0 ? (
            <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
              <Trash2 className="mx-auto size-8 text-primary/70" aria-hidden="true" />
              <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
                {trashItems.length === 0 ? 'Your 30-day trash is clean' : 'No matching items'}
              </h2>
              <p className="mt-1 text-sm text-on-surface-variant">
                {trashItems.length === 0
                  ? 'Deleted ceremonies, tasks, guests, expenses, albums, and photos appear here for 30 days so you can restore them anytime.'
                  : 'Try clearing the search or type filter.'}
              </p>
            </section>
          ) : (
            <section className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
                  <tr>
                    <th className="px-5 py-3.5">Item</th>
                    <th className="px-5 py-3.5">Type</th>
                    <th className="px-5 py-3.5">Deleted On</th>
                    <th className="px-5 py-3.5">Recovery Window</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-sm">
                  {filteredTrash.map((item) => {
                    const [tLabel, tCls] = trashTypeMeta[item.type] || [
                      item.type,
                      'bg-surface-container text-on-surface',
                    ]
                    const left = daysRemaining(item.purgeAt)
                    const urgent = left != null && left <= 7
                    return (
                      <tr key={item.id} className="hover:bg-surface/60">
                        <td className="px-5 py-4 font-semibold text-on-surface">
                          {item.label || `${tLabel} #${String(item.id).slice(-6)}`}
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`inline-block rounded px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${tCls}`}
                          >
                            {tLabel}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-xs text-on-surface-variant tabular-nums">
                          {formatShortDate(item.deletedAt, d.zone)}
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums ${
                              urgent
                                ? 'bg-terracotta-container text-on-terracotta-container'
                                : 'bg-success-container text-on-success-container'
                            }`}
                          >
                            <Clock className="size-3" aria-hidden="true" />
                            {left == null
                              ? '—'
                              : left === 0
                                ? 'Expires today'
                                : `${left} ${left === 1 ? 'day' : 'days'} left`}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Button
                            type="button"
                            disabled={busyId === item.id || isArchived}
                            onClick={() => restoreItem(item)}
                            className="min-h-9 px-3.5 py-1.5 text-xs"
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            {busyId === item.id ? 'Restoring…' : 'Restore'}
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {isArchived && (
                <p className="border-t border-outline-variant bg-surface px-5 py-3 text-xs text-on-surface-variant">
                  Reopen this wedding in Settings to restore items from trash.
                </p>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'vault' && (
        <div className="space-y-6">
          {!isArchived ? (
            <section className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-8 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-accent/50 bg-surface-container-low text-primary">
                <Archive className="size-6" aria-hidden="true" />
              </div>
              <div className="mx-auto max-w-lg space-y-1.5">
                <h2 className="font-headline text-3xl font-semibold text-on-surface">
                  Keepsake Vault Unlocks on Archive
                </h2>
                <p className="text-sm text-on-surface-variant">
                  While your wedding is actively being planned, you can recover deleted items in{' '}
                  <button
                    type="button"
                    onClick={() => setTab('trash')}
                    className="cursor-pointer font-semibold text-primary underline"
                  >
                    30-Day Trash
                  </button>{' '}
                  and schedule reminders. Once the celebrations conclude, archiving freezes your
                  albums, documents, guestbook blessings, and financial summary here.
                </p>
              </div>
              {d.owner && (
                <div className="pt-2">
                  <Link
                    to={`${'/weddings/' + d.id}/settings`}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-outline-variant bg-surface px-4 py-2 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
                  >
                    Open Wedding Settings
                  </Link>
                </div>
              )}
            </section>
          ) : vaultData.error ? (
            <Notice tone="error" text={vaultData.error} />
          ) : !vault ? (
            <p className="text-sm text-on-surface-variant">Loading keepsake vault…</p>
          ) : (
            <div className="space-y-6">
              <section className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-on-surface-variant">Albums</span>
                    <Images className="size-5 text-primary" aria-hidden="true" />
                  </div>
                  <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums">
                    {vault.albums?.length || 0}
                  </p>
                  <p className="text-xs text-on-surface-variant">Preserved collections</p>
                </article>
                <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-on-surface-variant">Documents</span>
                    <FileText className="size-5 text-primary" aria-hidden="true" />
                  </div>
                  <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums">
                    {vault.documents?.length || 0}
                  </p>
                  <p className="text-xs text-on-surface-variant">Contracts &amp; receipts</p>
                </article>
                <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-on-surface-variant">
                      Guestbook Wishes
                    </span>
                    <BookOpen className="size-5 text-primary" aria-hidden="true" />
                  </div>
                  <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums">
                    {vault.wishes?.length || 0}
                  </p>
                  <p className="text-xs text-on-surface-variant">Visible family blessings</p>
                </article>
              </section>

              {vault.finance && (
                <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
                  <h2 className="font-sans text-lg font-semibold text-on-surface">
                    Final Financial Snapshot
                  </h2>
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-lg border border-outline-variant bg-surface p-4">
                      <p className="text-xs text-on-surface-variant">Committed</p>
                      <p className="mt-1 font-headline text-2xl font-semibold text-on-surface tabular-nums">
                        {formatINR(vault.finance.committedPaise)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-outline-variant bg-surface p-4">
                      <p className="text-xs text-on-surface-variant">Paid</p>
                      <p className="mt-1 font-headline text-2xl font-semibold text-primary tabular-nums">
                        {formatINR(vault.finance.paidPaise)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-outline-variant bg-surface p-4">
                      <p className="text-xs text-on-surface-variant">Remaining Due</p>
                      <p className="mt-1 font-headline text-2xl font-semibold text-on-surface tabular-nums">
                        {formatINR(vault.finance.duePaise)}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-sans text-lg font-semibold text-on-surface">
                    Guestbook Blessings
                  </h2>
                  <span className="text-xs text-on-surface-variant tabular-nums">
                    {vault.wishes?.length || 0} saved
                  </span>
                </div>
                {!vault.wishes?.length ? (
                  <p className="mt-3 text-sm text-on-surface-variant">
                    No guestbook wishes were recorded for this wedding.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {vault.wishes.map((w) => (
                      <article
                        key={w.id}
                        className="rounded-lg border border-outline-variant bg-surface p-4"
                      >
                        <p className="text-sm leading-relaxed text-on-surface">{w.body}</p>
                        <p className="mt-2 text-[11px] text-on-surface-variant tabular-nums">
                          {formatShortDate(w.createdAt, d.zone)}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
                <h2 className="font-sans text-lg font-semibold text-on-surface">
                  Ready Archive Reports
                </h2>
                {!vault.reports?.length ? (
                  <p className="mt-2 text-sm text-on-surface-variant">
                    No completed export reports are currently available. Queue one from the Exports
                    tab.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-outline-variant">
                    {vault.reports.map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-on-surface">{r.kind}</p>
                          <p className="text-xs text-on-surface-variant tabular-nums">
                            Expires {formatShortDate(r.expiresAt, d.zone)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => checkExportJob({ ...r, title: r.kind })}
                          className="min-h-9 px-3.5 py-1.5 text-xs"
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                          Download
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {tab === 'reminders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-on-surface-variant">
              Personal reminders linked to ceremonies, tasks, expenses, and vendors.
            </p>
            {!isArchived && editableReminderTypes.length > 0 && (
              <Button onClick={openCreateReminder} className="min-h-9 px-3.5 py-1.5 text-xs">
                <Plus className="size-3.5" aria-hidden="true" />
                Add Reminder
              </Button>
            )}
          </div>

          {remindersData.error ? (
            <Notice tone="error" text={remindersData.error} />
          ) : !remindersData.data ? (
            <p className="text-sm text-on-surface-variant">Loading reminders…</p>
          ) : reminders.length === 0 ? (
            <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
              <BellRing className="mx-auto size-8 text-primary/70" aria-hidden="true" />
              <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
                No reminders scheduled
              </h2>
              <p className="mt-1 text-sm text-on-surface-variant">
                Set alerts for vendor follow-ups, payment deadlines, or ceremony rehearsals.
              </p>
              {!isArchived && editableReminderTypes.length > 0 && (
                <Button onClick={openCreateReminder} className="mt-5">
                  <Plus className="size-4" aria-hidden="true" />
                  Schedule First Reminder
                </Button>
              )}
            </section>
          ) : (
            <section className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
                  <tr>
                    <th className="px-5 py-3.5">Target</th>
                    <th className="px-5 py-3.5">Recipients</th>
                    <th className="px-5 py-3.5">Due At</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-sm">
                  {reminders.map((r) => (
                    <tr key={r.id} className="hover:bg-surface/60">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-on-surface">
                          {targetName(r.targetType, r.targetId)}
                        </p>
                        <p className="text-xs text-on-surface-variant">
                          {reminderTypeLabels[r.targetType] || r.targetType}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-xs text-on-surface-variant">
                        {(r.recipientIds || [])
                          .map(
                            (uid) =>
                              membersByUserId.get(String(uid))?.name ||
                              `Member #${String(uid).slice(-5)}`,
                          )
                          .join(', ') || '—'}
                      </td>
                      <td className="px-5 py-4 text-xs text-on-surface-variant tabular-nums">
                        {formatShortDate(r.dueAt, d.zone)}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-block rounded px-2.5 py-0.5 text-xs font-semibold capitalize ${
                            r.status === 'pending'
                              ? 'bg-warning-container text-on-warning-container'
                              : r.status === 'sent'
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-surface-container text-on-surface-variant'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-3 whitespace-nowrap">
                          {!isArchived && r.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => openEditReminder(r)}
                              className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                            >
                              Edit
                            </button>
                          )}
                          {!isArchived && (
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => deleteReminder(r)}
                              className="cursor-pointer text-xs font-semibold text-error hover:underline"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {tab === 'exports' && (
        <div className="space-y-6">
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {exportCatalog.map((exp) => {
              const allowed = exp.ownerOnly
                ? d.owner
                : !exp.module || d.enabledModules?.includes(exp.module)
              return (
                <article
                  key={exp.kind}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
                >
                  <div>
                    <h2 className="font-sans text-base font-semibold text-on-surface">
                      {exp.title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                      {exp.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-medium text-on-surface-variant">
                      {exp.ownerOnly ? 'Owner only' : 'Respects access permissions'}
                    </span>
                    <Button
                      type="button"
                      disabled={!allowed || exportBusy === exp.kind}
                      onClick={() => requestExport(exp.kind, exp.title)}
                      className="min-h-9 px-3.5 py-1.5 text-xs"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      {exportBusy === exp.kind ? 'Queueing…' : 'Request Export'}
                    </Button>
                  </div>
                </article>
              )
            })}
          </section>

          <p className="rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 text-xs text-on-surface-variant">
            Export files are generated asynchronously by the background worker and require object
            storage to be configured before downloading signed files.
          </p>

          {exportJobs.length > 0 && (
            <section className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
                  <tr>
                    <th className="px-5 py-3">Export</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Requested</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-sm">
                  {exportJobs.map((job) => (
                    <tr key={job.id}>
                      <td className="px-5 py-3.5 font-semibold text-on-surface">{job.title}</td>
                      <td className="px-5 py-3.5">
                        <span className="inline-block rounded bg-surface-container px-2.5 py-0.5 text-xs font-semibold capitalize text-on-surface">
                          {job.state}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-on-surface-variant tabular-nums">
                        {formatShortDate(job.requestedAt, d.zone)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          disabled={busyId === job.id}
                          onClick={() => checkExportJob(job)}
                          className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                        >
                          {job.available ? 'Download' : 'Check Status'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      <Drawer
        open={remOpen}
        title={editingRem ? 'Edit Reminder' : 'New Reminder'}
        subtitle="Schedule a personal reminder tied to a ceremony, task, expense, or vendor."
        onClose={() => setRemOpen(false)}
      >
        <form onSubmit={saveReminder} className="flex flex-col gap-4">
          <fieldset disabled={remBusy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Record Type
              <select
                className="field"
                disabled={Boolean(editingRem)}
                value={remType}
                onChange={(e) => {
                  const nextType = e.target.value
                  setRemType(nextType)
                  setRemTargetId(targetsByType[nextType]?.[0]?.id || '')
                }}
              >
                {(editingRem ? [editingRem.targetType] : editableReminderTypes).map((t) => (
                  <option key={t} value={t}>
                    {reminderTypeLabels[t] || t}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-on-surface">
              Linked Item
              <select
                className="field"
                required
                disabled={Boolean(editingRem)}
                value={remTargetId}
                onChange={(e) => setRemTargetId(e.target.value)}
              >
                <option value="">Select item…</option>
                {(targetsByType[remType] || []).map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-on-surface">
              Remind At
              <input
                type="datetime-local"
                required
                className="field"
                value={remDueAt}
                onChange={(e) => setRemDueAt(e.target.value)}
              />
            </label>

            <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3.5">
              <span className="text-xs font-semibold text-on-surface">Recipients</span>
              {members.length === 0 ? (
                <p className="text-xs text-on-surface-variant">Loading team members…</p>
              ) : (
                <div className="space-y-2">
                  {members.map((m) => {
                    const uid = String(m.userId)
                    const checked = remRecipients.includes(uid)
                    return (
                      <label
                        key={uid}
                        className="flex cursor-pointer items-center gap-2.5 text-sm text-on-surface"
                      >
                        <input
                          type="checkbox"
                          className="size-4 rounded border-outline text-primary focus:ring-primary"
                          checked={checked}
                          onChange={(e) =>
                            setRemRecipients((prev) =>
                              e.target.checked ? [...prev, uid] : prev.filter((id) => id !== uid),
                            )
                          }
                        />
                        <span>{m.name}</span>
                        <span className="text-xs capitalize text-on-surface-variant">
                          ({m.role})
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          </fieldset>

          <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
            {editingRem ? (
              <button
                type="button"
                disabled={remBusy}
                onClick={() => deleteReminder(editingRem)}
                className="cursor-pointer text-xs font-semibold text-error hover:underline"
              >
                Remove Reminder
              </button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={remBusy}>
              {editingRem ? 'Save Reminder' : 'Schedule Reminder'}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  )
}

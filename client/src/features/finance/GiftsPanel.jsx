import { useMemo, useState } from 'react'
import {
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  Gift,
  Lock,
  Mail,
  Plus,
  Search,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAllData, useRequest } from '../weddings/api'
import { Drawer, Notice, formatINR, sideLabels } from '../planning/shared'

export default function GiftsPanel({ d }) {
  const base = 'weddings/' + d.id
  const giftsData = useAllData(base + '/gifts?limit=100')
  const partiesData = useAllData(
    d.enabledModules?.includes('guests') ? base + '/parties?limit=100' : '',
  )
  const perm = d.permissions?.gifts || 'none'
  const canEdit = d.owner || ['edit', 'manage'].includes(perm)
  const canManage = d.owner || perm === 'manage'
  const canExport = d.owner || d.exports?.includes('gifts')
  const allowedGiftSides = ['bride', 'groom'].includes(d.side) ? [d.side] : []

  const membersData = useAllData(canEdit || d.teamAdmin ? base + '/members?limit=100' : '')
  const request = useRequest()

  const [search, setSearch] = useState('')
  const [sideFilter, setSideFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [partyId, setPartyId] = useState('')
  const [recipientId, setRecipientId] = useState('')
  const [side, setSide] = useState(allowedGiftSides[0] || 'bride')
  const [amountRupees, setAmountRupees] = useState('')
  const [item, setItem] = useState('')
  const [thanked, setThanked] = useState(false)

  const gifts = giftsData.data || []
  const parties = partiesData.data || []
  const members = membersData.data || []

  const partiesById = useMemo(() => new Map(parties.map((p) => [p.id, p])), [parties])
  const membersByUserId = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return gifts.filter((g) => {
      if (sideFilter !== 'all' && g.side !== sideFilter) return false
      if (typeFilter === 'cash' && !g.amountPaise) return false
      if (typeFilter === 'physical' && !g.item) return false
      if (statusFilter === 'thanked' && !g.thanked) return false
      if (statusFilter === 'pending' && g.thanked) return false
      if (q) {
        const partyName = g.partyId ? partiesById.get(String(g.partyId))?.displayName || '' : ''
        const recipientName = membersByUserId.get(String(g.recipientId))?.name || ''
        if (!`${partyName} ${recipientName} ${g.item || ''}`.toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [gifts, sideFilter, typeFilter, statusFilter, search, partiesById, membersByUserId])

  const totalCashPaise = gifts.reduce((sum, g) => sum + (g.amountPaise || 0), 0)
  const pendingThanks = gifts.filter((g) => !g.thanked).length

  function openCreate() {
    setEditing(null)
    setPartyId('')
    setRecipientId(members[0]?.userId || '')
    setSide(allowedGiftSides[0] || 'bride')
    setAmountRupees('')
    setItem('')
    setThanked(false)
    setDrawerOpen(true)
  }

  function openEdit(g) {
    setEditing(g)
    setPartyId(g.partyId ? String(g.partyId) : '')
    setRecipientId(g.recipientId ? String(g.recipientId) : '')
    setSide(g.side || allowedGiftSides[0] || 'bride')
    setAmountRupees(g.amountPaise != null ? String(g.amountPaise / 100) : '')
    setItem(g.item || '')
    setThanked(Boolean(g.thanked))
    setDrawerOpen(true)
  }

  async function saveGift(e) {
    e.preventDefault()
    if (!amountRupees && !item.trim()) {
      setNotice({ tone: 'error', text: 'Enter a cash shagun amount or a gift item description.' })
      return
    }
    if (!recipientId) {
      setNotice({ tone: 'error', text: 'Select a recipient organizer.' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        partyId: partyId || null,
        recipientId,
        side,
        thanked,
        item: item.trim() ? item.trim() : null,
        amountPaise: amountRupees ? Math.round(Number(amountRupees) * 100) : null,
      }
      if (editing) {
        await request(`${base}/gifts/${editing.id}`, 'PATCH', payload, editing.revision)
      } else {
        await request(`${base}/gifts`, 'POST', payload)
      }
      giftsData.refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: editing ? 'Record updated.' : 'Shagun / gift recorded.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function toggleThanked(g) {
    if (!canEdit) return
    setBusy(true)
    setNotice(null)
    try {
      await request(`${base}/gifts/${g.id}`, 'PATCH', { thanked: !g.thanked }, g.revision)
      giftsData.refresh()
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function deleteGift(g) {
    if (!window.confirm('Delete this shagun / gift entry?')) return
    setBusy(true)
    setNotice(null)
    try {
      await request(`${base}/gifts/${g.id}`, 'DELETE', undefined, g.revision)
      giftsData.refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: 'Entry removed.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function exportLedger() {
    setBusy(true)
    setNotice(null)
    try {
      const rows = await request(`${base}/gifts/export`)
      const csvRows = [
        ['Family', 'Recipient', 'Side', 'Amount (INR)', 'Item', 'Thanked'].join(','),
        ...(rows || []).map((g) => {
          const family = partiesById.get(String(g.partyId))?.displayName || ''
          const recipient = membersByUserId.get(String(g.recipientId))?.name || ''
          const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`
          return [
            esc(family),
            esc(recipient),
            esc(g.side),
            g.amountPaise != null ? (g.amountPaise / 100).toFixed(2) : '',
            esc(g.item || ''),
            g.thanked ? 'Yes' : 'No',
          ].join(',')
        }),
      ].join('\n')
      const blob = new Blob([csvRows], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'shagun-gifts-ledger.csv'
      a.click()
      URL.revokeObjectURL(url)
      setNotice({ tone: 'success', text: 'Shagun ledger exported as CSV.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
              Shagun &amp; Gifts
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container px-2.5 py-1 text-xs font-semibold text-on-surface">
              <Lock className="size-3.5 text-primary" aria-hidden="true" />
              Private Ledger
            </span>
          </div>
          <p className="mt-1 text-sm text-on-surface-variant">
            Private per family side — only authorized family members can view these records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canExport && (
            <button
              type="button"
              disabled={busy}
              onClick={exportLedger}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
            >
              <Download className="size-4 text-primary" aria-hidden="true" />
              Export Ledger
            </button>
          )}
          {canEdit && allowedGiftSides.length > 0 && (
            <Button onClick={openCreate} className="min-h-10 px-4 py-2">
              <Plus className="size-4" aria-hidden="true" />
              Record Gift
            </Button>
          )}
        </div>
      </div>

      {notice && <Notice tone={notice.tone} text={notice.text} />}

      {allowedGiftSides.length === 0 && (
        <Notice
          tone="success"
          text="Your role is Joint. Shagun & Gifts entries are strictly private to Bride's Side or Groom's Side organizers — invite or switch to a family-side organizer to record gifts."
        />
      )}

      <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Total Cash Shagun</span>
            <Banknote className="size-5 text-accent" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {formatINR(totalCashPaise)}
          </p>
          <p className="text-xs text-on-surface-variant">Across cash envelopes &amp; transfers</p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">Gifts Recorded</span>
            <Gift className="size-5 text-primary" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-surface tabular-nums md:text-[34px]">
            {gifts.length}
          </p>
          <p className="text-xs text-on-surface-variant">Cash shagun &amp; physical keepsakes</p>
        </article>

        <article className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">
              Thank-You Notes Pending
            </span>
            <Mail className="size-5 text-terracotta" aria-hidden="true" />
          </div>
          <p className="font-headline text-3xl font-semibold text-on-terracotta-container tabular-nums md:text-[34px]">
            {pendingThanks}
          </p>
          <p className="text-xs text-on-surface-variant">Click status pill below to mark sent</p>
        </article>
      </section>

      <section className="flex flex-col justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 xl:flex-row xl:items-center">
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-on-surface-variant"
              aria-hidden="true"
            />
            <input
              type="search"
              placeholder="Search guest family, recipient, or gift item…"
              className="min-h-10 w-full rounded-lg border border-outline-variant bg-surface py-2 pr-3 pl-9 text-sm text-on-surface focus:border-primary focus:outline-none"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-outline-variant bg-surface p-1">
            {[
              ['all', 'All Sides'],
              ['bride', "Bride's Side"],
              ['groom', "Groom's Side"],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSideFilter(id)}
                className={`cursor-pointer rounded px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  sideFilter === id
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <select
            aria-label="Filter by gift type"
            className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="all">All Types</option>
            <option value="cash">Cash Shagun</option>
            <option value="physical">Physical Gifts</option>
          </select>
          <select
            aria-label="Filter by thank-you status"
            className="min-h-10 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs font-semibold text-on-surface"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="thanked">Thanked</option>
            <option value="pending">Pending Thank-You</option>
          </select>
        </div>
      </section>

      {giftsData.error ? (
        <Notice tone="error" text={giftsData.error} />
      ) : !giftsData.data ? (
        <p className="text-sm text-on-surface-variant">Loading shagun &amp; gifts…</p>
      ) : filtered.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <Gift className="mx-auto size-8 text-primary/70" aria-hidden="true" />
          <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
            No shagun or gifts recorded yet
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Keep a calm, private ledger of cash envelopes and keepsakes for thank-you notes.
          </p>
        </section>
      ) : (
        <section className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
          <div className="flex items-center justify-between gap-4 border-b border-outline-variant px-6 py-4">
            <h2 className="font-sans text-lg font-semibold text-on-surface">
              Recorded Shagun &amp; Gifts
            </h2>
            <span className="rounded bg-surface-container px-2.5 py-1 text-xs font-semibold text-on-surface tabular-nums">
              {filtered.length} {filtered.length === 1 ? 'Entry' : 'Entries'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 pr-3 pl-6">Guest / Family</th>
                  <th className="px-3 py-3">Recipient</th>
                  <th className="px-3 py-3">Family Side</th>
                  <th className="px-3 py-3">Cash / Gift Item</th>
                  <th className="px-3 py-3">Thank-You Status</th>
                  <th className="py-3 pr-6 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant text-sm">
                {filtered.map((g) => {
                  const party = g.partyId ? partiesById.get(String(g.partyId)) : null
                  const recipient = membersByUserId.get(String(g.recipientId))
                  return (
                    <tr key={g.id} className="hover:bg-surface-container-low/50">
                      <td className="py-4 pr-3 pl-6 font-semibold text-on-surface">
                        {party?.displayName || 'Unlinked guest'}
                      </td>
                      <td className="px-3 py-4 text-on-surface-variant">
                        {recipient?.name || 'Team member'}
                      </td>
                      <td className="px-3 py-4">
                        <span
                          className={`inline-block rounded px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                            g.side === 'bride'
                              ? 'bg-warning-container text-on-warning-container'
                              : 'bg-surface-container text-on-surface'
                          }`}
                        >
                          {sideLabels[g.side] || g.side}
                        </span>
                      </td>
                      <td className="px-3 py-4">
                        {g.amountPaise != null && (
                          <p className="font-semibold text-on-surface tabular-nums">
                            {formatINR(g.amountPaise)}
                          </p>
                        )}
                        {g.item && <p className="text-xs text-on-surface-variant">{g.item}</p>}
                      </td>
                      <td className="px-3 py-4">
                        <button
                          type="button"
                          disabled={!canEdit || busy}
                          onClick={() => toggleThanked(g)}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap disabled:cursor-default ${
                            g.thanked
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {g.thanked ? (
                            <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          ) : (
                            <Clock className="size-3.5" aria-hidden="true" />
                          )}
                          {g.thanked ? 'Thanked' : 'Pending'}
                        </button>
                      </td>
                      <td className="py-4 pr-6 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(g)}
                          className="cursor-pointer rounded-lg border border-outline-variant px-2.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-low"
                        >
                          {canEdit ? 'Edit' : 'View'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Drawer
        open={drawerOpen}
        title={editing ? 'Edit Shagun or Gift' : 'Record Shagun or Gift'}
        subtitle="Provide a cash amount, a gift item description, or both."
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={saveGift} className="flex flex-col gap-4">
          <fieldset disabled={!canEdit || busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Guest Family (optional)
              <select
                className="field"
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
              >
                <option value="">Unlinked / direct gift</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Recipient
                <select
                  required
                  className="field"
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value)}
                >
                  <option value="">Select organizer</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Family Side
                <select
                  required
                  className="field"
                  value={side}
                  onChange={(e) => setSide(e.target.value)}
                >
                  {allowedGiftSides.map((s) => (
                    <option key={s} value={s}>
                      {sideLabels[s]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="text-xs font-semibold text-on-surface">
              Cash Shagun Amount (₹, optional)
              <input
                type="number"
                min="1"
                step="0.01"
                placeholder="11000"
                className="field tabular-nums"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
              />
            </label>

            <label className="text-xs font-semibold text-on-surface">
              Gift Item (optional)
              <input
                type="text"
                maxLength={150}
                placeholder="e.g., Silver pooja thali, Gold coin"
                className="field"
                value={item}
                onChange={(e) => setItem(e.target.value)}
              />
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-on-surface">
              <input
                type="checkbox"
                checked={thanked}
                onChange={(e) => setThanked(e.target.checked)}
                className="size-4 rounded border-outline text-primary focus:ring-primary"
              />
              Thank-you note sent
            </label>
          </fieldset>

          {canEdit && (
            <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
              {editing && canManage ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => deleteGift(editing)}
                  className="cursor-pointer text-xs font-semibold text-error hover:underline"
                >
                  Delete Entry
                </button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={busy}>
                {editing ? 'Save Changes' : 'Save Gift'}
              </Button>
            </div>
          )}
        </form>
      </Drawer>
    </div>
  )
}

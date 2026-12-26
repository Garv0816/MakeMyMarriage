import { useMemo, useState } from 'react'
import { Phone, Plus, Search, Store } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useData, useRequest } from '../weddings/api'
import { Drawer, Notice, formatINR } from './shared'

const categoryPresets = [
  'Venue',
  'Catering',
  'Photography & Film',
  'Decor & Florals',
  'Mehendi Artist',
  'Makeup & Hair',
  'Music & DJ',
  'Priest / Pandit',
  'Transport',
  'Invitations',
]

const statusOptions = ['enquiry', 'shortlisted', 'booked', 'completed', 'cancelled']
const statusBadge = {
  enquiry: 'bg-surface-container text-on-surface-variant',
  shortlisted: 'bg-warning-container text-on-warning-container',
  booked: 'bg-success-container text-on-success-container',
  completed: 'bg-primary-container text-on-primary-container',
  cancelled: 'bg-error-container text-on-error-container',
}

export default function VendorsPanel({ d }) {
  const base = 'weddings/' + d.id
  const vendorsData = useData(base + '/vendors?limit=100')
  const eventsData = useData(d.enabledModules?.includes('events') ? base + '/events?limit=100' : '')
  const request = useRequest()

  const perm = d.permissions?.vendors || 'none'
  const canEdit = d.owner || ['edit', 'manage'].includes(perm)
  const canManage = d.owner || perm === 'manage'

  const [categoryFilter, setCategoryFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState(null)

  const [name, setName] = useState('')
  const [category, setCategory] = useState('Catering')
  const [contact, setContact] = useState('')
  const [status, setStatus] = useState('enquiry')
  const [agreedRupees, setAgreedRupees] = useState('')
  const [eventIds, setEventIds] = useState([])
  const [notes, setNotes] = useState('')

  const eventsById = useMemo(() => {
    const map = new Map()
    for (const ev of eventsData.data || []) map.set(ev.id, ev)
    return map
  }, [eventsData.data])

  const allVendors = vendorsData.data || []
  const categories = useMemo(() => {
    const set = new Set()
    for (const v of allVendors) if (v.category) set.add(v.category)
    return [...set].sort()
  }, [allVendors])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allVendors.filter((v) => {
      if (categoryFilter !== 'all' && v.category !== categoryFilter) return false
      if (q && !`${v.name} ${v.category} ${v.contact || ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [allVendors, categoryFilter, search])

  const bookedTotal = allVendors
    .filter((v) => ['booked', 'completed'].includes(v.status))
    .reduce((sum, v) => sum + (v.agreedPaise || 0), 0)

  function openCreate() {
    setEditing(null)
    setName('')
    setCategory('Catering')
    setContact('')
    setStatus('enquiry')
    setAgreedRupees('')
    setEventIds([])
    setNotes('')
    setDrawerOpen(true)
  }

  function openEdit(v) {
    setEditing(v)
    setName(v.name || '')
    setCategory(v.category || 'Catering')
    setContact(v.contact || '')
    setStatus(v.status || 'enquiry')
    setAgreedRupees(v.agreedPaise != null ? String(v.agreedPaise / 100) : '')
    setEventIds(v.eventIds || [])
    setNotes(v.notes || '')
    setDrawerOpen(true)
  }

  function toggleEvent(id) {
    setEventIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function saveVendor(e) {
    e.preventDefault()
    if (!name.trim() || !category.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        name: name.trim(),
        category: category.trim(),
        contact: contact.trim(),
        status,
        eventIds,
        notes,
        ...(agreedRupees !== '' && {
          agreedPaise: Math.round(Number(agreedRupees) * 100),
        }),
      }
      if (editing) {
        await request(base + '/vendors/' + editing.id, 'PATCH', payload, editing.revision)
      } else {
        await request(base + '/vendors', 'POST', payload)
      }
      vendorsData.refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: editing ? 'Vendor updated.' : 'Vendor added.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function removeVendor(v) {
    if (!window.confirm(`Remove vendor "${v.name}"?`)) return
    setBusy(true)
    setNotice(null)
    try {
      await request(base + '/vendors/' + v.id, 'DELETE', undefined, v.revision)
      vendorsData.refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: 'Vendor removed.' })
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
          <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
            Vendors
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant tabular-nums">
            {allVendors.length} vendors tracked
            {bookedTotal > 0 ? ` · ${formatINR(bookedTotal)} booked` : ''}
          </p>
        </div>

        {canEdit && (
          <Button onClick={openCreate} className="min-h-10 self-start px-4 py-2 sm:self-auto">
            <Plus className="size-4" aria-hidden="true" />
            Add Vendor
          </Button>
        )}
      </div>

      {notice && <Notice text={notice.text} tone={notice.tone} />}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              categoryFilter === 'all'
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                categoryFilter === cat
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <label className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-on-surface-variant"
            aria-hidden="true"
          />
          <input
            type="search"
            placeholder="Search vendors…"
            className="min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-1.5 pr-3 pl-9 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>

      {vendorsData.error ? (
        <Notice tone="error" text={vendorsData.error} />
      ) : !vendorsData.data ? (
        <p className="text-sm text-on-surface-variant">Loading vendors…</p>
      ) : filtered.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <Store className="mx-auto size-8 text-primary/70" aria-hidden="true" />
          <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
            No vendors added yet
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Keep caterers, decorators, photographers, and artists organized with quotes and status.
          </p>
          {canEdit && (
            <Button onClick={openCreate} className="mt-5">
              <Plus className="size-4" aria-hidden="true" />
              Add First Vendor
            </Button>
          )}
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((v) => {
            const linked = (v.eventIds || []).map((id) => eventsById.get(id)?.name).filter(Boolean)
            return (
              <article
                key={v.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 transition-colors hover:border-primary/40"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container">
                      {v.category}
                    </span>
                    <span
                      className={`rounded px-2.5 py-0.5 text-xs font-semibold capitalize ${
                        statusBadge[v.status] || statusBadge.enquiry
                      }`}
                    >
                      {v.status}
                    </span>
                  </div>
                  <h2 className="pt-1 font-headline text-2xl leading-tight font-semibold text-on-surface">
                    {v.name}
                  </h2>
                  {v.contact && (
                    <p className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{v.contact}</span>
                    </p>
                  )}
                  {linked.length > 0 && (
                    <p className="text-xs text-on-surface-variant">{linked.join(' · ')}</p>
                  )}
                </div>

                <footer className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
                  <span className="font-headline text-xl font-semibold text-on-surface tabular-nums">
                    {formatINR(v.agreedPaise)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEdit(v)}
                    className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                  >
                    {canEdit ? 'Manage' : 'View'}
                  </button>
                </footer>
              </article>
            )
          })}
        </section>
      )}

      <Drawer
        open={drawerOpen}
        title={editing ? (canEdit ? 'Edit Vendor' : editing.name) : 'Add Vendor'}
        subtitle="Store quotes, contacts, and assigned ceremonies."
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={saveVendor} className="flex flex-col gap-4">
          <fieldset disabled={!canEdit || busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Vendor Name
              <input
                type="text"
                required
                maxLength={150}
                placeholder="e.g., Royal Spice Catering"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Category
                <input
                  type="text"
                  required
                  list="vendor-categories"
                  maxLength={150}
                  className="field"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
                <datalist id="vendor-categories">
                  {categoryPresets.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Booking Status
                <select
                  className="field capitalize"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {statusOptions.map((s) => (
                    <option key={s} value={s} className="capitalize">
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="text-xs font-semibold text-on-surface">
              Contact Details
              <input
                type="text"
                maxLength={300}
                placeholder="Phone number, email, or contact person"
                className="field"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
              />
            </label>

            <label className="text-xs font-semibold text-on-surface">
              Agreed Amount (₹, optional)
              <input
                type="number"
                min="0"
                step="1"
                placeholder="250000"
                className="field tabular-nums"
                value={agreedRupees}
                onChange={(e) => setAgreedRupees(e.target.value)}
              />
            </label>

            {(eventsData.data?.length || 0) > 0 && (
              <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3.5">
                <span className="text-xs font-semibold text-on-surface">Assigned Ceremonies</span>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {eventsData.data.map((ev) => (
                    <label
                      key={ev.id}
                      className="flex cursor-pointer items-center gap-2 text-sm text-on-surface"
                    >
                      <input
                        type="checkbox"
                        checked={eventIds.includes(ev.id)}
                        onChange={() => toggleEvent(ev.id)}
                        className="size-4 rounded border-outline text-primary focus:ring-primary"
                      />
                      <span className="truncate">{ev.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <label className="text-xs font-semibold text-on-surface">
              Notes (optional)
              <textarea
                rows={3}
                maxLength={4000}
                placeholder="Payment schedule, package inclusions, arrival notes…"
                className="field resize-y"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </fieldset>

          {canEdit && (
            <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
              {editing && canManage ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeVendor(editing)}
                  className="cursor-pointer text-xs font-semibold text-error hover:underline"
                >
                  Delete Vendor
                </button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={busy}>
                {editing ? 'Save Changes' : 'Add Vendor'}
              </Button>
            </div>
          )}
        </form>
      </Drawer>
    </div>
  )
}

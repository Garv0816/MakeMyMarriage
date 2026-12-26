import { useState, useMemo } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  Send,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useData, useRequest } from '../weddings/api'
import {
  Drawer,
  Notice,
  allowedSides,
  eventStatusBadge,
  formatDate,
  formatShortDate,
  formatTime,
  sideBadgeClass,
  sideLabels,
  toIsoFromLocal,
  toLocalDateTimeInput,
} from './shared'

const ceremonyPresets = [
  'Haldi',
  'Mehendi',
  'Sangeet',
  'Engagement',
  'Wedding Ceremony',
  'Reception',
  'Cocktail',
  'Pheras',
]

function TimelineSection({ base, eventId, canEdit, canManage, zone }) {
  const timeline = useData(base + '/events/' + eventId + '/timeline?limit=100')
  const request = useRequest()
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('')
  const [guestVisible, setGuestVisible] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function addItem(e) {
    e.preventDefault()
    if (!title.trim()) return
    setBusy(true)
    setErr('')
    try {
      const nextOrder = timeline.data?.length || 0
      await request(base + '/events/' + eventId + '/timeline', 'POST', {
        title: title.trim(),
        order: nextOrder,
        startAt: toIsoFromLocal(time),
        guestVisible,
      })
      setTitle('')
      setTime('')
      timeline.refresh()
    } catch (error) {
      setErr(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function removeItem(item) {
    setBusy(true)
    setErr('')
    try {
      await request(
        base + '/events/' + eventId + '/timeline/' + item.id,
        'DELETE',
        undefined,
        item.revision,
      )
      timeline.refresh()
    } catch (error) {
      setErr(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 space-y-3 border-t border-outline-variant pt-5">
      <div>
        <h3 className="font-sans text-sm font-semibold text-on-surface">Ceremony Run-of-Show</h3>
        <p className="text-xs text-on-surface-variant">
          Optional sub-schedule shown inside the ceremony timeline.
        </p>
      </div>
      {err && <Notice tone="error" text={err} />}
      {!timeline.data ? (
        <p className="text-xs text-on-surface-variant">{timeline.error || 'Loading schedule…'}</p>
      ) : timeline.data.length === 0 ? (
        <p className="text-xs text-on-surface-variant">No run-of-show entries yet.</p>
      ) : (
        <ul className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface">
          {timeline.data.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-on-surface">{item.title}</p>
                <p className="text-xs text-on-surface-variant">
                  {item.startAt ? formatTime(item.startAt, zone) : 'Time TBD'}
                  {item.guestVisible ? ' · Visible to guests' : ' · Organizers only'}
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeItem(item)}
                  aria-label="Remove timeline item"
                  className="cursor-pointer rounded p-1.5 text-on-surface-variant hover:bg-error-container hover:text-on-error-container"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={addItem} className="space-y-2.5 rounded-lg bg-surface-container-low p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="e.g., Baraat Arrival"
              className="field mt-0"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              type="datetime-local"
              className="field mt-0"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-on-surface">
              <input
                type="checkbox"
                checked={guestVisible}
                onChange={(e) => setGuestVisible(e.target.checked)}
                className="size-4 rounded border-outline text-primary focus:ring-primary"
              />
              Visible to guests
            </label>
            <Button
              type="submit"
              disabled={busy || !title.trim()}
              className="min-h-9 px-3 py-1.5 text-xs"
            >
              Add Step
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

export default function EventsPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const eventsData = useData(base + '/events?limit=100')
  const venuesData = useData(base + '/venues?limit=100')
  const request = useRequest()

  const perm = d.permissions?.events || 'none'
  const writableSides = allowedSides(d.side)
  const canEdit = d.owner || ['edit', 'manage'].includes(perm)
  const canManage = d.owner || perm === 'manage'

  const [view, setView] = useState('cards')
  const [sideFilter, setSideFilter] = useState('all')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  // Event form state
  const [name, setName] = useState('')
  const [type, setType] = useState('Wedding Ceremony')
  const [side, setSide] = useState(d.side === 'joint' ? 'joint' : d.side)
  const [startAt, setStartAt] = useState('')
  const [endAt, setEndAt] = useState('')
  const [venueId, setVenueId] = useState('')
  const [capacity, setCapacity] = useState('')
  const [dressTheme, setDressTheme] = useState('')
  const [main, setMain] = useState(false)

  // Inline venue creator inside drawer
  const [addingVenue, setAddingVenue] = useState(false)
  const [venueName, setVenueName] = useState('')
  const [venueAddress, setVenueAddress] = useState('')
  const [venueMapsUrl, setVenueMapsUrl] = useState('')

  const venuesById = useMemo(() => {
    const map = new Map()
    for (const v of venuesData.data || []) map.set(v.id, v)
    return map
  }, [venuesData.data])

  const filteredEvents = useMemo(() => {
    const rows = eventsData.data || []
    if (sideFilter === 'all') return rows
    return rows.filter((e) => e.side === sideFilter)
  }, [eventsData.data, sideFilter])

  function openCreate() {
    setEditing(null)
    setName('')
    setType('Haldi')
    setSide(d.side === 'joint' ? 'joint' : d.side)
    setStartAt('')
    setEndAt('')
    setVenueId('')
    setCapacity('')
    setDressTheme('')
    setMain(false)
    setAddingVenue(false)
    setDrawerOpen(true)
  }

  function openEdit(event) {
    setEditing(event)
    setName(event.name || '')
    setType(event.type || 'Wedding Ceremony')
    setSide(event.side || 'joint')
    setStartAt(toLocalDateTimeInput(event.startAt))
    setEndAt(toLocalDateTimeInput(event.endAt))
    setVenueId(event.venueId || '')
    setCapacity(event.capacity ?? '')
    setDressTheme(event.dress?.theme || '')
    setMain(Boolean(event.main))
    setAddingVenue(false)
    setDrawerOpen(true)
  }

  async function saveVenue() {
    if (!venueName.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        name: venueName.trim(),
        ...(venueAddress.trim() && { address: venueAddress.trim() }),
        ...(venueMapsUrl.trim() && { mapsUrl: venueMapsUrl.trim() }),
      }
      const created = await request(base + '/venues', 'POST', payload)
      await venuesData.refresh()
      setVenueId(created.id)
      setVenueName('')
      setVenueAddress('')
      setVenueMapsUrl('')
      setAddingVenue(false)
      setNotice({ tone: 'success', text: 'Venue added and selected.' })
    } catch (e) {
      setNotice({ tone: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  async function saveEvent(publishAfter = false) {
    if (!name.trim() || !type.trim()) {
      setNotice({ tone: 'error', text: 'Enter both ceremony name and type.' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        name: name.trim(),
        type: type.trim(),
        side,
        startAt: toIsoFromLocal(startAt),
        endAt: toIsoFromLocal(endAt),
        venueId: venueId || null,
        capacity: capacity !== '' ? Number(capacity) : null,
        dress: dressTheme.trim() ? { theme: dressTheme.trim() } : {},
        main,
      }
      let saved
      if (editing) {
        saved = await request(base + '/events/' + editing.id, 'PATCH', payload, editing.revision)
      } else {
        saved = await request(base + '/events', 'POST', payload)
      }
      if (publishAfter && !saved.published && canManage) {
        await request(base + '/events/' + saved.id + '/publish', 'POST', {}, saved.revision)
      }
      eventsData.refresh()
      refresh()
      setDrawerOpen(false)
      setNotice({
        tone: 'success',
        text: publishAfter
          ? 'Ceremony saved and published.'
          : editing
            ? 'Ceremony updated.'
            : 'Ceremony created as draft.',
      })
    } catch (e) {
      setNotice({ tone: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  async function runAction(event, action) {
    if (
      action === 'cancel' &&
      !window.confirm(`Cancel "${event.name}"? Reminders for this ceremony will be suppressed.`)
    )
      return
    if (
      action === 'delete' &&
      !window.confirm(`Move "${event.name}" to trash? You can restore it within 30 days.`)
    )
      return
    setBusy(true)
    setNotice(null)
    try {
      if (action === 'delete') {
        await request(base + '/events/' + event.id, 'DELETE', undefined, event.revision)
      } else {
        await request(base + '/events/' + event.id + '/' + action, 'POST', {}, event.revision)
      }
      eventsData.refresh()
      refresh()
      setDrawerOpen(false)
      setNotice({
        tone: 'success',
        text:
          action === 'publish'
            ? 'Ceremony published.'
            : action === 'cancel'
              ? 'Ceremony cancelled.'
              : 'Ceremony removed.',
      })
    } catch (e) {
      setNotice({ tone: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  const totalCount = eventsData.data?.length || 0

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
            Wedding Ceremonies
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant tabular-nums">
            {totalCount} of 30 maximum events
            {d.venue ? ` · ${d.venue}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Event view mode"
            className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-low p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === 'cards'}
              onClick={() => setView('cards')}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                view === 'cards'
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <LayoutGrid className="size-4" aria-hidden="true" />
              Cards
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'list'}
              onClick={() => setView('list')}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                view === 'list'
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <List className="size-4" aria-hidden="true" />
              List
            </button>
          </div>

          {canEdit && (
            <Button onClick={openCreate} className="min-h-10 px-4 py-2">
              <Plus className="size-4" aria-hidden="true" />
              Create Event
            </Button>
          )}
        </div>
      </div>

      {notice && <Notice text={notice.text} tone={notice.tone} />}

      <div className="flex flex-wrap items-center gap-2">
        {[
          ['all', 'All Families'],
          ['bride', "Bride's Side"],
          ['groom', "Groom's Side"],
          ['joint', 'Both Families'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSideFilter(id)}
            className={`min-h-9 cursor-pointer rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              sideFilter === id
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {eventsData.error ? (
        <Notice tone="error" text={eventsData.error} />
      ) : !eventsData.data ? (
        <p className="text-sm text-on-surface-variant">Loading ceremonies…</p>
      ) : filteredEvents.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <CalendarClock className="mx-auto size-8 text-primary/70" aria-hidden="true" />
          <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
            No ceremonies yet
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Add your Haldi, Mehendi, Sangeet, Wedding, or Reception to start planning together.
          </p>
          {canEdit && (
            <Button onClick={openCreate} className="mt-5">
              <Plus className="size-4" aria-hidden="true" />
              Create First Event
            </Button>
          )}
        </section>
      ) : view === 'cards' ? (
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {filteredEvents.map((ev) => {
            const [statusText, statusClass] = eventStatusBadge(ev)
            const venue = ev.venueId ? venuesById.get(ev.venueId) : null
            const zone = ev.zone || d.zone
            return (
              <article
                key={ev.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 transition-colors hover:border-primary/40"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded px-2.5 py-0.5 text-xs font-semibold ${sideBadgeClass(
                        ev.side,
                      )}`}
                    >
                      {sideLabels[ev.side] || ev.side}
                    </span>
                    <span className={`rounded px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}>
                      {statusText}
                    </span>
                  </div>
                  <h2 className="mt-1 font-headline text-[24px] leading-tight font-semibold text-on-surface">
                    {ev.name}
                    {ev.main && (
                      <span className="ml-2 align-middle font-sans text-[11px] font-semibold uppercase tracking-wider text-warning">
                        Main
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-on-surface-variant tabular-nums">
                    {ev.startAt
                      ? `${formatDate(ev.startAt, zone)} · ${formatTime(ev.startAt, zone)}${
                          ev.endAt ? ` – ${formatTime(ev.endAt, zone)}` : ''
                        }`
                      : 'Date and time to be decided'}
                  </p>
                  <p className="text-sm text-on-surface-variant">
                    {[venue?.name || 'Venue TBD', ev.dress?.theme && `Dress: ${ev.dress.theme}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {ev.conflicts?.length > 0 && (
                    <p className="inline-flex items-center gap-1.5 self-start rounded bg-terracotta-container px-2.5 py-1 text-xs font-semibold text-on-terracotta-container">
                      <AlertTriangle className="size-3.5" aria-hidden="true" />
                      {ev.conflicts.length} scheduling{' '}
                      {ev.conflicts.length === 1 ? 'conflict' : 'conflicts'}
                    </p>
                  )}
                </div>

                <footer className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
                  <span className="text-xs text-on-surface-variant tabular-nums">
                    {ev.capacity ? `Capacity: ${ev.capacity}` : ev.type}
                  </span>
                  <div className="flex items-center gap-3">
                    {canManage && !ev.published && ev.status !== 'cancelled' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction(ev, 'publish')}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <Send className="size-3.5" aria-hidden="true" />
                        Publish
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(ev)}
                      className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                    >
                      {canEdit ? 'Manage' : 'View'}
                    </button>
                  </div>
                </footer>
              </article>
            )
          })}
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
          <table className="w-full border-collapse text-left">
            <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
              <tr>
                <th className="px-5 py-3.5">Ceremony</th>
                <th className="px-5 py-3.5">Side</th>
                <th className="px-5 py-3.5">Date &amp; Time</th>
                <th className="px-5 py-3.5">Venue</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant text-sm">
              {filteredEvents.map((ev) => {
                const [statusText, statusClass] = eventStatusBadge(ev)
                const venue = ev.venueId ? venuesById.get(ev.venueId) : null
                const zone = ev.zone || d.zone
                return (
                  <tr key={ev.id} className="hover:bg-surface/60">
                    <td className="px-5 py-4 font-semibold text-on-surface">{ev.name}</td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${sideBadgeClass(
                          ev.side,
                        )}`}
                      >
                        {sideLabels[ev.side] || ev.side}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-on-surface-variant tabular-nums">
                      {ev.startAt
                        ? `${formatShortDate(ev.startAt, zone)} · ${formatTime(ev.startAt, zone)}`
                        : 'TBD'}
                    </td>
                    <td className="px-5 py-4 text-on-surface-variant">{venue?.name || '—'}</td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}
                      >
                        {statusText}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(ev)}
                        className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                      >
                        {canEdit ? 'Manage' : 'View'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}

      <Drawer
        open={drawerOpen}
        title={editing ? (canEdit ? 'Edit Ceremony' : editing.name) : 'Create Ceremony'}
        subtitle={
          editing
            ? `${editing.published ? 'Published' : 'Draft'} · ${sideLabels[editing.side] || editing.side}`
            : 'Start with a draft and publish whenever your family is ready.'
        }
        onClose={() => setDrawerOpen(false)}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            saveEvent(false)
          }}
        >
          <fieldset disabled={!canEdit || busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Event Name
              <input
                type="text"
                required
                maxLength={150}
                placeholder="e.g., Bride's Haldi"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Ceremony Type
                <input
                  type="text"
                  required
                  list="ceremony-presets"
                  maxLength={150}
                  className="field"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                />
                <datalist id="ceremony-presets">
                  {ceremonyPresets.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </label>

              <label className="text-xs font-semibold text-on-surface">
                Family Side
                <select className="field" value={side} onChange={(e) => setSide(e.target.value)}>
                  {writableSides.map((s) => (
                    <option key={s} value={s}>
                      {sideLabels[s]}
                    </option>
                  ))}
                  {editing && !writableSides.includes(editing.side) && (
                    <option value={editing.side}>{sideLabels[editing.side]}</option>
                  )}
                </select>
                {writableSides.length === 1 && (
                  <span className="mt-1 block font-normal text-on-surface-variant">
                    Your role is Joint — private family ceremonies require a Bride’s or Groom’s side
                    organizer.
                  </span>
                )}
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Start Date &amp; Time
                <input
                  type="datetime-local"
                  className="field"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                />
              </label>
              <label className="text-xs font-semibold text-on-surface">
                End Date &amp; Time
                <input
                  type="datetime-local"
                  className="field"
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="event-venue-select"
                  className="text-xs font-semibold text-on-surface"
                >
                  Venue
                </label>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setAddingVenue((v) => !v)}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <MapPin className="size-3.5" aria-hidden="true" />
                    {addingVenue ? 'Cancel new venue' : 'Add new venue'}
                  </button>
                )}
              </div>

              <select
                id="event-venue-select"
                className="field mt-0"
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
              >
                <option value="">Venue to be decided</option>
                {(venuesData.data || []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>

              {addingVenue && (
                <div className="space-y-2.5 rounded-lg border border-outline-variant bg-surface-container-low p-3">
                  <input
                    type="text"
                    placeholder="Venue name (e.g., Royal Palace Courtyard)"
                    className="field mt-0"
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Address (optional)"
                    className="field mt-0"
                    value={venueAddress}
                    onChange={(e) => setVenueAddress(e.target.value)}
                  />
                  <input
                    type="url"
                    placeholder="Google Maps URL (optional, https://...)"
                    className="field mt-0"
                    value={venueMapsUrl}
                    onChange={(e) => setVenueMapsUrl(e.target.value)}
                  />
                  <Button
                    type="button"
                    disabled={busy || !venueName.trim()}
                    onClick={saveVenue}
                    className="min-h-9 px-3 py-1.5 text-xs"
                  >
                    Save Venue
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Dress Code (optional)
                <input
                  type="text"
                  placeholder="Shades of Yellow"
                  className="field"
                  value={dressTheme}
                  onChange={(e) => setDressTheme(e.target.value)}
                />
              </label>
              <label className="text-xs font-semibold text-on-surface">
                Guest Capacity (optional)
                <input
                  type="number"
                  min="1"
                  step="1"
                  placeholder="250"
                  className="field tabular-nums"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-on-surface">
              <input
                type="checkbox"
                checked={main}
                onChange={(e) => setMain(e.target.checked)}
                className="size-4 rounded border-outline text-primary focus:ring-primary"
              />
              Mark as the main wedding ceremony
            </label>
          </fieldset>

          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
              {editing && canManage ? (
                <div className="flex items-center gap-3">
                  {!['cancelled', 'completed'].includes(editing.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(editing, 'cancel')}
                      className="cursor-pointer text-xs font-semibold text-warning hover:underline"
                    >
                      Cancel Event
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(editing, 'delete')}
                    className="cursor-pointer text-xs font-semibold text-error hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ) : (
                <span />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={busy}
                  className="border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low"
                >
                  {editing ? 'Save Changes' : 'Save as Draft'}
                </Button>
                {canManage && (!editing || !editing.published) && (
                  <Button type="button" disabled={busy} onClick={() => saveEvent(true)}>
                    Publish Now
                  </Button>
                )}
              </div>
            </div>
          )}
        </form>

        {editing && (
          <TimelineSection
            base={base}
            eventId={editing.id}
            canEdit={canEdit}
            canManage={canManage}
            zone={editing.zone || d.zone}
          />
        )}
      </Drawer>
    </div>
  )
}

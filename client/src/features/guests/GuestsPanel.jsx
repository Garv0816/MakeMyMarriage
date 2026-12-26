import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Copy,
  Download,
  FileSpreadsheet,
  Search,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { auth } from '../auth/firebase'
import { apiBase, useAllData, useRequest } from '../weddings/api'
import { Drawer, Notice, allowedSides, sideBadgeClass, sideLabels } from '../planning/shared'

const partyIdOf = (invite) => String(invite.partyId)

function normalizeTags(raw) {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 30)
}

export default function GuestsPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const partiesData = useAllData(base + '/parties?limit=100')
  const invitesData = useAllData(
    d.enabledModules?.includes('invitations') ? base + '/invitations?limit=100' : '',
  )
  const eventsData = useAllData(
    d.enabledModules?.includes('events') ? base + '/events?limit=100' : '',
  )
  const request = useRequest()

  const guestPerm = d.permissions?.guests || 'none'
  const invitePerm = d.permissions?.invitations || 'none'
  const writableSides = allowedSides(d.side)
  const canEditGuests = d.owner || ['edit', 'manage'].includes(guestPerm)
  const canManageGuests = d.owner || guestPerm === 'manage'
  const canEditInvites =
    d.enabledModules?.includes('invitations') &&
    (d.owner || ['edit', 'manage'].includes(invitePerm))

  const [tab, setTab] = useState('directory')
  const [search, setSearch] = useState('')
  const [sideFilter, setSideFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState('all')
  const [notice, setNotice] = useState(null)
  const [createdLink, setCreatedLink] = useState(null)
  const [busy, setBusy] = useState(false)

  // Add/Edit guest drawer
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [displayName, setDisplayName] = useState('')
  const [side, setSide] = useState(d.side === 'joint' ? 'joint' : d.side)
  const [size, setSize] = useState('2')
  const [phone, setPhone] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [dietaryNotes, setDietaryNotes] = useState('')

  // Import Excel drawer
  const [importOpen, setImportOpen] = useState(false)
  const [importFile, setImportFile] = useState(null)
  const [importBatch, setImportBatch] = useState(null)
  const [importBusy, setImportBusy] = useState(false)
  const [importErr, setImportErr] = useState('')

  const allParties = partiesData.data || []
  const allInvites = invitesData.data || []
  const allEvents = (eventsData.data || []).filter((ev) => ev.status !== 'cancelled')

  const inviteByParty = useMemo(() => {
    const map = new Map()
    for (const inv of allInvites) map.set(partyIdOf(inv), inv)
    return map
  }, [allInvites])

  const eventsById = useMemo(() => {
    const map = new Map()
    for (const ev of allEvents) map.set(ev.id, ev)
    return map
  }, [allEvents])

  const allTags = useMemo(() => {
    const set = new Set()
    for (const p of allParties) for (const t of p.tags || []) set.add(t)
    return [...set].sort()
  }, [allParties])

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allParties.filter((p) => {
      if (sideFilter !== 'all' && p.side !== sideFilter) return false
      if (tagFilter !== 'all' && !(p.tags || []).includes(tagFilter)) return false
      if (q && !`${p.displayName} ${p.phone || ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [allParties, search, sideFilter, tagFilter])

  const totalPeople = allParties.reduce((sum, p) => sum + (p.size || 0), 0)
  const duplicateCount = allParties.filter((p) => p.duplicateCandidates?.length > 0).length

  function openCreate() {
    setEditing(null)
    setDisplayName('')
    setSide(d.side === 'joint' ? 'joint' : d.side)
    setSize('2')
    setPhone('')
    setTagsText('')
    setDietaryNotes('')
    setDrawerOpen(true)
  }

  function openEdit(party) {
    setEditing(party)
    setDisplayName(party.displayName || '')
    setSide(party.side || 'joint')
    setSize(String(party.size || 1))
    setPhone(party.phone || '')
    setTagsText((party.tags || []).join(', '))
    setDietaryNotes(party.dietaryNotes || '')
    setDrawerOpen(true)
  }

  async function saveParty(e) {
    e.preventDefault()
    if (!displayName.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        displayName: displayName.trim(),
        side,
        size: Number(size),
        phone: phone.trim() ? phone.trim() : null,
        tags: normalizeTags(tagsText),
        dietaryNotes: dietaryNotes.trim(),
      }
      if (editing) {
        await request(base + '/parties/' + editing.id, 'PATCH', payload, editing.revision)
      } else {
        await request(base + '/parties', 'POST', payload)
      }
      partiesData.refresh()
      refresh()
      setDrawerOpen(false)
      setNotice({
        tone: 'success',
        text: editing ? 'Guest family updated.' : 'Guest family added.',
      })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function removeParty(party) {
    if (!window.confirm(`Remove "${party.displayName}" from your guest list?`)) return
    setBusy(true)
    setNotice(null)
    try {
      await request(base + '/parties/' + party.id, 'DELETE', undefined, party.revision)
      partiesData.refresh()
      if (d.enabledModules?.includes('invitations')) invitesData.refresh()
      refresh()
      setDrawerOpen(false)
      setNotice({ tone: 'success', text: 'Guest family removed.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function toggleMatrixCell(party, event) {
    if (!canEditInvites) return
    setBusy(true)
    setNotice(null)
    setCreatedLink(null)
    try {
      const invite = inviteByParty.get(party.id)
      const currentlyInvited = invite?.eventIds?.some((id) => String(id) === event.id)
      if (!invite) {
        const created = await request(base + '/invitations', 'POST', {
          partyId: party.id,
          eventIds: [event.id],
          template: 'minimal-ivory',
        })
        if (created?.link) {
          setCreatedLink({ name: party.displayName, link: created.link })
        }
        setNotice({
          tone: 'success',
          text: `Invited ${party.displayName} to ${event.name}.`,
        })
      } else {
        await request(base + '/assignments', 'POST', {
          action: currentlyInvited ? 'remove' : 'add',
          partyIds: [party.id],
          eventIds: [event.id],
        })
      }
      invitesData.refresh()
      refresh()
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function downloadTemplate() {
    setBusy(true)
    setNotice(null)
    try {
      const token = await auth.currentUser.getIdToken()
      const res = await fetch(`${apiBase}/${base}/parties/template`, {
        headers: { Authorization: 'Bearer ' + token },
      })
      if (!res.ok) throw new Error('Unable to download template.')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'guest-parties.xlsx'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function uploadImport() {
    if (!importFile) return
    setImportBusy(true)
    setImportErr('')
    setImportBatch(null)
    try {
      const token = await auth.currentUser.getIdToken()
      const buffer = await importFile.arrayBuffer()
      const res = await fetch(`${apiBase}/${base}/imports`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: buffer,
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error?.message || 'Upload failed.')
      const batchId = json.data?.id
      let completed = null
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 400))
        const poll = await fetch(`${apiBase}/${base}/imports/${batchId}`, {
          headers: { Authorization: 'Bearer ' + token },
        })
        const pollJson = await poll.json().catch(() => ({}))
        if (!poll.ok) throw new Error(pollJson.error?.message || 'Could not check import.')
        if (pollJson.data?.status !== 'queued') {
          completed = pollJson.data
          break
        }
      }
      if (!completed) {
        throw new Error('Import is still processing. Please wait a moment and try again.')
      }
      setImportBatch(completed)
    } catch (err) {
      setImportErr(err.message)
    } finally {
      setImportBusy(false)
    }
  }

  async function commitImport() {
    if (!importBatch) return
    const validIds = (importBatch.rows || [])
      .filter((r) => r.party && !r.errors?.length && !r.committed)
      .map((r) => r.rowId)
    if (!validIds.length) {
      setImportErr('No new valid rows to import.')
      return
    }
    setImportBusy(true)
    setImportErr('')
    try {
      const result = await request(
        base + '/imports/' + importBatch.id + '/commit',
        'POST',
        { rowIds: validIds, revision: importBatch.revision },
        importBatch.revision,
      )
      partiesData.refresh()
      refresh()
      setImportOpen(false)
      setImportFile(null)
      setImportBatch(null)
      setNotice({
        tone: 'success',
        text: `Imported ${result.inserted} guest ${result.inserted === 1 ? 'family' : 'families'}.`,
      })
    } catch (err) {
      setImportErr(err.message)
    } finally {
      setImportBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
            Guests &amp; Families
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant tabular-nums">
            {totalPeople} of 500 maximum guests · Family guest details remain private by default
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={downloadTemplate}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
          >
            <Download className="size-4" aria-hidden="true" />
            Template
          </button>
          {canEditGuests && (
            <button
              type="button"
              onClick={() => {
                setImportErr('')
                setImportBatch(null)
                setImportFile(null)
                setImportOpen(true)
              }}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
            >
              <Upload className="size-4" aria-hidden="true" />
              Import Excel
            </button>
          )}
          {canEditGuests && (
            <Button onClick={openCreate} className="min-h-10 px-4 py-2">
              <UserPlus className="size-4" aria-hidden="true" />
              Add Guest / Family
            </Button>
          )}
        </div>
      </div>

      {notice && <Notice text={notice.text} tone={notice.tone} />}

      {createdLink && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/50 bg-surface-container-lowest p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-primary">
              Invitation link created for {createdLink.name} — copy it now
            </p>
            <input
              readOnly
              value={createdLink.link}
              onFocus={(e) => e.target.select()}
              className="field mt-1.5 text-xs"
            />
          </div>
          <Button
            type="button"
            className="min-h-10 px-3.5 text-xs"
            onClick={() =>
              navigator.clipboard
                .writeText(createdLink.link)
                .then(() => setNotice({ tone: 'success', text: 'Invitation link copied.' }))
                .catch(() =>
                  setNotice({ tone: 'error', text: 'Select the link to copy manually.' }),
                )
            }
          >
            <Copy className="size-3.5" aria-hidden="true" />
            Copy Link
          </Button>
        </div>
      )}

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
          <span className="text-xs font-semibold text-on-surface-variant">Total Guests</span>
          <p className="mt-1 font-headline text-3xl font-semibold text-on-surface tabular-nums">
            {totalPeople}
          </p>
        </div>
        <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
          <span className="text-xs font-semibold text-on-surface-variant">Families</span>
          <p className="mt-1 font-headline text-3xl font-semibold text-on-surface tabular-nums">
            {allParties.length}
          </p>
        </div>
        <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
          <span className="text-xs font-semibold text-on-surface-variant">Invitations Issued</span>
          <p className="mt-1 font-headline text-3xl font-semibold text-primary tabular-nums">
            {allInvites.length}
          </p>
        </div>
        <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
          <span className="text-xs font-semibold text-on-surface-variant">Duplicate Alerts</span>
          <p
            className={`mt-1 font-headline text-3xl font-semibold tabular-nums ${
              duplicateCount > 0 ? 'text-warning' : 'text-on-surface'
            }`}
          >
            {duplicateCount}
          </p>
        </div>
      </section>

      <div
        role="tablist"
        aria-label="Guest views"
        className="flex items-center gap-6 border-b border-outline-variant"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'directory'}
          onClick={() => setTab('directory')}
          className={`cursor-pointer border-b-2 py-3 text-sm font-semibold transition-colors ${
            tab === 'directory'
              ? 'border-primary text-primary'
              : 'border-transparent text-on-surface-variant hover:text-on-surface'
          }`}
        >
          Guest Directory
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'matrix'}
          onClick={() => setTab('matrix')}
          className={`cursor-pointer border-b-2 py-3 text-sm font-semibold transition-colors ${
            tab === 'matrix'
              ? 'border-primary text-primary'
              : 'border-transparent text-on-surface-variant hover:text-on-surface'
          }`}
        >
          Event-Level Guest Matrix
        </button>
      </div>

      {partiesData.error ? (
        <Notice tone="error" text={partiesData.error} />
      ) : !partiesData.data ? (
        <p className="text-sm text-on-surface-variant">Loading guest list…</p>
      ) : tab === 'directory' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-[220px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-on-surface-variant"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Search guest or family name…"
                className="min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pr-3 pl-9 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Filter by family side"
              className="min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value)}
            >
              <option value="all">All Family Sides</option>
              <option value="bride">Bride’s Side</option>
              <option value="groom">Groom’s Side</option>
              <option value="joint">Both Families</option>
            </select>
            {allTags.length > 0 && (
              <select
                aria-label="Filter by tag"
                className="min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
              >
                <option value="all">All Tags</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
          </div>

          {filteredParties.length === 0 ? (
            <div className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
              <Users className="mx-auto size-8 text-primary/70" aria-hidden="true" />
              <h2 className="mt-3 font-headline text-2xl font-semibold text-on-surface">
                No guest families yet
              </h2>
              <p className="mt-1 text-sm text-on-surface-variant">
                Add families manually or import them from your Excel template.
              </p>
              {canEditGuests && (
                <Button onClick={openCreate} className="mt-5">
                  <UserPlus className="size-4" aria-hidden="true" />
                  Add First Family
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
                  <tr>
                    <th scope="col" className="px-5 py-3.5">
                      Guest or Family
                    </th>
                    <th scope="col" className="px-5 py-3.5">
                      Phone
                    </th>
                    <th scope="col" className="px-5 py-3.5">
                      Side
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-right">
                      Party Size
                    </th>
                    <th scope="col" className="px-5 py-3.5">
                      Invited Events
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-sm">
                  {filteredParties.map((p) => {
                    const inv = inviteByParty.get(p.id)
                    const invitedNames = (inv?.eventIds || [])
                      .map((id) => eventsById.get(String(id))?.name)
                      .filter(Boolean)
                    return (
                      <tr key={p.id} className="hover:bg-surface/70">
                        <td className="px-5 py-4">
                          <p className="font-semibold text-on-surface">{p.displayName}</p>
                          {(p.dietaryNotes || p.tags?.length > 0) && (
                            <p className="mt-0.5 text-xs text-on-surface-variant">
                              {[p.dietaryNotes, ...(p.tags || [])].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {p.duplicateCandidates?.length > 0 && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded bg-warning-container px-2 py-0.5 text-[11px] font-semibold text-on-warning-container">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              Possible duplicate
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-xs text-on-surface-variant tabular-nums">
                          {p.phone || '—'}
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-semibold ${sideBadgeClass(
                              p.side,
                            )}`}
                          >
                            {sideLabels[p.side] || p.side}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right font-semibold text-on-surface tabular-nums">
                          {p.size}
                        </td>
                        <td className="px-5 py-4 text-xs text-on-surface-variant">
                          {invitedNames.length ? invitedNames.join(', ') : 'Not invited yet'}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="cursor-pointer text-xs font-semibold text-primary hover:underline"
                          >
                            {canEditGuests ? 'Manage' : 'View'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : allEvents.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <h2 className="font-headline text-2xl font-semibold text-on-surface">
            Add ceremonies first
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Once your ceremonies exist, you can assign which families are invited to each one here.
          </p>
          <Link
            to={`/weddings/${d.id}/events`}
            className="mt-5 inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            Open Events
          </Link>
        </section>
      ) : allParties.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <p className="text-sm text-on-surface-variant">
            Add guest families in the Guest Directory tab first to assign ceremonies.
          </p>
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
          <table className="w-full border-collapse text-left">
            <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
              <tr>
                <th className="px-5 py-3.5">Guest / Family</th>
                {allEvents.map((ev) => (
                  <th key={ev.id} className="min-w-28 px-4 py-3.5 text-center">
                    {ev.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant text-sm">
              {allParties.map((p) => {
                const inv = inviteByParty.get(p.id)
                return (
                  <tr key={p.id} className="hover:bg-surface/60">
                    <td className="px-5 py-4 font-semibold text-on-surface">
                      {p.displayName}{' '}
                      <span className="font-normal text-on-surface-variant tabular-nums">
                        ({p.size})
                      </span>
                    </td>
                    {allEvents.map((ev) => {
                      const checked = Boolean(inv?.eventIds?.some((id) => String(id) === ev.id))
                      return (
                        <td key={ev.id} className="px-4 py-4 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!canEditInvites || busy}
                            onChange={() => toggleMatrixCell(p, ev)}
                            aria-label={`Invite ${p.displayName} to ${ev.name}`}
                            className="size-4 cursor-pointer rounded border-outline text-primary focus:ring-primary disabled:cursor-default"
                          />
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!d.enabledModules?.includes('invitations') && (
            <p className="border-t border-outline-variant bg-surface px-5 py-3 text-xs text-on-surface-variant">
              Enable the <strong>Invites</strong> module in Settings to assign ceremonies to
              families.
            </p>
          )}
        </section>
      )}

      <Drawer
        open={drawerOpen}
        title={
          editing
            ? canEditGuests
              ? 'Edit Guest or Family'
              : editing.displayName
            : 'Add Guest or Family'
        }
        subtitle="Keep guest details private to their family side."
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={saveParty} className="flex flex-col gap-4">
          <fieldset disabled={!canEditGuests || busy} className="flex flex-col gap-4">
            <label className="text-xs font-semibold text-on-surface">
              Primary Contact / Family Name
              <input
                type="text"
                required
                maxLength={150}
                placeholder="e.g., Verma Family"
                className="field"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-on-surface">
                Party Size
                <input
                  type="number"
                  min="1"
                  max="500"
                  step="1"
                  required
                  className="field tabular-nums"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                />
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
                    Your role is Joint — you can add Both Families guests. Private Bride’s or
                    Groom’s lists require a family-side organizer.
                  </span>
                )}
              </label>
            </div>

            <label className="text-xs font-semibold text-on-surface">
              Phone Number (optional)
              <input
                type="tel"
                maxLength={32}
                placeholder="+91 98290 11204"
                className="field tabular-nums"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>

            <label className="text-xs font-semibold text-on-surface">
              Tags (comma-separated, optional)
              <input
                type="text"
                placeholder="family, relatives, jaipur"
                className="field"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </label>

            <label className="text-xs font-semibold text-on-surface">
              Dietary Notes (optional)
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="Vegetarian, Jain, allergies…"
                className="field resize-y"
                value={dietaryNotes}
                onChange={(e) => setDietaryNotes(e.target.value)}
              />
            </label>
          </fieldset>

          {canEditGuests && (
            <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
              {editing && canManageGuests ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeParty(editing)}
                  className="cursor-pointer text-xs font-semibold text-error hover:underline"
                >
                  Remove Family
                </button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={busy}>
                {editing ? 'Save Changes' : 'Save Guest'}
              </Button>
            </div>
          )}
        </form>
      </Drawer>

      <Drawer
        open={importOpen}
        title="Import Guests from Excel"
        subtitle="Upload an .xlsx workbook matching the MakeMyMarriage template."
        onClose={() => setImportOpen(false)}
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-outline-variant bg-surface-container-low p-4 text-xs text-on-surface-variant">
            <p className="font-semibold text-on-surface">Step 1 · Download template</p>
            <p className="mt-1">
              Use columns: <code>displayName</code>, <code>side</code>, <code>size</code>,{' '}
              <code>phone</code>, <code>tags</code>, <code>dietaryNotes</code>.
            </p>
            <button
              type="button"
              onClick={downloadTemplate}
              className="mt-3 inline-flex cursor-pointer items-center gap-1.5 font-semibold text-primary hover:underline"
            >
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              Download guest-parties.xlsx
            </button>
          </div>

          <label className="block text-xs font-semibold text-on-surface">
            Step 2 · Choose .xlsx file
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="field"
              onChange={(e) => {
                setImportFile(e.target.files?.[0] || null)
                setImportBatch(null)
                setImportErr('')
              }}
            />
          </label>

          {importErr && <Notice tone="error" text={importErr} />}

          <Button
            type="button"
            disabled={importBusy || !importFile}
            onClick={uploadImport}
            className="w-full"
          >
            {importBusy ? 'Processing workbook…' : 'Preview Import'}
          </Button>

          {importBatch && (
            <div className="space-y-3 border-t border-outline-variant pt-4">
              {importBatch.status === 'failed' ? (
                <Notice tone="error" text="Invalid workbook. Check the template and try again." />
              ) : (
                <>
                  <p className="text-xs text-on-surface-variant tabular-nums">
                    {importBatch.validCount} valid rows · Projected total:{' '}
                    {importBatch.proposedGuestTotal} / 500
                    {importBatch.overCapacity && (
                      <span className="ml-1 font-semibold text-error">(over limit)</span>
                    )}
                  </p>
                  <div className="max-h-60 overflow-y-auto rounded-lg border border-outline-variant">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-container-low text-on-surface-variant">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Family</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant">
                        {(importBatch.rows || []).map((r) => (
                          <tr key={r.rowId}>
                            <td className="px-3 py-2 tabular-nums">{r.rowNumber}</td>
                            <td className="px-3 py-2">
                              {r.party ? `${r.party.displayName} (${r.party.size})` : '—'}
                            </td>
                            <td className="px-3 py-2">
                              {r.errors?.length ? (
                                <span className="font-semibold text-error">
                                  Invalid: {r.errors.join(', ')}
                                </span>
                              ) : r.duplicateCandidates?.length ? (
                                <span className="font-semibold text-warning">Duplicate?</span>
                              ) : (
                                <span className="font-semibold text-primary">Ready</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Button
                    type="button"
                    disabled={importBusy || importBatch.overCapacity || !importBatch.validCount}
                    onClick={commitImport}
                    className="w-full"
                  >
                    Import Valid Rows
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </Drawer>
    </div>
  )
}

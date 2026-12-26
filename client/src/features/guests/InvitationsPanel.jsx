import { useEffect, useMemo, useState } from 'react'
import { Copy, ExternalLink, Lock, RefreshCw, Send, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import hero from '@/assets/organizer.png'
import { useAllData, useRequest } from '../weddings/api'
import { Notice, formatDate, formatTime } from '../planning/shared'
import { getTemplate, inviteTemplates, monogramOf } from './themes'

function endOfDayInZone(dateStr, zone = 'Asia/Kolkata') {
  if (!dateStr) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return null
  // Start from UTC midnight of the target date and shift by the zone's offset at that moment.
  const utcGuess = Date.UTC(y, m - 1, d, 23, 59, 59)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(utcGuess))
      .map((p) => [p.type, p.value]),
  )
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  )
  const offsetMs = asUtc - utcGuess
  return new Date(utcGuess - offsetMs).toISOString()
}

function dateInputInZone(iso, zone = 'Asia/Kolkata') {
  if (!iso) return ''
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

function whatsappUrl(phone, greeting, link, weddingName) {
  const digits = (phone || '').replace(/\D/g, '')
  const text = `Dear ${greeting}, you are warmly invited to celebrate ${weddingName}. Open your personalized invitation and RSVP here: ${link}`
  return digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`
}

export default function InvitationsPanel({ d, refresh }) {
  const base = 'weddings/' + d.id
  const partiesData = useAllData(
    d.enabledModules?.includes('guests') ? base + '/parties?limit=100' : '',
  )
  const invitesData = useAllData(base + '/invitations?limit=100')
  const eventsData = useAllData(
    d.enabledModules?.includes('events') ? base + '/events?limit=100' : '',
  )
  const request = useRequest()

  const perm = d.permissions?.invitations || 'none'
  const canEdit = d.owner || ['edit', 'manage'].includes(perm)
  const canManage = d.owner || perm === 'manage'

  const parties = partiesData.data || []
  const invites = invitesData.data || []
  const events = (eventsData.data || []).filter((e) => e.status !== 'cancelled')

  const inviteByParty = useMemo(() => {
    const map = new Map()
    for (const inv of invites) map.set(String(inv.partyId), inv)
    return map
  }, [invites])

  const [selectedPartyId, setSelectedPartyId] = useState('')
  const effectivePartyId =
    selectedPartyId && parties.some((p) => p.id === selectedPartyId)
      ? selectedPartyId
      : parties[0]?.id || ''
  const selectedParty = parties.find((p) => p.id === effectivePartyId) || null
  const selectedInvite = selectedParty ? inviteByParty.get(selectedParty.id) || null : null

  const [template, setTemplate] = useState('minimal-ivory')
  const [selectedEventIds, setSelectedEventIds] = useState([])
  const [extraLimit, setExtraLimit] = useState('0')
  const [deadline, setDeadline] = useState('')
  const [pinEnabled, setPinEnabled] = useState(false)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [shareLinks, setShareLinks] = useState({})
  const shareLink = effectivePartyId ? shareLinks[effectivePartyId] || '' : ''
  const setShareLink = (link) => {
    if (!effectivePartyId) return
    setShareLinks((prev) => ({ ...prev, [effectivePartyId]: link }))
  }

  useEffect(() => {
    setPin('')
    if (selectedInvite) {
      setTemplate(selectedInvite.template || 'minimal-ivory')
      setSelectedEventIds((selectedInvite.eventIds || []).map(String))
      setExtraLimit(String(selectedInvite.extraLimit ?? 0))
      setDeadline(dateInputInZone(selectedInvite.deadline, d.zone || 'Asia/Kolkata'))
      setPinEnabled(false)
    } else {
      setTemplate('minimal-ivory')
      setSelectedEventIds(events.map((e) => e.id))
      setExtraLimit('0')
      setDeadline('')
      setPinEnabled(false)
    }
  }, [effectivePartyId, selectedInvite?.id, selectedInvite?.revision])

  const activeTemplate = getTemplate(template)
  const previewEvents = events.filter((ev) => selectedEventIds.includes(ev.id))

  function toggleEvent(id) {
    setSelectedEventIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function saveInvitation() {
    if (!selectedParty) return
    if (pinEnabled && !/^\d{4,12}$/.test(pin)) {
      setNotice({
        tone: 'error',
        text: 'Enter a 4 to 12 digit PIN, or uncheck PIN protection.',
      })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const payload = {
        eventIds: selectedEventIds,
        template,
        extraLimit: Math.max(0, Number(extraLimit) || 0),
        deadline: endOfDayInZone(deadline, d.zone || 'Asia/Kolkata'),
        ...(pinEnabled ? { pin } : {}),
      }
      if (!selectedInvite) {
        const created = await request(base + '/invitations', 'POST', {
          ...payload,
          partyId: selectedParty.id,
        })
        if (created?.link) setShareLink(created.link)
        setNotice({
          tone: 'success',
          text: `Invitation created for ${selectedParty.displayName}. Copy or share the link below.`,
        })
      } else {
        await request(
          base + '/invitations/' + selectedInvite.id,
          'PATCH',
          payload,
          selectedInvite.revision,
        )
        setPin('')
        setNotice({ tone: 'success', text: 'Invitation updated.' })
      }
      invitesData.refresh()
      refresh()
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function clearPin() {
    if (!selectedInvite) return
    setBusy(true)
    setNotice(null)
    try {
      await request(
        base + '/invitations/' + selectedInvite.id,
        'PATCH',
        { pin: null },
        selectedInvite.revision,
      )
      setPinEnabled(false)
      setPin('')
      invitesData.refresh()
      setNotice({ tone: 'success', text: 'PIN protection removed.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function rotateLink() {
    if (
      !selectedInvite ||
      !window.confirm(
        `Generate a fresh link for ${selectedParty?.displayName}? Any older link will stop working immediately.`,
      )
    )
      return
    setBusy(true)
    setNotice(null)
    try {
      const rotated = await request(
        base + '/invitations/' + selectedInvite.id + '/rotate',
        'POST',
        {},
        selectedInvite.revision,
      )
      if (rotated?.link) setShareLink(rotated.link)
      invitesData.refresh()
      setNotice({ tone: 'success', text: 'Fresh invitation link created. Share it below.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function revokeInvite() {
    if (
      !selectedInvite ||
      !window.confirm(
        `Revoke access for ${selectedParty?.displayName}? Their link will stop working.`,
      )
    )
      return
    setBusy(true)
    setNotice(null)
    try {
      await request(
        base + '/invitations/' + selectedInvite.id,
        'DELETE',
        undefined,
        selectedInvite.revision,
      )
      setShareLink('')
      invitesData.refresh()
      refresh()
      setNotice({ tone: 'success', text: 'Invitation revoked.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const loading = !partiesData.data && !partiesData.error

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
            Invitation Studio
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            Every invitation is personalized and event-specific. Select a template and share a
            private no-login link with each family.
          </p>
        </div>
        {shareLink && selectedParty && (
          <a
            href={whatsappUrl(
              selectedParty.phone,
              selectedParty.displayName,
              shareLink,
              d.displayName,
            )}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold whitespace-nowrap text-on-primary transition-colors hover:bg-primary-hover"
          >
            <Send className="size-4" aria-hidden="true" />
            Share on WhatsApp
          </a>
        )}
      </div>

      {notice && <Notice text={notice.text} tone={notice.tone} />}

      {partiesData.error ? (
        <Notice tone="error" text={partiesData.error} />
      ) : loading ? (
        <p className="text-sm text-on-surface-variant">Loading invitations…</p>
      ) : parties.length === 0 ? (
        <section className="rounded-xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
          <h2 className="font-headline text-2xl font-semibold text-on-surface">
            Add guest families first
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Once you add families in the Guest List, you can design and share personalized digital
            invitations here.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <section className="flex flex-col gap-6 lg:col-span-7">
            <div className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
              <h2 className="font-sans text-base font-semibold text-on-surface">
                1. Choose Stationery Template
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {inviteTemplates.map((t) => {
                  const active = template === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setTemplate(t.id)}
                      className={`cursor-pointer rounded-lg p-3.5 text-left transition-colors disabled:cursor-default ${
                        active
                          ? 'border-2 border-primary bg-primary-container'
                          : 'border border-outline-variant bg-surface hover:border-primary/50'
                      }`}
                    >
                      <span
                        className={`block text-xs font-semibold ${
                          active ? 'text-on-primary-container' : 'text-on-surface'
                        }`}
                      >
                        {t.name}
                      </span>
                      <span
                        className={`mt-0.5 block text-[11px] ${
                          active ? 'text-on-primary-container/80' : 'text-on-surface-variant'
                        }`}
                      >
                        {active ? 'Active' : t.subtitle}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
              <h2 className="font-sans text-base font-semibold text-on-surface">
                2. Personalize &amp; Share Link
              </h2>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-on-surface">
                  Selected Guest / Family
                </span>
                <select
                  className="field mt-0"
                  value={effectivePartyId}
                  onChange={(e) => setSelectedPartyId(e.target.value)}
                >
                  {parties.map((p) => {
                    const inv = inviteByParty.get(p.id)
                    return (
                      <option key={p.id} value={p.id}>
                        {p.displayName} ({p.size} {p.size === 1 ? 'guest' : 'guests'} ·{' '}
                        {inv ? `${inv.eventIds?.length || 0} events` : 'no invite yet'})
                      </option>
                    )
                  })}
                </select>
              </label>

              {events.length > 0 && (
                <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3.5">
                  <span className="text-xs font-semibold text-on-surface">Invited Ceremonies</span>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {events.map((ev) => (
                      <label
                        key={ev.id}
                        className="flex cursor-pointer items-center gap-2 text-sm text-on-surface"
                      >
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={selectedEventIds.includes(ev.id)}
                          onChange={() => toggleEvent(ev.id)}
                          className="size-4 rounded border-outline text-primary focus:ring-primary"
                        />
                        <span className="truncate">{ev.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-on-surface">
                  Extra Plus-One Allowance
                  <input
                    type="number"
                    min="0"
                    max="500"
                    step="1"
                    disabled={!canEdit}
                    className="field tabular-nums"
                    value={extraLimit}
                    onChange={(e) => setExtraLimit(e.target.value)}
                  />
                </label>
                <label className="text-xs font-semibold text-on-surface">
                  RSVP Deadline (optional)
                  <input
                    type="date"
                    disabled={!canEdit}
                    className="field"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                  />
                </label>
              </div>

              <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-on-surface">
                      <Lock className="size-4 text-primary" aria-hidden="true" />
                      Optional PIN Protection
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      Require a 4–12 digit PIN before viewing private venues &amp; RSVPing.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={pinEnabled}
                    onChange={(e) => setPinEnabled(e.target.checked)}
                    aria-label="Set or change PIN protection"
                    className="size-5 rounded border-outline text-primary focus:ring-primary"
                  />
                </div>
                {pinEnabled && (
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{4,12}"
                    maxLength={12}
                    placeholder="Enter 4–12 digit PIN (e.g., 2027)"
                    className="field tabular-nums"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  />
                )}
                {selectedInvite?.hasPin && canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={clearPin}
                    className="cursor-pointer text-xs font-semibold text-on-surface-variant hover:text-primary hover:underline"
                  >
                    Clear existing PIN
                  </button>
                )}
              </div>

              {shareLink && (
                <div className="space-y-2 rounded-lg border border-accent/60 bg-surface-container-low p-3.5">
                  <p className="text-xs font-semibold text-primary">
                    Share this link privately — it is shown only once at creation or rotation
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      readOnly
                      value={shareLink}
                      onFocus={(e) => e.target.select()}
                      className="field mt-0 flex-1 text-xs"
                    />
                    <Button
                      type="button"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(shareLink)
                          .then(() =>
                            setNotice({ tone: 'success', text: 'Invitation link copied.' }),
                          )
                          .catch(() =>
                            setNotice({ tone: 'error', text: 'Select the link to copy manually.' }),
                          )
                      }
                      className="min-h-11 border border-outline-variant bg-surface-container-lowest px-3.5 text-xs text-on-surface hover:bg-surface"
                    >
                      <Copy className="size-3.5" aria-hidden="true" />
                      Copy Link
                    </Button>
                  </div>
                </div>
              )}

              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
                  <div className="flex flex-wrap items-center gap-3">
                    {selectedInvite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={rotateLink}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant px-3 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-low"
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        {shareLink ? 'Rotate Link' : 'Generate Fresh Link'}
                      </button>
                    )}
                    {selectedInvite && canManage && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={revokeInvite}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold text-error hover:bg-error-container"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Revoke Access
                      </button>
                    )}
                  </div>
                  <Button type="button" disabled={busy} onClick={saveInvitation}>
                    {selectedInvite ? 'Save Changes' : 'Create Invitation'}
                  </Button>
                </div>
              )}
            </div>
          </section>

          <aside className="flex flex-col items-center lg:col-span-5">
            <div
              className={`flex w-full max-w-[360px] flex-col items-center gap-5 rounded-2xl border-2 p-6 text-center shadow-md transition-colors ${activeTemplate.frameClass}`}
            >
              <span className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-variant">
                Live Mobile Preview
              </span>
              <div
                className={`flex size-14 items-center justify-center rounded-full border ${activeTemplate.archClass}`}
              >
                <span
                  className={`font-headline text-xl font-semibold ${activeTemplate.accentText}`}
                >
                  {monogramOf(d.displayName)}
                </span>
              </div>
              <div>
                <h3 className="font-headline text-3xl leading-tight font-semibold text-on-surface">
                  {d.displayName}
                </h3>
                <p className="mt-1 text-xs text-on-surface-variant">
                  {[d.date && formatDate(d.date + 'T00:00:00Z', 'UTC'), d.venue]
                    .filter(Boolean)
                    .join(' · ') || 'Celebration details inside'}
                </p>
              </div>
              <div
                className={`aspect-[4/3] w-full overflow-hidden rounded-t-full rounded-b-lg border ${activeTemplate.archClass}`}
              >
                <img src={hero} alt="Wedding mandap preview" className="size-full object-cover" />
              </div>
              <div className="w-full space-y-1">
                <p className="font-headline text-xl font-semibold italic text-on-surface">
                  Dear {selectedParty?.displayName || 'Family'},
                </p>
                <p className="text-xs text-on-surface-variant">
                  We would love to celebrate these special moments with you.
                </p>
              </div>
              {previewEvents.length > 0 && (
                <div className="w-full space-y-2 text-left">
                  {previewEvents.slice(0, 3).map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-outline-variant bg-surface-container-lowest/90 px-3.5 py-2.5"
                    >
                      <p className="text-xs font-semibold text-on-surface">{ev.name}</p>
                      <p className="text-[11px] text-on-surface-variant">
                        {ev.startAt
                          ? `${formatDate(ev.startAt, ev.zone || d.zone)} · ${formatTime(
                              ev.startAt,
                              ev.zone || d.zone,
                            )}`
                          : 'Time to be announced'}
                      </p>
                    </div>
                  ))}
                  {previewEvents.length > 3 && (
                    <p className="text-center text-[11px] text-on-surface-variant">
                      +{previewEvents.length - 3} more ceremonies
                    </p>
                  )}
                </div>
              )}
              {shareLink ? (
                <a
                  href={shareLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
                >
                  Open Live Guest Invite
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              ) : (
                <span
                  className={`inline-flex w-full items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold ${activeTemplate.badgeClass}`}
                >
                  {activeTemplate.name}
                </span>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  CalendarHeart,
  CheckCircle2,
  ClipboardCheck,
  Home,
  Lock,
  Mail,
  MapPin,
  Send,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/common/BrandMark'
import hero from '@/assets/organizer.png'
import { apiBase } from '../weddings/api'
import { Notice, formatDate, formatTime, useBottomBannerOffset } from '../planning/shared'
import { getTemplate, monogramOf } from './themes'

const SESSION_KEY = 'mmm-guest-session'
const ORGANIZER_WEDDINGS_KEY = 'mmm-organizer-weddings'
function readOrganizerWeddings() {
  try {
    const raw = localStorage.getItem(ORGANIZER_WEDDINGS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}
const mealOptions = [
  { key: 'vegetarian', label: 'Vegetarian' },
  { key: 'jain', label: 'Jain' },
  { key: 'non_vegetarian', label: 'Non-Vegetarian' },
  { key: 'other', label: 'Other' },
]

function loadStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.guestSessionToken || Date.parse(parsed.expiresAt) <= Date.now()) {
      sessionStorage.removeItem(SESSION_KEY)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function saveStoredSession(session) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // ignore storage quota errors
  }
}

function daysUntil(events) {
  const dated = events
    .filter((e) => e.startAt && e.status !== 'cancelled')
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
  if (!dated.length) return null
  const diff = Math.ceil((Date.parse(dated[0].startAt) - Date.now()) / 86400000)
  return diff >= 0 ? diff : null
}

function safeMapsUrl(url) {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null
  } catch {
    return null
  }
}

function rsvpBadge(rsvp) {
  if (!rsvp) return ['RSVP Pending', 'bg-warning-container text-on-warning-container']
  if (rsvp.response === 'attending')
    return [`Attending (${rsvp.attendees})`, 'bg-success-container text-on-success-container']
  if (rsvp.response === 'maybe')
    return [`Maybe (${rsvp.attendees})`, 'bg-warning-container text-on-warning-container']
  return ['Unable to Attend', 'bg-error-container text-on-error-container']
}

export default function GuestInvitePage() {
  const bannerOffset = useBottomBannerOffset()
  const [organizerWeddings, setOrganizerWeddings] = useState(() => readOrganizerWeddings())
  const [linkToken, setLinkToken] = useState(() => window.location.hash.slice(1))
  const [sessionToken, setSessionToken] = useState(() =>
    window.location.hash.slice(1) ? null : loadStoredSession()?.guestSessionToken || null,
  )
  const [phase, setPhase] = useState('loading') // loading | pin | ready | missing | error
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [errorText, setErrorText] = useState('')
  const [invite, setInvite] = useState(null)
  const [tab, setTab] = useState('invite') // invite | events | rsvp | wishes

  // RSVP editor state keyed by eventId
  const [drafts, setDrafts] = useState({})
  const [savingRsvp, setSavingRsvp] = useState(false)
  const [rsvpNotice, setRsvpNotice] = useState(null)
  const [rsvpConfirmed, setRsvpConfirmed] = useState(false)

  // Guestbook wishes state
  const [wishes, setWishes] = useState([])
  const [wishesLoaded, setWishesLoaded] = useState(false)
  const [wishesLoading, setWishesLoading] = useState(false)
  const [wishText, setWishText] = useState('')
  const [wishBusy, setWishBusy] = useState(false)
  const [wishNotice, setWishNotice] = useState(null)

  const initStarted = useRef(false)

  const expireSession = useCallback((msg) => {
    sessionStorage.removeItem(SESSION_KEY)
    setSessionToken(null)
    setErrorText(
      msg || 'Your invitation session expired or was updated. Reopen your invitation link.',
    )
    setPhase('missing')
  }, [])

  const initDrafts = useCallback((data) => {
    const maxAllowed = (data.size || 1) + (data.extraLimit || 0)
    const next = {}
    for (const ev of data.events || []) {
      const existing = ev.rsvp
      const existingMeals =
        existing?.meals && typeof existing.meals === 'object' ? existing.meals : {}
      const mealKeys = Object.keys(existingMeals)
      const firstMeal = mealKeys.find((k) => mealOptions.some((m) => m.key === k))
      next[ev.id] = {
        response: existing?.response || 'attending',
        attendees: existing
          ? existing.response === 'declined'
            ? 0
            : existing.attendees
          : data.size || 1,
        maxAllowed,
        revision: existing?.revision || null,
        diet: firstMeal || 'vegetarian',
        existingMeals,
        hasMixedMeals: mealKeys.length > 1 || (mealKeys.length === 1 && !firstMeal),
        dietDirty: false,
      }
    }
    setDrafts(next)
  }, [])

  const fetchInvitation = useCallback(
    async (bearer) => {
      const res = await fetch(`${apiBase}/guest/invitation`, {
        headers: { Authorization: 'Bearer ' + bearer },
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        const err = new Error(json.error?.message || 'This invitation is unavailable.')
        err.status = res.status
        throw err
      }
      setInvite(json.data)
      initDrafts(json.data)
      setPhase('ready')
    },
    [initDrafts],
  )

  const exchangeSession = useCallback(
    async (token, enteredPin) => {
      const res = await fetch(`${apiBase}/guest/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          ...(enteredPin ? { pin: enteredPin } : {}),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        const err = new Error(json.error?.message || 'Unable to open invitation.')
        err.status = res.status
        throw err
      }
      const sess = json.data
      saveStoredSession(sess)
      setSessionToken(sess.guestSessionToken)
      await fetchInvitation(sess.guestSessionToken)
    },
    [fetchInvitation],
  )

  useEffect(() => {
    const startWithToken = (nextToken) => {
      sessionStorage.removeItem(SESSION_KEY)
      setSessionToken(null)
      setInvite(null)
      setDrafts({})
      setWishes([])
      setWishesLoaded(false)
      setWishNotice(null)
      setRsvpNotice(null)
      setRsvpConfirmed(false)
      setPin('')
      setPinError('')
      setErrorText('')
      setTab('invite')
      setLinkToken(nextToken)
      setPhase('loading')
      exchangeSession(nextToken).catch((err) => {
        if (err.status === 401) {
          setPhase('pin')
        } else {
          setErrorText(err.message)
          setPhase('error')
        }
      })
    }

    const onHashChange = () => {
      const next = window.location.hash.slice(1)
      if (!next) return
      window.history.replaceState(window.history.state, '', '/guest')
      startWithToken(next)
    }

    window.addEventListener('hashchange', onHashChange)
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', '/guest')
    }
    if (!initStarted.current) {
      initStarted.current = true
      if (linkToken) {
        sessionStorage.removeItem(SESSION_KEY)
        exchangeSession(linkToken).catch((err) => {
          if (err.status === 401) {
            setPhase('pin')
          } else {
            setErrorText(err.message)
            setPhase('error')
          }
        })
      } else {
        const stored = loadStoredSession()
        if (stored?.guestSessionToken) {
          fetchInvitation(stored.guestSessionToken).catch((err) => {
            sessionStorage.removeItem(SESSION_KEY)
            setErrorText(err.message)
            setPhase('missing')
          })
        } else {
          setPhase('missing')
        }
      }
    }
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [linkToken, exchangeSession, fetchInvitation])

  const loadWishes = useCallback(async () => {
    if (!sessionToken) return
    setWishesLoading(true)
    try {
      const all = []
      const seen = new Set()
      let cursor = null
      for (let i = 0; i < 20; i++) {
        const url = cursor
          ? `${apiBase}/guest/wishes?limit=100&cursor=${encodeURIComponent(cursor)}`
          : `${apiBase}/guest/wishes?limit=100`
        const res = await fetch(url, {
          headers: { Authorization: 'Bearer ' + sessionToken },
        })
        const json = await res.json().catch(() => ({}))
        if (res.status === 401) {
          expireSession(json.error?.message)
          return
        }
        if (!res.ok) throw new Error(json.error?.message || 'Unable to load guestbook wishes.')
        if (Array.isArray(json.data)) all.push(...json.data)
        const next = json.page?.nextCursor || null
        if (!next || seen.has(next)) break
        seen.add(next)
        cursor = next
      }
      setWishes(all)
      setWishesLoaded(true)
    } catch (err) {
      setWishNotice({ tone: 'error', text: err.message || 'Unable to load guestbook wishes.' })
    } finally {
      setWishesLoading(false)
    }
  }, [sessionToken, expireSession])

  useEffect(() => {
    if (tab === 'wishes' && phase === 'ready' && !wishesLoaded) {
      loadWishes()
    }
  }, [tab, phase, wishesLoaded, loadWishes])

  async function submitPin(e) {
    e.preventDefault()
    if (!pin.trim() || !linkToken) return
    setPinError('')
    try {
      await exchangeSession(linkToken, pin.trim())
    } catch (err) {
      setPinError(
        err.status === 401
          ? 'Incorrect PIN or unavailable invitation link. Please double-check and try again.'
          : err.message,
      )
    }
  }

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === ORGANIZER_WEDDINGS_KEY || e.key === null) {
        setOrganizerWeddings(readOrganizerWeddings())
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const isOwnWedding = Boolean(invite?.weddingId && organizerWeddings.includes(invite.weddingId))

  async function confirmRsvp() {
    if (isOwnWedding) {
      setRsvpNotice({
        tone: 'error',
        text: 'You organize this wedding — submitting a guest RSVP for your own wedding is disabled.',
      })
      return
    }
    if (!invite || !sessionToken) return
    setSavingRsvp(true)
    setRsvpNotice(null)
    let anySaved = false
    let sessionExpired = false
    try {
      const openEvents = (invite.events || []).filter((ev) => ev.status === 'planned')
      for (const ev of openEvents) {
        const draft = drafts[ev.id]
        if (!draft) continue
        const attendees = draft.response === 'declined' ? 0 : Math.max(1, draft.attendees)
        const existingMealSum = Object.values(draft.existingMeals || {}).reduce(
          (sum, n) => sum + Number(n || 0),
          0,
        )
        let meals = {}
        if (attendees > 0) {
          if (!draft.dietDirty && draft.hasMixedMeals && existingMealSum <= attendees) {
            meals = draft.existingMeals
          } else {
            meals = { [draft.diet || 'vegetarian']: attendees }
          }
        }
        const headers = {
          Authorization: 'Bearer ' + sessionToken,
          'Content-Type': 'application/json',
        }
        const rev = draft.revision ?? ev.rsvp?.revision ?? null
        if (rev) {
          headers['If-Match'] = `"${rev}"`
        } else {
          headers['If-None-Match'] = '*'
        }
        const res = await fetch(`${apiBase}/guest/events/${ev.id}/rsvp`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ response: draft.response, attendees, meals }),
        })
        const json = await res.json().catch(() => ({}))
        if (res.status === 401) {
          sessionExpired = true
          expireSession(json.error?.message)
          return
        }
        if (!res.ok) {
          throw new Error(json.error?.message || `Unable to save RSVP for ${ev.name}.`)
        }
        anySaved = true
      }
      await fetchInvitation(sessionToken)
      setRsvpConfirmed(true)
    } catch (err) {
      if (anySaved && !sessionExpired) {
        await fetchInvitation(sessionToken).catch(() => {})
      }
      setRsvpNotice({ tone: 'error', text: err.message })
    } finally {
      setSavingRsvp(false)
    }
  }

  async function submitWish(e) {
    e.preventDefault()
    if (isOwnWedding) {
      setWishNotice({
        tone: 'error',
        text: 'You organize this wedding — posting guestbook blessings as a guest in your own wedding is disabled.',
      })
      return
    }
    if (!wishText.trim() || !sessionToken) return
    setWishBusy(true)
    setWishNotice(null)
    try {
      const res = await fetch(`${apiBase}/guest/wishes`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + sessionToken,
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ body: wishText.trim() }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.status === 401) {
        expireSession(json.error?.message)
        return
      }
      if (!res.ok) throw new Error(json.error?.message || 'Unable to post your blessing.')
      setWishText('')
      setWishNotice({ tone: 'success', text: 'Your blessing has been added to the guestbook.' })
      await loadWishes()
    } catch (err) {
      setWishNotice({ tone: 'error', text: err.message })
    } finally {
      setWishBusy(false)
    }
  }

  if (phase === 'loading') {
    return (
      <main className="grid min-h-dvh place-items-center bg-surface p-8">
        <p role="status" className="text-sm text-on-surface-variant">
          Opening your invitation…
        </p>
      </main>
    )
  }

  if (phase === 'pin') {
    return (
      <main className="grid min-h-dvh place-items-center bg-surface px-6 py-12">
        <div className="w-full max-w-sm space-y-6 rounded-2xl border border-outline-variant bg-surface-container-lowest p-7 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-accent bg-surface-container-low text-primary">
            <Lock className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-headline text-3xl font-semibold text-on-surface">
              Private Invitation
            </h1>
            <p className="mt-1.5 text-sm text-on-surface-variant">
              Enter the PIN shared with your invitation to view event details and RSVP.
            </p>
          </div>
          <form onSubmit={submitPin} className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              required
              maxLength={12}
              placeholder="Enter PIN"
              aria-label="Invitation PIN"
              className="field mt-0 text-center text-lg font-semibold tracking-[0.35em] tabular-nums"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
            {pinError && <Notice tone="error" text={pinError} />}
            <Button type="submit" className="w-full">
              Open Invitation
            </Button>
          </form>
          <Link to="/" className="inline-flex justify-center">
            <BrandMark size={22} className="justify-center opacity-80" />
          </Link>
          <div>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
            >
              <Home className="size-3.5" aria-hidden="true" />
              Back to Home
            </Link>
          </div>
        </div>
      </main>
    )
  }

  if (phase === 'missing' || phase === 'error') {
    return (
      <main className="grid min-h-dvh place-items-center bg-surface px-6 py-12">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-outline-variant bg-surface-container-lowest p-8 text-center">
          <Link to="/" className="inline-flex justify-center">
            <BrandMark size={28} className="justify-center" />
          </Link>
          <h1 className="font-headline text-3xl font-semibold text-on-surface">
            Invitation Unavailable
          </h1>
          <p className="text-sm text-on-surface-variant">
            {errorText ||
              'Open the personalized wedding link shared with you on WhatsApp to view your ceremonies and confirm your RSVP.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
            >
              <Home className="size-4" aria-hidden="true" />
              Back to Home
            </Link>
            <Link
              to="/join"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-2 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
            >
              Enter Another Code
            </Link>
          </div>
        </div>
      </main>
    )
  }

  const theme = getTemplate(invite.template)
  const countdown = daysUntil(invite.events || [])
  const maxGuests = (invite.size || 1) + (invite.extraLimit || 0)
  const openEvents = (invite.events || []).filter((e) => e.status === 'planned')
  const deadlinePassed = invite.deadline && Date.parse(invite.deadline) <= Date.now()

  return (
    <div
      className={`min-h-dvh text-on-surface ${theme.pageBgClass}`}
      style={{ paddingBottom: 112 + bannerOffset }}
    >
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-between border-b border-outline-variant/60 bg-surface/90 px-4 py-2.5 backdrop-blur-sm">
          <Link to="/" aria-label="MakeMyMarriage Home">
            <BrandMark size={20} />
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1 text-xs font-semibold text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
          >
            <Home className="size-3.5" aria-hidden="true" />
            Home
          </Link>
        </div>
        {isOwnWedding && (
          <div
            role="status"
            className="border-b border-terracotta/40 bg-terracotta-container px-4 py-3 text-xs leading-relaxed text-on-terracotta-container"
          >
            <strong className="font-semibold">Organizer preview mode:</strong> You organize this
            wedding, so you cannot submit a guest RSVP or blessing for it. Open another family’s
            invitation link to attend their wedding as a guest.{' '}
            <Link to={`/weddings/${invite.weddingId}`} className="font-semibold underline">
              Manage This Wedding
            </Link>
          </div>
        )}
        {(tab === 'invite' || tab === 'events') && (
          <>
            {tab === 'invite' && (
              <header
                className={`flex flex-col items-center gap-5 border-b border-outline-variant px-6 pt-10 pb-8 text-center ${theme.frameClass}`}
              >
                <div
                  className={`flex size-14 items-center justify-center rounded-full border ${theme.archClass}`}
                >
                  <span className={`font-headline text-xl font-semibold ${theme.accentText}`}>
                    {monogramOf(invite.greeting)}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    With Love &amp; Blessings
                  </span>
                  <h1 className="font-headline text-4xl leading-tight font-semibold text-on-surface">
                    Dear {invite.greeting}
                  </h1>
                  <p className="text-sm text-on-surface-variant">
                    We would love to celebrate these special moments with you.
                  </p>
                </div>

                <div
                  className={`aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-t-full rounded-b-xl border ${theme.archClass}`}
                >
                  <img
                    src={hero}
                    alt="Wedding mandap celebration"
                    className="size-full object-cover"
                  />
                </div>

                {countdown != null && (
                  <div className="inline-flex items-center gap-4 rounded-lg border border-outline-variant bg-surface-container-low px-5 py-2.5">
                    <span
                      className={`font-headline text-3xl font-semibold tabular-nums ${theme.accentText}`}
                    >
                      {countdown}
                    </span>
                    <span className="text-left text-xs text-on-surface-variant">
                      {countdown === 1 ? 'Day until the' : 'Days until the'}
                      <br />
                      First Ceremony
                    </span>
                  </div>
                )}

                {invite.deadline && (
                  <p className="text-xs text-on-surface-variant">
                    Kindly RSVP by {formatDate(invite.deadline, 'UTC')}
                  </p>
                )}
              </header>
            )}

            <main className="space-y-5 px-5 py-8">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-headline text-3xl font-semibold text-on-surface">
                  Your Ceremonies
                </h2>
                <span className={`rounded px-2.5 py-1 text-xs font-semibold ${theme.badgeClass}`}>
                  {invite.events.length} {invite.events.length === 1 ? 'Event' : 'Events'}
                </span>
              </div>

              {invite.events.length === 0 ? (
                <p className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6 text-center text-sm text-on-surface-variant">
                  Ceremony details will appear here once the hosts publish them.
                </p>
              ) : (
                invite.events.map((ev) => {
                  const [badgeLabel, badgeCls] = rsvpBadge(ev.rsvp)
                  const maps = safeMapsUrl(ev.venue?.mapsUrl)
                  return (
                    <article
                      key={ev.id}
                      className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-headline text-2xl leading-tight font-semibold text-on-surface">
                            {ev.name}
                          </h3>
                          <p className="mt-0.5 text-xs text-on-surface-variant tabular-nums">
                            {ev.startAt
                              ? `${formatDate(ev.startAt, ev.zone)} · ${formatTime(
                                  ev.startAt,
                                  ev.zone,
                                )}`
                              : 'Date to be announced'}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded px-2.5 py-1 text-[11px] font-semibold ${badgeCls}`}
                        >
                          {badgeLabel}
                        </span>
                      </div>

                      {ev.venue?.name && (
                        <p className="text-sm font-medium text-on-surface">
                          {ev.venue.name}
                          {ev.venue.hall ? ` · ${ev.venue.hall}` : ''}
                        </p>
                      )}
                      {ev.venue?.address && (
                        <p className="text-xs text-on-surface-variant">{ev.venue.address}</p>
                      )}
                      {ev.dress?.theme && (
                        <p className="text-xs text-on-surface-variant">
                          Dress code: {ev.dress.theme}
                        </p>
                      )}

                      {ev.timeline?.length > 0 && (
                        <ul className="space-y-1.5 border-t border-outline-variant pt-3 text-xs">
                          {ev.timeline.map((step) => (
                            <li key={step.id} className="flex items-center justify-between gap-3">
                              <span className="font-medium text-on-surface">{step.title}</span>
                              <span className="text-on-surface-variant tabular-nums">
                                {step.startAt ? formatTime(step.startAt, ev.zone) : 'TBD'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="flex items-center gap-2.5 pt-2">
                        {maps && (
                          <a
                            href={maps}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-outline-variant px-3 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-low"
                          >
                            <MapPin className="size-4" aria-hidden="true" />
                            Directions
                          </a>
                        )}
                        {ev.status === 'planned' && !deadlinePassed && (
                          <button
                            type="button"
                            onClick={() => {
                              setRsvpConfirmed(false)
                              setTab('rsvp')
                            }}
                            className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover"
                          >
                            {ev.rsvp ? 'Update RSVP' : 'RSVP Now'}
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })
              )}
            </main>
          </>
        )}

        {tab === 'rsvp' && (
          <>
            <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-outline-variant bg-surface px-5 py-4">
              <button
                type="button"
                aria-label="Back to invitation"
                onClick={() => setTab('invite')}
                className="flex size-10 cursor-pointer items-center justify-center rounded-full border border-outline-variant text-on-surface hover:bg-surface-container-low"
              >
                <ArrowLeft className="size-5" aria-hidden="true" />
              </button>
              <div>
                <h1 className="font-headline text-2xl leading-tight font-semibold text-on-surface">
                  Confirm Your RSVP
                </h1>
                <p className="text-xs text-on-surface-variant tabular-nums">
                  {invite.greeting} · Up to {maxGuests} {maxGuests === 1 ? 'guest' : 'guests'}
                </p>
              </div>
            </header>

            {rsvpConfirmed ? (
              <section className="flex flex-col items-center gap-4 px-6 py-16 text-center">
                <div className="flex size-14 items-center justify-center rounded-full bg-success-container text-on-success-container">
                  <CheckCircle2 className="size-7" aria-hidden="true" />
                </div>
                <h2 className="font-headline text-3xl font-semibold text-on-surface">
                  Thank you, {invite.greeting}
                </h2>
                <p className="max-w-xs text-sm text-on-surface-variant">
                  Your RSVP has been recorded.
                  {invite.deadline
                    ? ` You may update your response anytime before ${formatDate(
                        invite.deadline,
                        'UTC',
                      )}.`
                    : ''}
                </p>
                <div className="flex gap-3 pt-2">
                  <Button
                    type="button"
                    onClick={() => setRsvpConfirmed(false)}
                    className="border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low"
                  >
                    Edit Response
                  </Button>
                  <Button type="button" onClick={() => setTab('wishes')}>
                    Leave a Wish
                  </Button>
                </div>
              </section>
            ) : (
              <main className="space-y-5 px-5 py-6">
                {rsvpNotice && <Notice tone={rsvpNotice.tone} text={rsvpNotice.text} />}
                {deadlinePassed ? (
                  <Notice
                    tone="error"
                    text="The RSVP deadline has passed. Contact the family directly for updates."
                  />
                ) : openEvents.length === 0 ? (
                  <p className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6 text-center text-sm text-on-surface-variant">
                    No open ceremonies are accepting replies right now.
                  </p>
                ) : (
                  <>
                    {openEvents.map((ev) => {
                      const draft = drafts[ev.id] || {
                        response: 'attending',
                        attendees: invite.size || 1,
                        maxAllowed: maxGuests,
                      }
                      return (
                        <section
                          key={ev.id}
                          className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
                        >
                          <div>
                            <h2 className="font-headline text-2xl font-semibold text-on-surface">
                              {ev.name}
                            </h2>
                            <p className="text-xs text-on-surface-variant">
                              {[
                                ev.startAt &&
                                  `${formatDate(ev.startAt, ev.zone)} · ${formatTime(
                                    ev.startAt,
                                    ev.zone,
                                  )}`,
                                ev.venue?.name,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            {[
                              ['attending', 'Attending'],
                              ['maybe', 'Maybe'],
                              ['declined', 'Unable'],
                            ].map(([val, label]) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [ev.id]: {
                                      ...draft,
                                      response: val,
                                      attendees:
                                        val === 'declined'
                                          ? 0
                                          : Math.max(1, draft.attendees || invite.size || 1),
                                    },
                                  }))
                                }
                                className={`min-h-11 cursor-pointer rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
                                  draft.response === val
                                    ? 'bg-primary text-on-primary'
                                    : 'border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>

                          {draft.response !== 'declined' && (
                            <div className="space-y-3 border-t border-outline-variant pt-3">
                              <div className="flex items-center justify-between">
                                <span className="text-sm text-on-surface">Number of Guests</span>
                                <select
                                  aria-label={`${ev.name} guest count`}
                                  value={draft.attendees}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [ev.id]: {
                                        ...draft,
                                        attendees: Number(e.target.value),
                                      },
                                    }))
                                  }
                                  className="min-h-11 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface tabular-nums"
                                >
                                  {Array.from({ length: maxGuests }).map((_, idx) => {
                                    const n = maxGuests - idx
                                    return (
                                      <option key={n} value={n}>
                                        {n} {n === 1 ? 'Guest' : 'Guests'}
                                      </option>
                                    )
                                  })}
                                </select>
                              </div>

                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-on-surface">
                                    Dietary Preference
                                  </span>
                                  {draft.hasMixedMeals && !draft.dietDirty && (
                                    <span className="text-[11px] text-on-surface-variant">
                                      Existing split preserved
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  {mealOptions.map((m) => (
                                    <label
                                      key={m.key}
                                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                                        !draft.dietDirty && draft.hasMixedMeals
                                          ? 'border-outline-variant bg-surface text-on-surface'
                                          : draft.diet === m.key
                                            ? 'border-primary bg-primary-container text-on-primary-container'
                                            : 'border-outline-variant bg-surface text-on-surface'
                                      }`}
                                    >
                                      <input
                                        type="radio"
                                        name={`diet-${ev.id}`}
                                        checked={
                                          !(draft.hasMixedMeals && !draft.dietDirty) &&
                                          draft.diet === m.key
                                        }
                                        onChange={() =>
                                          setDrafts((prev) => ({
                                            ...prev,
                                            [ev.id]: {
                                              ...draft,
                                              diet: m.key,
                                              dietDirty: true,
                                            },
                                          }))
                                        }
                                        className="text-primary focus:ring-primary"
                                      />
                                      {m.label}
                                    </label>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )}
                        </section>
                      )
                    })}

                    <Button
                      type="button"
                      disabled={savingRsvp || isOwnWedding}
                      onClick={confirmRsvp}
                      className="min-h-12 w-full"
                    >
                      {isOwnWedding
                        ? 'RSVP Disabled for Your Own Wedding'
                        : savingRsvp
                          ? 'Saving your RSVP…'
                          : 'Confirm RSVP'}
                    </Button>
                  </>
                )}
              </main>
            )}
          </>
        )}

        {tab === 'wishes' && (
          <main className="space-y-5 px-5 py-8">
            <div>
              <h1 className="font-headline text-3xl font-semibold text-on-surface">
                Blessings &amp; Wishes
              </h1>
              <p className="mt-1 text-sm text-on-surface-variant">
                Leave a heartfelt note for the couple and both families.
              </p>
            </div>

            <form
              onSubmit={submitWish}
              className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
            >
              <textarea
                rows={3}
                required
                disabled={isOwnWedding}
                maxLength={1000}
                placeholder={
                  isOwnWedding
                    ? 'Blessings are disabled for your own wedding'
                    : 'Write your blessings or message…'
                }
                className="field mt-0 resize-y"
                value={wishText}
                onChange={(e) => setWishText(e.target.value)}
              />
              {wishNotice && <Notice tone={wishNotice.tone} text={wishNotice.text} />}
              <Button
                type="submit"
                disabled={wishBusy || isOwnWedding || !wishText.trim()}
                className="w-full"
              >
                <Send className="size-4" aria-hidden="true" />
                {isOwnWedding
                  ? 'Disabled for Your Own Wedding'
                  : wishBusy
                    ? 'Sending…'
                    : 'Share Blessing'}
              </Button>
            </form>

            <div className="space-y-3">
              {wishesLoading ? (
                <p className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6 text-center text-sm text-on-surface-variant">
                  Loading blessings…
                </p>
              ) : wishes.length === 0 ? (
                <p className="rounded-xl border border-outline-variant bg-surface-container-lowest p-6 text-center text-sm text-on-surface-variant">
                  Be the first to share a blessing!
                </p>
              ) : (
                wishes.map((w) => (
                  <article
                    key={w.id}
                    className="rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
                  >
                    <p className="text-sm leading-relaxed text-on-surface">{w.body}</p>
                    <p className="mt-2 text-[11px] text-on-surface-variant">
                      {formatDate(w.createdAt, 'Asia/Kolkata')}
                    </p>
                  </article>
                ))
              )}
            </div>
          </main>
        )}
      </div>

      <nav
        aria-label="Guest Navigation"
        className="fixed inset-x-0 z-30 mx-auto grid max-w-md grid-cols-4 border-t border-outline-variant bg-surface-container-lowest px-2 py-1.5"
        style={{ bottom: bannerOffset }}
      >
        {[
          { id: 'invite', label: 'Invite', icon: Mail },
          { id: 'events', label: 'Events', icon: CalendarHeart },
          { id: 'rsvp', label: 'RSVP', icon: ClipboardCheck },
          { id: 'wishes', label: 'Wishes', icon: BookOpen },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-semibold transition-colors ${
              tab === id ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Icon className="size-5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

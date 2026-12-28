import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeft, ArrowRight, HeartHandshake, Plus } from 'lucide-react'
import SignIn from '../auth/SignIn'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/common/BrandMark'
import { destination, isOrganizerVerified, useSession } from '../auth/Session'
import { useRequest, useData } from './api'

function extractGuestToken(raw) {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const hashIdx = trimmed.indexOf('#')
  if (hashIdx !== -1) return trimmed.slice(hashIdx + 1).trim()
  return trimmed
}

const NAME_RE = /^[\p{L}][\p{L}\s.'-]{1,99}$/u
const HAS_LETTER_RE = /\p{L}/u

function localIsoDate(offsetYears = 0) {
  const d = new Date()
  d.setFullYear(d.getFullYear() + offsetYears)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function validateWeddingForm(form) {
  const errors = {}
  const bride = (form.brideName || '').trim()
  const groom = (form.groomName || '').trim()
  const relationship = (form.relationship || '').trim()
  if (!NAME_RE.test(bride))
    errors.brideName = "Enter a valid bride's name (letters only, at least 2 characters)."
  if (!NAME_RE.test(groom))
    errors.groomName = "Enter a valid groom's name (letters only, at least 2 characters)."
  if (relationship.length < 2 || !HAS_LETTER_RE.test(relationship))
    errors.relationship = 'Enter a valid relationship (e.g., Sister, Father, Friend, Self).'
  if (!['bride', 'groom', 'joint'].includes(form.side)) errors.side = 'Select a family side.'
  if (form.date) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const selected = new Date(form.date + 'T00:00:00')
    const maxDate = new Date(today)
    maxDate.setFullYear(today.getFullYear() + 10)
    if (Number.isNaN(selected.getTime())) {
      errors.date = 'Choose a valid wedding date.'
    } else if (selected < today) {
      errors.date = 'Wedding date cannot be in the past.'
    } else if (selected > maxDate) {
      errors.date = 'Choose a date within the next 10 years.'
    }
  }
  if (form.venue?.trim() && (form.venue.trim().length < 2 || !HAS_LETTER_RE.test(form.venue))) {
    errors.venue = 'Enter a real venue name (not only numbers or symbols).'
  }
  if (form.hashtag?.trim()) {
    const tag = form.hashtag.trim()
    if (!/^#?[A-Za-z][A-Za-z0-9_]{1,78}$/.test(tag)) {
      errors.hashtag =
        'Hashtag must start with a letter and contain no spaces (e.g., #PriyaWedsRahul).'
    }
  }
  if (
    form.estimatedBudgetPaise != null &&
    (!Number.isFinite(form.estimatedBudgetPaise) || form.estimatedBudgetPaise < 0)
  ) {
    errors.estimatedBudgetPaise = 'Enter a valid non-negative budget amount.'
  }
  return errors
}

export function Entry() {
  const { profile, logout } = useSession()
  const path = useLocation().pathname
  const { data, error } = useData('weddings?limit=100')
  const archived = useData('weddings?state=archived&limit=100')
  if (path === '/onboarding' && profile.weddingIds.length)
    return <Navigate to={destination(profile)} replace />
  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface">
        <div className="mx-auto flex h-18 max-w-4xl items-center gap-5 px-6">
          <Link to="/" className="mr-auto">
            <BrandMark size={26} />
          </Link>
          <Link
            to="/profile"
            className="text-sm font-semibold text-on-surface-variant transition-colors hover:text-on-surface"
          >
            Profile
          </Link>
          <button
            className="cursor-pointer text-sm font-semibold text-on-surface-variant transition-colors hover:text-on-surface"
            onClick={logout}
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-8 px-6 py-12">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            Your Workspace
          </p>
          <h1 className="mt-1 font-headline text-4xl leading-tight font-semibold text-on-surface md:text-5xl">
            {path === '/weddings' ? 'My Weddings' : 'Create or Join Wedding'}
          </h1>
        </div>

        {archived.data?.length > 0 && (
          <details className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
            <summary className="cursor-pointer text-sm font-semibold text-on-surface">
              Archived weddings ({archived.data.length})
            </summary>
            <div className="mt-2 divide-y divide-outline-variant">
              {archived.data.map((w) => (
                <Link
                  key={w.id}
                  className="block py-2.5 text-sm text-on-surface-variant hover:text-primary"
                  to={'/weddings/' + w.id}
                >
                  {w.displayName}
                </Link>
              ))}
            </div>
          </details>
        )}

        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-outline-variant bg-error-container p-4 text-sm text-on-error-container"
          >
            {error}
          </p>
        ) : !data ? (
          <p className="text-sm text-on-surface-variant">Loading weddings…</p>
        ) : (
          data.length > 0 && (
            <div className="grid gap-3">
              {data.map((w) => (
                <Link
                  className="flex items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 transition-colors hover:border-primary/45 hover:bg-surface-container-low/40"
                  to={'/weddings/' + w.id}
                  key={w.id}
                >
                  <div>
                    <strong className="font-headline text-2xl font-semibold text-on-surface">
                      {w.displayName}
                    </strong>
                    <p className="mt-0.5 text-xs capitalize text-on-surface-variant">{w.role}</p>
                  </div>
                  <ArrowRight className="size-4 text-primary" aria-hidden="true" />
                </Link>
              ))}
            </div>
          )
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <Link
            className="flex flex-col justify-between gap-4 rounded-xl bg-primary p-7 text-on-primary transition-colors duration-150 hover:bg-primary-hover"
            to="/create"
          >
            <div className="flex size-10 items-center justify-center rounded-lg bg-on-primary/15">
              <Plus className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-headline text-3xl font-semibold">Create Wedding</h2>
              <p className="mt-1.5 text-sm text-on-primary/85">
                Start with your names. Set the date when you’re ready.
              </p>
            </div>
          </Link>
          <Link
            className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-7 text-on-surface transition-colors duration-150 hover:border-primary/45 hover:bg-surface-container-low"
            to="/join"
          >
            <div className="flex size-10 items-center justify-center rounded-lg bg-primary-container text-on-primary-container">
              <HeartHandshake className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-headline text-3xl font-semibold">Join Wedding</h2>
              <p className="mt-1.5 text-sm text-on-surface-variant">
                Open an invitation from your family.
              </p>
            </div>
          </Link>
        </div>
      </main>
    </div>
  )
}
export function Join() {
  const { profile, loading, call, logout } = useSession()
  const [token] = useState(() => window.location.hash.slice(1))
  const [guestInput, setGuestInput] = useState('')
  const [guestError, setGuestError] = useState('')
  const [notice, setNotice] = useState(''),
    [busy, wait] = useState(false)
  const request = useRequest(),
    navigate = useNavigate()
  useEffect(() => {
    window.history.replaceState(window.history.state, '', '/join')
  }, [])
  if (loading)
    return (
      <main className="grid min-h-dvh place-items-center bg-surface p-8">
        <p className="text-sm text-on-surface-variant">Checking your invitation…</p>
      </main>
    )
  if (token && !profile) return <SignIn />
  if (token && !isOrganizerVerified(profile)) return <SignIn verify />
  async function respond(decision) {
    wait(true)
    try {
      const result = await request('organizer-invites/' + decision, 'POST', { token })
      await call('GET')
      navigate(decision === 'accept' ? '/weddings/' + result.weddingId : '/weddings', {
        replace: true,
      })
    } catch (e) {
      setNotice(e.message)
      wait(false)
    }
  }
  if (token)
    return (
      <div className="min-h-dvh bg-surface text-on-surface">
        <header className="border-b border-outline-variant bg-surface">
          <div className="mx-auto flex h-18 max-w-lg items-center justify-between px-6">
            <Link to="/">
              <BrandMark size={26} />
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-lg px-6 py-12">
          <div className="space-y-6 rounded-xl border border-outline-variant bg-surface-container-lowest p-7">
            <h1 className="font-headline text-4xl font-semibold text-on-surface">Join Wedding</h1>
            {profile.emailVerified ? (
              <>
                <p className="text-sm leading-[22px] text-on-surface-variant">
                  Respond using <strong className="text-on-surface">{profile.email}</strong>. Only
                  accept an invitation from a family you know.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={busy} onClick={() => respond('accept')}>
                    Accept Invitation
                  </Button>
                  <button
                    className="min-h-11 cursor-pointer rounded-lg border border-outline-variant px-5 py-2.5 text-sm font-semibold text-on-surface hover:bg-surface-container-low"
                    disabled={busy}
                    onClick={() => respond('decline')}
                  >
                    Decline
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm leading-[22px] text-on-surface-variant">
                Link the Google account matching the invited email in{' '}
                <Link className="font-semibold text-primary underline" to="/profile">
                  your profile
                </Link>
                , then reopen this link.
              </p>
            )}
            {notice && (
              <p role="alert" className="text-sm text-error">
                {notice}
              </p>
            )}
            <div className="border-t border-outline-variant pt-4">
              <button
                className="cursor-pointer text-sm font-semibold text-on-surface-variant hover:text-on-surface"
                onClick={logout}
              >
                Sign Out
              </button>
            </div>
          </div>
        </main>
      </div>
    )
  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface">
        <div className="mx-auto flex h-18 max-w-lg items-center justify-between px-6">
          <Link to="/">
            <BrandMark size={26} />
          </Link>
          <Link
            to="/login"
            className="text-sm font-semibold text-on-surface-variant hover:text-on-surface"
          >
            Organizer Sign In
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-6 px-6 py-12">
        <Link
          to={profile ? '/weddings' : '/'}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {profile ? 'My Weddings' : 'Back Home'}
        </Link>

        <section className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-7">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              {profile ? 'Attend Another Wedding' : 'No Login Required'}
            </p>
            <h1 className="mt-1 font-headline text-4xl font-semibold text-on-surface">
              Join a Wedding as a Guest
            </h1>
            <p className="mt-2 text-sm leading-[22px] text-on-surface-variant">
              {profile
                ? 'Paste an invitation link from another family to view their ceremonies and RSVP as a guest. Links for weddings you organize open in read-only preview mode.'
                : 'Invited guests never need an account. Paste your personalized invitation link or code from WhatsApp to view ceremonies and RSVP directly.'}
            </p>
          </div>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              const extracted = extractGuestToken(guestInput)
              if (extracted.length < 16) {
                setGuestError('Paste your full invitation link or code shared by the family.')
                return
              }
              setGuestError('')
              window.location.href = '/guest#' + extracted
            }}
          >
            <label className="block text-xs font-semibold text-on-surface">
              Invitation Link or Code
              <input
                type="text"
                placeholder="Paste link (e.g., .../guest#abc123) or code"
                className="field"
                value={guestInput}
                onChange={(e) => {
                  setGuestInput(e.target.value)
                  if (guestError) setGuestError('')
                }}
              />
            </label>
            {guestError && (
              <p role="alert" className="text-xs font-medium text-error">
                {guestError}
              </p>
            )}
            <Button type="submit" className="w-full">
              Open My Invitation
            </Button>
          </form>
        </section>

        <section className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-6">
          <h2 className="font-sans text-sm font-semibold text-on-surface">
            Joining as a Family Organizer?
          </h2>
          <p className="text-xs leading-[18px] text-on-surface-variant">
            Open the private organizer invitation link sent by the wedding owner or co-owner. Only
            organizers need to sign in with the invited email address.
          </p>
        </section>
      </main>
    </div>
  )
}
export function Setup() {
  const { data, error } = useData('drafts?limit=1')
  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface">
        <div className="mx-auto flex h-18 max-w-3xl items-center justify-between px-6">
          <Link to="/">
            <BrandMark size={26} />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-10 md:py-12">
        <Link
          to="/weddings"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          My Weddings
        </Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            New Celebration
          </p>
          <h1 className="mt-1 font-headline text-4xl font-semibold text-on-surface md:text-5xl">
            Create Wedding
          </h1>
        </div>
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-outline-variant bg-error-container p-4 text-sm text-on-error-container"
          >
            {error}
          </p>
        ) : !data ? (
          <p className="text-sm text-on-surface-variant">Checking for a draft…</p>
        ) : (
          <Form initial={data[0]} />
        )}
      </main>
    </div>
  )
}

function Form({ initial }) {
  const request = useRequest(),
    navigate = useNavigate()
  const { call } = useSession()
  const [form, set] = useState(initial?.form || {})
  const [errors, setErrors] = useState({})
  const [photo, pick] = useState(null)
  const [status, notify] = useState(initial ? 'Draft restored' : '')
  const [busy, wait] = useState(false)
  const draft = useRef(initial),
    queue = useRef(Promise.resolve()),
    timer = useRef(),
    draftKey = useRef(crypto.randomUUID())
  useEffect(() => () => clearTimeout(timer.current), [])
  function save(next) {
    const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== '' && v != null))
    queue.current = queue.current
      .catch(() => {})
      .then(async () => {
        const d = draft.current
        draft.current = await request(
          d ? 'drafts/' + d.id : 'drafts',
          d ? 'PATCH' : 'POST',
          { form: clean },
          d?.revision,
          draftKey.current,
        )
        notify('Draft saved')
      })
    return queue.current
  }
  function update(k, value) {
    const next = { ...form, [k]: value }
    set(next)
    if (errors[k]) {
      setErrors((prev) => ({ ...prev, [k]: undefined }))
    }
    notify('Saving…')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => save(next).catch((e) => notify(e.message)), 450)
  }
  function field(k, label, required = false, type = 'text', extra = {}) {
    return (
      <label className="text-xs font-semibold text-on-surface">
        {label}
        <input
          className="field"
          type={type}
          required={required}
          maxLength={k === 'hashtag' ? 80 : 100}
          value={form[k] ?? ''}
          onChange={(e) => update(k, e.target.value)}
          {...extra}
        />
        {errors[k] && (
          <span role="alert" className="mt-1 block font-normal text-error">
            {errors[k]}
          </span>
        )}
      </label>
    )
  }
  async function submit(e) {
    e.preventDefault()
    const nextErrors = validateWeddingForm(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      notify('Please fix the highlighted details before creating your wedding.')
      return
    }
    wait(true)
    clearTimeout(timer.current)
    try {
      await save(form)
      const d = draft.current
      const w = await request(
        'weddings',
        'POST',
        { ...d.form, draftId: d.id },
        undefined,
        'setup-' + d.id,
      )
      let warning = ''
      if (photo)
        try {
          const ticket = await request('weddings/' + w.id + '/uploads', 'POST', {
            purpose: 'cover',
            contentType: photo.type,
            bytes: photo.size,
          })
          const uploaded = await fetch(ticket.url, {
            method: 'PUT',
            headers: ticket.headers,
            body: photo,
          })
          if (!uploaded.ok) throw new Error('Upload failed.')
          await request(
            'weddings/' + w.id + '/uploads/' + ticket.uploadId + '/complete',
            'POST',
            {},
          )
        } catch {
          warning = ' The photograph could not be saved. Check storage configuration.'
        }
      await call('GET')
      navigate('/weddings/' + w.id, {
        replace: true,
        state: { notice: 'Wedding created.' + warning },
      })
    } catch (err) {
      notify(err.message || 'Reload to check your wedding.')
      wait(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset
        disabled={busy}
        className="grid gap-5 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 sm:grid-cols-2 sm:p-8"
      >
        {field('brideName', "Bride's name", true)}
        {field('groomName', "Groom's name", true)}
        {field('relationship', 'Your relationship', true)}
        <label className="text-xs font-semibold text-on-surface">
          Family side
          <select
            required
            className="field"
            value={form.side || ''}
            onChange={(e) => update('side', e.target.value)}
          >
            <option value="">Choose family</option>
            <option value="bride">Bride</option>
            <option value="groom">Groom</option>
            <option value="joint">Joint</option>
          </select>
          {errors.side && (
            <span role="alert" className="mt-1 block font-normal text-error">
              {errors.side}
            </span>
          )}
        </label>
        <h2 className="mt-2 border-t border-outline-variant pt-5 font-headline text-2xl font-semibold text-on-surface sm:col-span-2">
          Optional details
        </h2>
        {field('date', 'Wedding date', false, 'date', {
          min: localIsoDate(0),
          max: localIsoDate(10),
        })}
        {field('venue', 'Venue')}
        {field('hashtag', 'Wedding hashtag')}
        <label className="text-xs font-semibold text-on-surface">
          Estimated budget (₹)
          <input
            type="number"
            min="0"
            max="90071992547409"
            step="0.01"
            className="field tabular-nums"
            defaultValue={
              initial?.form.estimatedBudgetPaise != null
                ? initial.form.estimatedBudgetPaise / 100
                : ''
            }
            onChange={(e) =>
              update(
                'estimatedBudgetPaise',
                e.target.value ? Math.round(Number(e.target.value) * 100) : undefined,
              )
            }
          />
          {errors.estimatedBudgetPaise && (
            <span role="alert" className="mt-1 block font-normal text-error">
              {errors.estimatedBudgetPaise}
            </span>
          )}
        </label>
        <label className="text-xs font-semibold text-on-surface sm:col-span-2">
          Wedding photograph
          <input
            type="file"
            className="field"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => pick(e.target.files[0])}
          />
          <span className="mt-1 block font-normal text-on-surface-variant">
            Uploaded after creation. Reselect when resuming a draft.
          </span>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant pt-5 sm:col-span-2">
          <p role="status" className="text-xs text-on-surface-variant">
            {busy ? 'Preparing your wedding…' : status}
          </p>
          <Button type="submit">{busy ? 'Creating…' : 'Create Wedding'}</Button>
        </div>
      </fieldset>
    </form>
  )
}

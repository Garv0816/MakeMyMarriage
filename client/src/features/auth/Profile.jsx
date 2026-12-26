import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/common/BrandMark'
import { useSession, destination } from './Session'
import { google, message } from './firebase'

export function Profile() {
  const { profile, user, call, logout } = useSession()
  const [name, setName] = useState(profile.displayName)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(fn) {
    setBusy(true)
    setNotice('')
    try {
      await fn()
    } catch (e) {
      setNotice(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface">
        <div className="mx-auto flex h-18 max-w-xl items-center justify-between px-6">
          <Link to="/">
            <BrandMark size={26} />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-6 px-6 py-10 md:py-12">
        <Link
          to={destination(profile)}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back
        </Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Account</p>
          <h1 className="mt-1 font-headline text-4xl font-semibold text-on-surface md:text-5xl">
            Your profile
          </h1>
        </div>

        <section className="space-y-5 rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                await call('PATCH', { displayName: name.trim() }, profile.revision)
                setNotice('Profile saved.')
              })
            }}
          >
            <label className="block text-xs font-semibold text-on-surface">
              Display name
              <input
                className="field"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <Button disabled={busy || !name.trim()} type="submit">
              Save Changes
            </Button>
          </form>

          <div className="space-y-3 border-t border-outline-variant pt-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-on-surface-variant">{profile.email || 'Email not linked'}</span>
              {profile.emailVerified ? (
                <span className="inline-flex items-center gap-1 rounded bg-success-container px-2.5 py-0.5 text-xs font-semibold text-on-success-container">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" /> Verified
                </span>
              ) : (
                profile.email && (
                  <Link to="/verify-email" className="font-semibold text-primary underline">
                    Verify Email
                  </Link>
                )
              )}
            </div>
            {!user.providerData.some((p) => p.providerId === 'google.com') && (
              <Button
                className="border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await google()
                    await result.user.getIdToken(true)
                    await call('PUT', {})
                    setNotice('Google account linked.')
                  })
                }
              >
                Link Google Account
              </Button>
            )}
            {profile.phone && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-on-surface tabular-nums">{profile.phone}</span>
                {profile.phoneVerified && (
                  <span className="inline-flex items-center gap-1 rounded bg-success-container px-2.5 py-0.5 text-xs font-semibold text-on-success-container">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" /> Verified
                  </span>
                )}
              </div>
            )}
          </div>

          {notice && (
            <p
              role="status"
              className="rounded-lg border border-outline-variant bg-primary-container px-4 py-2.5 text-sm text-on-primary-container"
            >
              {notice}
            </p>
          )}
        </section>

        <div className="flex items-center justify-between rounded-xl border border-outline-variant bg-surface-container-low p-5">
          <Button
            className="border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface"
            onClick={logout}
            disabled={busy}
          >
            Sign Out
          </Button>
          <button
            className="cursor-pointer text-sm font-semibold text-error hover:underline"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  'Permanently delete your account? Transfer or delete any owned weddings first.',
                )
              )
                run(async () => {
                  await call('DELETE', undefined, profile.revision)
                  await logout()
                })
            }}
          >
            Delete Account
          </button>
        </div>
      </main>
    </div>
  )
}

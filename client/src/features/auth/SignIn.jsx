import { useState, useEffect, useRef } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { CircleUserRound, MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/common/BrandMark'
import hero from '@/assets/organizer.png'
import {
  auth,
  devVerifyEmail,
  google,
  localDemo,
  message,
  registerWithEmail,
  resetPassword,
  sendVerificationEmail,
  signInWithEmail,
} from './firebase'
import { useSession, destination, isOrganizerVerified } from './Session'

export default function SignIn({ register = false, verify = false }) {
  const { loading, profile, call, logout, notice, error: sessionError } = useSession()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, report] = useState('')
  const [info, setInfo] = useState('')
  const [busy, wait] = useState(false)
  const autoVerifyStarted = useRef(false)
  const verified = isOrganizerVerified(profile)

  useEffect(() => {
    report('')
    setInfo('')
    setPassword('')
  }, [register, verify])

  useEffect(() => {
    if (!localDemo || !verify || loading || !profile || verified) return
    if (autoVerifyStarted.current) return
    autoVerifyStarted.current = true
    wait(true)
    report('')
    devVerifyEmail()
      .then(() => call('PUT', {}))
      .catch((e) => {
        autoVerifyStarted.current = false
        report(message(e))
      })
      .finally(() => wait(false))
  }, [verify, loading, profile, verified, call])

  if (loading)
    return (
      <main className="grid min-h-dvh place-items-center bg-surface p-8">
        <p role="status" className="text-sm text-on-surface-variant">
          Checking your session…
        </p>
      </main>
    )
  if (profile && (!verify || verified)) return <Navigate to={destination(profile)} replace />
  if (localDemo && verify && profile && !verified && !error)
    return (
      <main className="grid min-h-dvh place-items-center bg-surface p-8">
        <p role="status" className="text-sm text-on-surface-variant">
          Signing you in…
        </p>
      </main>
    )

  async function run(action) {
    wait(true)
    report('')
    setInfo('')
    try {
      await action()
    } catch (e) {
      report(message(e))
    } finally {
      wait(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    await run(async () => {
      if (verify) {
        if (!auth?.currentUser) return
        await auth.currentUser.reload()
        await auth.currentUser.getIdToken(true)
        const updated = await call('PUT', {})
        if (!isOrganizerVerified(updated)) {
          report('Your email is not verified yet. Open the link in your inbox, then try again.')
        }
        return
      }
      if (register) {
        await registerWithEmail(email, password, name)
        await call('PUT', {})
      } else {
        await signInWithEmail(email, password)
      }
    })
  }

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-surface lg:grid-cols-12">
      <aside className="relative hidden overflow-hidden border-r border-outline-variant bg-surface-container-low lg:col-span-6 lg:block">
        <img
          src={hero}
          alt="Sunlit Jaipur wedding mandap with ivory drapery and jasmine"
          className="h-full min-h-dvh w-full object-cover"
        />
        <div className="absolute inset-0 flex flex-col justify-between bg-on-surface/35 p-12">
          <Link
            to="/"
            className="inline-flex self-start rounded-lg border border-outline-variant bg-surface px-4 py-2 transition-colors duration-150 hover:bg-surface-container-low"
          >
            <BrandMark size={26} />
          </Link>
          <div className="max-w-md rounded-xl border border-outline-variant bg-surface p-6">
            <p className="font-headline text-[28px] leading-[34px] font-semibold text-on-surface">
              “A calm, private space where both families plan every ceremony together.”
            </p>
            <p className="mt-2 text-xs leading-[18px] text-on-surface-variant">
              Email sign-in keeps organizer access simple and secure. Invited guests never need an
              account.
            </p>
          </div>
        </div>
      </aside>

      <main className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:col-span-6 lg:px-20">
        <div className="mx-auto flex w-full max-w-md flex-col gap-7">
          <div className="flex items-center justify-between lg:hidden">
            <Link to="/">
              <BrandMark size={26} />
            </Link>
          </div>

          <header>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              ORGANIZER ACCESS
            </p>
            <h1 className="mt-1 font-headline text-[28px] leading-[34px] font-semibold tracking-tight text-on-surface lg:text-[36px] lg:leading-[44px]">
              {verify ? 'Verify your email' : register ? 'Create your account' : 'Welcome back'}
            </h1>
            <p className="mt-2 text-sm leading-[22px] text-on-surface-variant">
              {verify
                ? 'We sent a verification link to your email address. Confirm it to unlock your wedding workspace.'
                : register
                  ? 'Create an organizer account with your email address or continue with Google.'
                  : 'Sign in with your email address or Google to manage your wedding.'}
            </p>
          </header>

          {notice && (
            <p
              role="alert"
              className="rounded-lg border border-outline-variant bg-warning-container px-4 py-3 text-sm text-on-warning-container"
            >
              {notice}
            </p>
          )}
          {!auth && (
            <p
              role="alert"
              className="rounded-lg border border-outline-variant bg-warning-container px-4 py-3 text-sm text-on-warning-container"
            >
              Organizer sign-in is awaiting Firebase configuration.
            </p>
          )}
          {localDemo && !verify && (
            <p className="rounded-lg border border-outline-variant bg-primary-container px-4 py-3 text-sm text-on-primary-container">
              Local preview · Email sign-up is verified automatically with no inbox required.
            </p>
          )}
          {sessionError && (
            <div className="space-y-3 rounded-xl border border-outline-variant bg-error-container p-4">
              <p role="alert" className="text-sm text-on-error-container">
                {sessionError}
              </p>
              <Button onClick={logout}>Sign Out</Button>
            </div>
          )}

          {!verify && (
            <>
              <Button
                className="min-h-12 w-full border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low"
                disabled={!auth || busy || !!sessionError}
                onClick={() => run(google)}
              >
                <CircleUserRound className="size-5 text-primary" aria-hidden="true" />
                Continue with Google
              </Button>
              <div className="flex items-center gap-4">
                <div className="h-px flex-1 bg-outline-variant" />
                <span className="text-xs text-on-surface-variant">or continue with email</span>
                <div className="h-px flex-1 bg-outline-variant" />
              </div>
            </>
          )}

          <form
            className={`flex flex-col gap-4 ${
              verify
                ? 'rounded-xl border border-outline-variant bg-surface-container-lowest p-6'
                : ''
            }`}
            onSubmit={submit}
          >
            {verify ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 text-on-surface">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-primary-container text-on-primary-container">
                    <MailCheck className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Check your inbox</p>
                    <p className="truncate text-xs text-on-surface-variant">
                      {profile?.email || 'Your email address'}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  className="w-full border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low"
                  disabled={busy || !auth}
                  onClick={() =>
                    run(async () => {
                      await sendVerificationEmail()
                      if (localDemo) await call('PUT', {})
                      else setInfo('Verification email sent. Check your inbox and spam folder.')
                    })
                  }
                >
                  Resend Verification Email
                </Button>
              </div>
            ) : (
              <>
                {register && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-on-surface">Full name</span>
                    <input
                      className="field mt-0"
                      type="text"
                      autoComplete="name"
                      required
                      maxLength={100}
                      placeholder="Priya Sharma"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-on-surface">Email address</span>
                  <input
                    className="field mt-0"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-on-surface">Password</span>
                    {!register && (
                      <button
                        type="button"
                        disabled={busy || !auth || !email.trim()}
                        className="cursor-pointer text-xs font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-50"
                        onClick={() =>
                          run(async () => {
                            await resetPassword(email)
                            setInfo('Password reset email sent. Check your inbox.')
                          })
                        }
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    className="field mt-0"
                    type="password"
                    autoComplete={register ? 'new-password' : 'current-password'}
                    required
                    minLength={6}
                    placeholder={register ? 'At least 6 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
              </>
            )}

            {info && (
              <p
                role="status"
                className="rounded-lg border border-outline-variant bg-primary-container px-3.5 py-2.5 text-xs text-on-primary-container"
              >
                {info}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-error">
                {error}
              </p>
            )}

            <Button
              className="min-h-12 w-full"
              type="submit"
              disabled={busy || !auth || !!sessionError}
            >
              {busy
                ? 'Please wait…'
                : verify
                  ? 'I’ve Verified — Continue'
                  : register
                    ? 'Create Account'
                    : 'Sign In'}
            </Button>
          </form>

          {verify ? (
            <div className="flex items-center justify-between text-sm">
              <Link className="font-semibold text-primary hover:underline" to="/profile">
                Profile
              </Link>
              <button
                className="cursor-pointer font-semibold text-on-surface-variant hover:text-on-surface"
                onClick={logout}
              >
                Sign Out
              </button>
            </div>
          ) : (
            <p className="text-center text-sm text-on-surface-variant">
              {register ? 'Already have an account? ' : 'New to MakeMyMarriage? '}
              <Link
                className="font-semibold text-primary hover:underline"
                to={register ? '/login' : '/register'}
              >
                {register ? 'Sign In' : 'Create Account'}
              </Link>
            </p>
          )}

          <p className="border-t border-outline-variant pt-5 text-xs leading-[18px] text-on-surface-variant">
            Invited as a wedding guest? You don’t need to sign in—open the personalized link shared
            with you on WhatsApp.
          </p>
        </div>
      </main>
    </div>
  )
}

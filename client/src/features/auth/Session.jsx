import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import { useDispatch } from 'react-redux'
import { api } from '@/app/store'
import { accountApi } from './accountApi'
import { auth, message } from './firebase'
import { Navigate, Outlet } from 'react-router-dom'
import { Button } from '@/components/ui/button'

const Session = createContext(null)
const ORGANIZER_WEDDINGS_KEY = 'mmm-organizer-weddings'
function setOrganizerWeddings(weddingIds) {
  try {
    localStorage.removeItem('mmm-organizer-active')
    if (Array.isArray(weddingIds)) {
      localStorage.setItem(ORGANIZER_WEDDINGS_KEY, JSON.stringify(weddingIds.map(String)))
    } else {
      localStorage.removeItem(ORGANIZER_WEDDINGS_KEY)
    }
  } catch {
    // ignore storage errors
  }
}
export const useSession = () => useContext(Session)
export function isOrganizerVerified(profile) {
  return Boolean(profile?.organizerVerified ?? (profile?.emailVerified || profile?.phoneVerified))
}
export function destination(profile) {
  if (!isOrganizerVerified(profile)) return '/verify-email'
  const ids = profile.weddingIds
  return ids.length === 0 ? '/' : ids.length === 1 ? '/weddings/' + ids[0] : '/weddings'
}

export function SessionProvider({ children }) {
  const [state, set] = useState({ loading: !!auth })
  const [notice, setNotice] = useState('')
  const dispatch = useDispatch()
  const [request] = accountApi.useAccountMutation()
  const logout = useCallback(async () => {
    set({ loading: true })
    dispatch(api.util.resetApiState())
    try {
      await signOut(auth)
      setOrganizerWeddings(null)
      set({})
    } catch {
      set({ error: 'Sign-out failed. Retry before leaving this device.' })
    }
  }, [dispatch])

  const call = useCallback(
    async (method, body, revision) => {
      const user = auth.currentUser
      try {
        const data = await request({ method, body, revision, uid: user.uid }).unwrap()
        if (auth.currentUser === user && data) {
          setOrganizerWeddings(data.weddingIds || [])
          set({ profile: data, user })
        }
        return data
      } catch (error) {
        if (
          auth.currentUser === user &&
          (error.status === 401 || error.data?.error?.code === 'DELETE_PENDING')
        ) {
          setNotice(error.data?.error?.message || 'Your session expired. Please sign in again.')
          await logout()
        }
        throw error
      }
    },
    [request, logout],
  )

  useEffect(() => {
    if (!auth) return
    let active = true
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!active) return
      dispatch(api.util.resetApiState())
      if (!user) {
        setOrganizerWeddings(null)
        set({})
        return
      }
      setNotice('')
      set({ loading: true })
      call('PUT', {}).catch((error) => {
        if (active && auth.currentUser === user) set({ error: message(error) })
      })
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [dispatch, call])

  const refresh = useCallback(() => {
    if (!auth?.currentUser) return
    call('GET').catch((e) => {
      if (auth.currentUser) {
        set((prev) =>
          prev.profile ? { ...prev, refreshError: message(e) } : { error: message(e) },
        )
      }
    })
  }, [call])

  const dismissRefreshError = useCallback(() => {
    set((prev) => (prev.refreshError ? { ...prev, refreshError: undefined } : prev))
  }, [])

  useEffect(() => {
    if (!state.profile) return
    window.addEventListener('focus', refresh)
    const timer = setInterval(refresh, 300000)
    return () => {
      window.removeEventListener('focus', refresh)
      clearInterval(timer)
    }
  }, [state.profile, refresh])

  return (
    <Session.Provider value={{ ...state, notice, call, logout, refresh, dismissRefreshError }}>
      {children}
    </Session.Provider>
  )
}

export function Gate({ organizer = false }) {
  const { profile, error, refreshError, loading, logout, refresh, dismissRefreshError } =
    useSession()
  if (loading)
    return (
      <p role="status" className="p-8">
        Checking your session…
      </p>
    )
  if (error)
    return (
      <main className="p-8">
        <p role="alert">{error}</p>
        <Button onClick={logout}>Sign Out</Button>
      </main>
    )
  if (!profile) return <Navigate to="/login" replace />
  if (organizer && !isOrganizerVerified(profile)) return <Navigate to="/verify-email" replace />
  return (
    <>
      {refreshError && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant bg-warning-container px-5 py-2.5 text-xs text-on-warning-container"
        >
          <span>Could not refresh your session: {refreshError}</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={refresh}
              className="cursor-pointer font-semibold underline underline-offset-2"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={dismissRefreshError}
              className="cursor-pointer font-semibold hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      <Outlet />
    </>
  )
}

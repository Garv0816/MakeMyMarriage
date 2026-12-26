import { useCallback, useEffect, useState } from 'react'
import { auth } from '../auth/firebase'
import { useSession } from '../auth/Session'
import { api } from '@/app/store'

export const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '')

const endpoints = api.injectEndpoints({
  endpoints: (build) => ({
    weddingRequest: build.mutation({
      async queryFn({ url, method, body, revision, key, raw }, ctx, extra, baseQuery) {
        const user = auth.currentUser
        if (!user) return { error: { status: 401 } }
        const headers = {}
        try {
          headers.Authorization = 'Bearer ' + (await user.getIdToken())
        } catch {
          return { error: { status: 401 } }
        }
        if (revision) headers['If-Match'] = '"' + revision + '"'
        if (key) headers['Idempotency-Key'] = key
        const { data, error } = await baseQuery({ url, method, body, headers, cache: 'no-store' })
        if (error) return { error }
        return {
          data: raw ? { data: data?.data ?? null, page: data?.page ?? null } : (data?.data ?? null),
        }
      },
    }),
  }),
})

export function useRequest() {
  const [execute] = endpoints.useWeddingRequestMutation()
  const { logout } = useSession()
  return useCallback(
    async (url, method = 'GET', body, revision, key, raw = false) => {
      try {
        return await execute({
          url,
          method,
          body,
          revision,
          raw,
          key: key ?? (method === 'POST' ? crypto.randomUUID() : undefined),
        }).unwrap()
      } catch (e) {
        if (e.status === 401) await logout()
        throw new Error(e.data?.error?.message || 'Request failed. Please try again.', { cause: e })
      }
    },
    [execute, logout],
  )
}

export function useAllData(path, interval = 0) {
  const request = useRequest()
  const [state, set] = useState({})
  const [version, bump] = useState(0)
  useEffect(() => {
    let active = true
    let inFlight = false
    const fetchAll = async () => {
      const items = []
      const seen = new Set()
      let cursor = null
      const sep = path.includes('?') ? '&' : '?'
      for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
        const url = cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path
        const res = await request(url, 'GET', undefined, undefined, undefined, true)
        if (Array.isArray(res?.data)) items.push(...res.data)
        const next = res?.page?.nextCursor || null
        if (!next || seen.has(next)) break
        seen.add(next)
        cursor = next
      }
      return items
    }
    const load = (force = false) => {
      if (!force && inFlight) return
      inFlight = true
      fetchAll()
        .then((data) => {
          if (active) set({ path, data })
        })
        .catch((e) => {
          if (active) set({ path, error: e.message })
        })
        .finally(() => {
          inFlight = false
        })
    }
    if (path) load(true)
    const timer = interval ? setInterval(() => load(false), interval) : null
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [path, version, request, interval])
  return { ...(state.path === path ? state : {}), refresh: () => bump((i) => i + 1) }
}
export function useData(path, interval = 0) {
  const request = useRequest()
  const [state, set] = useState({})
  const [version, bump] = useState(0)
  useEffect(() => {
    let active = true
    let inFlight = false
    const load = (force = false) => {
      if (!force && inFlight) return
      inFlight = true
      request(path)
        .then((data) => {
          if (active) set({ path, data })
        })
        .catch((e) => {
          if (active) set({ path, error: e.message })
        })
        .finally(() => {
          inFlight = false
        })
    }
    if (path) load(true)
    const timer = interval ? setInterval(() => load(false), interval) : null
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [path, version, request, interval])
  return { ...(state.path === path ? state : {}), refresh: () => bump((i) => i + 1) }
}

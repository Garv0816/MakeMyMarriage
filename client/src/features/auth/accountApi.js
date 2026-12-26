import { api } from '@/app/store'
import { auth } from './firebase'

export const accountApi = api.injectEndpoints({
  endpoints: (build) => ({
    account: build.mutation({
      async queryFn({ method, body, revision, uid }, _, extra, baseQuery) {
        const user = auth?.currentUser
        if (!user || user.uid !== uid) return { error: { status: 401 } }
        let token
        try {
          token = await user.getIdToken()
        } catch {
          return { error: { status: 401 } }
        }
        const headers = { Authorization: 'Bearer ' + token }
        if (revision) headers['If-Match'] = '"' + revision + '"'
        const { data, error } = await baseQuery({
          url: 'me',
          method,
          headers,
          body,
          cache: 'no-store',
        })
        return error ? { error } : { data: data?.data ?? null }
      },
    }),
  }),
})

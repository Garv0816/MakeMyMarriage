import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middleware/identity.js'
import { ApiError, sendData } from '../../http/responses.js'
import { sync, readUser, edit, profile, remove } from './service.js'

const displayName = z.string().trim().min(1).max(100)
const patch = z
  .strictObject({
    displayName: displayName.optional(),
    preferences: z.record(z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/), z.boolean()).optional(),
    profileImageKey: z.string().max(200).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0)
function revision(req) {
  const header = req.get('If-Match')
  if (!header) throw new ApiError(428, 'REVISION_REQUIRED', 'Provide If-Match.')
  if (!/^"[1-9]\d*"$/.test(header)) throw new ApiError(412, 'STALE_PROFILE', 'Reload your profile.')
  return Number(header.slice(1, -1))
}

export function meRoutes(provider) {
  const router = Router()
  router.use(authenticate(provider))
  router.all('/', async (req, res) => {
    const db = req.app.locals.database?.master()
    if (!db) throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable')
    const identity = req.identity
    let result
    switch (req.method) {
      case 'PUT': {
        const fields = z.strictObject({ displayName: displayName.optional() }).parse(req.body ?? {})
        result = await sync(db, identity, fields.displayName)
        break
      }
      case 'GET':
        result = { user: await readUser(db, identity.uid) }
        break
      case 'PATCH': {
        const rev = revision(req)
        const { displayName: name, ...fields } = patch.parse(req.body)
        if (name) fields.name = name
        if (
          fields.profileImageKey &&
          (!fields.profileImageKey.startsWith('profiles/' + identity.uid + '/') ||
            fields.profileImageKey.includes('..'))
        )
          throw new ApiError(422, 'INVALID_IMAGE', 'Invalid profile image.')
        result = { user: await edit(db, identity.uid, rev, fields) }
        break
      }
      case 'DELETE':
        await remove(db, identity, revision(req), req.firebase)
        return res.sendStatus(204)
      default:
        throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Unsupported method.')
    }
    res.set('ETag', '"' + result.user.revision + '"')
    sendData(
      res,
      await profile(db, result.user, identity),
      result.created ? { status: 201, location: '/api/v1/me' } : {},
    )
  })
  return router
}

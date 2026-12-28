import { initializeApp, applicationDefault } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { ApiError } from '../http/responses.js'
import { readUser, verifiedOrganizer } from '../modules/users/service.js'

// Chain after authenticate on organizer routes. Profile access stays available for linking.
export async function requireOrganizer(req, res, next) {
  if (!req.app.locals.database)
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable')
  const user = await readUser(req.app.locals.database.master(), req.identity.uid)
  if (!verifiedOrganizer(user, req.identity))
    throw new ApiError(
      403,
      'VERIFICATION_REQUIRED',
      'Verify your email address or phone number to organize a wedding.',
    )
  req.organizer = user
  next()
}

let admin
export function firebaseAdmin() {
  if (!admin) {
    const projectId = process.env.FIREBASE_PROJECT_ID
    if (
      !projectId ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST ||
      !process.env.GOOGLE_APPLICATION_CREDENTIALS
    )
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Firebase Admin configuration required')
    admin = getAuth(initializeApp({ projectId, credential: applicationDefault() }))
  }
  return admin
}

export function authenticate(provider) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') || '')?.[1]
    const invalid = () => new ApiError(401, 'INVALID_SESSION', 'Please sign in again.')
    if (!token) throw invalid()
    let phase = 'init'
    try {
      const auth = provider()
      phase = 'verify'
      const claims = await auth.verifyIdToken(token, true)
      if (typeof claims?.uid !== 'string' || !claims.uid) throw invalid()
      const method = claims.firebase?.sign_in_provider
      if (!['google.com', 'phone', 'password'].includes(method)) throw invalid()
      phase = 'getUser'
      const user = await auth.getUser(claims.uid)
      if (user.disabled || !user.providerData?.some((p) => p.providerId === method)) throw invalid()
      req.identity = {
        uid: claims.uid,
        authTime: claims.auth_time,
        name: user.displayName,
        email: user.email,
        emailVerified: user.emailVerified,
        phone: user.phoneNumber,
      }
      req.firebase = auth
    } catch (e) {
      if (e instanceof ApiError) throw e
      if (
        [
          'auth/id-token-expired',
          'auth/id-token-revoked',
          'auth/argument-error',
          'auth/invalid-id-token',
          'auth/user-disabled',
          'auth/user-not-found',
        ].includes(e?.code)
      )
        throw invalid()
      req.app.locals.logger?.error(
        {
          requestId: req.id,
          phase,
          errorName: e?.name || null,
          errorCode: e?.code || null,
        },
        'Firebase Auth verification failed',
      )
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Cannot verify sign-in right now.')
    }
    next()
  }
}

import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import pino from 'pino'
import { parseConfig } from './config.js'
import { requestLogger } from './http/logging.js'
import { ApiError, handleError } from './http/responses.js'
import { health } from './modules/health/routes.js'
import { firebaseAdmin } from './middleware/identity.js'
import { meRoutes } from './modules/users/routes.js'
import { weddingRoutes } from './modules/weddings/routes.js'
import { guestRoutes } from './modules/guests/sessions.js'
import { privateStorage } from './integrations/s3/private.js'

export function createApp({
  config = parseConfig({}),
  logger = pino({ level: config.LOG_LEVEL }),
  database,
  storage = privateStorage(),
  authProvider = firebaseAdmin,
} = {}) {
  const app = express()
  if (
    (config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') &&
    (authProvider !== firebaseAdmin || process.env.FIREBASE_AUTH_EMULATOR_HOST)
  )
    throw new Error('Production requires live Firebase')
  if (config.TRUST_PROXY !== undefined) app.set('trust proxy', config.TRUST_PROXY)
  else if (config.NODE_ENV === 'production') app.set('trust proxy', 1)
  app.locals.database = database
  app.locals.storage = storage
  app.locals.logger = logger
  app.locals.clientOrigin = config.CLIENT_ORIGIN
  app.use(requestLogger(logger))
  app.use(helmet())
  app.use(
    cors({ origin: config.CLIENT_ORIGIN, exposedHeaders: ['X-Request-Id', 'ETag', 'Location'] }),
  )
  app.use(express.json({ limit: '100kb' }))
  app.use('/api/v1', health)
  app.use('/api/v1/me', meRoutes(authProvider))
  app.use('/api/v1/guest', guestRoutes())
  app.use('/api/v1', weddingRoutes(authProvider))
  app.use(() => {
    throw new ApiError(404, 'NOT_FOUND', 'Route not found')
  })
  // Express 5 also forwards rejected controller promises here.
  app.use(handleError)
  return app
}

export const app = createApp()

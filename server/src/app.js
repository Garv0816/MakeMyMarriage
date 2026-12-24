import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import pino from 'pino'
import { parseConfig } from './config.js'
import { requestLogger } from './http/logging.js'
import { ApiError, handleError } from './http/responses.js'
import { health } from './modules/health/routes.js'

export function createApp({ config = parseConfig({}), logger = pino({ level: config.LOG_LEVEL }), database } = {}) {
  const app = express()
  app.locals.database = database
  app.use(requestLogger(logger))
  app.use(helmet())
  app.use(cors({ origin: config.CLIENT_ORIGIN, exposedHeaders: ['X-Request-Id'] }))
  app.use(express.json({ limit: '100kb' }))
  app.use('/api/v1', health)
  app.use(() => { throw new ApiError(404, 'NOT_FOUND', 'Route not found') })
  // Express 5 also forwards rejected controller promises here.
  app.use(handleError)
  return app
}

export const app = createApp()

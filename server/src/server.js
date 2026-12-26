import pino from 'pino'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { createDatabase } from './database/manager.js'
import { startServer } from './lifecycle.js'
import { firebaseAdmin } from './middleware/identity.js'
import { resumeRemovals } from './modules/users/service.js'

const config = loadConfig()
const logger = pino({ level: config.LOG_LEVEL })
const database = createDatabase(config.MONGODB_URI, logger)
const app = createApp({ config, logger, database })

try {
  const { shutdown } = await startServer(app, config.PORT, database, logger)
  if (
    config.MONGODB_URI &&
    process.env.FIREBASE_PROJECT_ID &&
    process.env.GOOGLE_APPLICATION_CREDENTIALS
  ) {
    Promise.resolve()
      .then(() => resumeRemovals(database.master(), firebaseAdmin()))
      .catch(() =>
        logger.error(
          'Account removal recovery unavailable. Check Firebase and MongoDB configuration.',
        ),
      )
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      logger.info({ signal }, 'Stopping API')
      try {
        await shutdown()
      } catch {
        logger.error('Shutdown failed')
        process.exitCode = 1
      }
    })
  }
} catch {
  logger.fatal('API startup failed. Check MongoDB connectivity and port availability.')
  process.exitCode = 1
}

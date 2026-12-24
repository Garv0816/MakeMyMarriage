import pino from 'pino'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { createDatabase } from './database/manager.js'
import { startServer } from './lifecycle.js'

const config = loadConfig()
const logger = pino({ level: config.LOG_LEVEL })
const database = createDatabase(config.MONGODB_URI, logger)
const app = createApp({ config, logger, database })

try {
  const { shutdown } = await startServer(app, config.PORT, database, logger)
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

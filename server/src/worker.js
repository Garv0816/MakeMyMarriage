import { loadConfig } from './config.js'
import { createDatabase } from './database/manager.js'
import { privateStorage } from './integrations/s3/private.js'
import { startJobs } from './queues/jobs.js'

const { REDIS_URL, MONGODB_URI } = loadConfig()
if (!REDIS_URL || !MONGODB_URI)
  throw new Error('Set REDIS_URL and MONGODB_URI before starting the worker.')
const database = createDatabase(MONGODB_URI, console)
await database.connect()
const close = startJobs(database, privateStorage(), REDIS_URL)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await close()
    await database.close()
  })

import { loadConfig } from './config.js'
import { Worker } from 'bullmq'
import Redis from 'ioredis'

const { REDIS_URL } = loadConfig()
if (!REDIS_URL) throw new Error('Set REDIS_URL in server/.env before starting the optional worker')
const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null })
const worker = new Worker('mmm-smoke', async job => {
  if (job.name !== 'ping') throw new Error('Unsupported job')
  return 'pong'
}, { connection })
worker.on('error', () => console.error('Worker error'))
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => {
  await worker.close()
  await connection.quit()
})


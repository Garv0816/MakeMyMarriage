import { Queue, Worker } from 'bullmq'
import Redis from 'ioredis'
import { maxAttempts, processJob } from '../workers/jobs.js'
import { releaseExpired } from '../modules/media/uploads.js'
import { change, stamp } from '../modules/weddings/common.js'

const name = 'mmm-jobs'
export async function dispatch(database, storage, queue) {
  const master = database.master()
  const weddings = await master
    .collection('weddings')
    .find({ state: { $in: ['planning', 'archived'] }, deletedAt: null })
    .toArray()
  for (const wedding of weddings) {
    try {
      await dispatchWedding(database, master, wedding, storage, queue)
    } catch {
      console.error('Wedding job dispatch interrupted', String(wedding._id))
    }
  }
}

async function dispatchWedding(database, master, wedding, storage, queue) {
  const weddingId = String(wedding._id)
  const tenant = await database.resolveWedding(weddingId)
  const jobs = tenant.collection('jobs'),
    now = new Date()
  await master.transaction((session) => releaseExpired(tenant, wedding._id, session))
  if (wedding.active) {
    const due = await tenant
      .collection('reminders')
      .find({ status: 'pending', deletedAt: null, dueAt: { $lte: now } })
      .toArray()
    for (const row of due) {
      const requestKey = 'reminder:' + row._id + ':' + row.revision
      await jobs.updateOne(
        { requestKey },
        {
          $setOnInsert: {
            requestKey,
            kind: 'reminder',
            targetId: row._id,
            targetRevision: row.revision,
            attempts: 0,
            state: 'pending',
            ...stamp(),
          },
        },
        { upsert: true },
      )
    }
  }
  const stale = new Date(Date.now() - 300000)
  await jobs.updateMany(
    { state: 'running', updatedAt: { $lt: stale }, attempts: { $gte: maxAttempts } },
    change({ state: 'failed', errorCode: 'JOB_FAILED' }),
  )
  const pending = await jobs
    .find({
      ...(!wedding.active && { kind: { $ne: 'reminder' } }),
      $or: [{ state: 'pending' }, { state: 'running', updatedAt: { $lt: stale } }],
      attempts: { $lt: maxAttempts },
    })
    .toArray()
  for (const row of pending) {
    const jobId = String(row._id)
    await queue.add(
      row.kind,
      { weddingId, jobId },
      {
        jobId,
        attempts: maxAttempts,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    )
  }
  const expired = await jobs
    .find({ state: 'succeeded', resultKey: { $exists: true }, expiresAt: { $lte: now } })
    .toArray()
  for (const job of expired) {
    await storage.remove(wedding._id, job.resultKey)
    await jobs.updateOne({ _id: job._id }, change({ state: 'expired' }))
  }
}
export function startJobs(database, storage, redisUrl) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null })
  const queue = new Queue(name, { connection })
  const worker = new Worker(name, (job) => processJob(database, storage, job.data), {
    connection,
    concurrency: 1,
  })
  for (const source of [connection, queue, worker])
    source.on('error', () => console.error('Job service unavailable'))
  let running
  const tick = () => {
    if (running) return
    running = dispatch(database, storage, queue)
      .catch(() => console.error('Job dispatch interrupted'))
      .finally(() => {
        running = null
      })
  }
  tick()
  const timer = setInterval(tick, 10000)
  return async () => {
    clearInterval(timer)
    await running
    await worker.close()
    await queue.close()
    await connection.quit()
  }
}

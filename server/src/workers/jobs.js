import sharp from 'sharp'
import { objectKey } from '../integrations/s3/private.js'
import { change, fail, membershipFilter, oid, stamp } from '../modules/weddings/common.js'
import { refreshGrants } from '../policies/access.js'
import { validatedManifest } from '../modules/media/exports.js'
import { reminderTarget } from '../modules/vault/reminders.js'
import { render } from './render.js'

async function context(master, tenant, wedding, actor, session) {
  const settings = await tenant.collection('settings').findOne({ _id: wedding._id }, { session })
  const req = { master, tenant, wedding, settings, accessTime: new Date() }
  if (actor.invitationId) {
    if (
      !wedding.active ||
      !settings.enabledModules.includes('invitations') ||
      !settings.enabledModules.includes('guests')
    )
      fail()
    req.invitation = await tenant
      .collection('invitations')
      .findOne({ _id: actor.invitationId, revokedAt: null, deletedAt: null }, { session })
    if (!req.invitation) fail()
  } else {
    req.organizer = { _id: actor.userId }
    req.member = await master
      .collection('memberships')
      .findOne(
        { weddingId: wedding._id, userId: actor.userId, ...membershipFilter(req.accessTime) },
        { session },
      )
    if (!req.member) fail()
    await refreshGrants(req, session)
  }
  return req
}
async function notify(master, tenant, wedding, job) {
  return master.transaction(async (session) => {
    const reminders = tenant.collection('reminders')
    const row = await reminders.findOne(
      {
        _id: job.targetId,
        revision: job.targetRevision,
        status: 'pending',
        dueAt: { $lte: new Date() },
        deletedAt: null,
      },
      { session },
    )
    if (!row || !wedding.active) return
    for (const userId of row.recipientIds) {
      try {
        const req = await context(master, tenant, wedding, { userId }, session)
        const result = await reminderTarget(req, row, session)
        if (!result || result.parent.status === 'cancelled') continue
        await tenant.collection('notifications').insertOne(
          {
            userId,
            reminderId: row._id,
            targetType: result.type,
            targetId: result.parent._id,
            dueAt: row.dueAt,
            ...stamp(),
          },
          { session },
        )
      } catch (e) {
        if (e.status !== 404) throw e
      }
    }
    await reminders.updateOne({ _id: row._id }, change({ status: 'sent' }), { session })
  })
}

export const maxAttempts = 3
export async function processJob(database, storage, { weddingId, jobId }) {
  const master = database.master(),
    wid = oid(weddingId)
  const wedding = await master.collection('weddings').findOne({ _id: wid, deletedAt: null })
  if (!wedding) return
  const tenant = await database.resolveWedding(weddingId)
  const jobs = tenant.collection('jobs')
  const job = await jobs.findOneAndUpdate(
    {
      _id: oid(jobId),
      ...(!wedding.active && { kind: { $ne: 'reminder' } }),
      $or: [
        { state: 'pending' },
        { state: 'running', updatedAt: { $lt: new Date(Date.now() - 300000) } },
      ],
      attempts: { $lt: maxAttempts },
    },
    { $set: { state: 'running', progress: 10, updatedAt: new Date() }, $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  )
  if (!job) return
  const filter = { _id: job._id, state: 'running', attempts: job.attempts }
  try {
    let result = {}
    if (job.kind === 'thumbnail') {
      const media = tenant.collection('media')
      const row = await media.findOne({ _id: job.targetId, deletedAt: null })
      if (!row) fail()
      const source = await storage.read(wid, row.objectKey, row.bytes, row.contentType)
      const thumbnail = await sharp(source, { limitInputPixels: 50000000 })
        .rotate()
        .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
        .webp()
        .toBuffer()
      const thumbnailKey = objectKey(wid, 'thumbnails', row._id)
      await storage.put(wid, thumbnailKey, thumbnail, 'image/webp')
      await media.updateOne({ _id: row._id, deletedAt: null }, { $set: { thumbnailKey } })
    } else if (job.kind === 'reminder') await notify(master, tenant, wedding, job)
    else {
      const req = await context(master, tenant, wedding, job)
      const data = await validatedManifest(req, job)
      const file = await render(storage, wid, data)
      const resultKey = objectKey(wid, 'exports', job._id)
      await storage.put(wid, resultKey, file.body, file.type)
      result = { resultKey, expiresAt: new Date(Date.now() + 86400000) }
    }
    await jobs.updateOne(
      filter,
      change({ ...result, state: 'succeeded', progress: 100, errorCode: null }),
    )
  } catch (e) {
    const terminal = job.attempts >= maxAttempts || [403, 404, 409, 422].includes(e.status)
    await jobs.updateOne(
      filter,
      change({ state: terminal ? 'failed' : 'pending', errorCode: 'JOB_FAILED' }),
    )
    if (!terminal) throw new Error('Job retry required', { cause: e })
  }
}

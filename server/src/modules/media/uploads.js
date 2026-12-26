import { setCover } from '../weddings/cover.js'
import { z } from 'zod'
import mongoose from 'mongoose'
import sharp from 'sharp'
import { objectKey } from '../../integrations/s3/private.js'
import {
  change,
  denied,
  fail,
  hash,
  key,
  list,
  newId,
  oid,
  owner,
  reply,
  stamp,
} from '../weddings/common.js'
import {
  actor,
  album,
  documentAllowed,
  edit,
  location,
  once,
  reader,
  ref,
  requestKey,
  signed,
  write,
} from './access.js'

const { Long } = mongoose.mongo
const quota = 500000000
const files = z.strictObject({
  purpose: z.enum(['photo', 'receipt', 'contract', 'cover']),
  albumId: ref.optional(),
  bytes: z.int().positive(),
  contentType: z.enum(['image/jpeg', 'image/webp', 'image/png', 'application/pdf']),
})
async function permission(req, row, session) {
  if (req.invitation && row.purpose !== 'photo') denied()
  if (row.purpose === 'photo') {
    if (!row.albumId) fail(422, 'ALBUM_REQUIRED', 'Select an album.')
    await album(req, row.albumId, session)
    if (req.invitation) {
      if (req.invitation.uploadsEnabled === false) denied()
    } else edit(req, 'albums')
  } else if (row.purpose === 'cover') owner(req)
  else edit(req, row.purpose === 'receipt' ? 'finance' : 'vendors')
}
export async function releaseExpired(db, wid, session) {
  const rows = await db
    .collection('jobs')
    .find({ kind: 'upload', state: 'reserved', expiresAt: { $lte: new Date() } }, { session })
    .toArray()
  for (const row of rows) {
    const result = await db
      .collection('jobs')
      .updateOne({ _id: row._id, state: 'reserved' }, change({ state: 'expired' }), { session })
    if (result.matchedCount)
      await db
        .collection('usage')
        .updateOne({ _id: wid }, { $inc: { reservedBytes: -Number(row.bytes) } }, { session })
  }
}
async function reserve(req, res) {
  const body = files.parse(req.body)
  const job = await write(req, async (session) => {
    await permission(req, body, session)
    const db = req.tenant,
      wid = req.wedding._id
    const jobs = db.collection('jobs'),
      requestId = requestKey(req),
      digest = hash(JSON.stringify(body))
    const prior = await jobs.findOne({ requestKey: requestId }, { session })
    if (prior) {
      if (prior.digest !== digest) fail(409, 'KEY_REUSED', 'Upload details changed.')
      if (prior.state !== 'reserved' || prior.expiresAt <= new Date())
        fail(409, 'INVALID_UPLOAD', 'Start a new upload.')
      return prior
    }
    if (['cover', 'photo'].includes(body.purpose) && !body.contentType.startsWith('image/'))
      fail(422, 'INVALID_FILE', 'Select an image.')
    await releaseExpired(db, wid, session)
    const usage = await db.collection('usage').findOne({ _id: wid }, { session })
    if (Number(usage.usedBytes) + Number(usage.reservedBytes) + body.bytes > quota)
      fail(409, 'STORAGE_FULL', 'Wedding storage is full.')
    if (body.bytes > 25000000) fail(422, 'FILE_TOO_LARGE', 'Files are limited to 25 MB.')
    const _id = newId()
    const row = {
      ...body,
      bytes: Long.fromNumber(body.bytes),
      _id,
      ...actor(req),
      requestKey: requestId,
      digest,
      objectKey: objectKey(wid, 'uploads', _id),
      kind: 'upload',
      state: 'reserved',
      expiresAt: new Date(Date.now() + 600000),
      ...stamp(),
    }
    await db
      .collection('usage')
      .updateOne({ _id: wid }, { $inc: { reservedBytes: body.bytes } }, { session })
    await jobs.insertOne(row, { session })
    return row
  })
  const ttl = Math.max(1, Math.floor((job.expiresAt - Date.now()) / 1000))
  const url = await req.app.locals.storage.signPut(
    req.wedding._id,
    job.objectKey,
    Number(job.bytes),
    job.contentType,
    ttl,
  )
  reply(
    res,
    {
      uploadId: String(job._id),
      method: 'PUT',
      url,
      headers: { 'Content-Type': job.contentType, 'If-None-Match': '*' },
      expiresAt: job.expiresAt,
    },
    location(req, job._id),
  )
}
async function upload(req, id, session) {
  const row = await req.tenant
    .collection('jobs')
    .findOne({ _id: id, kind: 'upload', ...actor(req) }, { session })
  if (!row) fail()
  await permission(req, row, session)
  if (row.state !== 'succeeded' && (row.state !== 'reserved' || row.expiresAt <= new Date()))
    fail(410, 'EXPIRED', 'Upload expired.')
  return row
}
async function verify(req, row) {
  const bytes = await req.app.locals.storage.read(
    req.wedding._id,
    row.objectKey,
    row.bytes,
    row.contentType,
  )
  try {
    if (bytes.length !== Number(row.bytes)) throw new Error()
    if (row.contentType === 'application/pdf') {
      if (bytes.subarray(0, 5).toString() !== '%PDF-' || !bytes.subarray(-1024).includes('%%EOF'))
        throw new Error()
    } else {
      const image = sharp(bytes, { limitInputPixels: 50000000, failOn: 'warning' })
      const meta = await image.metadata()
      if ('image/' + meta.format !== row.contentType) throw new Error()
      await image.resize(1, 1).toBuffer()
    }
  } catch {
    fail(422, 'INVALID_FILE', 'The file does not match the reserved format.')
  }
}
async function complete(req, res) {
  key(req)
  const id = oid(req.params.id)
  const row = await reader(req, (session) => upload(req, id, session))
  if (row.state !== 'succeeded') await verify(req, row)
  const data = await write(req, async (session) => {
    const job = await upload(req, id, session)
    if (job.state === 'succeeded') return job.result
    const db = req.tenant,
      wid = req.wedding._id,
      bytes = Number(job.bytes)
    const result = { uploaded: true, uploadId: String(id) }
    const usage = await db.collection('usage').findOne({ _id: wid }, { session })
    const cover = job.purpose === 'cover'
    const old = cover ? Number(usage.coverBytes ?? 0) : 0
    const updated = await db.collection('usage').updateOne(
      { _id: wid, reservedBytes: { $gte: bytes } },
      {
        $inc: { usedBytes: bytes - old, reservedBytes: -bytes },
        ...(cover ? { $set: { coverBytes: bytes } } : {}),
      },
      { session },
    )
    if (!updated.matchedCount) fail(409, 'INVALID_UPLOAD', 'Invalid storage reservation.')
    if (cover) {
      await setCover(db, wid, job.objectKey, session)
    } else if (job.purpose === 'photo') {
      result.mediaId = String(id)
      await db.collection('media').insertOne(
        {
          _id: id,
          albumId: job.albumId,
          objectKey: job.objectKey,
          contentType: job.contentType,
          bytes: Long.fromNumber(bytes),
          uploaderRef: actor(req),
          state: 'published',
          ...stamp(),
        },
        { session },
      )
      await db.collection('jobs').insertOne(
        {
          _id: newId(),
          kind: 'thumbnail',
          targetId: id,
          state: 'pending',
          requestKey: 'thumbnail:' + id,
          attempts: 0,
          ...stamp(),
        },
        { session },
      )
    }
    await db
      .collection('jobs')
      .updateOne({ _id: id, state: 'reserved' }, change({ state: 'succeeded', result }), {
        session,
      })
    return result
  })
  reply(res, data)
}
const registration = z.strictObject({
  uploadId: ref,
  parentType: z
    .enum(['expense', 'expenses', 'vendor', 'vendors'])
    .transform((v) => (v.endsWith('s') ? v : v + 's')),
  parentId: ref,
})
const documentView = (r) => ({
  id: String(r._id),
  parentType: r.parentType,
  parentId: r.parentId,
  purpose: r.purpose,
  bytes: r.bytes,
  contentType: r.contentType,
  revision: r.revision,
})
export async function documents(req, session) {
  const rows = await req.tenant
    .collection('documents')
    .find({ deletedAt: null }, { session })
    .sort({ createdAt: 1 })
    .toArray()
  const result = []
  for (const row of rows)
    if (await documentAllowed(req, row, session)) result.push(documentView(row))
  return result
}
export function uploadRoutes(router, path, guest) {
  router.post(path + '/uploads', reserve)
  router.post(path + '/uploads/:id/complete', complete)
  if (guest) return
  router.get(path + '/documents', async (req, res) => list(req, res, await documents(req)))
  router.post(path + '/documents', async (req, res) => {
    const body = registration.parse(req.body)
    const data = await write(req, async (session) => {
      if (!(await documentAllowed(req, body, session))) fail()
      const job = await upload(req, body.uploadId, session)
      if (
        job.state !== 'succeeded' ||
        job.purpose !== (body.parentType === 'expenses' ? 'receipt' : 'contract')
      )
        fail(409, 'INVALID_UPLOAD', 'Complete a matching upload first.')
      const docs = req.tenant.collection('documents')
      const id = await once(req, session, body, async () => {
        if (await docs.findOne({ _id: job._id }, { session }))
          fail(409, 'REGISTERED', 'Document already registered.')
        await docs.insertOne(
          {
            _id: job._id,
            ...body,
            objectKey: job.objectKey,
            purpose: job.purpose,
            bytes: Long.fromNumber(Number(job.bytes)),
            contentType: job.contentType,
            uploadedById: req.organizer._id,
            ...stamp(),
          },
          { session },
        )
        return job._id
      })
      return documentView(await docs.findOne({ _id: id }, { session }))
    })
    reply(res, data, location(req, data.id))
  })
  router.get(path + '/documents/:id/download', async (req, res) => {
    const row = await req.tenant.collection('documents').findOne({ _id: oid(req.params.id) })
    if (!(await documentAllowed(req, row, undefined, 'download'))) fail()
    reply(res, await signed(req, row.objectKey))
  })
}

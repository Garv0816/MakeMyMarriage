import {
  S3Client,
  GetPublicAccessBlockCommand,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { ApiError } from '../../http/responses.js'

const unavailable = () =>
  new ApiError(503, 'STORAGE_UNAVAILABLE', 'Private storage is unavailable.')
export function objectKey(weddingId, folder, id) {
  return weddingId + '/' + folder + '/' + id
}
export function privateStorage({
  bucket = process.env.S3_BUCKET,
  region = process.env.AWS_REGION,
  client,
} = {}) {
  let verifiedUntil = 0
  async function params(weddingId, Key) {
    if (!bucket || !region) throw unavailable()
    if (
      !Key?.startsWith(String(weddingId) + '/') ||
      !/^[a-f0-9]{24}\/[a-z]+\/[a-f0-9]{24}$/.test(Key)
    )
      throw new ApiError(404, 'NOT_FOUND', 'File not found.')
    client ??= new S3Client({ region, requestChecksumCalculation: 'WHEN_REQUIRED', maxAttempts: 3 })
    if (Date.now() >= verifiedUntil) {
      const { PublicAccessBlockConfiguration: c } = await client.send(
        new GetPublicAccessBlockCommand({ Bucket: bucket }),
      )
      if (
        !c?.BlockPublicAcls ||
        !c.IgnorePublicAcls ||
        !c.BlockPublicPolicy ||
        !c.RestrictPublicBuckets
      )
        throw unavailable()
      verifiedUntil = Date.now() + 60000
    }
    return { Bucket: bucket, Key }
  }
  async function guarded(action) {
    try {
      return await action()
    } catch (e) {
      if (e instanceof ApiError) throw e
      if (e.name === 'NoSuchKey') throw new ApiError(404, 'NOT_FOUND', 'File not found.')
      throw unavailable()
    }
  }
  return {
    signPut: (wid, key, bytes, type, ttl) =>
      guarded(async () => {
        const opts = await params(wid, key)
        const cmd = new PutObjectCommand({
          ...opts,
          ContentLength: bytes,
          ContentType: type,
          IfNoneMatch: '*',
        })
        return getSignedUrl(client, cmd, {
          expiresIn: ttl,
          signableHeaders: new Set(['content-type', 'if-none-match', 'content-length']),
        })
      }),
    signGet: (wid, key, ttl) =>
      guarded(async () => {
        const opts = await params(wid, key)
        return getSignedUrl(
          client,
          new GetObjectCommand({
            ...opts,
            ResponseContentDisposition: 'attachment',
            ResponseCacheControl: 'private, no-store',
          }),
          { expiresIn: ttl },
        )
      }),
    read: (wid, key, bytes, type) =>
      guarded(async () => {
        const opts = await params(wid, key)
        const obj = await client.send(new GetObjectCommand(opts))
        if (obj.ContentLength !== Number(bytes) || obj.ContentType !== type) {
          obj.Body?.destroy?.()
          throw new ApiError(422, 'INVALID_FILE', 'File size or type differs from the reservation.')
        }
        return Buffer.from(await obj.Body.transformToByteArray())
      }),
    put: (wid, key, Body, ContentType) =>
      guarded(async () => {
        const opts = await params(wid, key)
        await client.send(
          new PutObjectCommand({ ...opts, Body, ContentType, CacheControl: 'private, no-store' }),
        )
      }),
    remove: (wid, key) =>
      guarded(async () => {
        const opts = await params(wid, key)
        await client.send(new DeleteObjectCommand(opts))
      }),
  }
}

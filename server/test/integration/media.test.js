import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { fixture } from '../../test-support/guestFixture.js'
import { oid } from '../../src/modules/weddings/common.js'
import { processJob } from '../../src/workers/jobs.js'
import { dispatch } from '../../src/queues/jobs.js'

function fakeStorage() {
  const objects = new Map(),
    downloads = []
  return {
    objects,
    downloads,
    signPut: async (wid, key) => {
      assert.ok(key.startsWith(wid + '/'))
      return 'https://private.invalid/' + key + '?signed=put'
    },
    signGet: async (wid, key) => {
      assert.ok(key.startsWith(wid + '/'))
      downloads.push(key)
      return 'https://private.invalid/' + key + '?signed=get'
    },
    put: async (wid, key, body) => objects.set(key, body),
    read: async (wid, key) => objects.get(key),
    remove: async (wid, key) => objects.delete(key),
  }
}
test('private storage, durable exports, notification access and recovery', async (t) => {
  const storage = fakeStorage()
  const { call, post, master, database, tenant, weddingId, haldi, invite, login, guest } =
    await fixture(t, storage)
  const owner = await master.collection('users').findOne({ firebaseUid: 'owner' })
  const get = async (path) => (await call('get', path).expect(200)).body.data
  const usage = () => tenant.collection('usage').findOne({ _id: weddingId })
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  const album = (
    await post('/albums', { eventId: haldi, name: 'Haldi', audience: { mode: 'invited' } }).expect(
      201,
    )
  ).body.data
  const body = { purpose: 'photo', albumId: album.id, contentType: 'image/png', bytes: png.length }
  const place = async (ticket) => storage.put(weddingId, new URL(ticket.url).pathname.slice(1), png)
  const run = async () => {
    const pending = []
    await dispatch(database, storage, {
      add: async (kind, data, opts) => {
        assert.equal(data.jobId, opts.jobId)
        assert.equal(opts.attempts, 3)
        pending.push(data)
      },
    })
    for (const data of pending) await processJob(database, storage, data)
  }
  let mediaId
  await t.test(
    'two concurrent completions publish once, reserve once and queue one thumbnail',
    async () => {
      const ticket = (await post('/uploads', body, 'photo').expect(201)).body.data
      await place(ticket)
      assert.equal((await usage()).reservedBytes, png.length)
      const complete = () =>
        post('/uploads/' + ticket.uploadId + '/complete', {}, 'finish').expect(200)
      const [a, b] = await Promise.all([complete(), complete()])
      assert.deepEqual(a.body, b.body)
      mediaId = a.body.data.mediaId
      assert.equal((await get('/albums/' + album.id + '/media')).length, 1)
      assert.equal((await usage()).usedBytes, png.length)
      assert.equal((await usage()).reservedBytes, 0)
      assert.equal(await tenant.collection('jobs').countDocuments({ kind: 'thumbnail' }), 1)
      await run()
      assert.ok((await get('/media/' + mediaId + '/download?variant=thumbnail')).url)
      assert.ok(
        !JSON.stringify(await tenant.collection('jobs').find({}).toArray()).includes('signed='),
      )
    },
  )
  await t.test(
    'storage full leaves existing originals intact and abandoned reservations expire',
    async () => {
      await tenant
        .collection('usage')
        .updateOne({ _id: weddingId }, { $set: { usedBytes: 500000000 } })
      const denied = await post('/uploads', body).expect(409)
      assert.equal(denied.body.error.code, 'STORAGE_FULL')
      assert.equal((await usage()).reservedBytes, 0)
      assert.equal(await tenant.collection('media').countDocuments({ state: 'published' }), 1)
      const link = await get('/media/' + mediaId + '/download')
      assert.deepEqual(storage.objects.get(new URL(link.url).pathname.slice(1)), png)
      await tenant
        .collection('usage')
        .updateOne({ _id: weddingId }, { $set: { usedBytes: png.length } })
      const ticket = (await post('/uploads', body).expect(201)).body.data
      await tenant
        .collection('jobs')
        .updateOne({ _id: oid(ticket.uploadId) }, { $set: { expiresAt: new Date(0) } })
      await run()
      assert.equal((await usage()).reservedBytes, 0)
      await post('/uploads/' + ticket.uploadId + '/complete', {}).expect(410)
    },
  )
  await t.test(
    'guest exports and uploads are bound to current audience and invitation',
    async () => {
      const invitation = (await invite([haldi]).expect(201)).body.data
      const session = await login(invitation.link)
      const G = (method, url) => guest(method, url, session)
      const create = (url, body) => G('post', url).set('Idempotency-Key', randomUUID()).send(body)
      await create('/uploads', { ...body, purpose: 'receipt' }).expect(403)
      const ticket = (await create('/uploads', body).expect(201)).body.data
      await place(ticket)
      await post('/uploads/' + ticket.uploadId + '/complete', {}).expect(404)
      await create('/uploads/' + ticket.uploadId + '/complete', {}).expect(200)
      await create('/media/' + mediaId + '/reports', { reason: 'Please review' }).expect(201)
      assert.equal((await get('/media-reports')).length, 1)
      await create('/exports', { kind: 'financePdf' }).expect(403)
      const job = (await create('/exports', { kind: 'albumZip', albumId: album.id }).expect(202))
        .body.data
      await run()
      const link = '/jobs/' + job.id + '/download'
      await G('get', link).expect(200)
      await call('get', link).expect(404)
      await call('patch', '/albums/' + album.id)
        .set('If-Match', '"1"')
        .send({ audience: 'organizers' })
        .expect(200)
      const signed = storage.downloads.length
      await G('get', link).expect(404)
      await G('get', '/media/' + mediaId + '/download').expect(404)
      assert.equal(storage.downloads.length, signed)
    },
  )
  await t.test('all organizer formats are rendered, private and expiring', async () => {
    const ids = []
    for (const kind of ['albumZip', 'financePdf', 'guestsXlsx', 'giftsXlsx', 'weddingArchive']) {
      const options = kind === 'albumZip' ? { kind, albumId: album.id } : { kind }
      const result = await post('/exports', options, kind).expect(202)
      assert.equal((await post('/exports', options, kind)).body.data.id, result.body.data.id)
      ids.push(result.body.data.id)
    }
    await run()
    for (const id of ids) {
      const job = await get('/jobs/' + id)
      assert.equal(job.state, 'succeeded')
      const link = await get('/jobs/' + id + '/download')
      const content = storage.objects.get(new URL(link.url).pathname.slice(1))
      assert.ok(['PK', '%P'].includes(content.subarray(0, 2).toString()))
    }
    await tenant
      .collection('jobs')
      .updateOne({ _id: oid(ids[0]) }, { $set: { expiresAt: new Date(0) } })
    await call('get', '/jobs/' + ids[0] + '/download').expect(410)
  })
  await t.test('reminders notify once and respect module visibility', async () => {
    const reminder = (
      await post('/reminders', {
        targetType: 'event',
        targetId: haldi,
        dueAt: '2020-01-01T00:00:00Z',
        recipientIds: [String(owner._id)],
      }).expect(201)
    ).body.data
    await run()
    await run()
    assert.equal((await get('/reminders/' + reminder.id)).status, 'sent')
    const messages = await get('/notifications')
    assert.equal(messages.length, 1)
    await call('patch', '/notifications/' + messages[0].id)
      .set('If-Match', '"1"')
      .send({ read: true })
      .expect(200)
    assert.equal((await get('/notifications'))[0].read, true)
  })
  await t.test('only children in the parent deletion batch return within 30 days', async () => {
    const task = (await post('/tasks', { title: 'Flowers', eventId: haldi }).expect(201)).body.data
    const comments = '/tasks/' + task.id + '/comments'
    const child = (await post(comments, { body: 'Retain' }).expect(201)).body.data
    const removed = (await post(comments, { body: 'Do not restore' }).expect(201)).body.data
    await call('delete', comments + '/' + removed.id)
      .set('If-Match', '"1"')
      .expect(204)
    await call('delete', '/tasks/' + task.id)
      .set('If-Match', '"1"')
      .expect(204)
    const tombstone = await tenant.collection('tasks').findOne({ _id: oid(task.id) })
    assert.equal(+tombstone.purgeAt - +tombstone.deletedAt, 30 * 86400000)
    assert.ok(tombstone.deletedById.equals(owner._id))
    assert.ok(
      (
        await tenant.collection('taskComments').findOne({ _id: oid(child.id) })
      ).deletionBatchId.equals(tombstone.deletionBatchId),
    )
    assert.ok((await get('/trash')).some((r) => r.id === task.id))
    await post('/trash/' + task.id + '/restore', {}).expect(200)
    assert.deepEqual(
      (await get(comments)).map((r) => r.body),
      ['Retain'],
    )
    await call('delete', '/tasks/' + task.id)
      .set('If-Match', '"3"')
      .expect(204)
    await tenant
      .collection('tasks')
      .updateOne(
        { _id: oid(task.id) },
        { $set: { deletedAt: new Date(Date.now() - 31 * 86400000) } },
      )
    await post('/trash/' + task.id + '/restore', {}).expect(410)
  })
  await t.test(
    'receipt and pending balance survive archive, recovery requires the active slot',
    async () => {
      const bill = (
        await post('/expenses', { category: 'Flowers', label: 'Decor', amountPaise: 500 }).expect(
          201,
        )
      ).body.data
      const ticket = (
        await post('/uploads', {
          purpose: 'receipt',
          bytes: png.length,
          contentType: 'image/png',
        }).expect(201)
      ).body.data
      await place(ticket)
      await post('/uploads/' + ticket.uploadId + '/complete', {}).expect(200)
      const doc = (
        await post('/documents', {
          uploadId: ticket.uploadId,
          parentType: 'expenses',
          parentId: bill.id,
        }).expect(201)
      ).body.data
      await post('/archive', {}).expect(200)
      assert.ok((await get('/vault')).documents.some((r) => r.id === doc.id))
      await call('get', '/documents/' + doc.id + '/download').expect(200)
      await post('/tasks', { title: 'blocked' }).expect(409)
      await post(
        '/expenses/' + bill.id + '/payments',
        { payerKey: 'bride', amountPaise: 500, paidAt: '2027-01-01T00:00:00Z' },
        'archive-pay',
        1,
      ).expect(201)
      assert.equal((await get('/vault')).finance.duePaise, 0)
      await post('/reopen', {}).expect(200)
      const w = await get('')
      await call('delete', '')
        .set('If-Match', '"' + w.revision + '"')
        .expect(204)
      await call('get', '').expect(404)
      await post('/restore', {}).expect(200)
      assert.equal((await get('')).state, 'planning')
    },
  )
})

test('private S3 signing binds object prefix, size and conditional PUT', async () => {
  const { S3Client } = await import('@aws-sdk/client-s3')
  const { privateStorage } = await import('../../src/integrations/s3/private.js')
  const region = 'us-east-1',
    client = new S3Client({
      region,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      requestChecksumCalculation: 'WHEN_REQUIRED',
    })
  const storage = privateStorage({ bucket: 'private-test', region, client })
  const id = 'a'.repeat(24),
    key = id + '/media/' + id
  client.send = async () => ({})
  await assert.rejects(storage.signGet(id, key, 300), { code: 'STORAGE_UNAVAILABLE' })
  client.send = async () => ({
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true,
      IgnorePublicAcls: true,
      BlockPublicPolicy: true,
      RestrictPublicBuckets: true,
    },
  })
  await assert.rejects(storage.signGet('b'.repeat(24), key, 300), { code: 'NOT_FOUND' })
  const url = new URL(await storage.signPut(id, key, 120, 'image/png', 600))
  const headers = url.searchParams.get('X-Amz-SignedHeaders').split(';')
  for (const header of ['content-type', 'content-length', 'if-none-match'])
    assert.ok(headers.includes(header))
  assert.equal(
    new URL(await storage.signGet(id, key, 300)).searchParams.get('X-Amz-Expires'),
    '300',
  )
  client.destroy()
})

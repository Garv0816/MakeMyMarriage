import test from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { createApp } from '../../src/app.js'
import { createDatabase } from '../../src/database/manager.js'
import { parseConfig } from '../../src/config.js'
import { newId, oid, stamp } from '../../src/modules/weddings/common.js'

test('planning API on a disposable replica set', async (t) => {
  const mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24' },
    replSet: { count: 1 },
  })
  const database = createDatabase(mongo.getUri(), console)
  t.after(async () => {
    await database.close()
    await mongo.stop()
  })
  await database.connect()
  const api = request(
    createApp({
      database,
      config: parseConfig({ LOG_LEVEL: 'silent' }),
      authProvider: () => ({
        verifyIdToken: async (token) => ({ uid: token, firebase: { sign_in_provider: 'phone' } }),
        getUser: async (uid) => ({
          phoneNumber: uid === 'token' ? '+919999999999' : '+919999999998',
          providerData: [{ providerId: 'phone' }],
        }),
      }),
    }),
  )
  let base = '/api/v1'
  const call = (method, path) => api[method](base + path).auth('token', { type: 'bearer' })
  const post = (path, body, key, rev) => {
    const r = call('post', path).send(body)
    if (key) r.set('Idempotency-Key', key)
    if (rev) r.set('If-Match', '"' + rev + '"')
    return r
  }
  await call('put', '/me').send({ displayName: 'Owner' }).expect(201)
  const wedding = await post(
    '/weddings',
    {
      brideName: 'A',
      groomName: 'B',
      relationship: 'friend',
      side: 'bride',
      date: '2027-03-13',
      zone: 'America/New_York',
    },
    'create',
  ).expect(201)
  base = wedding.headers.location
  const db = await database.resolveWedding(wedding.body.data.id)
  await t.test('concurrent retries and identical keys in separate tenant databases', async () => {
    const create = () => post('/venues', { name: 'Courtyard' }, 'parallel').expect(201)
    const [a, b] = await Promise.all([create(), create()])
    assert.deepEqual(a.body, b.body)
    assert.equal(await db.collection('venues').countDocuments(), 1)
    assert.equal((await db.collection('usage').findOne({})).planningSequence, 1)
    await api
      .put('/api/v1/me')
      .auth('other', { type: 'bearer' })
      .send({ displayName: 'Other' })
      .expect(201)
    const other = await api
      .post('/api/v1/weddings')
      .auth('other', { type: 'bearer' })
      .set('Idempotency-Key', 'create')
      .send({ brideName: 'C', groomName: 'D', relationship: 'friend', side: 'joint' })
      .expect(201)
    const url = other.headers.location + '/venues'
    await api.get(url).auth('token', { type: 'bearer' }).expect(404)
    const master = database.master()
    const user = await master.collection('users').findOne({ firebaseUid: 'token' })
    const weddingId = (await master.collection('weddings').findOne({ ownerId: { $ne: user._id } }))
      ._id
    await master.collection('memberships').insertOne({
      weddingId,
      userId: user._id,
      role: 'organizer',
      scope: 'all',
      side: 'joint',
      status: 'active',
      ...stamp(),
    })
    await api
      .post(url)
      .auth('token', { type: 'bearer' })
      .set('Idempotency-Key', 'parallel')
      .send({ name: 'Another venue' })
      .expect(201)
    await api
      .get(url + '/' + a.body.data.id)
      .auth('token', { type: 'bearer' })
      .expect(404)
    assert.equal(await db.collection('venues').countDocuments(), 1)
  })
  const venue = (await post('/venues', { name: 'Garden', capacity: 1 }, 'create').expect(201)).body
    .data
  const photographer = (
    await database.master().collection('users').findOne({ firebaseUid: 'other' })
  )._id
  const membership = { weddingId: oid(wedding.body.data.id), userId: photographer }
  await database
    .master()
    .collection('memberships')
    .insertOne({
      ...membership,
      role: 'photographer',
      status: 'active',
      scope: 'all',
      side: 'bride',
      ...stamp(),
    })
  const form = {
    organizerIds: [String(photographer)],
    name: 'Haldi',
    type: 'haldi',
    side: 'bride',
    startAt: '2027-03-13T10:00:00-05:00',
    endAt: '2027-03-13T16:00:00Z',
    venueId: venue.id,
  }
  const first = await post('/events', form, 'create').expect('ETag', '"1"').expect(201)
  const event = first.body.data
  const path = '/events/' + event.id
  assert.equal(event.startAt, '2027-03-13T15:00:00.000Z')
  const task = (
    await post(
      '/tasks',
      {
        title: 'Flowers',
        checklist: [{ title: 'Roses' }],
        eventId: event.id,
        dueAt: '2027-03-13T14:00:00Z',
      },
      'create',
    ).expect(201)
  ).body.data
  await t.test('preconditions, validation, scoped replay and task comments', async () => {
    await post('/events', form).expect(400)
    await post('/events', { ...form, zone: 'bad/zone' }, 'bad').expect(422)
    await post('/events', { ...form, endAt: form.startAt }, 'bad').expect(422)
    assert.deepEqual((await post('/events', form, 'create').expect(201)).body, first.body)
    await post('/events', { ...form, name: 'different' }, 'create').expect(409)
    await call('patch', path).send({ name: 'x' }).expect(428)
    await call('patch', path).set('If-Match', '"2"').send({ name: 'x' }).expect(412)
    await call('delete', '/venues/' + venue.id)
      .set('If-Match', '"1"')
      .expect(409)
    const comments = '/tasks/' + task.id + '/comments'
    assert.deepEqual(task.subtasks, [{ title: 'Roses', done: false }])
    const comment = await post(comments, { body: 'Ready' }, 'create').expect(201)
    assert.equal((await call('get', comments).expect(200)).body.data[0].body, 'Ready')
    const item = comments + '/' + comment.body.data.id
    await call('patch', item)
      .set('If-Match', '"1"')
      .send({ body: 'Complete' })
      .expect('ETag', '"2"')
      .expect(200)
    await call('delete', item).set('If-Match', '"1"').expect(412)
    await call('delete', item).set('If-Match', '"2"').expect(204)
    await call('get', item).expect(404)
  })
  const timeline = path + '/timeline'
  const item = { title: 'Arrival', order: 1, startAt: '2027-03-13T15:15:00Z' }
  const activity = (await post(timeline, item, 'arrival').expect(201)).body.data
  const activityPath = timeline + '/' + activity.id
  await t.test(
    'timeline revisions, defaults, ordering, scoped calendar and hidden ceremonies',
    async () => {
      assert.equal(activity.guestVisible, false)
      assert.equal((await post(timeline, item, 'arrival').expect(201)).body.data.id, activity.id)
      await call('patch', activityPath).send({ guestVisible: true }).expect(428)
      await call('patch', activityPath)
        .set('If-Match', '"1"')
        .send({ guestVisible: true })
        .expect('ETag', '"2"')
        .expect(200)
      const early = await post(timeline, { title: 'Setup', order: 0 }, 'early').expect(201)
      assert.equal((await call('get', timeline)).body.data[0].title, 'Setup')
      await call('delete', timeline + '/' + early.body.data.id)
        .set('If-Match', '"1"')
        .expect(204)
      const date = '/calendar?from=2027-03-13&to=2027-03-13'
      await call('get', '/calendar').expect(422)
      await db.collection('expenses').insertOne({
        eventId: oid(event.id),
        label: 'Final payment',
        dueAt: new Date('2027-03-14T02:00:00Z'),
        side: 'bride',
        ...stamp(),
      })
      const merged = (await call('get', date).expect(200)).body.data
      assert.deepEqual(
        merged.map((r) => r.type),
        ['task', 'event', 'timeline', 'deadline'],
      )
      const other = (path) => api.get(base + path).auth('other', { type: 'bearer' })
      assert.deepEqual(
        (await other(date).expect(200)).body.data.map((r) => r.type),
        ['event', 'timeline'],
      )
      await api
        .post(base + timeline)
        .auth('other', { type: 'bearer' })
        .set('Idempotency-Key', 'unauthorized')
        .send(item)
        .expect(403)
      const members = database.master().collection('memberships')
      await members.updateOne(membership, {
        $set: { side: 'groom', permissions: { tasks: 'view' } },
      })
      await other(activityPath).expect(404)
      await other('/tasks/' + task.id).expect(404)
      assert.deepEqual((await other('/tasks').expect(200)).body.data, [])
      assert.equal((await other('/dashboard').expect(200)).body.data.tasks.pending, 0)
      assert.deepEqual((await other(date).expect(200)).body.data, [])
      await members.updateOne(membership, {
        $set: { side: 'bride', scope: 'selected', eventIds: [] },
      })
      assert.deepEqual((await other(date).expect(200)).body.data, [])
      await members.updateOne(membership, { $set: { scope: 'all', permissions: {} } })
    },
  )
  await t.test(
    'simultaneous Haldis warn about a shared photographer and venue without requiring a main event',
    async () => {
      const duplicate = (
        await post(
          path + '/duplicate',
          { name: 'Haldi', side: 'bride', copyFields: ['venue', 'tasks'] },
          'dup',
          1,
        ).expect(201)
      ).body.data
      assert.notEqual(duplicate.id, event.id)
      assert.equal(duplicate.published, false)
      assert.equal(duplicate.startAt, undefined)
      assert.equal(duplicate.venueId, venue.id)
      assert.equal(
        (await call('get', '/tasks?eventId=' + duplicate.id).expect(200)).body.data.length,
        1,
      )
      const rows = (await call('get', '/events').expect(200)).body.data
      assert.equal(rows.length, 2)
      assert.ok(rows.every((e) => e.type === 'haldi' && !e.main))
      const other = '/events/' + duplicate.id
      const edited = await call('patch', other)
        .set('If-Match', '"1"')
        .send({ startAt: form.startAt, endAt: form.endAt, organizerIds: form.organizerIds })
        .expect(200)
      const codes = edited.body.data.conflicts.map((c) => c.code)
      assert.ok(codes.includes('VENUE'))
      assert.ok(codes.includes('PHOTOGRAPHER'))
      await call('get', other + '/timeline/' + activity.id).expect(404)
      await post(other + '/status', { status: 'completed' }, 'complete', 2).expect(200)
      await post(other + '/status', { status: 'planned' }, 'invalid', 3).expect(409)
    },
  )
  const reminders = db.collection('reminders')
  const original = await db.collection('events').findOne({ name: 'Haldi', status: 'planned' })
  const reminder = {
    _id: newId(),
    targetType: 'event',
    targetId: original._id,
    status: 'pending',
    dueAt: new Date('2027-03-13T13:00:00Z'),
    ...stamp(),
  }
  await reminders.insertOne(reminder)
  await t.test(
    'read-only preview, stale rejection, local calendar shift, reminders and retry',
    async () => {
      const preview = () =>
        post('/reschedule-preview', { date: '2027-03-14', eventIds: [event.id] }).expect(200)
      const snapshot = async () => {
        const result = {}
        for (const { name } of await db.db.listCollections().toArray())
          result[name] = await db.collection(name).find({}).sort({ _id: 1 }).toArray()
        return result
      }
      const before = await snapshot()
      const old = await preview()
      assert.deepEqual(await snapshot(), before)
      assert.equal(old.body.data.events[0].after.startAt, '2027-03-14T14:00:00.000Z')
      await call('patch', path)
        .set('If-Match', '"1"')
        .send({ color: 'gold' })
        .expect('ETag', '"2"')
        .expect(200)
      const apply = (p) =>
        post('/reschedule', { previewId: p.body.data.previewId, eventIds: [event.id] }, 'apply', 1)
      const stale = await apply(old).expect(409)
      assert.equal(stale.body.error.code, 'PREVIEW_STALE')
      assert.equal((await call('get', path)).body.data.startAt, event.startAt)
      const beforeEdit = await preview()
      await call('patch', activityPath)
        .set('If-Match', '"2"')
        .send({ title: 'Family arrival' })
        .expect(200)
      assert.equal((await apply(beforeEdit).expect(409)).body.error.code, 'PREVIEW_STALE')
      const fresh = await preview()
      await post('/reschedule', { previewId: fresh.body.data.previewId }, 'missing').expect(428)
      await post('/reschedule', { previewId: fresh.body.data.previewId }, 'stale', 2).expect(412)
      const result = await apply(fresh).expect(200)
      assert.deepEqual((await apply(fresh).expect(200)).body, result.body)
      assert.equal((await call('get', '').expect('ETag', '"2"')).body.data.date, '2027-03-14')
      assert.equal((await call('get', path)).body.data.startAt, '2027-03-14T14:00:00.000Z')
      assert.equal(
        (await call('get', '/tasks/' + task.id)).body.data.dueAt,
        '2027-03-14T13:00:00.000Z',
      )
      assert.equal((await call('get', activityPath)).body.data.startAt, '2027-03-14T14:15:00.000Z')
      assert.equal((await reminders.findOne({})).dueAt.toISOString(), '2027-03-14T12:00:00.000Z')
    },
  )
  await t.test(
    'published cancellation retains invitations, suppresses reminders and blocks new replies',
    async () => {
      await post(path + '/publish', {}, 'publish', 3).expect(200)
      const invite = async () => {
        const partyId = newId(),
          _id = newId()
        await db.collection('guestParties').insertOne({ _id: partyId, side: 'bride', size: 3 })
        await db.collection('invitations').insertOne({ _id, partyId, eventIds: [original._id] })
        return '/invitations/' + _id + '/rsvps/' + event.id
      }
      const respond = (url) =>
        call('put', url).set('If-None-Match', '*').send({ response: 'attending', attendees: 2 })
      const accepted = await respond(await invite()).expect(201)
      assert.equal(accepted.body.data.conflicts[0].code, 'CAPACITY')
      const second = await invite()
      const expense = await db.collection('expenses').findOne({ eventId: original._id })
      await db
        .collection('payments')
        .insertOne({ expenseId: expense._id, requestKey: 'paid', amountPaise: 100 })
      await db.collection('media').insertOne({ eventId: original._id, objectKey: 'original-only' })
      const copied = await post(
        path + '/duplicate',
        {
          name: 'Another Haldi',
          side: 'bride',
          copyFields: ['timeline', 'tasks', 'venue', 'dress', 'vendors'],
        },
        'safe-copy',
        4,
      ).expect(201)
      const copyId = copied.body.data.id
      assert.equal(copied.body.data.published, false)
      assert.equal(
        (await call('get', '/events/' + copyId + '/timeline')).body.data[0].guestVisible,
        false,
      )
      for (const name of ['payments', 'expenses', 'rsvps', 'media']) {
        assert.equal(await db.collection(name).countDocuments(), 1, name)
        assert.equal(await db.collection(name).countDocuments({ eventId: oid(copyId) }), 0, name)
      }
      const cancelled = await post(path + '/cancel', {}, 'cancel', 4).expect(200)
      assert.equal(cancelled.body.data.published, true)
      assert.equal(cancelled.body.data.status, 'cancelled')
      assert.equal((await respond(second).expect(409)).body.error.code, 'RSVP_CLOSED')
      assert.equal(await db.collection('rsvps').countDocuments(), 1)
      assert.equal(await db.collection('invitations').countDocuments(), 2)
      assert.equal((await reminders.findOne({})).status, 'cancelled')
    },
  )

  await t.test(
    'concurrent creations share the final event slot and deleting releases it',
    async () => {
      const row = { name: 'Sangeet', side: 'bride', type: 'sangeet' }
      const events = db.collection('events')
      const usage = db.collection('usage')
      const count = await events.countDocuments({ deletedAt: null })
      assert.equal((await usage.findOne({})).events, count)
      await events.insertMany(
        Array.from({ length: 29 - count }, () => ({
          ...row,
          ...stamp(),
          status: 'planned',
          published: false,
        })),
      )
      await usage.updateOne({}, { $set: { events: 29 } })
      const results = await Promise.all(['a', 'b'].map((k) => post('/events', row, 'final-' + k)))
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
      assert.equal(results.find((r) => r.status === 409).body.error.code, 'EVENT_LIMIT')
      assert.equal(await events.countDocuments({ deletedAt: null }), 30)
      const url = '/events/' + results.find((r) => r.status === 201).body.data.id
      await call('delete', url).set('If-Match', '"1"').expect(204)
      await post('/events', { ...row, main: true }, 'main').expect(201)
      assert.equal((await usage.findOne({})).events, 30)
    },
  )
})

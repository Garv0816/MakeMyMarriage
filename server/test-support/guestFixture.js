import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { createApp } from '../src/app.js'
import { createDatabase } from '../src/database/manager.js'
import { parseConfig } from '../src/config.js'
import { oid } from '../src/modules/weddings/common.js'
import { randomUUID } from 'node:crypto'

export async function fixture(t, storage) {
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
      storage,
      config: parseConfig({ LOG_LEVEL: 'silent' }),
      authProvider: () => ({
        verifyIdToken: async (uid) => ({ uid, firebase: { sign_in_provider: 'phone' } }),
        getUser: async (uid) => ({
          phoneNumber: uid === 'owner' ? '+919999999999' : '+919999999998',
          providerData: [{ providerId: 'phone' }],
        }),
      }),
    }),
  )
  let base = '/api/v1'
  const call = (method, path) => api[method](base + path).auth('owner', { type: 'bearer' })
  const post = (path, body, key = randomUUID(), revision) => {
    const r = call('post', path).set('Idempotency-Key', key).send(body)
    if (revision) r.set('If-Match', '"' + revision + '"')
    return r
  }
  await call('put', '/me').send({ displayName: 'Owner' }).expect(201)
  const wedding = await post('/weddings', {
    brideName: 'A',
    groomName: 'B',
    side: 'bride',
    relationship: 'friend',
  }).expect(201)
  base = wedding.headers.location
  const weddingId = oid(wedding.body.data.id)
  const tenant = await database.resolveWedding(String(weddingId))
  const ceremony = async (name, publish = true) => {
    const event = (
      await post('/events', { name, type: name, side: 'bride', capacity: 4 }).expect(201)
    ).body.data
    if (publish) await post('/events/' + event.id + '/publish', {}, randomUUID(), 1).expect(200)
    return event.id
  }
  const haldi = await ceremony('Haldi'),
    reception = await ceremony('Reception')
  const family = { displayName: 'Sharma family', size: 5, side: 'bride', phone: '+91 99999 99999' }
  const party = (await post('/parties', family).expect(201)).body.data
  const invite = (eventIds, options = {}) =>
    post(
      '/invitations',
      { partyId: party.id, eventIds, extraLimit: 1, template: 'blush', ...options },
      'issue',
    )
  const exchange = (link, pin) =>
    api.post('/api/v1/guest/sessions').send({ token: new URL(link).hash.slice(1), pin })
  const login = async (link, pin) =>
    (await exchange(link, pin).expect(201)).body.data.guestSessionToken
  const guest = (method, path, token) =>
    api[method]('/api/v1/guest' + path)
      .auth(token, { type: 'bearer' })
      .expect('Cache-Control', 'private, no-store')
  const rsvp = (token, eventId, attendees, revision, fields = {}) => {
    const r = guest('put', '/events/' + eventId + '/rsvp', token).send({
      response: 'attending',
      attendees,
      ...fields,
    })
    return revision ? r.set('If-Match', '"' + revision + '"') : r.set('If-None-Match', '*')
  }
  return {
    api,
    database,
    call,
    post,
    tenant,
    master: database.master(),
    weddingId,
    haldi,
    reception,
    ceremony,
    family,
    party,
    invite,
    exchange,
    login,
    guest,
    rsvp,
  }
}

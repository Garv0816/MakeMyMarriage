import test from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { parseConfig } from '../src/config.js'
import { profile, remove } from '../src/modules/users/service.js'
import { hash, newId } from '../src/modules/weddings/common.js'
import { provision } from '../src/modules/weddings/provision.js'

test('production refuses demo projects, alternate auth providers and emulator hosts', () => {
  for (const option of [
    { FIREBASE_PROJECT_ID: 'demo-mmm' },
    { FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099' },
  ]) {
    assert.throws(() => parseConfig({ NODE_ENV: 'production', ...option }), /emulation/)
  }
  assert.throws(
    () => createApp({ config: parseConfig({ NODE_ENV: 'production' }), authProvider: () => ({}) }),
    /live Firebase/,
  )
})

const config = parseConfig({ LOG_LEVEL: 'silent' })
const app = createApp({
  config,
  authProvider: () => ({
    verifyIdToken: async (_, checkRevoked) => {
      assert.equal(checkRevoked, true)
      throw Object.assign(new Error(), { code: 'auth/id-token-expired' })
    },
  }),
})
for (const method of ['put', 'get', 'patch', 'delete']) {
  test(method + ' /me requires a token', () => request(app)[method]('/api/v1/me').expect(401))
}
test('expired tokens return 401 without caching', () =>
  request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer expired')
    .expect('Cache-Control', /no-store/)
    .expect(401))
test('stale login cannot delete an account', async () => {
  await assert.rejects(remove(null, { authTime: 1 }), { code: 'RECENT_LOGIN_REQUIRED' })
})
test('unverified accounts cannot see membership destinations', async () => {
  const result = await profile(null, { phoneVerified: true, phone: 'old' }, { phone: 'new' })
  assert.deepEqual(result.weddingIds, [])
  assert.equal(result.phoneVerified, false)
})

function signedApp({
  method = 'google.com',
  phone = '+919999999999',
  disabled = false,
  verified = true,
  master = {},
} = {}) {
  const user = { _id: newId(), status: 'active', phoneVerified: verified, phone: '+919999999999' }
  master.models = {
    User: {
      init: async () => {},
      findOne: async ({ firebaseUid }) => (firebaseUid === 'uid' ? user : null),
    },
  }
  return createApp({
    config,
    database: { master: () => master, resolveWedding: master.resolveWedding },
    authProvider: () => ({
      verifyIdToken: async (token, check) => {
        assert.equal(token, 'valid')
        assert.equal(check, true)
        return { uid: 'uid', firebase: { sign_in_provider: method } }
      },
      getUser: async () => ({
        disabled,
        phoneNumber: phone,
        providerData: [{ providerId: 'google.com' }, { providerId: 'phone' }],
      }),
    }),
  })
}
function checkError(response, code, field = null) {
  assert.equal(response.headers['cache-control'], 'private, no-store')
  const { error } = response.body
  assert.ok(error.message && response.headers['x-request-id'])
  assert.deepEqual(response.body, {
    error: { code, message: error.message, field, requestId: response.headers['x-request-id'] },
  })
}
test('organizer endpoints enforce the Firebase sign-in method and current verified phone', async () => {
  for (const options of [
    { method: 'password' },
    { disabled: true },
    { phone: null },
    { phone: '+911111111111' },
    { verified: false },
  ]) {
    const invalid = options.disabled || options.method
    const res = await request(signedApp(options))
      .get('/api/v1/weddings')
      .auth('valid', { type: 'bearer' })
      .expect(invalid ? 401 : 403)
    checkError(res, invalid ? 'INVALID_SESSION' : 'VERIFICATION_REQUIRED')
  }
  await request(signedApp({ phone: null }))
    .get('/api/v1/me')
    .auth('valid', { type: 'bearer' })
    .expect('Cache-Control', 'private, no-store')
    .expect(200)
  checkError(
    await request(app).put('/api/v1/me').type('json').send('{').expect(400),
    'INVALID_JSON',
  )
})

test('provision rejects unsafe paise before reserving a database', async () => {
  const req = { master: { collection: () => ({}) }, organizer: { _id: newId() }, get: () => 'key' }
  for (const estimatedBudgetPaise of [
    -1,
    0.5,
    null,
    '1',
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    await assert.rejects(provision(req, { estimatedBudgetPaise }), {
      status: 422,
      field: 'estimatedBudgetPaise',
    })
})

test('creation retries reuse the reservation and replay the original response exactly once', async () => {
  let wedding
  const writes = [],
    resolutions = []
  const collection = (name) => ({
    createIndex: async () => {},
    createIndexes: async () => {},
    findOne: async (query) =>
      wedding && Object.entries(query).every(([k, v]) => String(wedding[k]) === String(v))
        ? wedding
        : null,
    insertOne: async (row) => {
      writes.push({ name, row })
      if (name === 'weddings') wedding = row
    },
    updateOne: async (_, update) => {
      if (name === 'weddings') Object.assign(wedding, update.$set)
      return { matchedCount: 1 }
    },
  })
  const master = {
    collection,
    transaction: (fn) => fn({}),
    resolveWedding: async (id) => {
      resolutions.push(id)
      if (resolutions.length === 1) throw new Error('interrupted')
      return { collection, db: { collection, createCollection: async () => {} } }
    },
  }
  const api = request(signedApp({ method: 'phone', master }))
  const form = {
    brideName: 'A',
    groomName: 'B',
    side: 'joint',
    relationship: 'friend',
    estimatedBudgetPaise: Number.MAX_SAFE_INTEGER,
  }
  const post = (key, body = form) =>
    api
      .post('/api/v1/weddings')
      .auth('valid', { type: 'bearer' })
      .set('Idempotency-Key', key)
      .send(body)
      .expect('Cache-Control', 'private, no-store')
  checkError(await post('').expect(400), 'KEY_REQUIRED')
  checkError(
    await post('k', { ...form, estimatedBudgetPaise: 0.1 }).expect(422),
    'VALIDATION_ERROR',
    'estimatedBudgetPaise',
  )
  checkError(await post('k').expect(503), 'SETUP_PENDING')
  const reservedId = wedding._id
  assert.equal(wedding.state, 'provisioning')
  assert.equal(wedding.active, true)
  checkError(await post('other').expect(409), 'ACTIVE_WEDDING')
  checkError(await post('k', { ...form, brideName: 'C' }).expect(409), 'KEY_REUSED')
  const created = await post('k', { ...form, zone: 'Asia/Kolkata' }).expect(201)
  assert.equal(created.body.data.id, String(reservedId))
  checkError(await post('other').expect(409), 'ACTIVE_WEDDING')
  checkError(await post('k', { ...form, zone: 'UTC' }).expect(409), 'KEY_REUSED')
  wedding.displayName = 'changed'
  wedding.revision++
  const replay = await post('k', Object.fromEntries(Object.entries(form).reverse())).expect(201)
  assert.deepEqual(replay.body, created.body)
  assert.equal(replay.headers.location, created.headers.location)
  assert.deepEqual(resolutions, [String(wedding._id), String(wedding._id)])
  assert.deepEqual(
    writes.map((w) => w.name),
    ['weddings', 'memberships', 'settings', 'usage', 'budgets'],
  )
  assert.equal(writes.at(-1).row.limitPaise.toString(), String(Number.MAX_SAFE_INTEGER))
})
test('a concurrent replay sees the committed wedding before checking the consumed draft', async () => {
  const ownerId = newId()
  const form = { draftId: String(newId()), brideName: 'A', groomName: 'B' }
  const wedding = {
    _id: newId(),
    ownerId,
    state: 'planning',
    requestHash: hash(JSON.stringify(form)),
  }
  const master = {
    transaction: (fn) => fn({}),
    collection(name) {
      if (name === 'users') return { updateOne: async () => ({ matchedCount: 1 }) }
      assert.equal(name, 'weddings')
      return { findOne: async (query, options) => (options?.session ? wedding : null) }
    },
  }
  const result = await provision(
    { master, organizer: { _id: ownerId }, get: () => 'same-key' },
    form,
  )
  assert.equal(result._id, wedding._id)
})

test('revoked and malformed sessions fail closed while provider outages return 503', async () => {
  for (const [code, status] of [
    ['auth/id-token-revoked', 401],
    ['auth/invalid-id-token', 401],
    ['auth/internal-error', 503],
  ]) {
    const api = createApp({
      config,
      authProvider: () => ({
        async verifyIdToken(token, checkRevoked) {
          assert.equal(checkRevoked, true)
          assert.equal(token, 'test-token')
          throw Object.assign(new Error('internal Firebase details'), { code })
        },
      }),
    })
    const response = await request(api)
      .get('/api/v1/weddings')
      .auth('test-token', { type: 'bearer' })
      .expect(status)
    checkError(response, status === 401 ? 'INVALID_SESSION' : 'AUTH_UNAVAILABLE')
    assert.doesNotMatch(response.text, /internal Firebase details/)
  }
})
test('a verified token without a UID cannot reach the Firebase user lookup', async () => {
  let lookedUp = false
  const api = createApp({
    config,
    authProvider: () => ({
      verifyIdToken: async () => ({ firebase: { sign_in_provider: 'phone' } }),
      getUser: async () => {
        lookedUp = true
      },
    }),
  })
  checkError(
    await request(api).get('/api/v1/me').auth('test', { type: 'bearer' }).expect(401),
    'INVALID_SESSION',
  )
  assert.equal(lookedUp, false)
})

test('legacy default-zone hashes replay but inactive reservations cannot resume', async () => {
  const ownerId = newId()
  const form = {
    brideName: 'A',
    groomName: 'B',
    relationship: 'friend',
    side: 'joint',
    estimatedBudgetPaise: 100,
  }
  const wedding = {
    _id: newId(),
    ownerId,
    state: 'planning',
    active: true,
    requestHash: hash(JSON.stringify({ ...form, zone: 'Asia/Kolkata' })),
  }
  const req = {
    master: { collection: () => ({ findOne: async () => wedding }) },
    organizer: { _id: ownerId },
    get: () => 'legacy',
  }
  const body = {
    brideName: 'A',
    groomName: 'B',
    relationship: 'friend',
    side: 'joint',
    zone: 'Asia/Kolkata',
    estimatedBudgetPaise: 100,
  }
  assert.equal((await provision(req, body))._id, wedding._id)
  await assert.rejects(provision(req, { ...body, estimatedBudgetPaise: 101 }), {
    status: 409,
    code: 'KEY_REUSED',
  })
  wedding.state = 'provisioning'
  wedding.active = false
  await assert.rejects(provision(req, body), { status: 404, code: 'NOT_FOUND' })
})

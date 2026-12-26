import test from 'node:test'
import assert from 'node:assert/strict'
import { newId } from '../../src/modules/weddings/common.js'
import { loadGrants, canRead, teamAdmin } from '../../src/policies/access.js'

test('grant loading fails closed without request context', async () => {
  const context = { master: {}, wedding: { _id: newId() }, member: { role: 'co-owner' } }
  assert.equal(teamAdmin(context), false)
  for (const req of [{ tenant: {} }, { organizer: { _id: newId() } }])
    await assert.rejects(loadGrants({ ...context, ...req }), { status: 403, code: 'FORBIDDEN' })
})
test('grant and delegate checks use a single timestamp and distinct ObjectIds', async () => {
  const id = newId(),
    row = { _id: newId(), side: 'bride' }
  const queries = []
  const db = (rows) => ({
    collection: () => ({
      find: (q) => {
        queries.push(q)
        return { toArray: async () => rows }
      },
    }),
  })
  const grant = { resourceType: 'events', resourceId: row._id, side: 'bride' }
  const req = {
    organizer: { _id: newId() },
    wedding: { _id: newId() },
    settings: { enabledModules: ['events'] },
    member: { role: 'organizer', scope: 'all', side: 'groom' },
    tenant: db(
      [id, String(id).toUpperCase(), null].map((grantedById) => ({ ...grant, grantedById })),
    ),
    master: db([{ userId: String(id), side: 'bride', role: 'co-owner' }]),
  }
  await loadGrants(req, null, () => {})
  assert.deepEqual(queries[1].userId.$in, [id])
  const now = queries[0].$or[1].expiresAt.$gt
  assert.equal(queries[1].$or[1].expiresAt.$gt, now)
  assert.equal(req.grants.length, 2)
  assert.equal(canRead(req, 'events', row), true)
  for (const g of req.grants) g.expiresAt = now
  assert.equal(canRead(req, 'events', row), false)
})

test('invalid delegate references never trigger a membership query', async () => {
  const req = {
    master: { collection: () => assert.fail('unexpected membership query') },
    organizer: { _id: newId() },
    wedding: { _id: newId() },
    tenant: {
      collection: () => ({
        find: () => ({ toArray: async () => [{}, { grantedById: 'bad' }, { grantedById: null }] }),
      }),
    },
  }
  let continued = false
  await loadGrants(req, null, () => {
    continued = true
  })
  assert.equal(continued, true)
  assert.deepEqual(req.grants, [])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../../test-support/guestFixture.js'
import { stamp } from '../../src/modules/weddings/common.js'

test('tenant spending, concurrency and family privacy', async (t) => {
  const { api, call, post, master, tenant, weddingId, haldi, reception, party } = await fixture(t)
  const owner = await master.collection('users').findOne({ firebaseUid: 'owner' })
  const base = '/api/v1/weddings/' + weddingId
  const read = async (path) => (await call('get', path).expect(200)).body.data
  const summary = async (query = '') => read('/finance-summary' + query)
  const vendor = (
    await post('/vendors', {
      name: 'Garden',
      category: 'Venue',
      eventIds: [haldi],
      agreedPaise: 60000000,
    }).expect(201)
  ).body.data
  const budget = { scope: 'wedding', scopeKey: 'wedding', limitPaise: 45000000 }
  const bill = {
    label: 'Garden rental',
    category: 'Venue',
    amountPaise: 50000000,
    vendorId: vendor.id,
    eventId: haldi,
    visibility: 'shared',
    shares: [
      { payerKey: 'bride', amountPaise: 30000000 },
      { payerKey: 'groom', amountPaise: 20000000 },
    ],
  }
  const expense = (await post('/expenses', bill).expect('ETag', '"1"').expect(201)).body.data
  const item = '/expenses/' + expense.id
  const payments = item + '/payments'
  const payment = { payerKey: 'bride', amountPaise: 10000000, paidAt: '2027-01-10T09:00:00Z' }
  await t.test('Long storage, safe inputs, scope uniqueness and non-additive limits', async () => {
    await post('/budgets', budget).expect(201)
    await post('/budgets', budget).expect(409)
    await post('/budgets', { scope: 'event', scopeKey: haldi, limitPaise: 40000000 }).expect(201)
    await post('/budgets', { scope: 'category', scopeKey: 'Venue', limitPaise: 60000000 }).expect(
      201,
    )
    for (const amountPaise of [-1, 1.3, Number.MAX_SAFE_INTEGER + 1])
      await post('/expenses', { ...bill, amountPaise }).expect(422)
    await post('/expenses', { ...bill, amountPaise: 49999999 }).expect(422)
    await post('/expenses', { ...bill, shares: [{ payerKey: 'bride', amountPaise: -1 }] }).expect(
      422,
    )
    for (const [name, field] of [
      ['expenses', 'amountPaise'],
      ['expenses', 'shares.amountPaise'],
      ['vendors', 'agreedPaise'],
      ['budgets', 'limitPaise'],
    ])
      assert.ok(await tenant.collection(name).findOne({ [field]: { $type: 'long' } }), field)
    const totals = await summary()
    assert.equal(totals.committedPaise, 50000000)
    assert.equal(totals.paidPaise, 0)
    assert.equal(totals.budgetPaise, 45000000)
    assert.equal(totals.unallocatedPaise, 0)
    assert.deepEqual(
      totals.overruns.map((o) => o.overrunPaise).sort((a, b) => a - b),
      [5000000, 10000000],
    )
    assert.equal((await summary('?eventId=' + haldi)).budgetPaise, 40000000)
    assert.equal((await summary('?eventId=' + reception)).committedPaise, 0)
    assert.equal((await summary('?category=Venue')).budgetPaise, 60000000)
  })
  await t.test('concurrent same-key POST and later retries pay one bill only once', async () => {
    await post(payments, payment, 'missing').expect(428)
    await call('post', payments).set('If-Match', '"1"').send(payment).expect(400)
    const pay = () => post(payments, payment, 'first', 1).expect(201)
    const [a, b] = await Promise.all([pay(), pay()])
    assert.deepEqual(a.body, b.body)
    assert.equal(a.body.data.duePaise, 40000000)
    await post(payments, { ...payment, amountPaise: 1 }, 'first', 1).expect(409)
    await post(payments, payment, 'stale', 1).expect(412)
    await post(payments, { ...payment, payerKey: 'groom' }, 'second', 2).expect(201)
    assert.deepEqual((await pay()).body, a.body)
    assert.equal(
      await tenant.collection('payments').countDocuments({ amountPaise: { $type: 'long' } }),
      2,
    )
    const totals = await summary()
    assert.equal(totals.committedPaise, 50000000)
    assert.equal(totals.paidPaise, 20000000)
    assert.equal(totals.duePaise, 30000000)
    const row = await read(item)
    assert.equal(row.revision, 3)
    assert.equal(row.duePaise, 30000000)
    assert.equal((await read('/dashboard')).budget.paidPaise, 20000000)
    await post(payments, { ...payment, amountPaise: 30000001 }, 'over', 3).expect(409)
    await call('patch', item)
      .set('If-Match', '"3"')
      .send({ amountPaise: 10000000, shares: [] })
      .expect(409)
  })
  await t.test('settled expense keeps vendor reference, void preserves audit fields', async () => {
    const final = await post(payments, { ...payment, amountPaise: 30000000 }, 'settle', 3).expect(
      201,
    )
    assert.equal(final.body.data.duePaise, 0)
    await call('delete', '/vendors/' + vendor.id)
      .set('If-Match', '"1"')
      .expect(204)
    assert.equal((await read(item)).vendorId, vendor.id)
    const url = '/payments/' + final.body.data.id + '/void'
    await post(url, {}).expect(422)
    const cancel = (key) => post(url, { reason: 'Payment reversed' }, key)
    const voided = await cancel('cancel').expect(200)
    assert.equal(voided.body.data.duePaise, 30000000)
    assert.deepEqual((await cancel('cancel').expect(200)).body, voided.body)
    await cancel('again').expect(409)
    const row = (await read(payments)).find((p) => p.id === final.body.data.id)
    assert.equal(row.status, 'voided')
    assert.equal(row.actorId, String(owner._id))
    assert.equal(row.amountPaise, 30000000)
    assert.equal(row.reason, 'Payment reversed')
    assert.equal((await summary()).paidPaise, 20000000)
    assert.equal((await read(item)).revision, 5)
  })
  await t.test(
    'cross-family gifts, exports, spending and replay require current grants',
    async () => {
      const other = (method, path) => api[method](base + path).auth('other', { type: 'bearer' })
      await api
        .put('/api/v1/me')
        .auth('other', { type: 'bearer' })
        .send({ displayName: 'Other' })
        .expect(201)
      const user = await master.collection('users').findOne({ firebaseUid: 'other' })
      await master.collection('memberships').insertOne({
        weddingId,
        userId: user._id,
        side: 'groom',
        scope: 'all',
        role: 'co-owner',
        exports: ['gifts'],
        status: 'active',
        ...stamp(),
      })
      const gift = {
        partyId: party.id,
        recipientId: String(owner._id),
        side: 'bride',
        amountPaise: 1234567,
      }
      const giftId = (await post('/gifts', gift).expect(201)).body.data.id
      const privateId = (
        await post('/expenses', {
          label: 'Family only',
          category: 'Other',
          visibility: 'bride',
          amountPaise: 700,
        }).expect(201)
      ).body.data.id
      const privatePath = '/expenses/' + privateId
      assert.equal((await summary('?side=bride')).unallocatedPaise, 700)
      assert.ok(await tenant.collection('gifts').findOne({ amountPaise: { $type: 'long' } }))
      assert.equal(JSON.stringify(await read('/activity')).includes('1234567'), false)
      const report = async () => (await other('get', '/finance-summary').expect(200)).body.data
      assert.equal((await report()).committedPaise, 50000000)
      assert.equal((await report()).budgetPaise, null)
      await other('get', '/budgets').expect(403)
      await other('get', privatePath).expect(404)
      await other('get', '/gifts/' + giftId).expect(404)
      assert.deepEqual((await other('get', '/gifts/export')).body.data, [])
      const grant = async (resourceType, resourceId) =>
        (await post('/grants', { resourceType, resourceId, userId: String(user._id) }).expect(201))
          .body.data.id
      const grantId = await grant('gifts', giftId)
      assert.equal((await other('get', '/gifts/export')).body.data[0].amountPaise, 1234567)
      await other('get', privatePath).expect(404)
      const expenseGrant = await grant('expenses', privateId)
      assert.equal((await report()).committedPaise, 50000700)
      const pay = () =>
        other('post', privatePath + '/payments')
          .set('Idempotency-Key', 'delegated')
          .set('If-Match', '"1"')
          .send({ ...payment, amountPaise: 100 })
      await pay().expect(201)
      for (const id of [grantId, expenseGrant])
        await call('delete', '/grants/' + id)
          .set('If-Match', '"1"')
          .expect(204)
      await pay().expect(404)
      assert.deepEqual((await other('get', '/gifts/export')).body.data, [])
      assert.equal((await report()).paidPaise, 20000000)
      await call('patch', '/settings')
        .set('If-Match', '"1"')
        .send({ budgetVisibility: 'team' })
        .expect(200)
      assert.equal((await report()).budgetPaise, 45000000)
    },
  )

  await t.test(
    'competing keys cannot spend the same balance; unsplit bills allow one payer',
    async () => {
      const single = (
        await post('/expenses', { label: 'Tea', category: 'Food', amountPaise: 500 }).expect(201)
      ).body.data
      const path = '/expenses/' + single.id
      const results = await Promise.all(
        ['one', 'two'].map((key) =>
          post(path + '/payments', { ...payment, amountPaise: 500 }, key, 1),
        ),
      )
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 412])
      assert.equal((await read(path)).duePaise, 0)
      assert.equal((await read(path + '/payments')).length, 1)
      await call('delete', path).set('If-Match', '"2"').expect(409)
    },
  )
  await t.test(
    'updating and removing records enforces revisions and releases budget keys',
    async () => {
      const fields = { scope: 'category', scopeKey: 'Food', limitPaise: 750 }
      const id = (await post('/budgets', fields).expect(201)).body.data.id
      const path = '/budgets/' + id
      await call('patch', path).send({ limitPaise: 800 }).expect(428)
      await call('patch', path).set('If-Match', '"1"').send({ limitPaise: 800 }).expect(200)
      assert.equal((await summary('?category=Food')).budgetPaise, 800)
      await call('delete', path).set('If-Match', '"1"').expect(412)
      await call('delete', path).set('If-Match', '"2"').expect(204)
      await call('get', path).expect(404)
      await post('/budgets', fields).expect(201)
      const gift = { recipientId: String(owner._id), side: 'bride' }
      await post('/gifts', gift).expect(422)
      const item = (await post('/gifts', { ...gift, item: 'Vase' }).expect(201)).body.data
      await call('patch', '/gifts/' + item.id)
        .set('If-Match', '"1"')
        .send({ thanked: true })
        .expect(200)
      assert.equal((await read('/gifts/' + item.id)).thanked, true)
      await call('delete', '/gifts/' + item.id)
        .set('If-Match', '"2"')
        .expect(204)
    },
  )
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../../test-support/guestFixture.js'

test('guest scope, private timeline, one-time link, PIN, rotation and revocation', async (t) => {
  const {
    api,
    call,
    post,
    tenant,
    master,
    haldi,
    reception,
    ceremony,
    invite,
    exchange,
    login,
    guest,
    rsvp,
  } = await fixture(t)
  const draft = await ceremony('Private', false)
  const timeline = '/events/' + reception + '/timeline'
  await post(timeline, { title: 'Internal', order: 0 }).expect(201)
  await post(timeline, { title: 'Welcome', order: 1, guestVisible: true }).expect(201)
  const pin = '769034'
  const issue = () => invite([reception, draft], { pin })
  const inviteData = (await issue().expect(201)).body.data
  assert.ok(inviteData.link)
  assert.equal((await issue().expect(201)).body.data.link, undefined)
  const path = '/invitations/' + inviteData.id
  const token = new URL(inviteData.link).hash.slice(1)
  assert.doesNotMatch(JSON.stringify(inviteData), /pinHash|tokenDigest|guestSessionToken/)
  await exchange(inviteData.link, '1234').expect(401)
  const session = await login(inviteData.link, pin)
  const another = await login(inviteData.link, pin)
  const page = (await guest('get', '/invitation', session).expect(200)).body.data
  assert.deepEqual(
    page.events.map((e) => e.id),
    [reception],
  )
  assert.deepEqual(
    page.events[0].timeline.map((i) => i.title),
    ['Welcome'],
  )
  assert.deepEqual((await call('get', path + '/preview')).body.data, page)
  assert.doesNotMatch(
    JSON.stringify(page),
    /pinHash|tokenDigest|Internal|Private|phone|organizerIds/,
  )
  await rsvp(session, haldi, 3).expect(404)
  await rsvp(session, draft, 1).expect(404)
  await guest('get', '/invitation', token).expect(401)
  await api.get('/api/v1/guest/invitation').auth('owner', { type: 'bearer' }).expect(401)
  await rsvp(session, reception, 6).expect(201)
  for (const [db, collections] of [
    [master, ['guestRoutes', 'guestSessions']],
    [tenant, ['invitations', 'guestRequests']],
  ]) {
    for (const name of collections) {
      const records = JSON.stringify(await db.collection(name).find({}).toArray())
      for (const secret of [token, session, another, inviteData.link])
        assert.ok(!records.includes(secret))
      assert.ok(!records.includes('"' + pin + '"'))
    }
  }
  const rotate = () => post(path + '/rotate', {}, 'rotate', 1)
  const replacement = (await rotate().expect(200)).body.data
  assert.notEqual(replacement.link, inviteData.link)
  assert.equal((await rotate().expect(200)).body.data.link, undefined)
  await exchange(inviteData.link, pin).expect(401)
  await guest('get', '/invitation', session).expect(401)
  await rsvp(another, reception, 1, 1).expect(401)
  const fresh = await login(replacement.link, pin)
  const expiring = await login(replacement.link, pin)
  const { hash } = await import('../../src/modules/weddings/common.js')
  await master
    .collection('guestSessions')
    .updateOne({ _id: hash(expiring) }, { $set: { expiresAt: new Date(0) } })
  await guest('get', '/invitation', expiring).expect(401)
  assert.equal((await guest('get', '/invitation', fresh)).body.data.events[0].rsvp.attendees, 6)
  assert.equal(await tenant.collection('rsvps').countDocuments(), 1)
  for (let i = 0; i < 6; i++) await exchange(replacement.link, '0000').expect(401)
  await exchange(replacement.link, '0000').expect(429)
  await call('delete', path).set('If-Match', '"2"').expect(204)
  await guest('get', '/invitation', fresh).expect(401)
})

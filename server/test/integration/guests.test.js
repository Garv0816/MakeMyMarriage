import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture } from '../../test-support/guestFixture.js'

test('family replies, meal counts, overrides, announcements and assignments', async (t) => {
  const { call, post, tenant, haldi, reception, party, invite, login, guest, rsvp } =
    await fixture(t)
  const issued = (await invite([haldi, reception]).expect(201)).body.data
  const token = await login(issued.link)
  await rsvp(token, haldi, 3, undefined, { meals: { veg: 2, jain: 1 } })
    .expect('ETag', '"1"')
    .expect(201)
  const full = await rsvp(token, reception, 6).expect(201)
  assert.equal(full.body.data.conflicts[0].code, 'CAPACITY')
  const assignments = { partyIds: [party.id], eventIds: [reception] }
  await post('/assignments', { ...assignments, action: 'remove' }).expect(200)
  assert.deepEqual((await call('get', '/events/' + reception).expect(200)).body.data.conflicts, [])
  await post('/assignments', { ...assignments, action: 'add' }).expect(200)
  await rsvp(token, reception, 7, 1).expect(422)
  await rsvp(token, reception, 4, 1, { meals: { veg: 4 } })
    .expect('ETag', '"2"')
    .expect(200)
  await rsvp(token, reception, 3, 1).expect(412)
  await rsvp(token, reception, 3).expect(412)
  await rsvp(token, reception, 1, 2, { response: 'declined' }).expect(422)
  const events = (await guest('get', '/invitation', token).expect(200)).body.data.events
  assert.equal(events.find((e) => e.id === haldi).rsvp.attendees, 3)
  assert.equal(events.find((e) => e.id === reception).rsvp.attendees, 4)
  const report = async (id) => (await call('get', '/events/' + id + '/rsvps').expect(200)).body.data
  assert.deepEqual((await report(haldi)).meals, { veg: 2, jain: 1 })
  const override = '/invitations/' + issued.id + '/rsvps/' + reception
  await call('put', override)
    .set('If-Match', '"2"')
    .send({ attendees: 2, response: 'maybe', meals: { veg: 2 } })
    .expect(200)
  const result = await report(reception)
  assert.deepEqual(result.meals, {})
  assert.equal(result.counts.tentative, 2)
  assert.equal(result.rows[0].source, 'organizer')
  assert.ok(result.rows[0].actorId)
  assert.equal(
    await tenant.collection('activityLogs').countDocuments({ source: 'organizer', action: 'rsvp' }),
    1,
  )
  const announcement = (
    await call('post', '/announcements/preview')
      .send({ eventId: haldi, message: 'Welcome!' })
      .expect(200)
  ).body.data
  assert.deepEqual(announcement, { eligibleCount: 1, draft: 'Welcome!' })
  const assignment = { partyIds: [party.id], eventIds: [haldi] }
  await post('/assignments', { ...assignment, action: 'remove' }).expect(200)
  assert.equal((await report(haldi)).counts.confirmed, 0)
  await rsvp(token, haldi, 1, 1).expect(404)
  await post('/assignments', { ...assignment, action: 'add' }).expect(200)
  assert.equal((await report(haldi)).counts.confirmed, 3)
  await call('patch', '/invitations/' + issued.id)
    .set('If-Match', '"5"')
    .send({ deadline: '2000-01-01T00:00:00Z' })
    .expect(200)
  await rsvp(token, reception, 2, 3).expect(409)
  const wish = await guest('post', '/wishes', token)
    .set('Idempotency-Key', 'wish')
    .send({ body: 'Congratulations!' })
    .expect(201)
  const path = '/wishes/' + wish.body.data.id
  await call('get', path).expect(200)
  await call('delete', path).set('If-Match', '"1"').expect(204)
  assert.deepEqual((await guest('get', '/wishes', token)).body.data, [])
  await call('delete', '/events/' + haldi)
    .set('If-Match', '"2"')
    .expect(204)
  assert.deepEqual(
    (await call('get', '/invitations/' + issued.id).expect(200)).body.data.eventIds,
    [reception],
  )
})

test('XLSX preview flags shared numbers and invalid rows, rechecks capacity, commits once', async (t) => {
  const { call, post, tenant, family, weddingId } = await fixture(t)
  const download = await call('get', '/parties/template')
    .buffer(true)
    .parse((res, done) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => done(null, Buffer.concat(chunks)))
    })
    .expect(200)
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(download.body)
  const sheet = book.worksheets[0]
  sheet.addRow(['Cousins', 'bride', 4, family.phone, 'friends, family'])
  sheet.addRow(['Bad size', 'joint', 0])
  sheet.addRow(['Uncle', 'joint', 1])
  const file = Buffer.from(await book.xlsx.writeBuffer())
  await call('post', '/imports')
    .set('Idempotency-Key', 'invalid')
    .type('application/octet-stream')
    .send(Buffer.from('invalid workbook'))
    .expect(422)
  const staged = await call('post', '/imports/uploads')
    .set('Idempotency-Key', 'upload')
    .type('application/octet-stream')
    .send(file)
    .expect(201)
  await post('/imports', { kind: 'guests', uploadId: staged.body.data.uploadId }).expect(202)
  const upload = await call('post', '/imports')
    .set('Idempotency-Key', 'file')
    .attach('file', file, 'guests.xlsx')
    .expect(202)
  const url = '/imports/' + upload.body.data.id
  let preview
  for (let i = 0; i < 80; i++) {
    preview = (await call('get', url).expect(200)).body.data
    if (preview.status !== 'queued') break
    await delay(50)
  }
  assert.equal(preview.status, 'ready')
  assert.equal(preview.validCount, 2)
  assert.equal(preview.proposedGuestTotal, 10)
  assert.equal(preview.rows[0].duplicateCandidates.length, 1)
  assert.deepEqual(preview.rows[1].errors, ['size'])
  const rowIds = preview.rows.filter((r) => !r.errors.length).map((r) => r.rowId)
  const extra = (
    await post('/parties', { ...family, size: 491, displayName: 'Big party' }).expect(201)
  ).body.data
  assert.equal(extra.duplicateCandidates.length, 1)
  const commit = (key) => post(url + '/commit', { rowIds, revision: 1 }, key)
  await commit('commit').expect(409)
  await call('delete', '/parties/' + extra.id)
    .set('If-Match', '"1"')
    .expect(204)
  assert.equal((await commit('commit').expect(202)).body.data.inserted, 2)
  await commit('commit').expect(202)
  assert.equal((await commit('new').expect(202)).body.data.inserted, 0)
  assert.equal((await tenant.collection('usage').findOne({ _id: weddingId })).guests, 10)
  assert.equal(await tenant.collection('guestParties').countDocuments({ deletedAt: null }), 3)
})

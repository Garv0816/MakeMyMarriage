import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { oid, synthetic } from './weddings.mjs'
import { canRead } from '../server/src/policies/access.js'
import { expect } from '@playwright/test'

export async function verifyTeam(ctx, { call, owner, other, id, w, tenant, created }) {
  const { db } = ctx
  const m = db.collection('memberships'),
    invites = db.collection('organizerInvites'),
    wid = oid(id)
  const path = w + '/organizer-invites'
  const invite = async (user, role, side = 'groom', extra = {}, sender = call) => {
    const data = { email: user.email, role, side, ...extra }
    const response = await sender(path, 'post', data)
    assert.equal(response.status, 201, response.body.error?.code)
    const record = response.body.data
    return { ...record, token: new URL(record.link).hash.slice(1) }
  }
  const respond = (user, i, decision = 'accept') =>
    user.call('organizer-invites/' + decision, 'post', { token: i.token })
  async function add(user, role, side, extra) {
    const i = await invite(user, role, side, extra)
    await respond(user, i).expect(200)
    return user
  }
  const co = await synthetic(ctx),
    photo = await synthetic(ctx),
    finance = await synthetic(ctx),
    organizer = await synthetic(ctx)
  const invitation = await invite(co, 'co-owner')
  const stored = await invites.findOne({ _id: oid(invitation.id) })
  assert.ok(Math.abs(stored.expiresAt - stored.createdAt - 7 * 86400000) < 1000)
  assert.ok(!JSON.stringify(stored).includes(invitation.token))
  await respond(other, invitation).expect(404)
  await respond(co, invitation, 'decline').expect(200)
  await respond(co, invitation).expect(410)
  const expired = await invite(co, 'co-owner')
  await invites.updateOne({ _id: oid(expired.id) }, { $set: { expiresAt: new Date(0) } })
  await respond(co, expired).expect(410)
  const revoked = await invite(co, 'co-owner')
  await call(path + '/' + revoked.id, 'delete', null, 1).expect(204)
  await respond(co, revoked).expect(410)
  await add(co, 'co-owner')
  await add(other, 'co-owner', 'joint')
  await co.call(w + '/archive', 'post', {}).expect(403)
  await co.call(w, 'delete', null, 3).expect(403)
  await co.call(w + '/transfers', 'post', { toId: owner.id }).expect(403)
  await call(w + '/transfers', 'post', { toId: other.id }).expect(409)
  console.log(
    'PASS verified invite matching, decline, expiry, revocation, multiple co-owners and ownership restrictions',
  )
  const event1 = oid(),
    event2 = oid()
  await tenant.collection('events').insertMany(
    [event1, event2].map((_id, i) => ({
      _id,
      side: 'joint',
      name: 'Synthetic ' + i,
      startAt: new Date(Date.now() + 86400000),
    })),
  )
  const ph = await invite(
    photo,
    'photographer',
    'groom',
    { scope: 'selected', eventIds: [String(event1)] },
    co.call,
  )
  await respond(photo, ph).expect(200)
  await add(finance, 'finance-manager')
  await add(organizer, 'organizer', 'bride', {
    scope: 'selected',
    eventIds: [],
    permissions: { guests: 'none' },
  })
  const dash = async (actor) => (await actor(w + '/dashboard').expect(200)).body.data
  const visible = await dash(photo.call)
  assert.equal(visible.upcoming.length, 1)
  assert.equal(visible.budget, null)
  assert.equal(visible.guests, null)
  assert.equal((await dash(organizer.call)).upcoming.length, 0)
  await photo.call(path).expect(403)
  await photo.call(w + '/settings', 'patch', { budgetVisibility: 'team' }, 3).expect(403)
  const members = (await call(w + '/members')).body.data
  const member = (user) => members.find((r) => r.userId === user.id)
  const ownerMember = member(owner)
  await call(w + '/members/' + ownerMember.id, 'patch', { role: 'photographer' }, 1).expect(403)
  await co.call(w + '/members/' + member(photo).id, 'patch', { role: 'co-owner' }, 1).expect(403)
  await other.call(w + '/members/' + member(finance).id, 'delete', null, 1).expect(403)
  console.log(
    'PASS photographer, organizer, event selection, empty scope and privilege escalation checks',
  )
  const guestId = oid(),
    expenseId = oid(),
    giftId = oid()
  await tenant
    .collection('guestParties')
    .insertOne({ _id: guestId, displayName: 'Secret guest', size: 4, side: 'groom' })
  await tenant.collection('expenses').insertMany([
    { _id: expenseId, visibility: 'groom', amountPaise: 700 },
    { side: 'bride', amountPaise: 100 },
    { visibility: 'shared', amountPaise: 200 },
  ])
  await tenant.collection('gifts').insertOne({ _id: giftId, side: 'groom', item: 'Secret gift' })
  await tenant.collection('payments').insertOne({ expenseId, amountPaise: 400, status: 'posted' })
  await tenant.collection('activityLogs').insertMany(
    [
      ['guestParties', guestId],
      ['expenses', expenseId],
      ['gifts', giftId],
    ].map(([targetType, targetId]) => ({
      targetType,
      targetId,
      action: 'created',
      createdAt: new Date(),
      summary: 'Secret data',
    })),
  )
  await tenant.collection('notifications').insertOne({
    userId: oid(owner.id),
    targetType: 'guestParties',
    targetId: guestId,
    message: 'Secret guest',
  })
  const invitationId = oid()
  await tenant
    .collection('invitations')
    .insertOne({ _id: invitationId, partyId: guestId, eventIds: [event1, event2] })
  await tenant
    .collection('rsvps')
    .insertOne({ invitationId, eventId: event1, response: 'attending', attendees: 3 })
  const before = await dash(call)
  assert.equal(before.guests.events.find((e) => e.eventId === String(event1)).attending, 3)
  assert.equal(before.guests.events.find((e) => e.eventId === String(event2)).pending, 4)
  assert.equal(JSON.stringify(before).includes('Secret guest'), false)
  assert.equal(
    (await other.call(w + '/activity')).body.data.some((log) =>
      log.message.includes('guestParties'),
    ),
    false,
  )
  assert.equal(before.guests.registered, 4)
  assert.equal(before.budget.committedPaise, 300)
  assert.equal(before.budget.paidPaise, 0)
  assert.ok(before.activity.every((a) => a.message.startsWith('Organizer')))
  assert.equal(before.notifications.length, 0)
  assert.equal((await dash(finance.call)).budget, null)
  const pref = (await call(w + '/settings')).body.data
  await call(w + '/settings', 'patch', { budgetVisibility: 'finance' }, pref.revision).expect(200)
  assert.equal((await dash(finance.call)).budget.paidPaise, 400)
  assert.equal((await dash(finance.call)).budget.committedPaise, 900)
  const grant = { resourceType: 'guestParties', resourceId: String(guestId), userId: owner.id }
  await call(w + '/grants', 'post', grant).expect(403)
  const g = (await co.call(w + '/grants', 'post', grant).expect(201)).body.data
  assert.equal(
    (await dash(call)).activity.filter((a) => a.message.includes('guestParties')).length,
    1,
  )
  assert.equal(JSON.stringify(await dash(call)).includes('Secret'), false)
  await co.call(w + '/grants/' + g.id, 'delete', null, 1).expect(204)
  assert.equal(
    (await dash(call)).activity.filter((a) => a.message.includes('guestParties')).length,
    0,
  )
  const req = {
    member: { side: 'bride', scope: 'all', role: 'owner' },
    settings: pref,
    organizer: { _id: wid },
    wedding: { ownerId: wid },
  }
  for (const op of ['download', 'export'])
    for (const type of ['expenses', 'gifts', 'guestParties'])
      assert.equal(canRead(req, type, { side: 'groom' }, op), false)
  const own = { ...req, member: { role: 'organizer', side: 'bride', scope: 'all' } }
  assert.equal(canRead(own, 'guestParties', { side: 'bride' }, 'export'), false)
  own.member.exports = ['guests']
  assert.equal(canRead(own, 'guestParties', { side: 'bride' }, 'export'), true)
  await call(w + '/settings', 'patch', { enabledModules: ['events'] }, pref.revision + 1).expect(
    200,
  )
  assert.equal((await dash(call)).guests, null)
  assert.equal(await tenant.collection('guestParties').countDocuments(), 1)
  await call(
    w + '/settings',
    'patch',
    { enabledModules: pref.enabledModules },
    pref.revision + 2,
  ).expect(200)
  console.log(
    'PASS family counts, hidden expenses and gifts, finance visibility, grants, logs, notifications, export/download policy and disabling modules',
  )
  const edit = w + '/members/' + member(organizer).id
  await call(edit, 'patch', { permissions: { events: 'none' }, exports: ['tasks'] }, 1).expect(200)
  assert.equal((await dash(organizer.call)).permissions.events, 'none')
  await m.updateOne({ _id: oid(member(organizer).id) }, { $set: { expiresAt: new Date(0) } })
  await organizer.call(w + '/dashboard').expect(404)
  await call(w + '/members/' + member(photo).id, 'delete', null, 1).expect(204)
  await photo.call(w + '/dashboard').expect(404)
  await photo.call(w + '/members').expect(404)
  console.log('PASS temporary access expiry, immediate removal and direct API denial')
  const a = await synthetic(ctx),
    b = await synthetic(ctx)
  const count = (await dash(call)).teamSize
  for (let i = count; i < 19; i++) {
    const userId = oid()
    await db.collection('users').insertOne({
      _id: userId,
      firebaseUid: randomUUID(),
      name: 'Fixture',
      status: 'active',
      phoneVerified: true,
    })
    await m.insertOne({
      userId,
      weddingId: wid,
      role: 'organizer',
      side: 'joint',
      status: 'active',
      scope: 'all',
      revision: 1,
    })
  }
  const pair = await Promise.all([invite(a, 'organizer'), invite(b, 'organizer')])
  const admitted = await Promise.all([respond(a, pair[0]), respond(b, pair[1])])
  assert.deepEqual(admitted.map((r) => r.status).sort(), [200, 409])
  assert.equal((await dash(call)).teamSize, 20)
  console.log('PASS concurrent final team slot including owner and co-owners')
  await ctx.go('/' + w)
  const page = ctx.page
  await expect(page.getByRole('heading', { name: 'Nila & Aman' })).toBeVisible()
  assert.equal(
    await page.evaluate(
      () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
    ),
    true,
  )
  await expect(page.getByText(/days remaining/i)).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 1024 })
  await expect(page.getByLabel('Switch wedding')).toBeVisible()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Save Settings' })).toBeVisible()
  await page.getByRole('link', { name: 'Organizers', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Create Invitation' })).toBeVisible()
  await page.getByLabel('Verified email').fill(randomUUID() + '@example.org')
  await ctx.button('Create Invitation')
  await expect(page.getByLabel('Private invitation link')).toBeVisible()
  await ctx.go('/weddings/' + created.id + '/settings')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save Settings' })).toHaveCount(0)
  await ctx.go('/profile')
  await ctx.google('Link Google Account')
  await expect(page.getByRole('status')).toHaveText('Google account linked.')
  const verified = (await call('me').expect(200)).body.data
  const join = (
    await other
      .call('weddings/' + created.id + '/organizer-invites', 'post', {
        role: 'photographer',
        email: verified.email,
        side: 'joint',
      })
      .expect(201)
  ).body.data
  await ctx.go('/join#' + new URL(join.link).hash.slice(1))
  await ctx.button('Accept Invitation')
  await ctx.at('/weddings/' + created.id)
  await ctx.go('/weddings/' + created.id + '/settings')
  await expect(page.getByRole('alert')).toBeVisible()
  console.log(
    'PASS responsive dashboard, owner settings, invitation creation, browser acceptance and direct page guard',
  )
  const t = (await call(w + '/transfers', 'post', { toId: co.id }).expect(201)).body.data
  const accept = w + '/transfers/' + t.id + '/accept'
  const alert = (await dash(co.call)).notifications[0]
  await co
    .call(w + '/notifications/' + alert.id, 'patch', { read: true }, alert.revision)
    .expect(200)
  await finance
    .call(w + '/notifications/' + alert.id, 'patch', { read: true }, alert.revision)
    .expect(404)
  await finance.call(accept, 'post', {}).expect(404)
  await co.call(accept, 'post', {}).expect(200)
  assert.equal((await dash(call)).role, 'co-owner')
  assert.equal((await dash(co.call)).role, 'owner')
  await call(w + '/archive', 'post', {}).expect(403)
  await co.call(w + '/archive', 'post', {}).expect(200)
  await co.call(w + '/reopen', 'post', {}).expect(200)
  const last = await dash(co.call)
  await co.call(w, 'delete', null, last.revision).expect(204)
  await co.call(w + '/dashboard').expect(404)
  console.log(
    'PASS dashboard render, transfer acceptance, ownership swap, archive, reopen and soft delete',
  )
}

import { expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { randomUUID, randomInt } from 'node:crypto'
import mongoose from 'mongoose'
export const oid = (id) => new mongoose.Types.ObjectId(id)
export function session(client, token) {
  return (url, method = 'get', body, rev, key = randomUUID()) => {
    const r = client[method]('/api/v1/' + url).set('Authorization', 'Bearer ' + token)
    if (method === 'post') r.set('Idempotency-Key', key)
    if (rev) r.set('If-Match', '"' + rev + '"')
    return body ? r.send(body) : r
  }
}
export async function synthetic({ client, auth }) {
  const phone = '+919' + randomInt(100000000, 999999999),
    email = randomUUID() + '@example.org'
  const post = async (name, body) =>
    (
      await fetch(
        'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:' + name + '?key=demo',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
    ).json()
  await auth.createUser({ email, emailVerified: true, phoneNumber: phone })
  const { sessionInfo } = await post('sendVerificationCode', { phoneNumber: phone })
  const { verificationCodes } = await (
    await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-mmm/verificationCodes')
  ).json()
  const { code } = verificationCodes.find((c) => c.phoneNumber === phone)
  const { idToken, localId } = await post('signInWithPhoneNumber', { sessionInfo, code })
  const call = session(client, idToken)
  const me = await call('me', 'put', { displayName: 'Synthetic organizer' })
  assert.equal(me.status, 201, me.body.error?.code)
  return { call, email, id: me.body.data.id, uid: localId }
}
export const form = { brideName: 'Nila', groomName: 'Aman', side: 'bride', relationship: 'Sibling' }
export async function verify(ctx) {
  const { client, page, go, otp, getToken, db, button, app } = ctx
  await go('/login')
  await otp()
  await ctx.at('/onboarding')
  const call = session(client, await getToken())
  const owner = (await call('me')).body.data
  await page.getByText('Create Wedding', { exact: true }).click()
  await page.getByLabel("Bride's name").fill('Nila')
  await expect(page.getByRole('status')).toHaveText('Draft saved')
  await page.reload()
  await expect(page.getByLabel("Bride's name")).toHaveValue('Nila')
  const draft = (await call('drafts')).body.data[0]
  assert.equal((await call('weddings')).body.data.length, 0)
  const other = await synthetic(ctx)
  await other.call('drafts/' + draft.id).expect(404)
  await call('drafts/' + draft.id, 'patch', { venue: 'test' }, 999).expect(412)
  console.log('PASS autosave, reload, isolated drafts and revision rejection')
  await page.getByLabel("Groom's name").fill('Aman')
  await page.getByLabel('Your relationship').fill('Sibling')
  await page.getByLabel('Family side').selectOption('bride')
  await button('Create Wedding')
  await page.waitForURL(/weddings\/[a-f0-9]{24}$/, { timeout: 60000 })
  const id = page.url().split('/').at(-1),
    w = 'weddings/' + id
  const wedding = await db.collection('weddings').findOne({ _id: oid(id) })
  assert.equal(String(wedding.ownerId), owner.id)
  const member = await db.collection('memberships').findOne({ weddingId: wedding._id })
  assert.equal(member.role, 'owner')
  const tenant = db.useDb(wedding.dbName, { useCache: true })
  assert.equal((await tenant.collection('usage').findOne({})).organizers, 1)
  assert.ok(!('date' in (await call(w)).body.data))
  await call('drafts/' + draft.id).expect(404)
  await other.call(w).expect(404)
  await other.call(w + '/settings').expect(404)
  await call(w + '/settings', 'patch', { theme: 'royal-heritage' }, 1).expect(200)
  await call(w, 'patch', { venue: 'Jaipur' }, 1).expect(412)
  await call(w, 'patch', { venue: 'Jaipur' }, 2).expect(200)
  await go('/onboarding')
  await ctx.at('/' + w)
  console.log('PASS date-free creation, owner, usage, settings, isolation and redirection')
  const database = app.locals.database
  const resolve = database.resolveWedding
  database.resolveWedding = async (value) => {
    if (value !== id) throw new Error('Injected provisioning interruption')
    return resolve(value)
  }
  const key = randomUUID()
  try {
    await other.call('weddings', 'post', form, null, key).expect(503)
  } finally {
    database.resolveWedding = resolve
  }
  const pending = await db.collection('weddings').findOne({ ownerId: oid(other.id) })
  assert.equal(pending.state, 'provisioning')
  const created = (await other.call('weddings', 'post', form, null, key).expect(201)).body.data
  assert.equal(String(pending._id), created.id)
  assert.notEqual(pending.dbName, wedding.dbName)
  await other.call('weddings', 'post', form, null, key).expect(201)
  await other.call('weddings', 'post', { ...form, brideName: 'Other' }, null, key).expect(409)
  await other.call('weddings', 'post', form).expect(409)
  const racer = await synthetic(ctx)
  const results = await Promise.all([1, 2].map(() => racer.call('weddings', 'post', form)))
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
  console.log('PASS separate databases, provisioning recovery, idempotency and ownership race')
  return { call, owner, other, id, w, tenant, created, racer }
}

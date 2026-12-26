// Run only against disposable, local Firebase Auth and MongoDB replica set instances.
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { createServer } from 'vite'
import { chromium, expect } from '@playwright/test'
import { once } from 'node:events'
import { createApp } from '../server/src/app.js'
import { createDatabase } from '../server/src/database/manager.js'
import { parseConfig } from '../server/src/config.js'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import request from 'supertest'
import { randomInt, randomUUID } from 'node:crypto'
import { remove, resumeRemovals, sync } from '../server/src/modules/users/service.js'
import { authenticate, requireOrganizer } from '../server/src/middleware/identity.js'

const projectId = 'demo-mmm'
if (process.env.NODE_ENV === 'production') throw new Error('Tests cannot run in production')
const phone = '9' + String(randomInt(100000000, 999999999))
Object.assign(process.env, {
  NODE_ENV: 'test',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  VITE_FIREBASE_PROJECT_ID: projectId,
  VITE_FIREBASE_API_KEY: 'demo',
  VITE_AUTH_EMULATOR: 'true',
  VITE_FIREBASE_APP_ID: 'demo',
  VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
  VITE_FIREBASE_TEST_PHONE: '+91' + phone,
  VITE_API_BASE_URL: '/api/v1',
})
const auth = getAuth(initializeApp({ projectId }))
const database = createDatabase('mongodb://127.0.0.1:27184/?directConnection=true', console)
const db = await database.connect()
const app = createApp({
  config: parseConfig({
    NODE_ENV: 'test',
    CLIENT_ORIGIN: 'http://127.0.0.1:5188',
    LOG_LEVEL: 'silent',
  }),
  database,
  authProvider: () => auth,
})
const protectedApp = (await import('express')).default()
protectedApp.locals.database = database
protectedApp.get(
  '/',
  authenticate(() => auth),
  requireOrganizer,
  (_req, res) => res.sendStatus(204),
)
protectedApp.use((err, _req, res, next) =>
  res.headersSent ? next(err) : res.sendStatus(err.status || 500),
)
const organizer = request(protectedApp)
const server = app.listen(4188, '127.0.0.1')
await once(server, 'listening')
const vite = await createServer({
  mode: 'test',
  envDir: false,
  cacheDir: 'node_modules/.vite-auth-test',
  root: 'client',
  configFile: 'client/vite.config.js',
  server: { port: 5188, host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4188' } },
})
await vite.listen()
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const base = 'http://127.0.0.1:5188'
const button = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 5000 })
const go = (path) => page.goto(base + path)
const at = (path) => page.waitForURL(base + path, { timeout: 9000 })
const codes = async () =>
  (
    await (
      await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-mmm/verificationCodes')
    ).json()
  ).verificationCodes
async function otp(bad = false) {
  await page.locator('input[type=tel]').fill(phone, { timeout: 5000 })
  await button('Send 6-Digit OTP')
  const input = page.locator('input[autocomplete=one-time-code]')
  await input.waitFor({ timeout: 7000 })
  const code = (await codes()).filter((c) => c.phoneNumber === '+91' + phone).at(-1).code
  if (bad) {
    await input.fill(code === '000000' ? '111111' : '000000')
    await button('Verify & Continue')
    await expect(page.getByRole('alert')).toContainText('Incorrect')
  }
  await input.fill(code)
  await button('Verify & Continue')
}
async function google(label) {
  const popup = page.waitForEvent('popup', { timeout: 6000 })
  await button(label)
  const tab = await popup
  await tab.waitForLoadState()
  await tab.getByText('Add new account', { exact: false }).first().click({ timeout: 5000 })
  await tab.locator('#email-input').fill(randomUUID() + '@example.org', { timeout: 5000 })
  await tab.getByRole('button', { name: /sign in/i }).click({ timeout: 5000 })
}
const getToken = () =>
  page.evaluate(async () =>
    (await import('/src/features/auth/firebase.js')).auth.currentUser.getIdToken(),
  )
try {
  if (!process.argv.includes('--weddings-only')) {
    await go('/profile')
    await at('/login')
    await go('/register')
    await google('Continue with Google')
    await at('/verify-phone')
    await organizer
      .get('/')
      .set('Authorization', 'Bearer ' + (await getToken()))
      .expect(403)
    console.log('PASS protected route, Google registration and phone gate')
    await otp(true)
    await at('/onboarding')
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Create or Join Wedding')
    console.log('PASS invalid OTP, phone linking, persistence and onboarding')
    await go('/profile')
    await page.getByLabel('Display name').fill('Test Organizer')
    await button('Save Changes')
    await expect(page.getByRole('status')).toHaveText('Profile saved.')
    await button('Sign Out')
    await at('/login')
    await otp()
    await at('/onboarding')
    const user = await db.collection('users').findOne({ phone: '+91' + phone })
    assert.ok(user.phoneVerified && user.emailVerified && user.name === 'Test Organizer')
    assert.equal(await db.collection('users').countDocuments({ phone: user.phone }), 1)
    console.log('PASS profile edit, logout and phone sign-in to same account')
    const token = await getToken()
    await organizer
      .get('/')
      .set('Authorization', 'Bearer ' + token)
      .expect(204)
    const client = request(app)
    const api = (method) => client[method]('/api/v1/me').set('Authorization', 'Bearer ' + token)
    await api('put').send({ phoneVerified: true }).expect(422)
    await api('patch').send({ displayName: 'Test' }).expect(428)
    await api('patch').set('If-Match', '"999"').send({ displayName: 'Test' }).expect(412)
    const weddings = db.collection('weddings')
    const memberships = db.collection('memberships')
    for (const count of [1, 2]) {
      const weddingId = new mongoose.Types.ObjectId()
      await weddings.insertOne({
        _id: weddingId,
        dbName: 'mmm_' + weddingId,
        ownerId: count === 1 ? user._id : new mongoose.Types.ObjectId(),
        active: true,
      })
      await memberships.insertOne({ weddingId, userId: user._id, status: 'active' })
      await go('/onboarding')
      await at(count === 1 ? '/weddings/' + weddingId : '/weddings')
    }
    await weddings.updateMany({ ownerId: user._id }, { $set: { active: false } })
    await api('delete')
      .set('If-Match', '"' + user.revision + '"')
      .expect(409)
    await weddings.updateMany({ ownerId: user._id }, { $set: { deletedAt: new Date() } })
    console.log(
      'PASS identity spoof rejection, revision checks, membership routing and archived ownership block',
    )
    await go('/profile')
    page.once('dialog', (dialog) => dialog.accept())
    await button('Delete Account')
    await at('/login')
    const deleted = await db.collection('users').findOne({ _id: user._id })
    assert.equal(deleted.status, 'deleted')
    assert.ok(!deleted.email && !deleted.phone)
    await api('get').expect(401)
    console.log('PASS account deletion and token rejection')
    await otp()
    await at('/onboarding')
    await go('/profile')
    await google('Link Google Account')
    await expect(page.getByRole('status')).toHaveText('Google account linked.')
    const linked = await db.collection('users').findOne({ phone: user.phone })
    assert.ok(
      linked.emailVerified && linked.phoneVerified && linked.firebaseUid !== user.firebaseUid,
    )
    await assert.rejects(sync(db, { uid: randomUUID(), phone: linked.phone }), {
      code: 'ACCOUNT_CONFLICT',
    })
    console.log('PASS phone-first registration, Google linking and duplicate phone conflict')
    const broken = {
      app: auth.app,
      deleteUser: async () => {
        throw new Error('Disconnected')
      },
    }
    await assert.rejects(
      remove(
        db,
        { uid: linked.firebaseUid, authTime: Math.floor(Date.now() / 1000) },
        linked.revision,
        broken,
      ),
      { code: 'DELETE_PENDING' },
    )
    await resumeRemovals(db, auth)
    assert.equal((await db.collection('users').findOne({ _id: linked._id })).status, 'deleted')
    console.log('PASS recovery of interrupted removal')
  }
  const ctx = { auth, db, client: request(app), app, page, go, at, otp, button, getToken, google }
  const wedding = await (await import('./weddings.mjs')).verify(ctx)
  await (await import('./team.mjs')).verifyTeam(ctx, wedding)
} catch (e) {
  console.log(
    'Failure at',
    new URL(page.url()).pathname,
    await page.getByRole('alert').allTextContents(),
    await page.getByRole('status').allTextContents(),
    e.name,
    e.name === 'AssertionError'
      ? String(e.message).slice(0, 40)
      : e.message.match(/expected \d+.*got \d+/)?.[0],
    e.stack
      ?.split('\n')
      .filter((l) => l.includes('.mjs:'))
      .slice(-2),
  )
  process.exitCode = 1
} finally {
  await browser.close()
  await vite.close()
  server.close()
  await database.close()
}

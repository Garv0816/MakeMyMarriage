import { Router } from 'express'
import { z } from 'zod'
import { requireLevel } from '../../policies/access.js'
import { fail, hash, key, list, newId, oid, reply, stamp } from '../weddings/common.js'
import { active, check, lock, matches, mutate, patch, readable, secret } from './common.js'
import { directory } from './parties.js'
import { recipient } from './invitations.js'
import { response, saveReply } from './rsvp.js'
import { mediaRoutes } from '../media/routes.js'

const reject = () =>
  fail(401, 'INVALID_GUEST_SESSION', 'This invitation or session is unavailable.')
const credentials = z.strictObject({
  token: z.string().min(1).max(256),
  pin: z.string().max(32).optional(),
})
const message = z.strictObject({ body: z.string().trim().min(1).max(1000) })
const wishView = (row) => ({
  id: String(row._id),
  body: row.body,
  createdAt: row.createdAt,
  revision: row.revision,
})
const windowMs = 10 * 60 * 1000
async function attempt(req, token) {
  const now = Date.now(),
    bucket = Math.floor(now / windowMs)
  const attempts = req.master.collection('guestAttempts')
  const ids = []
  try {
    for (const [value, max] of [
      ['ip:' + req.ip, 30],
      ['link:' + token, 6],
    ]) {
      const _id = hash(bucket + ':' + value)
      const count = await attempts.findOneAndUpdate(
        { _id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowMs) } },
        { upsert: true, returnDocument: 'after' },
      )
      if (count.count > max) fail(429, 'TOO_MANY_ATTEMPTS', 'Please try again later.')
      ids.push(_id)
    }
  } catch (error) {
    if (ids.length) await attempts.updateMany({ _id: { $in: ids } }, { $inc: { count: -1 } })
    throw error
  }
  return () => attempts.updateMany({ _id: { $in: ids } }, { $inc: { count: -1 } })
}
async function context(req, route, session) {
  if (!route) reject()
  const master = req.master
  const w = await master
    .collection('weddings')
    .findOne(
      { _id: route.weddingId, active: true, deletedAt: null, state: { $ne: 'provisioning' } },
      { session },
    )
  if (!w) reject()
  req.wedding = w
  req.tenant = await req.app.locals.database.resolveWedding(String(w._id))
  req.settings = await req.tenant.collection('settings').findOne({ _id: w._id }, { session })
  if (
    !req.settings?.enabledModules.includes('invitations') ||
    !req.settings.enabledModules.includes('guests')
  )
    reject()
  const row = await req.tenant
    .collection('invitations')
    .findOne({ _id: route.invitationId, ...active }, { session })
  if (!row) reject()
  const party = await req.tenant
    .collection('guestParties')
    .findOne({ _id: row.partyId, deletedAt: null }, { session })
  if (!party) reject()
  return { row, party }
}
async function exchange(req, res) {
  const { token, pin } = credentials.parse(req.body)
  const success = await attempt(req, token)
  const guestSessionToken = secret(),
    expiresAt = new Date(Date.now() + 30 * 60 * 1000)
  await req.master.transaction(async (session) => {
    const route = await req.master
      .collection('guestRoutes')
      .findOne({ tokenDigest: hash(token), revokedAt: null }, { session })
    const { row } = await context(req, route, session)
    if (row.pinHash && (!pin || !(await matches(pin, row.pinHash)))) reject()
    // Serialize issuance with PIN changes, revocation and rotation.
    await lock(req, session)
    await req.master.collection('guestSessions').insertOne(
      {
        _id: hash(guestSessionToken),
        routeId: route._id,
        weddingId: route.weddingId,
        invitationId: row._id,
        expiresAt,
      },
      { session },
    )
  })
  await success()
  reply(res, { guestSessionToken, expiresAt }, '/api/v1/guest/invitation')
}
async function authorized(req, action) {
  const token = /^Bearer ([\w-]{43})$/i.exec(req.get('authorization') || '')?.[1]
  if (!token) reject()
  return req.master.transaction(async (session) => {
    const current = await req.master
      .collection('guestSessions')
      .findOne({ _id: hash(token), expiresAt: { $gt: new Date() } }, { session })
    if (!current) reject()
    const route = await req.master.collection('guestRoutes').findOne(
      {
        _id: current.routeId,
        weddingId: current.weddingId,
        invitationId: current.invitationId,
        revokedAt: null,
      },
      { session },
    )
    const { row, party } = await context(req, route, session)
    if (req.method !== 'GET' && req.method !== 'HEAD') await lock(req, session)
    return action(row, party, session)
  })
}
export function guestRoutes() {
  const router = Router()
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (!req.app.locals.database) fail(503, 'DATABASE_UNAVAILABLE', 'Database unavailable.')
    req.master = req.app.locals.database.master()
    req.guestAccess = (action) =>
      authorized(req, (row, _party, session) => {
        req.invitation = row
        return action(session)
      })
    next()
  })
  router.post('/sessions', exchange)
  mediaRoutes(router, '', true)
  router.get('/invitation', async (req, res) => {
    const data = await authorized(req, (row, party, session) => recipient(req, row, party, session))
    reply(res, data)
  })
  router.put('/events/:id/rsvp', async (req, res) => {
    const result = await authorized(req, async (row, party, session) => {
      const id = oid(req.params.id)
      if (
        !req.settings.enabledModules.includes('events') ||
        !row.eventIds.some((e) => e.equals(id))
      )
        fail()
      const event = await req.tenant
        .collection('events')
        .findOne({ _id: id, published: true, deletedAt: null }, { session })
      if (!event) fail()
      return saveReply(req, response.parse(req.body), event, row, party, session)
    })
    reply(res, result.data, result.location)
  })
  router.get('/wishes', async (req, res) => {
    const rows = await authorized(req, async (_row, _party, session) =>
      req.tenant
        .collection('wishes')
        .find({ status: 'visible', deletedAt: null }, { session })
        .sort({ createdAt: -1, _id: -1 })
        .toArray(),
    )
    list(req, res, rows.map(wishView))
  })
  router.post('/wishes', async (req, res) => {
    const result = await authorized(req, async (row, _party, session) => {
      const { body } = message.parse(req.body)
      const requestKey = hash(JSON.stringify([row._id, key(req)]))
      const wishes = req.tenant.collection('wishes')
      const prior = await wishes.findOne({ requestKey }, { session })
      if (prior) {
        if (prior.body !== body) fail(409, 'KEY_REUSED', 'Use a fresh request key.')
        return wishView(prior)
      }
      const wish = {
        _id: newId(),
        invitationId: row._id,
        partyId: row.partyId,
        requestKey,
        body,
        status: 'visible',
        ...stamp(),
      }
      await wishes.insertOne(wish, { session })
      return wishView(wish)
    })
    reply(res, result, '/api/v1/guest/wishes/' + result.id)
  })
  return router
}
export function organizerWishes(router, path) {
  const url = path + '/wishes'
  async function permitted(req, session, id) {
    const row = await req.tenant
      .collection('wishes')
      .findOne({ _id: id, deletedAt: null }, { session })
    if (!row) fail()
    await readable(req, 'guestParties', row.partyId, session)
    return row
  }
  router.get(url, requireLevel('guests', 'view'), async (req, res) => {
    const parties = await directory(req)
    const rows = await req.tenant
      .collection('wishes')
      .find({ partyId: { $in: parties.map((p) => p._id) }, deletedAt: null })
      .sort({ createdAt: -1, _id: -1 })
      .toArray()
    list(req, res, rows.map(wishView))
  })
  router.get(url + '/:id', requireLevel('guests', 'view'), async (req, res) =>
    reply(res, wishView(await permitted(req, undefined, oid(req.params.id)))),
  )
  router.delete(url + '/:id', requireLevel('guests', 'manage'), async (req, res) => {
    await mutate(req, null, async (session) => {
      const row = await permitted(req, session, oid(req.params.id))
      check(req, row)
      await patch(
        req,
        'wishes',
        row,
        { deletedAt: new Date(), status: 'removed', moderatorId: req.organizer._id },
        session,
      )
    })
    res.status(204).end()
  })
}

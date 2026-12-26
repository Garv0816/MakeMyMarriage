import { Router } from 'express'
import { z } from 'zod'
import { authenticate, requireOrganizer } from '../../middleware/identity.js'
import {
  authorize,
  accessTime,
  change,
  fail,
  hash,
  idString,
  key,
  list,
  match,
  membershipFilter,
  modules,
  oid,
  owner,
  reply,
  side,
  stale,
  stamp,
} from './common.js'
import { prepare, provision } from './provision.js'
import { mediaRoutes } from '../media/routes.js'
import { recoveryRoute, vaultRoutes } from '../vault/routes.js'
import { teamRoutes } from '../team/routes.js'
import { directoryRoutes } from '../guests/routes.js'
import { financeRoutes } from '../finance/routes.js'
import { dashboardRoutes } from './dashboard.js'
import { planningRoutes } from './planning.js'
import { zone } from './schedule.js'
import { loadGrants } from '../../policies/access.js'

const text = z.string().trim().min(1).max(100)
const details = z.strictObject({
  brideName: text,
  groomName: text,
  relationship: text,
  side,
  date: z.iso.date().nullable().optional(),
  venue: z.string().trim().max(250).optional(),
  hashtag: z.string().trim().max(80).optional(),
  zone: zone.optional(),
})
const create = details.extend({
  draftId: idString.optional(),
  estimatedBudgetPaise: z.number().int().nonnegative().optional(),
})
const partial = create.omit({ draftId: true }).partial()
const settings = z.strictObject({
  enabledModules: z
    .array(z.enum(modules))
    .max(modules.length)
    .refine((a) => a.length === new Set(a).size)
    .optional(),
  theme: z
    .enum([
      'minimal-ivory',
      'royal-heritage',
      'botanical-sage',
      'champagne-luxury',
      'traditional-indian',
      'modern-editorial',
    ])
    .optional(),
  budgetVisibility: z.enum(['owner', 'finance', 'team']).optional(),
})
const draftView = (d) => ({
  id: String(d._id),
  revision: d.revision,
  form: d.form,
  updatedAt: d.updatedAt,
})
const summary = (w) => ({
  id: String(w._id),
  displayName: w.displayName,
  state: w.state,
  revision: w.revision,
})
const settingsView = (s) => ({
  theme: s.theme,
  budgetVisibility: s.budgetVisibility,
  enabledModules: s.enabledModules,
  revision: s.revision,
})
const prefs = (s) =>
  Object.fromEntries(
    Object.keys(details.shape)
      .filter((k) => k in s)
      .map((k) => [k, s[k]]),
  )

export function weddingRoutes(provider) {
  const router = Router()
  router.use(
    ['/weddings', '/drafts', '/organizer-invites'],
    authenticate(provider),
    requireOrganizer,
    async (req, res, next) => {
      req.master = req.app.locals.database.master()
      await prepare(req.master)
      next()
    },
  )
  const drafts = (req) => req.master.collection('weddingDrafts')
  const mine = (req) => ({
    creatorId: req.organizer._id,
    ...(req.params.id ? { _id: oid(req.params.id) } : {}),
  })
  router.get('/drafts', async (req, res) => {
    const rows = await drafts(req).find(mine(req)).sort({ updatedAt: -1, _id: -1 }).toArray()
    list(req, res, rows.map(draftView))
  })
  router.post('/drafts', async (req, res) => {
    const form = partial.parse(req.body?.form ?? req.body)
    const query = { ...mine(req), requestKey: key(req) }
    const digest = hash(JSON.stringify(form))
    const d = await drafts(req).findOneAndUpdate(
      query,
      { $setOnInsert: { ...stamp(), form, requestHash: digest } },
      { upsert: true, returnDocument: 'after' },
    )
    if (d.requestHash !== digest) fail(409, 'KEY_REUSED', 'Request key already used.')
    reply(res, draftView(d), '/api/v1/drafts/' + d._id)
  })
  router
    .route('/drafts/:id')
    .all(async (req, res, next) => {
      req.draft = await drafts(req).findOne(mine(req))
      if (!req.draft) fail()
      next()
    })
    .get((req, res) => reply(res, draftView(req.draft)))
    .patch(async (req, res) => {
      const form = partial.parse(req.body?.form ?? req.body)
      const d = await drafts(req).findOneAndUpdate(
        { ...mine(req), revision: match(req) },
        change({ form: req.body.form ? form : { ...req.draft.form, ...form } }),
        { returnDocument: 'after' },
      )
      if (!d) stale()
      reply(res, draftView(d))
    })
    .delete(async (req, res) => {
      if (!(await drafts(req).deleteOne({ ...mine(req), revision: match(req) })).deletedCount)
        stale()
      res.status(204).end()
    })
  router.get('/weddings', async (req, res) => {
    const ms = await req.master
      .collection('memberships')
      .find({ userId: req.organizer._id, ...membershipFilter(accessTime(req)) })
      .toArray()
    const docs = await req.master
      .collection('weddings')
      .find({
        _id: { $in: ms.map((m) => m.weddingId) },
        deletedAt: null,
        active: req.query.state !== 'archived',
        state: req.query.state === 'archived' ? 'archived' : { $ne: 'provisioning' },
      })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    list(
      req,
      res,
      docs.map((w) => ({ ...summary(w), role: ms.find((m) => m.weddingId.equals(w._id)).role })),
    )
  })
  router.post('/weddings', async (req, res) => {
    const data = create.parse(req.body)
    data.zone ??= 'Asia/Kolkata'
    const w = await provision(req, data)
    reply(res, summary(w), '/api/v1/weddings/' + w._id)
  })
  const path = '/weddings/:weddingId'
  recoveryRoute(router, path)
  router.use(path, authorize, loadGrants)
  planningRoutes(router, path)
  directoryRoutes(router, path)
  financeRoutes(router, path)
  teamRoutes(router, path)
  dashboardRoutes(router, path)
  mediaRoutes(router, path)
  vaultRoutes(router, path)
  router.get(path, (req, res) =>
    reply(res, { ...summary(req.wedding), ...prefs(req.settings), role: req.member.role }),
  )
  router.get(path + '/settings', (req, res) => reply(res, settingsView(req.settings)))
  async function update(req, res, config) {
    owner(req)
    const patch = (config ? settings : details.partial()).parse(req.body)
    if (!Object.keys(patch).length) fail(422, 'EMPTY_UPDATE', 'No changes provided.')
    const rev = match(req)
    const w = req.wedding
    if (rev !== (config ? req.settings.revision : w.revision)) stale()
    const merged = { ...req.settings, ...patch }
    const displayName = merged.brideName + ' & ' + merged.groomName
    await req.master.transaction(async (session) => {
      const result = await req.master
        .collection('weddings')
        .updateOne(
          { _id: w._id, ownerId: req.organizer._id, revision: w.revision, active: true },
          change({ displayName }),
          { session },
        )
      if (!result.matchedCount) stale()
      if (
        !(
          await req.tenant
            .collection('settings')
            .updateOne({ _id: w._id, revision: req.settings.revision }, change(patch), { session })
        ).matchedCount
      )
        stale()
    })
    reply(
      res,
      config
        ? settingsView({ ...merged, revision: merged.revision + 1 })
        : { ...summary(w), ...prefs(merged), displayName, revision: w.revision + 1 },
    )
  }
  router.patch(path, (req, res) => update(req, res, false))
  router.patch(path + '/settings', (req, res) => update(req, res, true))
  return router
}

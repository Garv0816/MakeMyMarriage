import { allowed, canRead, requireLevel } from '../../policies/access.js'
import { change, fail, key, lockUser, membershipFilter, oid, reply } from '../weddings/common.js'
import { mappedDatabase } from '../../database/resolver.service.js'
import { albums } from '../media/albums.js'
import { documents } from '../media/uploads.js'
import { validatedManifest } from '../media/exports.js'
import { financeSummary } from '../finance/summary.js'
import { retention, trashRoutes } from './trash.js'
import { reminderRoutes } from './reminders.js'

// A deleted wedding cannot pass the normal directory resolver. Authorize the
// owner against the master record before opening its validated database mapping.
export function recoveryRoute(router, path) {
  router.post(path + '/restore', async (req, res) => {
    const id = oid(req.params.weddingId),
      actor = req.organizer._id
    const requestKey = key(req)
    const data = await req.master.transaction(async (session) => {
      const weddings = req.master.collection('weddings')
      const row = await weddings.findOne({ _id: id, ownerId: actor }, { session })
      if (!row) fail()
      if (!row.deletedAt && row.restoreKey === requestKey) return row.restoreResult
      if (!row.deletedAt || row.state !== 'deleted') fail()
      if (Date.now() - row.deletedAt >= retention) fail(410, 'EXPIRED', 'Recovery period ended.')
      await lockUser(req.master, actor, session)
      const members = req.master.collection('memberships')
      const filter = { weddingId: id, ...membershipFilter() }
      if (!(await members.findOne({ ...filter, userId: actor, role: 'owner' }, { session }))) fail()
      if (await weddings.findOne({ ownerId: actor, active: true }, { session }))
        fail(409, 'ACTIVE_WEDDING', 'You already own an active wedding.')
      const tenant = mappedDatabase(req.master, row)
      const usage = await tenant.collection('usage').findOne({ _id: id }, { session })
      if (
        !usage ||
        usage.guests > 500 ||
        usage.events > 30 ||
        Number(usage.usedBytes) + Number(usage.reservedBytes) > 500000000 ||
        (await members.countDocuments(filter, { session })) > 20
      )
        fail(409, 'RESTORE_CONFLICT', 'Wedding exceeds a capacity limit.')
      const result = { id: String(id), state: 'planning', revision: row.revision + 1 }
      await weddings.updateOne(
        { _id: id, deletionBatchId: row.deletionBatchId },
        {
          ...change({
            active: true,
            state: 'planning',
            restoreKey: requestKey,
            restoreResult: result,
          }),
          $unset: { deletedAt: 1, deletedById: 1, deletionBatchId: 1, purgeAt: 1 },
        },
        { session },
      )
      return result
    })
    reply(res, data)
  })
}
export function vaultRoutes(router, path) {
  reminderRoutes(router, path)
  trashRoutes(router, path)
  router.get(path + '/vault', requireLevel('vault', 'view'), async (req, res) => {
    if (req.wedding.state !== 'archived') fail(409, 'NOT_ARCHIVED', 'Wedding is not archived.')
    const db = req.tenant
    const jobs = await db
      .collection('jobs')
      .find({
        userId: req.organizer._id,
        state: 'succeeded',
        resultKey: { $exists: true },
        expiresAt: { $gt: new Date() },
      })
      .toArray()
    const reports = []
    for (const job of jobs) {
      try {
        await validatedManifest(req, job)
        reports.push({ id: String(job._id), kind: job.kind, expiresAt: job.expiresAt })
      } catch (e) {
        if (![403, 404, 409].includes(e.status)) throw e
      }
    }
    const parties = allowed(req, 'guests')
      ? await db.collection('guestParties').find({ deletedAt: null }).toArray()
      : []
    const wishes = await db
      .collection('wishes')
      .find({
        status: 'visible',
        deletedAt: null,
        partyId: { $in: parties.filter((p) => canRead(req, 'guestParties', p)).map((p) => p._id) },
      })
      .toArray()
    reply(res, {
      id: String(req.wedding._id),
      displayName: req.wedding.displayName,
      state: req.wedding.state,
      date: req.settings.date,
      documents: await documents(req),
      albums: await albums(req),
      reports,
      wishes: wishes.map((w) => ({ id: String(w._id), body: w.body, createdAt: w.createdAt })),
      finance: allowed(req, 'finance') ? await financeSummary(req) : null,
    })
  })
}

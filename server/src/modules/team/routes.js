import { z } from 'zod'
import { deletion } from '../vault/trash.js'
import {
  change,
  fail,
  denied,
  isOwner,
  owner,
  idString,
  oid,
  reply,
  list,
  stamp,
  match,
  stale,
  lockUser,
  membershipFilter,
} from '../weddings/common.js'
import {
  allowed,
  eventAllowed,
  permissions,
  privateSide,
  resources,
  teamAdmin,
} from '../../policies/access.js'
import {
  membership,
  assignment,
  editMember,
  expiry,
  countTeam,
  issue,
  respond,
  mutate,
} from './service.js'

const admin = (req) => {
  if (!teamAdmin(req)) denied()
}
const created = (req, res, data) => reply(res, data, req.baseUrl + req.path + '/' + data.id)
const grantInput = z.strictObject({
  userId: idString,
  resourceType: z.enum(Object.keys(resources)),
  resourceId: idString,
  expiresAt: expiry,
})

export function teamRoutes(router, path) {
  router.post('/organizer-invites/accept', async (req, res) => reply(res, await respond(req, true)))
  router.post('/organizer-invites/decline', async (req, res) =>
    reply(res, await respond(req, false)),
  )
  router.get(path + '/members', async (req, res) => {
    const filter = { weddingId: req.wedding._id, ...membershipFilter() }
    if (!teamAdmin(req)) filter.userId = req.organizer._id
    const members = await req.master
      .collection('memberships')
      .find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    const users = await req.master
      .collection('users')
      .find(
        { _id: { $in: members.map((m) => m.userId) }, status: 'active' },
        { projection: { name: 1 } },
      )
      .toArray()
    list(
      req,
      res,
      members.map((m) => ({
        id: String(m._id),
        userId: m.userId,
        name: users.find((u) => u._id.equals(m.userId))?.name ?? 'Organizer',
        role: m.role,
        side: m.side,
        scope: m.scope,
        eventIds: m.eventIds,
        permissions: permissions(m),
        exports: m.exports || [],
        expiresAt: m.expiresAt,
        revision: m.revision,
      })),
    )
  })
  router.post(path + '/organizer-invites', async (req, res) => created(req, res, await issue(req)))
  router.get(path + '/organizer-invites', async (req, res) => {
    admin(req)
    const rows = await req.master
      .collection('organizerInvites')
      .find({
        weddingId: req.wedding._id,
        status: 'pending',
        expiresAt: { $gt: new Date() },
        ...(isOwner(req) ? {} : { invitedBy: req.organizer._id }),
      })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    list(
      req,
      res,
      rows.map((i) => ({
        id: String(i._id),
        email: i.normalizedEmail,
        side: i.side,
        role: i.role,
        expiresAt: i.expiresAt,
        revision: i.revision,
      })),
    )
  })
  router.delete(path + '/organizer-invites/:id', async (req, res) => {
    admin(req)
    await mutate(req, async (session) => {
      const result = await req.master.collection('organizerInvites').updateOne(
        {
          _id: oid(req.params.id),
          weddingId: req.wedding._id,
          status: 'pending',
          revision: match(req),
          ...(isOwner(req) ? {} : { invitedBy: req.organizer._id }),
        },
        change({ status: 'revoked' }),
        { session },
      )
      if (!result.matchedCount) stale()
    })
    res.status(204).end()
  })
  async function update(req, res) {
    owner(req)
    const remove = req.method === 'DELETE',
      weddingId = req.wedding._id
    const data = await mutate(req, async (session) => {
      const members = req.master.collection('memberships')
      const filter = { _id: oid(req.params.id), weddingId, status: 'active' }
      const m = await members.findOne(filter, { session })
      if (!m) fail()
      if (m.role === 'owner' || m.userId.equals(req.organizer._id)) denied()
      if (m.revision !== match(req)) stale()
      const patch = remove
        ? { status: 'removed' }
        : await assignment(req, editMember.parse(req.body), m)
      await members.updateOne(filter, change(patch), { session })
      await req.master
        .collection('organizerInvites')
        .updateMany(
          { weddingId, invitedBy: m.userId, status: 'pending' },
          change({ status: 'revoked' }),
          { session },
        )
      if (remove || patch.role !== 'co-owner')
        await req.tenant
          .collection('accessGrants')
          .updateMany(
            { grantedById: m.userId, revokedAt: null },
            change({ revokedAt: new Date() }),
            { session },
          )
      if (remove) {
        await req.tenant
          .collection('tasks')
          .updateMany(
            { assigneeId: m.userId, status: { $nin: ['completed', 'done'] } },
            change({ needsReassignment: true }),
            { session },
          )
        await req.tenant
          .collection('accessGrants')
          .updateMany({ userId: m.userId, revokedAt: null }, change({ revokedAt: new Date() }), {
            session,
          })
        await req.master
          .collection('transfers')
          .updateMany(
            { weddingId, toId: m.userId, status: 'pending' },
            change({ status: 'cancelled' }),
            { session },
          )
      }
      await countTeam(req.master, req.tenant, weddingId, session)
      return { id: req.params.id, ...patch, revision: m.revision + 1 }
    })
    if (remove) return res.status(204).end()
    reply(res, data)
  }
  router.patch(path + '/members/:id', update)
  router.delete(path + '/members/:id', update)

  router.post(path + '/grants', async (req, res) => {
    admin(req)
    const data = grantInput.parse(req.body)
    const userId = oid(data.userId),
      resourceId = oid(data.resourceId),
      type = data.resourceType
    if (req.organizer._id.equals(userId) || !allowed(req, resources[type], 'manage')) denied()
    created(
      req,
      res,
      await mutate(req, async (session) => {
        if (!(await membership(req.master, req.wedding._id, userId, session))) fail()
        const target = await req.tenant
          .collection(type)
          .findOne({ _id: resourceId, deletedAt: null }, { session })
        if (!target) fail()
        const side = privateSide(target)
        if (
          !['bride', 'groom'].includes(side) ||
          side !== req.member.side ||
          !eventAllowed(req.member, type === 'events' ? resourceId : target.eventId)
        )
          denied()
        const { insertedId } = await req.tenant.collection('accessGrants').insertOne(
          {
            userId,
            resourceId,
            resourceType: type,
            side,
            grantedById: req.organizer._id,
            expiresAt: data.expiresAt ?? null,
            ...stamp(),
          },
          { session },
        )
        return { id: String(insertedId), revision: 1 }
      }),
    )
  })
  router.delete(path + '/grants/:id', async (req, res) => {
    admin(req)
    await mutate(req, async (session) => {
      const result = await req.tenant
        .collection('accessGrants')
        .updateOne(
          { _id: oid(req.params.id), side: req.member.side, revokedAt: null, revision: match(req) },
          change({ revokedAt: new Date() }),
          { session },
        )
      if (!result.matchedCount) stale()
    })
    res.status(204).end()
  })

  router.post(path + '/transfers', async (req, res) => {
    owner(req)
    const toId = oid(req.body?.toId),
      weddingId = req.wedding._id
    if (toId.equals(req.organizer._id)) denied()
    created(
      req,
      res,
      await mutate(req, async (session) => {
        if (!(await membership(req.master, weddingId, toId, session))) fail()
        if (
          await req.master
            .collection('weddings')
            .findOne({ ownerId: toId, active: true }, { session })
        )
          fail(409, 'ACTIVE_WEDDING', 'Recipient already owns an active wedding.')
        const { insertedId } = await req.master
          .collection('transfers')
          .insertOne(
            { weddingId, toId, fromId: req.organizer._id, status: 'pending', ...stamp() },
            { session },
          )
        await req.tenant
          .collection('notifications')
          .insertOne(
            { userId: toId, targetType: 'transfer', targetId: insertedId, ...stamp() },
            { session },
          )
        return { id: String(insertedId), revision: 1 }
      }),
    )
  })
  router.post(path + '/transfers/:id/accept', async (req, res) => {
    const weddingId = req.wedding._id,
      toId = req.organizer._id
    reply(
      res,
      await mutate(req, async (session, w) => {
        const transfers = req.master.collection('transfers')
        const t = await transfers.findOne(
          { _id: oid(req.params.id), weddingId, toId, status: 'pending', fromId: w.ownerId },
          { session },
        )
        if (!t) fail()
        await lockUser(req.master, toId, session)
        const weddings = req.master.collection('weddings')
        if (await weddings.findOne({ ownerId: toId, active: true }, { session }))
          fail(409, 'ACTIVE_WEDDING', 'You already own an active wedding.')
        const members = req.master.collection('memberships')
        for (const [userId, role] of [
          [t.fromId, 'co-owner'],
          [toId, 'owner'],
        ]) {
          const result = await members.updateOne(
            { userId, weddingId, ...membershipFilter() },
            change({
              role,
              permissions: {},
              exports: [],
              scope: 'all',
              eventIds: [],
              expiresAt: null,
            }),
            { session },
          )
          if (!result.matchedCount) denied()
        }
        await weddings.updateOne({ _id: weddingId }, change({ ownerId: toId }), { session })
        await transfers.updateOne({ _id: t._id }, change({ status: 'accepted' }), { session })
        await req.tenant.collection('activityLogs').insertOne(
          {
            actorRef: toId,
            targetType: 'team',
            targetId: weddingId,
            action: 'transfer',
            ...stamp(),
          },
          { session },
        )
        return { id: String(weddingId), role: 'owner' }
      }),
    )
  })
  for (const action of ['archive', 'reopen', 'delete']) {
    router[action === 'delete' ? 'delete' : 'post'](
      path + (action === 'delete' ? '' : '/' + action),
      async (req, res) => {
        owner(req)
        const data = await mutate(
          req,
          async (session, w) => {
            if (action === 'delete' && match(req) !== w.revision) stale()
            if (action === 'reopen') {
              if (w.state !== 'archived')
                fail(409, 'INVALID_STATE', 'Only archived weddings can reopen.')
              await lockUser(req.master, w.ownerId, session)
              if (
                await req.master
                  .collection('weddings')
                  .findOne({ ownerId: w.ownerId, active: true }, { session })
              )
                fail(409, 'ACTIVE_WEDDING', 'You already own an active wedding.')
            }
            if (action === 'archive' && !w.active)
              fail(409, 'INVALID_STATE', 'This wedding is already archived.')
            const state =
              action === 'delete' ? 'deleted' : action === 'archive' ? 'archived' : 'planning'
            await req.master.collection('weddings').updateOne(
              { _id: w._id },
              change({
                state,
                active: action === 'reopen',
                ...(action === 'delete' ? deletion(w.ownerId) : {}),
              }),
              { session },
            )
            if (action !== 'reopen') {
              await req.master
                .collection('guestSessions')
                .deleteMany({ weddingId: w._id }, { session })
              await req.master
                .collection('organizerInvites')
                .updateMany(
                  { weddingId: w._id, status: 'pending' },
                  change({ status: 'revoked' }),
                  { session },
                )
              await req.master
                .collection('transfers')
                .updateMany(
                  { weddingId: w._id, status: 'pending' },
                  change({ status: 'cancelled' }),
                  { session },
                )
            }
            return { id: String(w._id), state, revision: w.revision + 1 }
          },
          { allowArchived: true },
        )
        if (action === 'delete') return res.status(204).end()
        reply(res, data)
      },
    )
  }
}

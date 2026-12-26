import { z } from 'zod'
import { change, fail, list, newId, oid, reply, stamp } from '../weddings/common.js'
import {
  album,
  albumAllowed,
  check,
  edit,
  ids,
  location,
  once,
  photo,
  reader,
  ref,
  signed,
  text,
  write,
} from './access.js'
import { removeBatch } from '../vault/trash.js'

const audience = z.union([
  z.enum(['organizers', 'invited']).transform((mode) => ({ mode })),
  z.strictObject({ mode: z.enum(['organizers', 'invited']) }),
  z.strictObject({ mode: z.literal('selected'), invitationIds: ids }),
])
const schema = z.strictObject({ name: text, eventId: ref.nullable().optional(), audience })
function view(req, row) {
  return {
    id: String(row._id),
    name: row.name,
    eventId: row.eventId,
    revision: row.revision,
    ...(!req.invitation ? { audience: row.audience } : {}),
  }
}
async function validate(req, row, session) {
  if (!(await albumAllowed(req, row, session))) fail()
  const ids = row.audience.invitationIds
  if (ids) {
    const count = await req.tenant.collection('invitations').countDocuments(
      {
        _id: { $in: ids },
        deletedAt: null,
        revokedAt: null,
        ...(row.eventId ? { eventIds: row.eventId } : {}),
      },
      { session },
    )
    if (count !== ids.length)
      fail(422, 'INVALID_AUDIENCE', 'Select invitations assigned to this event.')
  }
}
export async function albums(req, session) {
  const rows = await req.tenant
    .collection('albums')
    .find({ deletedAt: null }, { session })
    .sort({ createdAt: 1 })
    .toArray()
  const result = []
  for (const row of rows) if (await albumAllowed(req, row, session)) result.push(view(req, row))
  return result
}
export function albumRoutes(router, path, guest) {
  const base = path + '/albums'
  router.get(base, async (req, res) => list(req, res, await reader(req, (s) => albums(req, s))))
  router.get(base + '/:id', async (req, res) =>
    reply(res, await reader(req, async (s) => view(req, await album(req, oid(req.params.id), s)))),
  )
  router.get(base + '/:id/media', async (req, res) => {
    const items = await reader(req, async (session) => {
      const parent = await album(req, oid(req.params.id), session)
      const rows = await req.tenant
        .collection('media')
        .find({ albumId: parent._id, state: 'published', deletedAt: null }, { session })
        .sort({ createdAt: -1, _id: -1 })
        .toArray()
      return rows.map((r) => ({
        id: String(r._id),
        contentType: r.contentType,
        bytes: r.bytes,
        thumbnail: !!r.thumbnailKey,
        revision: r.revision,
      }))
    })
    list(req, res, items)
  })
  router.get(path + '/media/:id/download', async (req, res) => {
    const row = await reader(req, (s) => photo(req, oid(req.params.id), s))
    const key = req.query.variant === 'thumbnail' ? row.thumbnailKey : row.objectKey
    if (!key) fail()
    reply(res, await signed(req, key))
  })
  if (guest) {
    router.post(path + '/media/:id/reports', async (req, res) => {
      const body = z
        .strictObject({ reason: text, details: z.string().trim().max(1000).optional() })
        .parse(req.body)
      const id = await write(req, async (session) => {
        const media = await photo(req, oid(req.params.id), session)
        return once(req, session, body, async () => {
          const { insertedId } = await req.tenant.collection('mediaReports').insertOne(
            {
              mediaId: media._id,
              reporterRef: req.invitation._id,
              ...body,
              state: 'open',
              ...stamp(),
            },
            { session },
          )
          return insertedId
        })
      })
      reply(res, { id: String(id) }, location(req, id))
    })
    return
  }
  router.post(base, async (req, res) => {
    edit(req, 'albums')
    const body = schema.parse(req.body)
    const data = await write(req, async (session) => {
      const id = await once(req, session, body, async () => {
        const row = { _id: newId(), ...body, visibility: 'shared', ...stamp() }
        await validate(req, row, session)
        await req.tenant.collection('albums').insertOne(row, { session })
        return row._id
      })
      return view(req, await album(req, id, session))
    })
    reply(res, data, location(req, data.id))
  })
  router.patch(base + '/:id', async (req, res) => {
    edit(req, 'albums')
    const body = schema.partial().parse(req.body)
    if (!Object.keys(body).length) fail(422, 'EMPTY_UPDATE', 'No changes provided.')
    reply(
      res,
      await write(req, async (session) => {
        const row = await album(req, oid(req.params.id), session)
        check(req, row)
        await validate(req, { ...row, ...body }, session)
        const updated = await req.tenant
          .collection('albums')
          .findOneAndUpdate({ _id: row._id }, change(body), { session, returnDocument: 'after' })
        return view(req, updated)
      }),
    )
  })
  for (const name of ['albums', 'media'])
    router.delete(path + '/' + name + '/:id', async (req, res) => {
      edit(req, 'albums', 'manage')
      await write(req, async (session) => {
        const row = await (name === 'albums' ? album : photo)(req, oid(req.params.id), session)
        check(req, row)
        await removeBatch(req, name, row, session)
        if (name === 'media') {
          await req.tenant
            .collection('mediaReports')
            .updateMany(
              { mediaId: row._id, state: 'open' },
              change({ state: 'removed', moderatorId: req.organizer._id }),
              { session },
            )
          await req.tenant.collection('activityLogs').insertOne(
            {
              targetType: 'albums',
              targetId: row.albumId,
              actorRef: req.organizer._id,
              action: 'updated',
              createdAt: new Date(),
            },
            { session },
          )
        }
      })
      res.status(204).end()
    })
  router.get(path + '/media-reports', async (req, res) => {
    edit(req, 'albums', 'manage')
    const reports = await req.tenant
      .collection('mediaReports')
      .find({ state: 'open' })
      .sort({ createdAt: -1 })
      .toArray()
    const result = []
    for (const report of reports) {
      const media = await req.tenant
        .collection('media')
        .findOne({ _id: report.mediaId, deletedAt: null })
      if (
        media &&
        (await albumAllowed(
          req,
          await req.tenant.collection('albums').findOne({ _id: media.albumId }),
        ))
      )
        result.push({
          id: String(report._id),
          mediaId: report.mediaId,
          reason: report.reason,
          details: report.details,
          state: report.state,
        })
    }
    list(req, res, result)
  })
}

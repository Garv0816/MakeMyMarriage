import express from 'express'
import ExcelJS from 'exceljs'
import yauzl from 'yauzl'
import { z } from 'zod'
import { canRead, requireLevel } from '../../policies/access.js'
import { sendData } from '../../http/responses.js'
import {
  denied,
  fail,
  hash,
  idString,
  match,
  newId,
  oid,
  reply,
  stamp,
  stale,
} from '../weddings/common.js'
import { mutate, pathFor, reserve } from './common.js'
import { directory, duplicateIds, partySchema } from './parties.js'

const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const headers = ['displayName', 'side', 'size', 'phone', 'tags', 'dietaryNotes']
const example = ['Sharma family', 'bride', 5, '', 'family, relatives', 'Vegetarian']
async function template(req, res) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Guests', { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = headers.map((header, i) => ({ header, width: [32, 16, 12, 22, 32, 36][i] }))
  sheet.getColumn(4).numFmt = '@'
  sheet.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF722744' } }
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  })
  sheet.getRow(1).height = 23
  sheet.addRow(example).font = { italic: true, color: { argb: 'FF696969' } }
  sheet.getCell('A2').note =
    'Replace this example or delete it. The unchanged example row is ignored.'
  sheet.getCell('B1').note = 'Choose bride, groom or joint.'
  sheet.getCell('E1').note = 'Separate tags with commas.'
  sheet.dataValidations.add('B2:B501', { type: 'list', formulae: ['"bride,groom,joint"'] })
  res
    .attachment('guest-parties.xlsx')
    .type(mime)
    .send(Buffer.from(await workbook.xlsx.writeBuffer()))
}
const invalid = () => fail(422, 'INVALID_FILE', 'Upload a valid guest XLSX workbook.')
// Bound both compressed and expanded input before ExcelJS constructs the workbook.
function inspectArchive(bytes) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error)
      let size = 0
      zip.on('error', reject)
      zip.on('end', resolve)
      zip.on('entry', (entry) => {
        size += entry.uncompressedSize
        if (
          size > 8 * 1024 * 1024 ||
          zip.entryCount > 150 ||
          /vbaProject|externalLinks/i.test(entry.fileName)
        ) {
          zip.close()
          return reject(new Error('Unsupported workbook'))
        }
        zip.openReadStream(entry, (err, stream) => {
          if (err) return reject(err)
          stream.on('error', reject)
          stream.on('end', () => zip.readEntry())
          stream.resume()
        })
      })
      zip.readEntry()
    })
  })
}
async function fileBytes(req) {
  let bytes = req.body
  if (req.is('multipart/form-data')) {
    try {
      const form = await new Response(req.body, {
        headers: { 'content-type': req.get('content-type') },
      }).formData()
      bytes = Buffer.from(await form.get('file').arrayBuffer())
    } catch {
      invalid()
    }
  }
  if (!Buffer.isBuffer(bytes) || !bytes.length) invalid()
  try {
    await inspectArchive(bytes)
  } catch {
    invalid()
  }
  return bytes
}
async function parse(bytes) {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(bytes, {
    ignoreNodes: ['dataValidations', 'drawing', 'conditionalFormatting', 'mergeCells'],
  })
  const sheet = book.worksheets[0]
  if (!sheet || sheet.rowCount > 1001 || sheet.columnCount > 20) invalid()
  const columns = sheet.getRow(1).values.slice(1)
  if (
    !headers.slice(0, 3).every((k) => columns.includes(k)) ||
    columns.some((k) => !headers.includes(k)) ||
    new Set(columns).size !== columns.length
  )
    invalid()
  const rows = []
  sheet.eachRow((row, n) => {
    if (
      n === 1 ||
      (n === 2 && headers.every((k, i) => (row.getCell(i + 1).value ?? '') === example[i]))
    )
      return
    const raw = {}
    columns.forEach((k, i) => {
      const value = row.getCell(i + 1).value
      if (value == null || value === '') return
      if (k === 'tags' && typeof value === 'string')
        raw[k] = value
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      else if (k === 'phone' && typeof value === 'number') raw[k] = String(value)
      else if (k === 'size' && typeof value === 'string' && /^\d+$/.test(value))
        raw[k] = Number(value)
      else raw[k] = value
    })
    const parsed = partySchema.safeParse(raw)
    rows.push({
      rowId: String(newId()),
      rowNumber: n,
      ...(parsed.success
        ? { party: parsed.data, errors: [] }
        : { errors: parsed.error.issues.map((i) => i.path.join('.')) }),
    })
  })
  return rows
}

// Persist queued input until validation completes. Polling can resume an interrupted job.
const pending = new Set()
let tail = Promise.resolve()
function enqueue(db, id) {
  const name = String(id)
  if (pending.has(name)) return
  pending.add(name)
  tail = tail
    .then(async () => {
      const batches = db.collection('importBatches')
      const filter = { _id: id, status: 'queued' }
      const batch = await batches.findOne(filter)
      if (!batch) return
      let result
      try {
        result = { status: 'ready', rows: await parse(Buffer.from(batch.file.buffer)) }
      } catch {
        result = { status: 'failed', error: 'INVALID_FILE' }
      }
      await batches.updateOne(filter, {
        $set: { ...result, updatedAt: new Date() },
        $unset: { file: 1 },
      })
    })
    .catch(() => {})
    .finally(() => pending.delete(name))
}
const raw = express.raw({
  type: [mime, 'application/octet-stream', 'multipart/form-data'],
  limit: '2mb',
})
const source = z.strictObject({ uploadId: idString, kind: z.literal('guests') })
const selection = z.strictObject({
  rowIds: z
    .array(idString)
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length),
  revision: z.int().positive().optional(),
})
function accepted(req, res, data) {
  res.set('ETag', '"' + data.revision + '"')
  sendData(res, data, { status: 202, location: pathFor(req, 'imports/' + data.id) })
}
export function imports(router, path) {
  const edit = requireLevel('guests', 'edit')
  const url = path + '/imports'
  router.get(path + '/parties/template', requireLevel('guests', 'view'), template)
  router.post(url + '/uploads', edit, raw, async (req, res) => {
    const file = await fileBytes(req)
    const data = await mutate(req, { content: hash(file) }, async (session) => {
      const _id = newId()
      await req.tenant.collection('importUploads').insertOne(
        {
          _id,
          requestedById: req.organizer._id,
          file,
          expiresAt: new Date(Date.now() + 3600000),
        },
        { session },
      )
      return { uploadId: String(_id) }
    })
    reply(res, data, pathFor(req, 'imports/uploads/' + data.uploadId))
  })
  router.post(url, edit, raw, async (req, res) => {
    const bytes = Buffer.isBuffer(req.body) ? await fileBytes(req) : null
    const input = bytes ? { content: hash(bytes) } : source.parse(req.body)
    const data = await mutate(req, input, async (session, requestKey) => {
      const requestedById = req.organizer._id
      const file =
        bytes ??
        (
          await req.tenant
            .collection('importUploads')
            .findOne(
              { _id: oid(input.uploadId), requestedById, expiresAt: { $gt: new Date() } },
              { session },
            )
        )?.file
      if (!file) fail()
      const batch = { _id: newId(), requestedById, requestKey, file, status: 'queued', ...stamp() }
      await req.tenant.collection('importBatches').insertOne(batch, { session })
      return { id: String(batch._id), status: 'queued', revision: 1 }
    })
    enqueue(req.tenant, oid(data.id))
    accepted(req, res, data)
  })
  router.get(url + '/:id', edit, async (req, res) => {
    const batch = await req.tenant
      .collection('importBatches')
      .findOne({ _id: oid(req.params.id), requestedById: req.organizer._id })
    if (!batch || req.member.scope !== 'all') fail()
    const data = {
      id: req.params.id,
      status: batch.status,
      revision: batch.revision,
      error: batch.error,
    }
    if (batch.status === 'queued') enqueue(req.tenant, batch._id)
    if (!batch.rows) return reply(res, data)
    const existing = await directory(req)
    const usage = await req.tenant.collection('usage').findOne({ _id: req.wedding._id })
    let validCount = 0,
      proposedGuestTotal = usage.guests
    const rows = batch.rows.map((r) => {
      if (!r.party) return r
      const party = { ...r.party, _id: oid(r.rowId) }
      if (!canRead(req, 'guestParties', party))
        return { rowId: r.rowId, rowNumber: r.rowNumber, errors: ['side'] }
      const duplicateCandidates = duplicateIds(party, existing)
      if (!r.committed) {
        proposedGuestTotal += party.size
        existing.push(party)
      }
      validCount++
      return { ...r, duplicateCandidates }
    })
    reply(res, {
      ...data,
      rows,
      validCount,
      proposedGuestTotal,
      overCapacity: proposedGuestTotal > 500,
    })
  })
  router.post(url + '/:id/commit', edit, async (req, res) => {
    const body = selection.parse(req.body)
    const revision = req.get('If-Match') ? match(req) : (body.revision ?? match(req))
    const result = await mutate(req, { ...body, revision }, async (session) => {
      const batch = await req.tenant
        .collection('importBatches')
        .findOne({ _id: oid(req.params.id), requestedById: req.organizer._id }, { session })
      if (!batch) fail()
      if (!batch.rows) fail(409, 'IMPORT_NOT_READY', 'Wait for a valid preview.')
      const selected = batch.rows.filter((r) => body.rowIds.includes(r.rowId))
      if (selected.length !== body.rowIds.length || selected.some((r) => !r.party))
        fail(422, 'INVALID_ROWS', 'Choose valid preview rows.')
      const fresh = selected.filter((r) => !r.committed)
      if (fresh.length && batch.revision !== revision) stale()
      const parties = fresh.map((r) => ({ _id: oid(r.rowId), ...r.party, ...stamp() }))
      if (parties.some((p) => !canRead(req, 'guestParties', p))) denied()
      if (parties.length) {
        await reserve(
          req,
          parties.reduce((sum, p) => sum + p.size, 0),
          session,
        )
        await req.tenant.collection('guestParties').insertMany(parties, { session })
        for (const row of fresh) row.committed = true
        await req.tenant
          .collection('importBatches')
          .updateOne(
            { _id: batch._id },
            { $set: { rows: batch.rows, updatedAt: new Date() }, $inc: { revision: 1 } },
            { session },
          )
      }
      return {
        id: req.params.id,
        inserted: parties.length,
        revision: batch.revision + Number(!!parties.length),
      }
    })
    accepted(req, res, result)
  })
}

import { ZipArchive } from 'archiver'
import ExcelJS from 'exceljs'
import PDFDocument from 'pdfkit'

async function collect(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}
async function spreadsheet(data, kind) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet(kind === 'guestsXlsx' ? 'Guests' : 'Gifts')
  const fields =
    kind === 'guestsXlsx'
      ? ['displayName', 'side', 'size', 'phone', 'tags', 'dietaryNotes']
      : ['side', 'item', 'amountPaise', 'recipientId', 'thanked']
  sheet.columns = fields.map((key) => ({ header: key, key, width: 25 }))
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  sheet.getRow(1).font = { bold: true }
  for (const row of data.guests ?? data.gifts) {
    sheet.addRow(
      fields.map((k) =>
        Array.isArray(row[k])
          ? row[k].join(', ')
          : typeof row[k] === 'object' && row[k] != null
            ? String(row[k])
            : row[k],
      ),
    )
  }
  return {
    body: Buffer.from(await book.xlsx.writeBuffer()),
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }
}
async function finance(data) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 })
  const result = collect(doc)
  doc.fontSize(18).text('Wedding spending').moveDown()
  doc.fontSize(10).text('All amounts in INR').moveDown()
  const rupees = (n) => (Number(n) / 100).toFixed(2)
  for (const b of data.budgets ?? [])
    doc.text('Budget - ' + b.scopeKey + '   ' + rupees(b.limitPaise))
  for (const e of data.expenses) {
    doc
      .moveDown()
      .fontSize(12)
      .text(e.label + ' / ' + e.category)
    doc
      .fontSize(10)
      .text(
        'Bill ' +
          rupees(e.amountPaise) +
          '     Paid ' +
          rupees(e.paidPaise) +
          '     Due ' +
          rupees(e.amountPaise - e.paidPaise),
      )
  }
  doc.end()
  return { body: await result, type: 'application/pdf' }
}
export async function render(storage, wid, data) {
  if (data.kind.endsWith('Xlsx')) return spreadsheet(data, data.kind)
  if (data.kind === 'financePdf') return finance(data)
  const zip = new ZipArchive({ store: true })
  const { files, ...details } = data
  zip.append(JSON.stringify(details, null, 2), { name: 'wedding.json' })
  // Fetch one original at a time. No presigned URLs enter a job or archive.
  const produce = async () => {
    try {
      for (const f of files) {
        const bytes = await storage.read(wid, f.objectKey, f.bytes, f.contentType)
        const extension = f.contentType.split('/')[1]
        zip.append(bytes, {
          name: (f.albumId ? 'albums/' + f.albumId : 'documents') + '/' + f.id + '.' + extension,
        })
      }
      await zip.finalize()
    } catch (e) {
      zip.destroy(e)
      throw e
    }
  }
  const [body] = await Promise.all([collect(zip), produce()])
  return { body, type: 'application/zip' }
}

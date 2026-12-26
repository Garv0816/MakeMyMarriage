import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import pino from 'pino'
import { createDatabase } from '../src/database/manager.js'
import { parseConfig } from '../src/config.js'

const logger = pino({ level: 'silent' })
const id = new mongoose.Types.ObjectId().toString()

test('environment accepts Atlas and blank optional values, reports only invalid keys', () => {
  const uri = 'mongodb+srv://cluster.example.net/'
  const config = parseConfig({ MONGODB_URI: uri, REDIS_URL: '' })
  assert.equal(config.MONGODB_URI, uri)
  assert.equal(config.PORT, 4000)
  assert.equal(config.REDIS_URL, undefined)
  assert.throws(
    () =>
      parseConfig({ MONGODB_URI: 'secret', PORT: '0', CLIENT_ORIGIN: 'https://example.org/path' }),
    { message: 'Invalid environment variables: PORT, CLIENT_ORIGIN, MONGODB_URI' },
  )
})

test('missing URI allows startup but database access fails closed', async () => {
  const db = createDatabase(undefined, logger)
  await db.connect()
  assert.throws(db.master, { status: 503 })
  await db.close()
})

test('one master pool, directory lookup per call, cached isolated Mongoose handles', async (t) => {
  const master = mongoose.createConnection()
  t.after(() => master.destroy())
  let opens = 0
  let closes = 0
  let record = { dbName: 'mmm_001' }
  const connection = {
    readyState: 1,
    name: 'mmm_master',
    on() {},
    async openUri(uri, options) {
      opens++
      assert.equal(options.dbName, this.name)
    },
    collection(name) {
      assert.equal(name, 'weddings')
      return {
        findOne(filter) {
          assert.equal(filter._id.toString(), id)
          assert.equal(filter.deletedAt, null)
          return record
        },
      }
    },
    useDb: master.useDb.bind(master),
    destroy() {
      closes++
    },
  }
  const db = createDatabase('mongodb://localhost', logger, () => connection)
  await Promise.all([db.connect(), db.connect()])
  assert.equal(opens, 1)
  assert.equal(db.master(), connection)
  const first = await db.resolveWedding(id)
  assert.equal(first, await db.resolveWedding(id))
  record = { dbName: 'mmm_002' }
  const second = await db.resolveWedding(id)
  assert.notEqual(first, second)
  assert.equal(second.name, record.dbName)
  await assert.rejects(db.resolveWedding('mmm_001'), { status: 422 })
  for (const dbName of ['mmm_master', 'admin', 'mmm_../x']) {
    record = { dbName }
    await assert.rejects(db.resolveWedding(id), { code: 'INVALID_DATABASE_MAPPING' })
  }
  record = null
  await assert.rejects(db.resolveWedding(id), { status: 404 })
  await Promise.all([db.close(), db.close()])
  assert.equal(closes, 1)
  assert.throws(db.master, { status: 503 })
})

test('accept the Vite origin and reject non-HTTP origins', () => {
  const CLIENT_ORIGIN = 'http://localhost:5173'
  assert.equal(parseConfig({ CLIENT_ORIGIN }).CLIENT_ORIGIN, CLIENT_ORIGIN)
  assert.throws(() => parseConfig({ CLIENT_ORIGIN: 'ftp://example.org' }))
})

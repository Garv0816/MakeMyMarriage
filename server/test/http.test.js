import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import pino from 'pino'
import { z } from 'zod'
import { createApp } from '../src/app.js'
import { startServer } from '../src/lifecycle.js'
import { requestLogger } from '../src/http/logging.js'
import { handleError, sendData } from '../src/http/responses.js'

const logger = pino({ level: 'silent' })

test('request ID correlates safe JSON and Pino output without credentials', async () => {
  const lines = []
  const app = createApp({ logger: pino({}, { write: (line) => lines.push(line) }) })
  const res = await request(app)
    .post('/secret?token=secret')
    .set('Authorization', 'Bearer secret')
    .type('json')
    .send('{"secret":')
    .expect(400)
  const log = JSON.parse(lines[0])
  assert.ok(log.requestId)
  assert.equal(log.requestId, res.headers['x-request-id'])
  assert.equal(res.body.error.requestId, log.requestId)
  assert.equal(log.code, 'INVALID_JSON')
  assert.doesNotMatch(lines.join('') + res.text, /secret/)
  await request(app)
    .post('/')
    .send({ large: 'a'.repeat(102400) })
    .expect(413)
})

test('Express forwards async errors and reports field paths safely', async () => {
  const app = express()
  app.use(requestLogger(logger))
  app.get('/fail', async () => {
    throw new Error('secret')
  })
  app.get('/validate', async () => z.object({ name: z.string() }).parse({}))
  app.get('/created', (req, res) => sendData(res, {}, { status: 201, location: '/1' }))
  app.use(handleError)
  const failure = await request(app).get('/fail').expect(500)
  assert.doesNotMatch(failure.text, /secret|stack/)
  const invalid = await request(app).get('/validate').expect(422)
  assert.equal(invalid.body.error.field, 'name')
  await request(app).get('/created').expect('Location', '/1').expect(201, { data: {} })
})

test('shutdown drains HTTP before closing the database once', async () => {
  const events = []
  const app = express()
  const started = Promise.withResolvers()
  app.get('/', (req, res) => {
    res.on('finish', () => events.push('finish'))
    started.resolve(() => res.end('ok'))
  })
  const { server, shutdown } = await startServer(
    app,
    0,
    {
      connect() {
        events.push('connect')
      },
      close() {
        events.push('close')
      },
    },
    logger,
  )
  const response = request(server)
    .get('/')
    .expect(200)
    .then((res) => res.text)
  const finish = await started.promise
  const stopping = shutdown()
  assert.equal(server.listening, false)
  finish()
  assert.equal(await response, 'ok')
  await Promise.all([stopping, shutdown()])
  assert.deepEqual(events, ['connect', 'finish', 'close'])
})

test('failed startup closes the connection', async () => {
  let closed = false
  await assert.rejects(
    startServer(
      express(),
      0,
      {
        async connect() {
          throw new Error('offline')
        },
        close() {
          closed = true
        },
      },
      logger,
    ),
    /offline/,
  )
  assert.ok(closed)
})

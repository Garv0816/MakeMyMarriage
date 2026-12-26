import test from 'node:test'
import request from 'supertest'
import { app } from '../src/app.js'

test('health is available without cloud credentials', () =>
  request(app)
    .get('/api/v1/health')
    .expect(200, { data: { service: 'MakeMyMarriage', status: 'ok' } }))
test('unknown routes return JSON', () =>
  request(app).get('/api/v1/missing').expect('Content-Type', /json/).expect(404))
test('malformed JSON is rejected', () =>
  request(app).post('/api/v1/health').type('json').send('{').expect(400))

test('health uses the configured CORS origin and Helmet headers', () =>
  request(app)
    .get('/api/v1/health')
    .set('Origin', 'https://untrusted.example')
    .expect('Access-Control-Allow-Origin', 'http://localhost:5173')
    .expect('X-Content-Type-Options', 'nosniff')
    .expect(200))

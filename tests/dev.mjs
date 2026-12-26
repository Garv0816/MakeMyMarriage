// Development-only composition root.
import express from 'express'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { createServer } from 'vite'
import { once } from 'node:events'
import { createApp } from '../server/src/app.js'
import { createDatabase } from '../server/src/database/manager.js'
import { loadConfig, parseConfig } from '../server/src/config.js'

export async function develop({ atlas = false } = {}) {
  if (process.env.NODE_ENV === 'production') throw new Error('Development only')
  const projectId = 'demo-mmm-dev'
  let mongoUri = 'mongodb://127.0.0.1:27185/?directConnection=true'
  if (atlas) {
    const loaded = loadConfig()
    if (!loaded.MONGODB_URI) throw new Error('MONGODB_URI is missing in server/.env')
    mongoUri = loaded.MONGODB_URI
  }
  Object.assign(process.env, {
    NODE_ENV: 'development',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9098',
    VITE_FIREBASE_PROJECT_ID: projectId,
    VITE_FIREBASE_API_KEY: 'demo',
    VITE_FIREBASE_APP_ID: 'demo',
    VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
    VITE_AUTH_EMULATOR: 'true',
    VITE_API_BASE_URL: '/api/v1',
  })
  const database = createDatabase(mongoUri, console)
  await database.connect()
  const auth = getAuth(initializeApp({ projectId }))
  const apiApp = createApp({
    database,
    authProvider: () => auth,
    config: parseConfig({ LOG_LEVEL: 'warn' }),
  })
  // Local-only helper so email sign-up works instantly against the Auth emulator without an inbox.
  // Never mounted in server/src/app.js, production, dev:configured, or tests/auth.mjs.
  const devApp = express()
  devApp.post('/api/v1/__dev/verify-email', async (req, res) => {
    try {
      const token = /^Bearer (\S+)$/i.exec(req.get('authorization') || '')?.[1]
      if (!token) {
        res.status(401).json({ error: { message: 'Sign in first.' } })
        return
      }
      const claims = await auth.verifyIdToken(token, true)
      const user = await auth.getUser(claims.uid)
      if (user.email && !user.emailVerified) {
        await auth.updateUser(user.uid, { emailVerified: true })
      }
      res.json({ ok: true })
    } catch {
      res.status(500).json({ error: { message: 'Unable to verify demo email.' } })
    }
  })
  devApp.use(apiApp)
  const server = devApp.listen(4000, '127.0.0.1')
  await once(server, 'listening')
  const vite = await createServer({
    root: 'client',
    configFile: 'client/vite.config.js',
    envDir: false,
    mode: 'development',
    cacheDir: 'node_modules/.vite-isolated',
  })
  await vite.listen()
  console.log(
    atlas
      ? 'Atlas-connected dev preview at http://localhost:5173/ (email login at /login, Auth emulator + MongoDB Atlas).'
      : 'Disposable preview at http://localhost:5173/ (email login at /login).',
  )
  console.log(atlas ? 'Ctrl+C stops the preview.' : 'Ctrl+C discards this session.')
  await Promise.race([once(process, 'SIGINT'), once(process, 'SIGTERM')])
  await vite.close()
  server.close()
  await database.close()
}

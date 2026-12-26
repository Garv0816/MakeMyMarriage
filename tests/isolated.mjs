import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'

if (process.env.NODE_ENV === 'production') throw new Error('Tests cannot run in production')
const tools = join(tmpdir(), 'mmm-auth-test-tools')
const require = createRequire(join(tools, 'package.json'))
const { MongoMemoryReplSet } = require('mongodb-memory-server-core')
const dev = process.argv.includes('--dev') || process.argv.includes('--atlas')
const atlas = process.argv.includes('--atlas')
const portAuth = dev ? 9098 : 9099,
  portDb = dev ? 27185 : 27184
const project = dev ? 'demo-mmm-dev' : 'demo-mmm'
const ports = atlas
  ? [portAuth, 4000, 5173]
  : [portAuth, portDb, ...(dev ? [4000, 5173] : [4188, 5188])]
for (const port of ports) {
  const probe = createServer().listen(port, '127.0.0.1')
  await once(probe, 'listening')
  await new Promise((resolve) => probe.close(resolve))
}
const cwd = await mkdtemp(join(tmpdir(), project + '-'))
await writeFile(
  join(cwd, 'firebase.json'),
  JSON.stringify({
    emulators: {
      auth: { host: '127.0.0.1', port: portAuth },
      hub: { port: dev ? 4401 : 4400 },
      logging: { port: dev ? 4501 : 4500 },
      ui: { enabled: false },
    },
  }),
)
const mongo = atlas
  ? null
  : await MongoMemoryReplSet.create({
      binary: { version: '7.0.24' },
      instanceOpts: [{ port: portDb }],
      replSet: { count: 1 },
    })

const emulatorArgs = [
  join(tools, 'node_modules/firebase-tools/lib/bin/firebase.js'),
  'emulators:start',
  '--only',
  'auth',
  '--project',
  project,
]
if (atlas) {
  const exportDir = join(homedir(), '.cache', 'mmm-auth-emulator')
  await mkdir(exportDir, { recursive: true })
  if (existsSync(join(exportDir, 'auth_export'))) emulatorArgs.push('--import=' + exportDir)
  emulatorArgs.push('--export-on-exit=' + exportDir)
}

const emulator = spawn(process.execPath, emulatorArgs, {
  cwd,
  stdio: dev ? 'inherit' : 'ignore',
  windowsHide: true,
})
try {
  for (let i = 0; i < 60; i++) {
    if (await fetch('http://127.0.0.1:' + portAuth + '/').catch(() => false)) break
    if (i === 59 || emulator.exitCode != null) throw new Error('Auth emulator failed to start')
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  if (dev) await (await import('./dev.mjs')).develop({ atlas })
  else {
    const test = spawn(process.execPath, ['tests/auth.mjs', ...process.argv.slice(2)], {
      stdio: 'inherit',
      timeout: 240000,
      windowsHide: true,
    })
    process.exitCode = (await once(test, 'exit'))[0] ?? 1
  }
} finally {
  emulator.kill()
  if (mongo) await mongo.stop()
}

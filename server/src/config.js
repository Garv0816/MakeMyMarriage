import dotenv from 'dotenv'
import { z } from 'zod'
import mongoose from 'mongoose'
import { fileURLToPath } from 'node:url'

const optional = schema => z.preprocess(value => value === '' ? undefined : value, schema.optional())
const environment = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: z.httpUrl().refine(value => new URL(value).origin === value).default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  MONGODB_URI: optional(z.string().refine(uri => {
    try {
      // Parse with the same driver as Mongoose, without opening a socket.
      new mongoose.mongo.MongoClient(uri)
      return true
    } catch {
      return false
    }
  })),
  REDIS_URL: optional(z.url({ protocol: /^rediss?$/ }))
})

export function parseConfig(values) {
  const result = environment.safeParse(values)
  if (!result.success) {
    throw new Error('Invalid environment variables: ' + result.error.issues.map(i => i.path.join('.')).join(', '))
  }
  return Object.freeze(result.data)
}

export function loadConfig() {
  const { error } = dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true })
  if (error && error.code !== 'ENOENT') throw new Error('Cannot read server/.env')
  return parseConfig(process.env)
}

import dotenv from 'dotenv'
import { z } from 'zod'
import mongoose from 'mongoose'
import { fileURLToPath } from 'node:url'

const optional = (schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional())
const environment = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: optional(
    z.string().transform((value, ctx) => {
      if (value === 'true') return true
      if (value === 'false') return false
      if (/^\d+$/.test(value)) return Number(value)
      ctx.addIssue({ code: 'custom', message: 'Use true, false, or a hop count' })
      return z.NEVER
    }),
  ),
  CLIENT_ORIGIN: z
    .string()
    .refine((value) => {
      if (!URL.canParse(value)) return false
      const url = new URL(value)
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value
    })
    .default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  MONGODB_URI: optional(
    z.string().refine((uri) => {
      try {
        // Parse with the same driver as Mongoose, without opening a socket.
        new mongoose.mongo.MongoClient(uri)
        return true
      } catch {
        return false
      }
    }),
  ),
  REDIS_URL: optional(z.url({ protocol: /^rediss?$/ })),
})

export function parseConfig(values) {
  if (
    values.NODE_ENV === 'production' &&
    (values.FIREBASE_AUTH_EMULATOR_HOST ||
      values.FIREBASE_PROJECT_ID?.startsWith('demo-') ||
      values.VITE_AUTH_EMULATOR === 'true')
  )
    throw new Error('Production cannot use Firebase emulation')
  const result = environment.safeParse(values)
  if (!result.success) {
    throw new Error(
      'Invalid environment variables: ' +
        result.error.issues.map((i) => i.path.join('.')).join(', '),
    )
  }
  return Object.freeze(result.data)
}

export function loadConfig() {
  if (process.env.NODE_ENV === 'production') return parseConfig(process.env)
  const { error } = dotenv.config({
    path: fileURLToPath(new URL('../.env', import.meta.url)),
    quiet: true,
  })
  if (error && error.code !== 'ENOENT') throw new Error('Cannot read server/.env')
  return parseConfig(process.env)
}

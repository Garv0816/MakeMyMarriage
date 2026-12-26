import mongoose from 'mongoose'
import { ApiError } from '../http/responses.js'
import { resolveWedding } from './resolver.service.js'

export function createDatabase(uri, logger, createConnection = () => mongoose.createConnection()) {
  let connection
  let opening
  let closing

  function master() {
    if (connection?.readyState !== 1 || closing) {
      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable')
    }
    return connection
  }

  async function connect() {
    if (closing) throw new Error('Database is closing')
    if (!uri) return
    if (!opening) {
      connection = createConnection()
      connection.on('error', () => logger.error('MongoDB connection error'))
      connection.on('disconnected', () => {
        if (!closing) logger.warn('MongoDB disconnected')
      })
      opening = connection.openUri(uri, {
        dbName: 'mmm_master',
        serverSelectionTimeoutMS: 10000,
        bufferCommands: false,
      })
    }
    await opening
    return master()
  }

  function close() {
    closing ??= Promise.resolve().then(() => connection?.destroy())
    return closing
  }

  return { connect, master, resolveWedding: (id) => resolveWedding(master(), id), close }
}

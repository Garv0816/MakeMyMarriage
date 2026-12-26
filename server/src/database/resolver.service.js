import { findWedding } from './directory.repository.js'
import { ApiError } from '../http/responses.js'

// Internal only. The caller must authorize this ID before resolving it.
export async function resolveWedding(master, id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) {
    throw new ApiError(422, 'INVALID_WEDDING_ID', 'Invalid wedding ID', 'weddingId')
  }

  let record
  try {
    record = await findWedding(master, id)
  } catch {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Directory unavailable')
  }
  if (!record) throw new ApiError(404, 'NOT_FOUND', 'Wedding not found')
  return mappedDatabase(master, record)
}
// Only for an authorized directory record, including owner recovery.
export function mappedDatabase(master, record) {
  const { dbName } = record
  if (
    typeof dbName !== 'string' ||
    !/^mmm_[a-z0-9_]{1,59}$/.test(dbName) ||
    dbName === master.name
  ) {
    throw new ApiError(500, 'INVALID_DATABASE_MAPPING', 'Cannot resolve wedding')
  }
  return master.useDb(dbName, { useCache: true })
}

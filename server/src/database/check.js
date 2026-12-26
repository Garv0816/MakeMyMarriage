import { loadConfig } from '../config.js'
import { createDatabase } from './manager.js'

const config = loadConfig()
if (!config.MONGODB_URI) {
  console.error('Set MONGODB_URI in server/.env before running the database check.')
  process.exitCode = 1
} else {
  const database = createDatabase(config.MONGODB_URI, console)
  try {
    const master = await database.connect()
    if (master.name !== 'mmm_master' || master.db.databaseName !== 'mmm_master') {
      throw new Error('Unexpected master database')
    }
    await master.db.command({ ping: 1 })
    console.log('MongoDB ping succeeded on mmm_master.')
  } catch (error) {
    console.error(
      'MongoDB ping failed. Check Atlas access, credentials and DNS.',
      error.name,
      error.code,
      /auth/i.test(error.message) ? 'Authentication rejected' : '',
    )
    process.exitCode = 1
  } finally {
    await database.close()
  }
}

import { createServer } from 'node:http'
import { once } from 'node:events'

export async function startServer(app, port, database, logger) {
  const server = createServer(app)
  try {
    await database.connect()
    server.listen(port)
    await once(server, 'listening')
  } catch (error) {
    await database.close()
    throw error
  }
  logger.info({ port: server.address().port }, 'MakeMyMarriage API listening')

  async function drain() {
    const timeout = setTimeout(() => server.closeAllConnections(), 10000)
    try {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    } finally {
      clearTimeout(timeout)
      await database.close()
    }
  }

  let stopping
  return { server, shutdown: () => (stopping ??= drain()) }
}

import { randomUUID } from 'node:crypto'

export function requestLogger(logger) {
  return (req, res, next) => {
    const start = performance.now()
    req.id = randomUUID()
    res.setHeader('X-Request-Id', req.id)
    res.once('close', () => {
      const status = res.writableFinished ? res.statusCode : 499
      const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info'
      logger[level](
        {
          requestId: req.id,
          method: req.method,
          route: req.route?.path,
          status,
          code: res.locals.errorCode,
          durationMs: Math.round(performance.now() - start),
        },
        'HTTP request',
      )
    })
    next()
  }
}

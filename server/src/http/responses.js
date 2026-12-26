import { ZodError } from 'zod'

export function sendData(res, data, { status = 200, location, page } = {}) {
  if (location) res.location(location)
  if (status === 204) return res.status(status).end()
  return res.status(status).json({ data, page })
}

// Only use public, developer-supplied messages here.
export class ApiError extends Error {
  constructor(status, code, message, field) {
    super(message)
    Object.assign(this, { status, code, field })
  }
}

function publicError(err) {
  if (err instanceof ApiError) return err
  if (err instanceof ZodError) {
    return new ApiError(
      422,
      'VALIDATION_ERROR',
      'Invalid input',
      err.issues[0]?.path.join('.') || undefined,
    )
  }
  switch (err?.type) {
    case 'entity.parse.failed':
      return new ApiError(400, 'INVALID_JSON', 'Malformed JSON')
    case 'entity.too.large':
      return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large')
    case 'charset.unsupported':
    case 'encoding.unsupported':
      return new ApiError(415, 'UNSUPPORTED_ENCODING', 'Unsupported encoding')
    default:
      return new ApiError(500, 'INTERNAL_ERROR', 'Request failed')
  }
}

export function handleError(err, req, res, next) {
  if (res.headersSent) return next(err)
  const { status, code, message, field } = publicError(err)
  res.locals.errorCode = code
  res.set('Cache-Control', 'private, no-store')
  res.status(status).json({ error: { code, message, field: field ?? null, requestId: req.id } })
}

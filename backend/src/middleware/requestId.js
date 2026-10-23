import crypto from 'crypto';

/**
 * Attaches a unique request ID to each incoming request and sets the X-Request-Id response header.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function requestId(req, res, next) {
  const existingId = req.header('x-request-id');
  const id = existingId && /^[a-zA-Z0-9_-]{8,64}$/.test(existingId)
    ? existingId
    : crypto.randomUUID();

  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export default requestId;

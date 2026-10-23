import { env } from '../config/env.js';

/**
 * Structured request logger middleware.
 * Formats request logs with duration, status, and requestId.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function requestLogger(req, res, next) {
  if (env.NODE_ENV === 'test') {
    return next();
  }

  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    const logData = {
      level: 'info',
      timestamp: new Date().toISOString(),
      requestId: req.id,
      method: req.method,
      url: req.originalUrl || req.url,
      statusCode: res.statusCode,
      durationMs: duration,
      userAgent: req.header('user-agent') || 'unknown'
    };

    if (env.NODE_ENV === 'production') {
      console.log(JSON.stringify(logData));
    } else {
      console.log(
        `[${logData.timestamp}] ${logData.method} ${logData.url} ${logData.statusCode} (${duration}ms) reqId=${logData.requestId}`
      );
    }
  });

  next();
}

export default requestLogger;

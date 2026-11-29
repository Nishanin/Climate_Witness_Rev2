import { AppError } from './errorHandler.js';
import { rateLimitRepository } from '../repositories/rateLimitRepository.js';

/**
 * Creates an Express rate-limiting middleware backed by shared PostgreSQL storage.
 *
 * @param {object} options
 * @param {string} options.prefix Prefix namespace (e.g. 'session_init', 'obs_create')
 * @param {number} options.maxPoints Maximum allowed hits per window
 * @param {number} options.windowSeconds Window duration in seconds
 * @returns {import('express').RequestHandler}
 */
export function createRateLimiter({ prefix, maxPoints, windowSeconds }) {
  return async function rateLimiterMiddleware(req, res, next) {
    try {
      const clientIp = req.ip || req.connection?.remoteAddress || '127.0.0.1';
      const key = `${prefix}:${clientIp}`;

      const result = await rateLimitRepository.consume(key, maxPoints, windowSeconds);

      res.setHeader('X-RateLimit-Limit', String(maxPoints));
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      res.setHeader('X-RateLimit-Reset', result.resetAt.toISOString());

      if (!result.allowed) {
        throw new AppError(
          'TOO_MANY_REQUESTS',
          `Rate limit of ${maxPoints} requests per ${windowSeconds}s exceeded for this endpoint.`,
          429,
          {
            limit: maxPoints,
            remaining: 0,
            resetAt: result.resetAt.toISOString()
          }
        );
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

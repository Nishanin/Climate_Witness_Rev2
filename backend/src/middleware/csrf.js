import crypto from 'node:crypto';
import { AppError } from './errorHandler.js';
import { env } from '../config/env.js';

/**
 * Normalizes trusted origins into a Set of clean URLs.
 */
export function getTrustedOrigins() {
  const list = [env.CORS_ORIGIN];
  if (env.TRUSTED_ORIGINS) {
    env.TRUSTED_ORIGINS.split(',').forEach(o => {
      const trimmed = o.trim();
      if (trimmed) list.push(trimmed);
    });
  }
  // Standard local origins allowed ONLY outside production
  if (env.NODE_ENV !== 'production') {
    list.push('http://localhost:5173', 'http://localhost:3001', 'http://127.0.0.1:5173', 'http://127.0.0.1:3001');
  }
  return new Set(list.map(o => o.replace(/\/$/, '')));
}

/**
 * Validates request Origin / Referer against trusted origins.
 *
 * @param {import('express').Request} req
 */
export function validateOrigin(req) {
  const originHeader = req.headers['origin'];
  const refererHeader = req.headers['referer'];
  const trustedOrigins = getTrustedOrigins();

  if (originHeader) {
    const cleanOrigin = originHeader.trim().replace(/\/$/, '');
    if (!trustedOrigins.has(cleanOrigin)) {
      throw new AppError(
        'FORBIDDEN',
        `Untrusted request origin: "${originHeader}". Request rejected for security.`,
        403,
        { code: 'UNTRUSTED_ORIGIN', origin: originHeader }
      );
    }
    return;
  }

  if (refererHeader) {
    try {
      const parsed = new URL(refererHeader);
      const cleanRefererOrigin = `${parsed.protocol}//${parsed.host}`;
      if (!trustedOrigins.has(cleanRefererOrigin)) {
        throw new AppError(
          'FORBIDDEN',
          `Untrusted request referer: "${refererHeader}". Request rejected for security.`,
          403,
          { code: 'UNTRUSTED_REFERER', referer: refererHeader }
        );
      }
    } catch {
      throw new AppError('FORBIDDEN', 'Malformed referer header', 403, { code: 'INVALID_REFERER' });
    }
  }
}

/**
 * Middleware enforcing CSRF protection on state-changing requests (POST, PATCH, DELETE, PUT).
 * Requires requireAnonymousSession to have run first to populate req.reporterSession.
 */
export function requireCsrfToken(req, res, next) {
  const stateChangingMethods = new Set(['POST', 'PATCH', 'DELETE', 'PUT']);
  if (!stateChangingMethods.has(req.method.toUpperCase())) {
    return next();
  }

  if (req.user && req.user.role === 'admin') {
    return next();
  }

  try {
    // 1. Origin verification
    validateOrigin(req);

    // 2. Session presence check
    if (!req.reporterSession || !req.reporterSession.csrf_token_hash) {
      throw new AppError(
        'UNAUTHORIZED',
        'Authentication required before executing state-changing operations.',
        401,
        { code: 'SESSION_REQUIRED' }
      );
    }

    // 3. Extract CSRF header
    const clientCsrfToken = req.headers['x-csrf-token'];
    if (!clientCsrfToken || typeof clientCsrfToken !== 'string') {
      throw new AppError(
        'FORBIDDEN',
        'X-CSRF-Token header is mandatory for state-changing requests.',
        403,
        { code: 'CSRF_TOKEN_MISSING' }
      );
    }

    // 4. Constant-time hash verification
    const expectedHash = req.reporterSession.csrf_token_hash;
    const clientHash = crypto.createHash('sha256').update(clientCsrfToken).digest('hex');

    const expectedBuf = Buffer.from(expectedHash, 'hex');
    const clientBuf = Buffer.from(clientHash, 'hex');

    if (expectedBuf.length !== clientBuf.length || !crypto.timingSafeEqual(expectedBuf, clientBuf)) {
      throw new AppError(
        'FORBIDDEN',
        'Invalid CSRF token for the active session.',
        403,
        { code: 'CSRF_TOKEN_INVALID' }
      );
    }

    next();
  } catch (err) {
    next(err);
  }
}

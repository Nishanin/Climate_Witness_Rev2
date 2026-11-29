import crypto from 'node:crypto';
import { AppError } from './errorHandler.js';
import { sessionRepository } from '../repositories/sessionRepository.js';

export const SESSION_COOKIE_NAME = 'climora_session';

/**
 * Robust lightweight cookie parser.
 *
 * @param {string} [cookieHeader]
 * @returns {Record<string, string>}
 */
export function parseCookies(cookieHeader) {
  const list = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return list;

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      list[key] = decodeURIComponent(val);
    } catch {
      list[key] = val;
    }
  }
  return list;
}

/**
 * Middleware requiring a valid, active server-issued anonymous session cookie.
 * Populates req.reporterSession and req.reporterRef.
 */
export async function requireAnonymousSession(req, res, next) {
  try {
    if (req.user && req.user.role === 'admin') {
      return next();
    }

    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];

    if (!rawToken) {
      throw new AppError(
        'UNAUTHORIZED',
        'Authentication required: No session cookie provided. Please initialize an anonymous session.',
        401,
        { code: 'SESSION_REQUIRED' }
      );
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const session = await sessionRepository.findActiveSession(tokenHash);

    if (!session) {
      throw new AppError(
        'UNAUTHORIZED',
        'Session expired or revoked. Please initialize a new session.',
        401,
        { code: 'SESSION_EXPIRED' }
      );
    }

    req.reporterSession = session;
    req.reporterRef = session.reporter_ref;

    // Asynchronously touch last_used_at without delaying request pipeline
    sessionRepository.touchSession(session.id);

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Optional session middleware: populates req.reporterSession if cookie exists,
 * but allows the request to proceed if no session is present.
 */
export async function authenticateAnonymousSession(req, res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];

    if (rawToken) {
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const session = await sessionRepository.findActiveSession(tokenHash);
      if (session) {
        req.reporterSession = session;
        req.reporterRef = session.reporter_ref;
        sessionRepository.touchSession(session.id);
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}

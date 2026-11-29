import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { sessionRepository } from '../repositories/sessionRepository.js';
import { parseCookies, SESSION_COOKIE_NAME } from '../middleware/sessionAuth.js';

export const sessionController = {
  /**
   * POST /api/v1/sessions/anonymous
   * Issues a cryptographically secure anonymous session cookie and returns a bound CSRF token.
   */
  async createAnonymousSession(req, res, next) {
    try {
      // 1. Generate high-entropy 256-bit random tokens
      const rawSessionToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawSessionToken).digest('hex');

      const rawCsrfToken = crypto.randomBytes(32).toString('hex');
      const csrfTokenHash = crypto.createHash('sha256').update(rawCsrfToken).digest('hex');

      // 2. Generate persistent pseudonymous reporter reference
      const internalSessionId = crypto.randomUUID();
      const reporterRef = crypto
        .createHmac('sha256', env.HMAC_SECRET)
        .update(internalSessionId)
        .digest('hex');

      // 3. Calculate explicit expiration
      const ttlMs = env.SESSION_TTL_HOURS * 3600 * 1000;
      const expiresAt = new Date(Date.now() + ttlMs);

      // 4. Persist hashed credentials in PostgreSQL
      await sessionRepository.createSession({
        tokenHash,
        reporterRef,
        csrfTokenHash,
        expiresAt
      });

      // 5. Deliver session token strictly in an HttpOnly cookie
      const isProduction = env.NODE_ENV === 'production' || env.COOKIE_SECURE;
      res.cookie(SESSION_COOKIE_NAME, rawSessionToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/api/v1',
        expires: expiresAt
      });

      // 6. Return CSRF token and expiration timestamp in response JSON
      return res.status(201).json({
        status: 'success',
        data: {
          csrfToken: rawCsrfToken,
          expiresAt: expiresAt.toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /api/v1/sessions/revoke
   * Revokes the active session and clears the session cookie.
   */
  async revokeSession(req, res, next) {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[SESSION_COOKIE_NAME];

      if (rawToken) {
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        await sessionRepository.revokeSession(tokenHash);
      } else if (req.reporterSession?.token_hash) {
        await sessionRepository.revokeSession(req.reporterSession.token_hash);
      }

      const isProduction = env.NODE_ENV === 'production' || env.COOKIE_SECURE;
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/api/v1'
      });

      return res.status(200).json({
        status: 'success',
        data: {
          revoked: true,
          message: 'Anonymous session successfully revoked.'
        }
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/sessions/me
   * Returns validity status and expiration timestamp of the verified session.
   */
  async getSessionStatus(req, res, next) {
    try {
      return res.status(200).json({
        status: 'success',
        data: {
          active: true,
          expiresAt: req.reporterSession.expires_at instanceof Date
            ? req.reporterSession.expires_at.toISOString()
            : req.reporterSession.expires_at
        }
      });
    } catch (err) {
      next(err);
    }
  }
};

export default sessionController;

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { sessionRepository } from '../../src/repositories/sessionRepository.js';
import { rateLimitRepository } from '../../src/repositories/rateLimitRepository.js';
import { observationService } from '../../src/services/observationService.js';
import { SESSION_COOKIE_NAME } from '../../src/middleware/sessionAuth.js';
import { getTrustedOrigins } from '../../src/middleware/csrf.js';
import { env, validateEnv } from '../../src/config/env.js';
import { resolveTrustProxy } from '../../src/app.js';

describe('Anonymous Reporter Session Authentication & CSRF (sessionAuth.test.js)', () => {
  const app = createApp();

  // Test session credentials
  const rawToken = 'a0b1c2d3e4f5a0b1c2d3e4f5a0b1c2d3e4f5a0b1c2d3e4f5a0b1c2d3e4f5a0b1';
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const rawCsrf = 'f0e1d2c3b4a5f0e1d2c3b4a5f0e1d2c3b4a5f0e1d2c3b4a5f0e1d2c3b4a5f0e1';
  const csrfHash = crypto.createHash('sha256').update(rawCsrf).digest('hex');
  const reporterRef = 'r1e2p3o4r5t6e7r8r1e2p3o4r5t6e7r8r1e2p3o4r5t6e7r8r1e2p3o4r5t6e7r8';

  const mockActiveSession = {
    id: 101,
    token_hash: tokenHash,
    reporter_ref: reporterRef,
    csrf_token_hash: csrfHash,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    revoked_at: null,
    last_used_at: new Date().toISOString()
  };

  beforeEach(() => {
    // Reset session repository mocks to active session by default
    sessionRepository.findActiveSession = async (hash) => {
      if (hash === tokenHash) return mockActiveSession;
      return null;
    };
    sessionRepository.createSession = async ({ tokenHash, reporterRef, csrfTokenHash, expiresAt }) => ({
      id: 202,
      token_hash: tokenHash,
      reporter_ref: reporterRef,
      csrf_token_hash: csrfTokenHash,
      expires_at: expiresAt
    });
    sessionRepository.revokeSession = async () => true;
    sessionRepository.touchSession = async () => {};
    rateLimitRepository.consume = async (key, maxPoints) => ({
      allowed: true,
      points: 1,
      remaining: maxPoints - 1,
      resetAt: new Date(Date.now() + 60000)
    });
  });

  describe('1. POST /api/v1/sessions/anonymous — Session Handshake', () => {
    it('should issue an anonymous session, set HttpOnly cookie, and return CSRF token', async () => {
      const res = await request(app)
        .post('/api/v1/sessions/anonymous')
        .expect(201);

      // Status and envelope shape
      assert.equal(res.body.status, 'success');
      assert.ok(res.body.data.csrfToken);
      assert.ok(res.body.data.expiresAt);
      // High-entropy 64-hex CSRF token
      assert.match(res.body.data.csrfToken, /^[0-9a-f]{64}$/);

      // Verify raw session token is NEVER returned in response body
      assert.equal(res.body.data.token, undefined);
      assert.equal(res.body.data.sessionToken, undefined);

      // Verify Set-Cookie header contains climora_session with HttpOnly and Lax
      const cookies = res.headers['set-cookie'];
      assert.ok(Array.isArray(cookies));
      const sessionCookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
      assert.ok(sessionCookie, 'Cookie climora_session must be present in Set-Cookie');
      assert.ok(sessionCookie.includes('HttpOnly'), 'Cookie must be HttpOnly');
      assert.ok(sessionCookie.toLowerCase().includes('samesite=lax'), 'Cookie must be SameSite=Lax');
      assert.ok(sessionCookie.includes('Path=/api/v1'), 'Cookie path must be /api/v1');

      // Rate limit headers
      assert.ok(res.headers['x-ratelimit-limit']);
      assert.ok(res.headers['x-ratelimit-remaining']);
    });

    it('should enforce rate limiting on session creation (429 TOO_MANY_REQUESTS)', async () => {
      rateLimitRepository.consume = async () => ({
        allowed: false,
        points: 11,
        remaining: 0,
        resetAt: new Date(Date.now() + 30000)
      });

      const res = await request(app)
        .post('/api/v1/sessions/anonymous')
        .expect(429);

      assert.equal(res.body.error.code, 'TOO_MANY_REQUESTS');
      assert.equal(res.headers['x-ratelimit-remaining'], '0');
    });
  });

  describe('2. GET /api/v1/sessions/me — Session Verification', () => {
    it('should return 200 with session status when valid cookie is provided', async () => {
      const res = await request(app)
        .get('/api/v1/sessions/me')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
        .expect(200);

      assert.equal(res.body.status, 'success');
      assert.equal(res.body.data.active, true);
      assert.ok(res.body.data.expiresAt);
    });

    it('should return 401 when no session cookie is present', async () => {
      const res = await request(app)
        .get('/api/v1/sessions/me')
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
      assert.equal(res.body.error.details.code, 'SESSION_REQUIRED');
    });

    it('should return 401 when session cookie is invalid or not in database', async () => {
      const res = await request(app)
        .get('/api/v1/sessions/me')
        .set('Cookie', `${SESSION_COOKIE_NAME}=nonexistent_token_value`)
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
      assert.equal(res.body.error.details.code, 'SESSION_EXPIRED');
    });
  });

  describe('3. POST /api/v1/sessions/revoke — Explicit Session Revocation', () => {
    it('should reject revocation without CSRF token with 403 CSRF_TOKEN_MISSING', async () => {
      const res = await request(app)
        .post('/api/v1/sessions/revoke')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
        .expect(403);

      assert.equal(res.body.error.code, 'FORBIDDEN');
      assert.equal(res.body.error.details.code, 'CSRF_TOKEN_MISSING');
    });

    it('should successfully revoke session and clear cookie when valid credentials provided', async () => {
      let revokedHash = null;
      sessionRepository.revokeSession = async (hash) => {
        revokedHash = hash;
        return true;
      };

      const res = await request(app)
        .post('/api/v1/sessions/revoke')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
        .set('X-CSRF-Token', rawCsrf)
        .expect(200);

      assert.equal(res.body.status, 'success');
      assert.equal(res.body.data.revoked, true);
      assert.equal(revokedHash, tokenHash);

      // Verify cookie is cleared (Expires in past or max-age=0)
      const cookies = res.headers['set-cookie'];
      const clearCookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
      assert.ok(clearCookie);
    });
  });

  describe('4. CSRF Middleware Protection & Origin Validation', () => {
    it('should reject state-changing requests with missing CSRF token', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
        .set('Content-Type', 'application/json')
        .send({})
        .expect(403);

      assert.equal(res.body.error.code, 'FORBIDDEN');
      assert.equal(res.body.error.details.code, 'CSRF_TOKEN_MISSING');
    });

    it('should reject state-changing requests with invalid CSRF token', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
        .set('X-CSRF-Token', 'wrong_csrf_token_00000000000000000000000000000000000000000000000000')
        .set('Content-Type', 'application/json')
        .send({})
        .expect(403);

      assert.equal(res.body.error.code, 'FORBIDDEN');
      assert.equal(res.body.error.details.code, 'CSRF_TOKEN_INVALID');
    });

    it('should reject requests originating from an untrusted origin', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
        .set('X-CSRF-Token', rawCsrf)
        .set('Origin', 'https://malicious-attacker-site.com')
        .set('Content-Type', 'application/json')
        .send({})
        .expect(403);

      assert.equal(res.body.error.code, 'FORBIDDEN');
      assert.equal(res.body.error.details.code, 'UNTRUSTED_ORIGIN');
    });

    it('should accept requests originating from trusted local development origin', async () => {
      // Mock observation service to avoid deep dependencies
      const origCreate = observationService.createObservation;
      observationService.createObservation = async () => ({
        isReplay: false,
        observation: { id: 'obs-auth-test-1', observationType: 'flood_report' }
      });

      try {
        const res = await request(app)
          .post('/api/v1/observations')
          .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
          .set('X-CSRF-Token', rawCsrf)
          .set('Origin', 'http://localhost:5173')
          .set('Idempotency-Key', 'a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d')
          .set('X-Session-ID', 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e')
          .set('Content-Type', 'application/json')
          .send({
            observationType: 'flood_report',
            reportedSeverity: 'moderate',
            observedAt: new Date().toISOString(),
            location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' }
          })
          .expect(201);

        assert.equal(res.body.data.id, 'obs-auth-test-1');
      } finally {
        observationService.createObservation = origCreate;
      }
    });
  });

  describe('5. Ownership & Authorization Enforcement', () => {
    it('should reject observation update when no session cookie is provided', async () => {
      const res = await request(app)
        .patch('/api/v1/observations/obs-123')
        .set('Content-Type', 'application/json')
        .send({ description: 'Unauthorized update' })
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should reject observation deletion when no session cookie is provided', async () => {
      const res = await request(app)
        .delete('/api/v1/observations/obs-123')
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should pass authenticated reporterRef to observationService on update', async () => {
      let passedRef = null;
      const origUpdate = observationService.updateObservation;
      observationService.updateObservation = async (id, data, ref) => {
        passedRef = ref;
        return { id, description: data.description };
      };

      try {
        await request(app)
          .patch('/api/v1/observations/obs-123')
          .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
          .set('X-CSRF-Token', rawCsrf)
          .set('Content-Type', 'application/json')
          .send({ description: 'Updated by owner' })
          .expect(200);

        assert.equal(passedRef, reporterRef);
      } finally {
        observationService.updateObservation = origUpdate;
      }
    });

    it('should pass authenticated reporterRef to observationService on delete', async () => {
      let passedRef = null;
      const origDelete = observationService.deleteObservation;
      observationService.deleteObservation = async (id, ref) => {
        passedRef = ref;
        return { id, deleted: true };
      };

      try {
        await request(app)
          .delete('/api/v1/observations/obs-123')
          .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
          .set('X-CSRF-Token', rawCsrf)
          .expect(200);

        assert.equal(passedRef, reporterRef);
      } finally {
        observationService.deleteObservation = origDelete;
      }
    });
  });

  describe('4. Production Hardening — HMAC Secret, Trusted Proxy & CSRF Origins', () => {
    it('rejects development fallback HMAC_SECRET when NODE_ENV=production', () => {
      assert.throws(
        () =>
          validateEnv({
            NODE_ENV: 'production',
            HMAC_SECRET: 'development_fallback_secret_32_characters_minimum!'
          }),
        /Production startup aborted: HMAC_SECRET/
      );
    });

    it('accepts strong unique HMAC_SECRET when NODE_ENV=production', () => {
      const cfg = validateEnv({
        NODE_ENV: 'production',
        HMAC_SECRET: 'a_very_strong_unique_production_secret_key_64chars_minimum_ok',
        DATABASE_URL: 'postgresql://cw_prod:secret@db.render.com:5432/climora_staging?sslmode=verify-full',
        CORS_ORIGIN: 'https://staging.climora.org',
        TRUSTED_ORIGINS: 'https://staging.climora.org'
      });
      assert.equal(cfg.NODE_ENV, 'production');
    });

    it('rejects TRUST_PROXY=true and supports safe proxy topologies', () => {
      assert.throws(() => resolveTrustProxy('true'), /TRUST_PROXY=true is prohibited/);
      assert.equal(resolveTrustProxy('loopback'), 'loopback');
      assert.equal(resolveTrustProxy('1'), 1);
      assert.deepEqual(resolveTrustProxy('10.0.0.1, 10.0.0.2'), ['10.0.0.1', '10.0.0.2']);
    });

    it('excludes localhost origins in production and rejects untrusted origin on state-changing requests', async () => {
      const origNodeEnv = env.NODE_ENV;
      const origTrust = env.TRUSTED_ORIGINS;
      const origCors = env.CORS_ORIGIN;
      env.NODE_ENV = 'production';
      env.CORS_ORIGIN = 'https://climora.example.org';
      env.TRUSTED_ORIGINS = 'https://app.climora.example.org';

      try {
        const origins = getTrustedOrigins();
        assert.equal(origins.has('http://localhost:5173'), false);
        assert.equal(origins.has('https://climora.example.org'), true);
        assert.equal(origins.has('https://app.climora.example.org'), true);

        await request(app)
          .post('/api/v1/observations')
          .set('Origin', 'http://localhost:5173')
          .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`)
          .set('X-CSRF-Token', rawCsrf)
          .send({})
          .expect(403);
      } finally {
        env.NODE_ENV = origNodeEnv;
        env.TRUSTED_ORIGINS = origTrust;
        env.CORS_ORIGIN = origCors;
      }
    });
  });
});

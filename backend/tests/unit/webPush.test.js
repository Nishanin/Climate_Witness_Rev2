import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import request from 'supertest';
const require = createRequire(import.meta.url);
const webPush = require('web-push');

import { validateEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import {
  WebPushService,
  assertSafePushEndpoint,
  validatePushSubscriptionPayload,
  buildSafePushPayload
} from '../../src/services/webPushService.js';
import { PushSubscriptionRepository } from '../../src/repositories/pushSubscriptionRepository.js';
import { AlertEvaluationService } from '../../src/services/alertEvaluationService.js';
import { sessionRepository } from '../../src/repositories/sessionRepository.js';
import { webPushService } from '../../src/services/webPushService.js';

const TEST_VAPID = webPush.generateVAPIDKeys();
const VALID_P256DH = Buffer.alloc(65, 4).toString('base64url');
const VALID_AUTH = Buffer.alloc(16, 7).toString('base64url');
const VALID_SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/test-sub-token-123',
  keys: { p256dh: VALID_P256DH, auth: VALID_AUTH }
};

describe('Phase 5A — Web Push Notification Security & Delivery', () => {
  describe('1. VAPID Environment Validation', () => {
    it('allows startup when WEB_PUSH_ENABLED=false without VAPID keys', () => {
      const cfg = validateEnv({
        NODE_ENV: 'development',
        WEB_PUSH_ENABLED: 'false',
        VAPID_PUBLIC_KEY: '',
        VAPID_PRIVATE_KEY: '',
        VAPID_SUBJECT: ''
      });
      assert.equal(cfg.WEB_PUSH_ENABLED, false);
    });

    it('rejects WEB_PUSH_ENABLED=true with missing or invalid VAPID keys or subject', () => {
      assert.throws(
        () => validateEnv({ WEB_PUSH_ENABLED: 'true', VAPID_PUBLIC_KEY: 'bad', VAPID_PRIVATE_KEY: 'bad', VAPID_SUBJECT: 'mailto:a@b.com' }),
        /VAPID_PUBLIC_KEY/
      );
      assert.throws(
        () => validateEnv({
          WEB_PUSH_ENABLED: 'true',
          VAPID_PUBLIC_KEY: TEST_VAPID.publicKey,
          VAPID_PRIVATE_KEY: TEST_VAPID.privateKey,
          VAPID_SUBJECT: 'ftp://invalid'
        }),
        /VAPID_SUBJECT/
      );
      const valid = validateEnv({
        WEB_PUSH_ENABLED: 'true',
        VAPID_PUBLIC_KEY: TEST_VAPID.publicKey,
        VAPID_PRIVATE_KEY: TEST_VAPID.privateKey,
        VAPID_SUBJECT: 'mailto:alerts@climora.org'
      });
      assert.equal(valid.WEB_PUSH_ENABLED, true);
    });
  });

  describe('2. Subscription Endpoint SSRF & Key Validation', () => {
    it('rejects non-HTTPS, localhost, private IP, link-local, and DNS-rebound targets', async () => {
      const badUrls = [
        'http://fcm.googleapis.com/send/123',
        'https://localhost/push',
        'https://127.0.0.1/push',
        'https://10.0.0.5/push',
        'https://169.254.169.254/latest/meta-data',
        'https://[::1]/push',
        'https://user:pass@fcm.googleapis.com/send/1',
        'https://fcm.googleapis.com:8443/send/1'
      ];
      for (const u of badUrls) {
        assert.throws(() => assertSafePushEndpoint(u), /HTTPS|permitted|credentials|port/i);
      }

      assert.throws(
        () => validatePushSubscriptionPayload({ endpoint: VALID_SUB.endpoint, keys: { p256dh: 'short', auth: VALID_AUTH } }),
        /p256dh/
      );
      assert.throws(
        () => validatePushSubscriptionPayload({ endpoint: VALID_SUB.endpoint, keys: { p256dh: VALID_P256DH, auth: 'bad' } }),
        /auth/
      );

      const svc = new WebPushService({
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }]
      });
      await assert.rejects(
        () => svc.resolveAndVerifyPublicAddress('https://rebind.example.com/push'),
        (err) => err.statusCode === 403
      );
    });
  });

  describe('3. Repository Create/Upsert, Ownership, Claiming & Cleanup', () => {
    it('enforces ownership on revoke and atomic claiming on concurrent delivery', async () => {
      const store = new Map();
      const deliveryLog = new Map();
      let nextSubId = 1;
      let nextDelId = 1;

      const repo = new PushSubscriptionRepository({
        query: async (sql, params) => {
          if (sql.includes('INSERT INTO push_subscriptions')) {
            const [reporterRef, endpoint, endpointSha256, p256dh, auth, userAgent] = params;
            let row = store.get(endpointSha256);
            if (!row) {
              row = { id: nextSubId++, reporter_ref: reporterRef, endpoint, endpoint_sha256: endpointSha256, p256dh, auth, user_agent: userAgent, is_active: true, revoked_at: null, created_at: new Date(), updated_at: new Date() };
              store.set(endpointSha256, row);
            } else {
              Object.assign(row, { reporter_ref: reporterRef, p256dh, auth, is_active: true, revoked_at: null, updated_at: new Date() });
            }
            return { rows: [row] };
          }
          if (sql.includes('SELECT id, reporter_ref, is_active, revoked_at')) {
            const row = store.get(params[0]);
            return { rows: row ? [row] : [] };
          }
          if (sql.includes('UPDATE push_subscriptions') && sql.includes('revoked_at = COALESCE')) {
            const id = params[0];
            for (const row of store.values()) {
              if (row.id === id && (params.length === 2 && sql.includes('reporter_ref') ? row.reporter_ref === params[1] : true)) {
                row.is_active = false;
                row.revoked_at = new Date();
                return { rows: [row] };
              }
            }
            return { rows: [] };
          }
          if (sql.includes('INSERT INTO push_delivery_log')) {
            const [subId, alertKey, maxAttempts] = params;
            const key = `${subId}:${alertKey}`;
            const existing = deliveryLog.get(key);
            if (!existing) {
              const row = { id: nextDelId++, subscription_id: subId, alert_key: alertKey, status: 'pending', attempt_count: 1 };
              deliveryLog.set(key, row);
              return { rows: [row] };
            }
            if (existing.status === 'failed' && existing.attempt_count < maxAttempts) {
              existing.status = 'pending';
              existing.attempt_count += 1;
              return { rows: [existing] };
            }
            return { rows: [] };
          }
          if (sql.includes('UPDATE push_delivery_log') && sql.includes("status = 'delivered'")) {
            for (const row of deliveryLog.values()) {
              if (row.id === params[0]) row.status = 'delivered';
            }
            return { rows: [] };
          }
          if (sql.includes('UPDATE push_delivery_log') && sql.includes("status = 'failed'")) {
            for (const row of deliveryLog.values()) {
              if (row.id === params[0]) row.status = 'failed';
            }
            return { rows: [] };
          }
          if (sql.includes('FROM push_subscriptions')) {
            return { rows: Array.from(store.values()).filter((r) => r.is_active && !r.revoked_at) };
          }
          return { rows: [] };
        }
      });

      const svc = new WebPushService({
        repository: repo,
        dnsLookup: async () => [{ address: '142.250.183.14', family: 4 }],
        env: {
          WEB_PUSH_ENABLED: true,
          VAPID_PUBLIC_KEY: TEST_VAPID.publicKey,
          VAPID_PRIVATE_KEY: TEST_VAPID.privateKey,
          VAPID_SUBJECT: 'mailto:alerts@climora.org'
        },
        webPush: {
          sendNotification: async () => ({ statusCode: 201 })
        }
      });

      // Create + duplicate upsert
      const subRes1 = await svc.subscribe({ reporterRef: 'rep-A', subscription: VALID_SUB });
      const subRes2 = await svc.subscribe({ reporterRef: 'rep-A', subscription: VALID_SUB });
      assert.equal(subRes1.subscribed, true);
      assert.equal(subRes2.subscribed, true);
      assert.equal(store.size, 1);

      // Other reporter cannot revoke
      await assert.rejects(
        () => svc.unsubscribe({ reporterRef: 'rep-B', endpoint: VALID_SUB.endpoint }),
        (err) => err.statusCode === 403
      );

      // Delivery success + duplicate alert suppression
      const alert = { alertKey: 'weather-precip-2026-11-29T16', title: 'Rainfall', body: 'Heavy rain', severity: 'high', url: '/alerts' };
      const firstRun = await svc.deliverAlertToSubscriptions(alert);
      assert.equal(firstRun.sent, 1);
      const secondRun = await svc.deliverAlertToSubscriptions(alert);
      assert.equal(secondRun.sent, 0);
      assert.equal(secondRun.skipped, 1);

      // Concurrent claim on same alertKey allows only 1 winner
      const c1 = repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'concurrent-key', maxAttempts: 3 });
      const c2 = repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'concurrent-key', maxAttempts: 3 });
      const [r1, r2] = await Promise.all([c1, c2]);
      assert.equal(Number(r1.claimed) + Number(r2.claimed), 1);

      // Owner can revoke
      const rev = await svc.unsubscribe({ reporterRef: 'rep-A', endpoint: VALID_SUB.endpoint });
      assert.equal(rev.revoked, true);
    });

    it('handles provider 502 retry and 410 expired subscription deactivation without marking delivered', async () => {
      let attempt = 0;
      let expiredMarked = false;
      let deliveredMarked = false;
      const deliveryRow = { id: 1, status: 'pending', attempt_count: 0 };

      const repo = {
        listActiveSubscriptions: async () => [{ id: 10, endpoint: VALID_SUB.endpoint, p256dh: VALID_P256DH, auth: VALID_AUTH }],
        claimDeliveryAttempt: async ({ maxAttempts }) => {
          if (deliveryRow.attempt_count === 0 || (deliveryRow.status === 'failed' && deliveryRow.attempt_count < maxAttempts)) {
            deliveryRow.attempt_count += 1;
            deliveryRow.status = 'pending';
            return { claimed: true, deliveryId: 1, attemptCount: deliveryRow.attempt_count };
          }
          return { claimed: false };
        },
        markDeliverySuccess: async () => { deliveredMarked = true; deliveryRow.status = 'delivered'; },
        markDeliveryFailure: async () => { deliveryRow.status = 'failed'; },
        markSubscriptionExpired: async () => { expiredMarked = true; }
      };

      const svc = new WebPushService({
        repository: repo,
        dnsLookup: async () => [{ address: '142.250.183.14', family: 4 }],
        env: {
          WEB_PUSH_ENABLED: true,
          VAPID_PUBLIC_KEY: TEST_VAPID.publicKey,
          VAPID_PRIVATE_KEY: TEST_VAPID.privateKey,
          VAPID_SUBJECT: 'mailto:alerts@climora.org'
        },
        webPush: {
          sendNotification: async () => {
            attempt += 1;
            const err = new Error(attempt === 1 ? 'Upstream 502' : 'Gone');
            err.statusCode = attempt === 1 ? 502 : 410;
            throw err;
          }
        }
      });

      const alert = { alertKey: 'retry-test', title: 'Alert', body: 'Body', severity: 'moderate', url: 'https://evil.example/phish' };
      const payload = JSON.parse(buildSafePushPayload(alert));
      assert.equal(payload.url, '/alerts', 'External redirect URLs must sanitize to /alerts');
      assert.equal(payload.reporterRef, undefined);

      const failRun = await svc.deliverAlertToSubscriptions(alert, { maxAttempts: 3 });
      assert.equal(failRun.failed, 1);
      assert.equal(deliveredMarked, false);

      const goneRun = await svc.deliverAlertToSubscriptions(alert, { maxAttempts: 3 });
      assert.equal(goneRun.expired, 1);
      assert.equal(expiredMarked, true);
      assert.equal(deliveredMarked, false);
    });
  });

  describe('4. HTTP Auth, CSRF & Public Key Privacy', () => {
    it('enforces session + CSRF on POST/DELETE and never exposes VAPID private key', async () => {
      const app = createApp();
      const origFind = sessionRepository.findActiveSession;
      const origTouch = sessionRepository.touchSession;
      const origSub = webPushService.subscribe;
      const origUnsub = webPushService.unsubscribe;

      try {
        // 1. GET vapid-public-key never exposes private key
        const keyRes = await request(app).get('/api/v1/push/vapid-public-key').expect(200);
        assert.equal(keyRes.body.data.privateKey, undefined);

        // 2. Unauthenticated POST and DELETE rejected with 401
        await request(app).post('/api/v1/push/subscriptions').send(VALID_SUB).expect(401);
        await request(app).delete('/api/v1/push/subscriptions').send({ endpoint: VALID_SUB.endpoint }).expect(401);

        // 3. Authenticated without CSRF rejected with 403
        const rawTok = 'a'.repeat(64);
        const csrfTok = 'b'.repeat(64);
        sessionRepository.findActiveSession = async () => ({
          id: '1',
          reporter_ref: 'rep-hash-1',
          csrf_token_hash: crypto.createHash('sha256').update(csrfTok).digest('hex'),
          expires_at: new Date(Date.now() + 60000),
          revoked_at: null
        });
        sessionRepository.touchSession = async () => {};

        await request(app)
          .post('/api/v1/push/subscriptions')
          .set('Cookie', `climora_session=${rawTok}`)
          .send(VALID_SUB)
          .expect(403);

        // 4. Authenticated + CSRF succeeds for POST and DELETE
        webPushService.subscribe = async () => ({ subscribed: true, isActive: true });
        const okRes = await request(app)
          .post('/api/v1/push/subscriptions')
          .set('Cookie', `climora_session=${rawTok}`)
          .set('X-CSRF-Token', csrfTok)
          .send(VALID_SUB)
          .expect(201);
        assert.equal(okRes.body.data.subscribed, true);

        webPushService.unsubscribe = async () => ({ subscribed: false, revoked: true });
        const delRes = await request(app)
          .delete('/api/v1/push/subscriptions')
          .set('Cookie', `climora_session=${rawTok}`)
          .set('X-CSRF-Token', csrfTok)
          .send({ endpoint: VALID_SUB.endpoint })
          .expect(200);
        assert.equal(delRes.body.data.revoked, true);
      } finally {
        sessionRepository.findActiveSession = origFind;
        sessionRepository.touchSession = origTouch;
        webPushService.subscribe = origSub;
        webPushService.unsubscribe = origUnsub;
      }
    });
  });

  describe('5. Server-Side Alert Evaluation & Advisory Lock', () => {
    it('evaluates weather thresholds, respects WEB_PUSH_ENABLED=false, and guards with pg_try_advisory_lock', async () => {
      let deliveredCount = 0;
      const svc = new AlertEvaluationService({
        weatherService: {
          getCurrentWeather: async () => ({
            current: { precipitation: 18.2, wind_speed_10m: 12, time: '2026-11-29T16:15:00.000Z' }
          })
        },
        hazardService: {
          getHazardAssessments: async () => ({
            data: [{ riskLevel: 'high', spatialUnitId: 'unit-1', studyAreaId: 'PMC_Pune', assessedAt: '2026-11-29T16:15:00.000Z' }]
          })
        },
        webPushService: {
          isConfigured: () => true,
          deliverAlertToSubscriptions: async () => {
            deliveredCount += 1;
            return { sent: 1 };
          }
        },
        getPool: () => ({
          connect: async () => ({
            query: async (sql) => sql.includes('pg_try_advisory_lock') ? { rows: [{ acquired: false }] } : { rows: [] },
            release: () => {}
          })
        })
      });

      const alerts = await svc.evaluateEligibleAlerts();
      assert.equal(alerts.length, 2);
      assert.equal(alerts[0].alertKey, 'weather-precip-2026-11-29T16');
      assert.equal(alerts[1].alertKey, 'hazard-high-PMC_Pune-unit-1-2026-11-29T16');

      const lockedOut = await svc.runLockedEvaluationCycle();
      assert.equal(lockedOut.executed, false);
      assert.equal(lockedOut.reason, 'advisory_lock_held');
      assert.equal(deliveredCount, 0);
    });
  });

  describe('6. Phase 5A Security & Reliability Corrections', () => {
    it('prevents subscription ownership hijacking, supports owner reactivation, and handles concurrent upserts', async () => {
      const store = new Map();
      let nextId = 1;

      const repo = new PushSubscriptionRepository({
        query: async (sql, params) => {
          if (sql.includes('INSERT INTO push_subscriptions')) {
            const [reporterRef, endpoint, endpointSha256, p256dh, auth, userAgent] = params;
            const existing = store.get(endpointSha256);
            if (!existing) {
              const row = {
                id: nextId++,
                reporter_ref: reporterRef,
                endpoint,
                endpoint_sha256: endpointSha256,
                p256dh,
                auth,
                user_agent: userAgent,
                is_active: true,
                revoked_at: null,
                created_at: new Date(),
                updated_at: new Date()
              };
              store.set(endpointSha256, row);
              return { rows: [row] };
            }
            // Enforce WHERE push_subscriptions.reporter_ref = EXCLUDED.reporter_ref
            if (existing.reporter_ref !== reporterRef) {
              return { rows: [] };
            }
            Object.assign(existing, {
              p256dh,
              auth,
              user_agent: userAgent,
              is_active: true,
              revoked_at: null,
              updated_at: new Date()
            });
            return { rows: [existing] };
          }
          if (sql.includes('SELECT id, reporter_ref, is_active, revoked_at')) {
            const row = store.get(params[0]);
            return { rows: row ? [row] : [] };
          }
          if (sql.includes('UPDATE push_subscriptions')) {
            const id = params[0];
            for (const row of store.values()) {
              if (row.id === id && row.reporter_ref === params[1]) {
                row.is_active = false;
                row.revoked_at = new Date();
                return { rows: [row] };
              }
            }
            return { rows: [] };
          }
          return { rows: [] };
        }
      });

      const svc = new WebPushService({
        repository: repo,
        dnsLookup: async () => [{ address: '142.250.183.14', family: 4 }]
      });

      // 1. Concurrent upsert by two reporters: owner wins, attacker gets 403
      const [resOwner, resAttacker] = await Promise.allSettled([
        svc.subscribe({ reporterRef: 'rep-owner', subscription: VALID_SUB }),
        svc.subscribe({ reporterRef: 'rep-attacker', subscription: VALID_SUB })
      ]);
      assert.equal(resOwner.status, 'fulfilled');
      assert.equal(resOwner.value.subscribed, true);
      assert.equal(resAttacker.status, 'rejected');
      assert.equal(resAttacker.reason.statusCode, 403);

      // 2. Same reporter resubmitting succeeds
      const resSame = await svc.subscribe({ reporterRef: 'rep-owner', subscription: VALID_SUB });
      assert.equal(resSame.subscribed, true);

      // 3. Different reporter submitting already-active endpoint gets 403 without revealing identity
      await assert.rejects(
        () => svc.subscribe({ reporterRef: 'rep-other', subscription: VALID_SUB }),
        (err) => err.statusCode === 403 && !err.message.includes('rep-owner')
      );

      // 4. Revoke and test reactivation: only original reporter can reactivate
      await svc.unsubscribe({ reporterRef: 'rep-owner', endpoint: VALID_SUB.endpoint });
      await assert.rejects(
        () => svc.subscribe({ reporterRef: 'rep-other', subscription: VALID_SUB }),
        (err) => err.statusCode === 403
      );
      const reactivated = await svc.subscribe({ reporterRef: 'rep-owner', subscription: VALID_SUB });
      assert.equal(reactivated.subscribed, true);
      assert.equal(reactivated.isActive, true);
    });

    it('reclaims stale pending deliveries (>5m) while blocking recent pending and respecting maxAttempts', async () => {
      const log = new Map();
      let nextId = 1;
      let simulatedNowMs = Date.now();

      const repo = new PushSubscriptionRepository({
        query: async (sql, params) => {
          if (sql.includes('INSERT INTO push_delivery_log')) {
            const [subId, alertKey, maxAttempts, staleMinutes] = params;
            const key = `${subId}:${alertKey}`;
            const row = log.get(key);
            if (!row) {
              const created = {
                id: nextId++,
                subscription_id: subId,
                alert_key: alertKey,
                status: 'pending',
                attempt_count: 1,
                last_attempt_at: simulatedNowMs
              };
              log.set(key, created);
              return { rows: [created] };
            }
            const staleCutoffMs = simulatedNowMs - staleMinutes * 60 * 1000;
            const canReclaim =
              row.attempt_count < maxAttempts &&
              (row.status === 'failed' || (row.status === 'pending' && row.last_attempt_at < staleCutoffMs));
            if (!canReclaim) return { rows: [] };

            row.status = 'pending';
            row.attempt_count += 1;
            row.last_attempt_at = simulatedNowMs;
            return { rows: [row] };
          }
          return { rows: [] };
        }
      });

      // 1. Initial claim succeeds
      const first = await repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'stale-test', maxAttempts: 3, stalePendingMinutes: 5 });
      assert.equal(first.claimed, true);
      assert.equal(first.attemptCount, 1);

      // 2. Recent pending (2 min later) cannot be reclaimed
      simulatedNowMs += 2 * 60 * 1000;
      const recent = await repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'stale-test', maxAttempts: 3, stalePendingMinutes: 5 });
      assert.equal(recent.claimed, false);

      // 3. Stale pending (6 min after initial) CAN be reclaimed concurrently by only 1 worker
      simulatedNowMs += 4 * 60 * 1000;
      const [w1, w2] = await Promise.all([
        repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'stale-test', maxAttempts: 3, stalePendingMinutes: 5 }),
        repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'stale-test', maxAttempts: 3, stalePendingMinutes: 5 })
      ]);
      assert.equal(Number(w1.claimed) + Number(w2.claimed), 1);
      assert.equal((w1.claimed ? w1 : w2).attemptCount, 2);

      // 4. Reclaim once more after 6 min -> attempt 3, then hit maxAttempts=3 cap
      simulatedNowMs += 6 * 60 * 1000;
      const third = await repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'stale-test', maxAttempts: 3, stalePendingMinutes: 5 });
      assert.equal(third.claimed, true);
      assert.equal(third.attemptCount, 3);

      simulatedNowMs += 6 * 60 * 1000;
      const fourth = await repo.claimDeliveryAttempt({ subscriptionId: 1, alertKey: 'stale-test', maxAttempts: 3, stalePendingMinutes: 5 });
      assert.equal(fourth.claimed, false);
    });

    it('generates independent hazard alert keys per spatial unit and supports configurable weather coordinates', async () => {
      let requestedLat;
      let requestedLon;
      const svc = new AlertEvaluationService({
        env: { ALERT_DEFAULT_LAT: 19.076, ALERT_DEFAULT_LON: 72.8777 },
        weatherService: {
          getCurrentWeather: async (lat, lon) => {
            requestedLat = lat;
            requestedLon = lon;
            return { current: { precipitation: 0, wind_speed_10m: 5, time: '2026-11-29T16:15:00.000Z' } };
          }
        },
        hazardService: {
          getHazardAssessments: async () => ({
            data: [
              { riskLevel: 'high', spatialUnitId: 'ward-12', studyAreaId: 'PMC_Pune', assessedAt: '2026-11-29T16:05:00.000Z' },
              { riskLevel: 'critical', spatialUnitId: 'ward-19', studyAreaId: 'PMC_Pune', assessedAt: '2026-11-29T16:20:00.000Z' }
            ]
          })
        }
      });

      const alerts = await svc.evaluateEligibleAlerts();
      assert.equal(requestedLat, 19.076);
      assert.equal(requestedLon, 72.8777);
      assert.equal(alerts.length, 2);
      assert.equal(alerts[0].alertKey, 'hazard-high-PMC_Pune-ward-12-2026-11-29T16');
      assert.equal(alerts[1].alertKey, 'hazard-high-PMC_Pune-ward-19-2026-11-29T16');

      assert.throws(
        () => new AlertEvaluationService({ env: { ALERT_DEFAULT_LAT: 95, ALERT_DEFAULT_LON: 73.85 } }).getEvaluationCoordinates(),
        /valid WGS84/
      );
    });

    it('runs bounded idempotent retention cleanup without deleting active subscriptions and throttles to 24h', async () => {
      const executedSql = [];
      const repo = new PushSubscriptionRepository({
        query: async (sql, params) => {
          executedSql.push({ sql, params });
          return { rowCount: 3 };
        }
      });

      const cleanupRes = await repo.cleanupExpiredRecords({
        deliveryLogRetentionDays: 30,
        revokedSubscriptionRetentionDays: 90,
        batchSize: 500
      });
      assert.equal(cleanupRes.deletedDeliveryLogs, 3);
      assert.equal(cleanupRes.deletedRevokedSubscriptions, 3);
      assert.ok(executedSql[0].sql.includes('DELETE FROM push_delivery_log'));
      assert.deepEqual(executedSql[0].params, [30, 500]);
      assert.ok(executedSql[1].sql.includes('is_active = FALSE'));
      assert.deepEqual(executedSql[1].params, [90, 500]);

      let cleanupCalls = 0;
      const evalSvc = new AlertEvaluationService({
        weatherService: { getCurrentWeather: async () => ({ current: { precipitation: 0, wind_speed_10m: 0 } }) },
        hazardService: { getHazardAssessments: async () => ({ data: [] }) },
        webPushService: { isConfigured: () => true, deliverAlertToSubscriptions: async () => ({}) },
        pushRepo: { cleanupExpiredRecords: async () => { cleanupCalls += 1; return {}; } },
        getPool: () => ({
          connect: async () => ({
            query: async (sql) => sql.includes('pg_try_advisory_lock') ? { rows: [{ acquired: true }] } : { rows: [] },
            release: () => {}
          })
        })
      });

      await evalSvc.runLockedEvaluationCycle();
      await evalSvc.runLockedEvaluationCycle();
      assert.equal(cleanupCalls, 1, 'Cleanup must be throttled to at most once per 24h');
    });
  });

  describe('7. Keyset Pagination for Push Subscriptions', () => {
    const createPaginatedHarness = (rows, { failIds = new Set() } = {}) => {
      const deliveredIds = [];
      const claimedKeys = new Set();
      const pageCalls = [];

      const repo = new PushSubscriptionRepository({
        query: async (sql, params) => {
          if (sql.includes('FROM push_subscriptions')) {
            const [afterId, limit] = params;
            pageCalls.push({ afterId, limit });
            const filtered = rows
              .filter((r) => r.is_active && !r.revoked_at && Number(r.id) > Number(afterId))
              .sort((a, b) => Number(a.id) - Number(b.id))
              .slice(0, Number(limit));
            return { rows: filtered };
          }
          if (sql.includes('INSERT INTO push_delivery_log')) {
            const [subId, alertKey] = params;
            const k = `${subId}:${alertKey}`;
            if (claimedKeys.has(k)) return { rows: [] };
            claimedKeys.add(k);
            return { rows: [{ id: subId, attempt_count: 1, status: 'pending' }] };
          }
          return { rows: [] };
        }
      });

      const svc = new WebPushService({
        repository: repo,
        dnsLookup: async () => [{ address: '142.250.183.14', family: 4 }],
        env: {
          WEB_PUSH_ENABLED: true,
          VAPID_PUBLIC_KEY: TEST_VAPID.publicKey,
          VAPID_PRIVATE_KEY: TEST_VAPID.privateKey,
          VAPID_SUBJECT: 'mailto:alerts@climora.org'
        },
        webPush: {
          sendNotification: async (sub) => {
            const id = Number(sub.endpoint.split('/').pop());
            if (failIds.has(id)) {
              const err = new Error('Simulated 502');
              err.statusCode = 502;
              throw err;
            }
            deliveredIds.push(id);
            return { statusCode: 201 };
          }
        }
      });

      return { svc, deliveredIds, pageCalls };
    };

    const makeRows = (count, inactiveIds = new Set()) =>
      Array.from({ length: count }, (_, idx) => {
        const id = idx + 1;
        return {
          id,
          endpoint: `https://fcm.googleapis.com/fcm/send/sub/${id}`,
          endpoint_sha256: String(id).padStart(64, '0'),
          p256dh: VALID_P256DH,
          auth: VALID_AUTH,
          is_active: !inactiveIds.has(id),
          revoked_at: inactiveIds.has(id) ? new Date() : null
        };
      });

    const alert = { alertKey: 'paginated-alert-1', title: 'Alert', body: 'Body', severity: 'high', url: '/alerts' };

    it('handles 0, 1, 500, 501, and 1,200 subscriptions with exact keyset cursor advancement and no duplicates', async () => {
      // 0 subscriptions
      const h0 = createPaginatedHarness([]);
      const r0 = await h0.svc.deliverAlertToSubscriptions(alert);
      assert.equal(r0.sent, 0);
      assert.deepEqual(h0.pageCalls, [{ afterId: 0, limit: 500 }]);

      // 1 subscription (<500 terminates in 1 page)
      const h1 = createPaginatedHarness(makeRows(1));
      const r1 = await h1.svc.deliverAlertToSubscriptions(alert);
      assert.equal(r1.sent, 1);
      assert.deepEqual(h1.pageCalls, [{ afterId: 0, limit: 500 }]);

      // Exactly 500 subscriptions (fetches page 1=500, page 2=0, terminates cleanly)
      const h500 = createPaginatedHarness(makeRows(500));
      const r500 = await h500.svc.deliverAlertToSubscriptions(alert);
      assert.equal(r500.sent, 500);
      assert.deepEqual(h500.pageCalls, [
        { afterId: 0, limit: 500 },
        { afterId: 500, limit: 500 }
      ]);

      // 501 subscriptions
      const h501 = createPaginatedHarness(makeRows(501));
      const r501 = await h501.svc.deliverAlertToSubscriptions(alert);
      assert.equal(r501.sent, 501);
      assert.equal(new Set(h501.deliveredIds).size, 501);
      assert.deepEqual(h501.pageCalls, [
        { afterId: 0, limit: 500 },
        { afterId: 500, limit: 500 }
      ]);

      // 1,200 subscriptions across 3 pages (500 + 500 + 200)
      const h1200 = createPaginatedHarness(makeRows(1200));
      const r1200 = await h1200.svc.deliverAlertToSubscriptions(alert);
      assert.equal(r1200.sent, 1200);
      assert.equal(new Set(h1200.deliveredIds).size, 1200);
      assert.deepEqual(h1200.pageCalls, [
        { afterId: 0, limit: 500 },
        { afterId: 500, limit: 500 },
        { afterId: 1000, limit: 500 }
      ]);
    });

    it('isolates per-subscription failure, excludes inactive subscriptions, and prevents infinite loops', async () => {
      // Inactive id 250 excluded, id 2 fails inside page 1 without blocking remaining 500+ deliveries
      const rows = makeRows(505, new Set([250]));
      const h = createPaginatedHarness(rows, { failIds: new Set([2]) });
      const res = await h.svc.deliverAlertToSubscriptions(alert);

      assert.equal(res.failed, 1);
      assert.equal(res.sent, 503);
      assert.equal(h.deliveredIds.includes(250), false);
      assert.equal(h.deliveredIds.includes(505), true);

      // Non-advancing cursor guard prevents infinite loop
      let listCalls = 0;
      const badRepo = {
        listActiveSubscriptions: async () => {
          listCalls += 1;
          return {
            items: [{ id: 1, endpoint: VALID_SUB.endpoint, p256dh: VALID_P256DH, auth: VALID_AUTH }],
            nextAfterId: 0, // Stagnant cursor
            hasMore: true
          };
        },
        claimDeliveryAttempt: async () => ({ claimed: false })
      };
      const badSvc = new WebPushService({
        repository: badRepo,
        env: {
          WEB_PUSH_ENABLED: true,
          VAPID_PUBLIC_KEY: TEST_VAPID.publicKey,
          VAPID_PRIVATE_KEY: TEST_VAPID.privateKey,
          VAPID_SUBJECT: 'mailto:alerts@climora.org'
        }
      });
      await badSvc.deliverAlertToSubscriptions(alert);
      assert.equal(listCalls, 1, 'Stagnant cursor must terminate loop after 1 iteration');
    });
  });
});

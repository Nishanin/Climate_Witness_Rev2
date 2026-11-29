import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';

import { app } from '../../src/app.js';
import { SESSION_COOKIE_NAME } from '../../src/middleware/sessionAuth.js';
import { sessionRepository } from '../../src/repositories/sessionRepository.js';
import { rateLimitRepository } from '../../src/repositories/rateLimitRepository.js';
import { observationRepository } from '../../src/repositories/observationRepository.js';
import { studyAreaRepository } from '../../src/repositories/studyAreaRepository.js';
import { observationRoutes } from '../../src/routes/observationRoutes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { deriveReporterRef } from '../../src/services/observationService.js';

describe('Citizens PWA & Admin Access-Control Alignment', () => {
  const origSessionRepo = { ...sessionRepository };
  const origRateRepo = { ...rateLimitRepository };
  const origObsRepo = { ...observationRepository };
  const origStudyAreaRepo = { ...studyAreaRepository };

  let sessionsByHash;
  let storedObservations;
  let nextObsId;

  function makeSessionCookie(rawToken, reporterRef, csrfToken) {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const csrfTokenHash = crypto.createHash('sha256').update(csrfToken).digest('hex');
    sessionsByHash.set(tokenHash, {
      id: `sess-${rawToken}`,
      reporter_ref: reporterRef,
      csrf_token_hash: csrfTokenHash,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      revoked_at: null
    });
    return `${SESSION_COOKIE_NAME}=${rawToken}`;
  }

  beforeEach(() => {
    sessionsByHash = new Map();
    storedObservations = new Map();
    nextObsId = 100;

    sessionRepository.findActiveSession = async (tokenHash) => sessionsByHash.get(tokenHash) || null;
    sessionRepository.touchSession = async () => {};
    rateLimitRepository.consume = async () => ({
      allowed: true,
      points: 1,
      remaining: 29,
      resetAt: new Date(Date.now() + 60_000)
    });

    studyAreaRepository.getActiveStudyArea = async () => ({ id: 1, name: 'PMC_Pune', active: true });

    observationRepository.transaction = async (cb) => cb({ query: async () => ({ rows: [] }) });
    observationRepository.ensureCitizenSource = async () => 1;
    observationRepository.findByIdempotency = async () => null;
    observationRepository.createObservation = async (_client, data) => {
      const id = String(++nextObsId);
      const record = {
        id,
        sourceId: String(data.sourceId),
        studyAreaId: String(data.studyAreaId),
        spatialUnitId: null,
        dataOrigin: 'live',
        observationType: data.observationType,
        description: data.description,
        reportedSeverity: data.reportedSeverity,
        observedAt: data.observedAt,
        receivedAt: data.receivedAt,
        availableAt: data.availableAt,
        location: data.location,
        assessment: null,
        images: [],
        reporterRef: data.reporterRef,
        requestHash: data.requestHash,
        idempotencyKey: data.idempotencyKey,
        redactedAt: null
      };
      storedObservations.set(id, record);
      return record;
    };
    observationRepository.createAssessment = async () => ({
      validityStatus: 'valid',
      policyVersion: '0.1.0',
      flags: [],
      reasonCodes: [],
      qualityScore: 0.9,
      assessedAt: new Date().toISOString()
    });
    observationRepository.findObservations = async () => {
      const active = Array.from(storedObservations.values()).filter((o) => o.redactedAt === null);
      return { items: active, total: active.length, hasMore: false, nextCursor: null };
    };
    observationRepository.findById = async (id) => storedObservations.get(String(id)) || null;
    observationRepository.redactObservation = async (id, reporterRef, isAdmin) => {
      const obs = storedObservations.get(String(id));
      if (!obs) return { found: false, authorized: false, redacted: false, id: String(id) };
      if (!isAdmin && obs.reporterRef !== reporterRef) {
        return { found: true, authorized: false, redacted: false, id: String(id) };
      }
      obs.redactedAt = new Date().toISOString();
      return { found: true, authorized: true, redacted: true, id: String(id) };
    };
  });

  afterEach(() => {
    Object.assign(sessionRepository, origSessionRepo);
    Object.assign(rateLimitRepository, origRateRepo);
    Object.assign(observationRepository, origObsRepo);
    Object.assign(studyAreaRepository, origStudyAreaRepo);
  });

  it('enforces citizen creation, authoritative canManage scoping, self-redaction, and cross-reporter denial', async () => {
    const citizen1Id = '11111111-1111-4111-8111-111111111111';
    const citizen2Id = '22222222-2222-4222-8222-222222222222';
    const cookie1 = makeSessionCookie('raw-token-1', deriveReporterRef(citizen1Id), 'csrf-1');
    const cookie2 = makeSessionCookie('raw-token-2', deriveReporterRef(citizen2Id), 'csrf-2');

    // 1. Missing session rejected
    await request(app)
      .post('/api/v1/observations')
      .set('Origin', 'http://localhost:5173')
      .send({ observationType: 'flood' })
      .expect(401);

    // 2. Invalid session rejected
    await request(app)
      .post('/api/v1/observations')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${SESSION_COOKIE_NAME}=invalid-token`)
      .set('X-CSRF-Token', 'csrf-1')
      .send({ observationType: 'flood' })
      .expect(401);

    // 3. Citizen 1 creates observation -> 201, canManage: true, no reporterRef leak
    const createRes = await request(app)
      .post('/api/v1/observations')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie1)
      .set('X-CSRF-Token', 'csrf-1')
      .set('X-Session-ID', citizen1Id)
      .set('Idempotency-Key', '33333333-3333-4333-8333-333333333333')
      .send({
        observationType: 'flood_report',
        reportedSeverity: 'moderate',
        description: 'Waterlogging near Fergusson College Rd',
        observedAt: new Date(Date.now() - 60_000).toISOString(),
        location: { latitude: 18.5204, longitude: 73.8567, accuracyM: 12, method: 'gps' }
      })
      .expect(201);

    const obsId = createRes.body.data.id;
    assert.equal(createRes.body.data.canManage, true);
    assert.equal(createRes.body.data.reporterRef, undefined);

    // 4. Citizen 1 sees canManage: true; Citizen 2 and unauthenticated see canManage: false
    const list1 = await request(app).get('/api/v1/observations').set('Cookie', cookie1).expect(200);
    assert.equal(list1.body.data[0].canManage, true);
    assert.equal(list1.body.data[0].reporterRef, undefined);

    const list2 = await request(app).get('/api/v1/observations').set('Cookie', cookie2).expect(200);
    assert.equal(list2.body.data[0].canManage, false);
    assert.equal(list2.body.data[0].reporterRef, undefined);

    const listAnon = await request(app).get('/api/v1/observations').expect(200);
    assert.equal(listAnon.body.data[0].canManage, false);

    // 5. Citizen 2 cannot redact Citizen 1's observation, even with forged admin fields
    await request(app)
      .delete(`/api/v1/observations/${obsId}`)
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie2)
      .set('X-CSRF-Token', 'csrf-2')
      .set('X-Admin', 'true')
      .send({ isAdmin: true, role: 'admin' })
      .expect(403);

    // 6. Citizen 1 can redact their own observation -> 200
    const delRes = await request(app)
      .delete(`/api/v1/observations/${obsId}`)
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie1)
      .set('X-CSRF-Token', 'csrf-1')
      .expect(200);
    assert.equal(delRes.body.data.deleted, true);

    // 7. Public listing respects redacted state
    const listAfterRedact = await request(app).get('/api/v1/observations').expect(200);
    assert.equal(listAfterRedact.body.data.length, 0);
  });

  it('allows an authenticated server-verified administrator (req.user.role === admin) to moderate another reporter observation', async () => {
    const obsId = '555';
    storedObservations.set(obsId, {
      id: obsId,
      sourceId: '1',
      studyAreaId: '1',
      spatialUnitId: null,
      dataOrigin: 'live',
      observationType: 'flood',
      description: 'Citizen report to moderate',
      reportedSeverity: 'high',
      observedAt: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      availableAt: new Date().toISOString(),
      location: { latitude: 18.5204, longitude: 73.8567, accuracyM: 10, method: 'gps' },
      assessment: null,
      images: [],
      reporterRef: 'a'.repeat(64),
      redactedAt: null
    });

    const adminApp = express();
    adminApp.use(express.json());
    adminApp.use((req, _res, next) => {
      req.user = { id: 'admin-1', role: 'admin' };
      next();
    });
    adminApp.use('/api/v1', observationRoutes);
    adminApp.use(errorHandler);

    const listRes = await request(adminApp).get('/api/v1/observations').expect(200);
    assert.equal(listRes.body.data[0].canManage, true);

    const delRes = await request(adminApp).delete(`/api/v1/observations/${obsId}`).expect(200);
    assert.equal(delRes.body.data.deleted, true);
  });
});

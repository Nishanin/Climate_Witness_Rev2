import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { observationService } from '../../src/services/observationService.js';
import observationController from '../../src/controllers/observationController.js';
import {
  setStructuralAssessmentEngine,
  resetStructuralAssessmentEngine,
  createMockAssessmentEngine
} from '../../src/services/structuralAssessment.js';
import { AppError } from '../../src/middleware/errorHandler.js';
import crypto from 'node:crypto';
import { sessionRepository } from '../../src/repositories/sessionRepository.js';
import { rateLimitRepository } from '../../src/repositories/rateLimitRepository.js';
import { deriveReporterRef } from '../../src/services/observationService.js';

describe('Observation Controller & HTTP API Unit Tests (observationController.test.js)', () => {
  const app = createApp();

  const validUUID1 = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f';
  const validSession = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';

  const mockRawToken = 'test-token-obs-1234567890abcdef1234567890abcdef';
  const mockTokenHash = crypto.createHash('sha256').update(mockRawToken).digest('hex');
  const mockCsrfToken = 'test-csrf-obs-1234567890abcdef1234567890abcdef';
  const mockCsrfHash = crypto.createHash('sha256').update(mockCsrfToken).digest('hex');
  const mockReporterRef = deriveReporterRef(validSession);

  const mockSession = {
    id: 1,
    token_hash: mockTokenHash,
    reporter_ref: mockReporterRef,
    csrf_token_hash: mockCsrfHash,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    revoked_at: null,
    last_used_at: new Date().toISOString()
  };

  const validPayload = {
    observationType: 'flood_report',
    reportedSeverity: 'high',
    description: 'Road submerged near riverside road',
    observedAt: new Date(Date.now() - 3600000).toISOString(),
    location: {
      latitude: 18.5204,
      longitude: 73.8567,
      accuracyM: 10,
      method: 'gps'
    }
  };

  beforeEach(() => {
    resetStructuralAssessmentEngine();
    sessionRepository.findActiveSession = async (tokenHash) => {
      if (tokenHash === mockTokenHash) {
        return mockSession;
      }
      return null;
    };
    sessionRepository.touchSession = async () => {};
    rateLimitRepository.consume = async (key, maxPoints) => ({
      allowed: true,
      points: 1,
      remaining: maxPoints - 1,
      resetAt: new Date(Date.now() + 60000)
    });
  });

  describe('POST /api/v1/observations HTTP Contract', () => {
    it('should reject non-JSON Content-Type with 400 INVALID_CONTENT_TYPE', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Content-Type', 'text/plain')
        .set('Idempotency-Key', validUUID1)
        .set('X-Session-ID', validSession)
        .send('raw text data')
        .expect(400);

      assert.equal(res.body.error.code, 'INVALID_CONTENT_TYPE');
      assert.ok(res.body.error.requestId);
    });

    it('should reject missing Idempotency-Key header with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Content-Type', 'application/json')
        .set('X-Session-ID', validSession)
        .send(validPayload)
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some((d) => d.path.includes('idempotency-key')));
    });

    it('should reject invalid UUID X-Session-ID with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Content-Type', 'application/json')
        .set('Idempotency-Key', validUUID1)
        .set('X-Session-ID', 'invalid-non-uuid')
        .send(validPayload)
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some((d) => d.path.includes('x-session-id')));
    });

    it('should reject payload with client-supplied authoritative sourceId with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Content-Type', 'application/json')
        .set('Idempotency-Key', validUUID1)
        .set('X-Session-ID', validSession)
        .send({ ...validPayload, sourceId: '1' })
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some((d) => d.message.includes('authoritative')));
    });

    it('should return 201 Created with Location header on first successful creation', async () => {
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const originalCreate = observationService.createObservation;
      observationService.createObservation = async () => ({
        isReplay: false,
        observation: {
          id: '101',
          sourceId: '1',
          studyAreaId: '1',
          spatialUnitId: '527',
          dataOrigin: 'live',
          observationType: validPayload.observationType,
          description: validPayload.description,
          reportedSeverity: validPayload.reportedSeverity,
          observedAt: validPayload.observedAt,
          receivedAt: new Date().toISOString(),
          availableAt: new Date().toISOString(),
          location: validPayload.location,
          assessment: {
            validityStatus: 'passed_structural_checks',
            policyVersion: '0.1.0'
          }
        }
      });

      try {
        const res = await request(app)
          .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
          .set('Content-Type', 'application/json')
          .set('Idempotency-Key', validUUID1)
          .set('X-Session-ID', validSession)
          .send(validPayload)
          .expect('Content-Type', /json/)
          .expect(201);

        assert.equal(res.headers['location'], '/api/v1/observations/101');
        assert.equal(res.body.data.id, '101');
        assert.equal(res.body.data.assessment.validityStatus, 'passed_structural_checks');
      } finally {
        observationService.createObservation = originalCreate;
      }
    });

    it('should capture request reference time and pass it to observation service', async () => {
      const originalCreate = observationService.createObservation;
      let passedReceivedAt = null;

      observationService.createObservation = async (payload, headers, receivedAt) => {
        passedReceivedAt = receivedAt;
        return {
          isReplay: false,
          observation: {
            id: '102',
            observationType: validPayload.observationType,
            receivedAt: receivedAt ? receivedAt.toISOString() : null,
            assessment: { validityStatus: 'passed_structural_checks' }
          }
        };
      };

      const requestStartTime = Date.now();

      try {
        const res = await request(app)
          .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
          .set('Content-Type', 'application/json')
          .set('Idempotency-Key', validUUID1)
          .set('X-Session-ID', validSession)
          .send(validPayload)
          .expect(201);

        assert.ok(passedReceivedAt instanceof Date, 'receivedAt passed to service must be a Date instance');
        const diffMs = Math.abs(passedReceivedAt.getTime() - requestStartTime);
        assert.ok(diffMs < 5000, `Reference time should be close to request start time (diff: ${diffMs}ms)`);
        assert.equal(res.body.data.id, '102');
      } finally {
        observationService.createObservation = originalCreate;
      }
    });

    it('should return 200 OK with Idempotent-Replay header on idempotent replay', async () => {
      const originalCreate = observationService.createObservation;
      observationService.createObservation = async () => ({
        isReplay: true,
        observation: {
          id: '101',
          observationType: validPayload.observationType,
          assessment: { validityStatus: 'passed_structural_checks' }
        }
      });

      try {
        const res = await request(app)
          .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
          .set('Content-Type', 'application/json')
          .set('Idempotency-Key', validUUID1)
          .set('X-Session-ID', validSession)
          .send(validPayload)
          .expect(200);

        assert.equal(res.headers['idempotent-replay'], 'true');
        assert.equal(res.body.data.id, '101');
      } finally {
        observationService.createObservation = originalCreate;
      }
    });

    it('should return 409 Conflict when service throws IDEMPOTENCY_KEY_REUSED', async () => {
      const originalCreate = observationService.createObservation;
      observationService.createObservation = async () => {
        throw new AppError(
          'IDEMPOTENCY_KEY_REUSED',
          'The provided Idempotency-Key has already been used with a different request payload',
          409
        );
      };

      try {
        const res = await request(app)
          .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
          .set('Content-Type', 'application/json')
          .set('Idempotency-Key', validUUID1)
          .set('X-Session-ID', validSession)
          .send(validPayload)
          .expect(409);

        assert.equal(res.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
      } finally {
        observationService.createObservation = originalCreate;
      }
    });

    it('should return 422 Unprocessable Entity when coordinates are outside study area', async () => {
      const originalCreate = observationService.createObservation;
      observationService.createObservation = async () => {
        throw new AppError(
          'OUTSIDE_STUDY_AREA',
          'Report coordinates fall outside active study area boundary (PMC_Pune)',
          422
        );
      };

      try {
        const res = await request(app)
          .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
          .set('Content-Type', 'application/json')
          .set('Idempotency-Key', validUUID1)
          .set('X-Session-ID', validSession)
          .send(validPayload)
          .expect(422);

        assert.equal(res.body.error.code, 'OUTSIDE_STUDY_AREA');
      } finally {
        observationService.createObservation = originalCreate;
      }
    });

    it('should return 503 Service Unavailable when assessment engine is unavailable', async () => {
      const originalCreate = observationService.createObservation;
      observationService.createObservation = async () => {
        throw new AppError(
          'ASSESSMENT_ENGINE_UNAVAILABLE',
          'Structural assessment engine is unavailable. Integration with Pratik\'s assessment module is pending.',
          503
        );
      };

      try {
        const res = await request(app)
          .post('/api/v1/observations')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
          .set('Content-Type', 'application/json')
          .set('Idempotency-Key', validUUID1)
          .set('X-Session-ID', validSession)
          .send(validPayload)
          .expect(503);

        assert.equal(res.body.error.code, 'ASSESSMENT_ENGINE_UNAVAILABLE');
      } finally {
        observationService.createObservation = originalCreate;
      }
    });
  });

  describe('GET /api/v1/observations HTTP Contract', () => {
    it('should return 200 with data array and pagination meta', async () => {
      const originalList = observationService.listObservations;
      observationService.listObservations = async () => ({
        items: [
          {
            id: '101',
            observationType: 'flood_report',
            observedAt: '2026-10-25T12:00:00.000Z',
            availableAt: '2026-10-25T12:05:00.000Z',
            location: { latitude: 18.52, longitude: 73.85, accuracyM: 10, method: 'gps' }
          }
        ],
        meta: {
          pagination: {
            total: 1,
            limit: 50,
            cursor: null,
            hasMore: false
          }
        }
      });

      try {
        const res = await request(app)
          .get('/api/v1/observations?limit=25')
          .expect(200);

        assert.equal(res.body.data.length, 1);
        assert.equal(res.body.data[0].id, '101');
        assert.equal(res.body.meta.pagination.total, 1);
      } finally {
        observationService.listObservations = originalList;
      }
    });

    it('GET /api/v1/observations/:id should return single observation or 404', async () => {
      const originalGet = observationService.getObservation;
      observationService.getObservation = async (id) => {
        if (id === '101') {
          return { id: '101', observationType: 'flood_report' };
        }
        throw new AppError('NOT_FOUND', `Observation with ID "${id}" was not found`, 404);
      };

      try {
        const resOk = await request(app)
          .get('/api/v1/observations/101')
          .expect(200);
        assert.equal(resOk.body.data.id, '101');

        const resNotFound = await request(app)
          .get('/api/v1/observations/999')
          .expect(404);
        assert.equal(resNotFound.body.error.code, 'NOT_FOUND');
      } finally {
        observationService.getObservation = originalGet;
      }
    });
  });
  describe('DELETE /api/v1/observations/:observationId Soft Deletion & Authorization', () => {
    it('should reject unauthenticated delete request with 401 UNAUTHORIZED', async () => {
      const res = await request(app)
        .delete('/api/v1/observations/101')
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should delete observation successfully when requester is owner (matching session ID)', async () => {
      const originalDelete = observationService.deleteObservation;
      observationService.deleteObservation = async (id, sessionId, isAdmin) => {
        assert.equal(id, '101');
        assert.ok(sessionId === validSession || sessionId === mockReporterRef);
        return { id: '101', deleted: true };
      };

      try {
        const res = await request(app)
          .delete('/api/v1/observations/101')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', validSession)
          .expect(200);

        assert.equal(res.body.data.id, '101');
        assert.equal(res.body.data.deleted, true);
      } finally {
        observationService.deleteObservation = originalDelete;
      }
    });

    it('should reject unauthenticated delete request with 401 UNAUTHORIZED when no credentials provided', async () => {
      const res = await request(app)
        .delete('/api/v1/observations/101')
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should reject forged X-Admin-Role header with 401 UNAUTHORIZED when no session ID is provided', async () => {
      const res = await request(app)
        .delete('/api/v1/observations/101')
        .set('X-Admin-Role', 'true')
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should reject forged X-Admin-Role: admin header with 401 UNAUTHORIZED when no session ID is provided', async () => {
      const res = await request(app)
        .delete('/api/v1/observations/101')
        .set('X-Admin-Role', 'admin')
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should reject forged X-Admin-Role header with 403 FORBIDDEN when authenticated as a non-owner reporter', async () => {
      const originalDelete = observationService.deleteObservation;
      observationService.deleteObservation = async (id, sessionId, isAdmin) => {
        assert.equal(isAdmin, false, 'Client-controlled X-Admin-Role must NOT grant isAdmin');
        throw new AppError('FORBIDDEN', 'You do not have permission to delete this observation', 403);
      };

      try {
        const res = await request(app)
          .delete('/api/v1/observations/101')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', 'some-other-reporter')
          .set('X-Admin-Role', 'admin')
          .expect(403);

        assert.equal(res.body.error.code, 'FORBIDDEN');
      } finally {
        observationService.deleteObservation = originalDelete;
      }
    });

    it('should delete observation successfully when requester has verified server admin identity', async () => {
      const originalDelete = observationService.deleteObservation;
      observationService.deleteObservation = async (id, sessionId, isAdmin) => {
        assert.equal(id, '101');
        assert.equal(isAdmin, true);
        return { id: '101', deleted: true };
      };

      try {
        const req = {
          params: { observationId: '101' },
          headers: {},
          user: { id: 'admin-1', role: 'admin' }
        };
        let status = 0;
        let responseJson = null;
        const res = {
          status: (code) => { status = code; return res; },
          json: (data) => { responseJson = data; return res; }
        };
        let error = null;
        const next = (err) => { error = err; };

        await observationController.deleteObservation(req, res, next);
        assert.equal(status, 200);
        assert.deepEqual(responseJson, { data: { id: '101', deleted: true } });
        assert.equal(error, null);
      } finally {
        observationService.deleteObservation = originalDelete;
      }
    });

    it('should reject unauthorized delete request with 403 FORBIDDEN', async () => {
      const originalDelete = observationService.deleteObservation;
      observationService.deleteObservation = async () => {
        throw new AppError('FORBIDDEN', 'You do not have permission to delete this observation', 403);
      };

      try {
        const res = await request(app)
          .delete('/api/v1/observations/101')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', 'unauthorized-session-id')
          .expect(403);

        assert.equal(res.body.error.code, 'FORBIDDEN');
      } finally {
        observationService.deleteObservation = originalDelete;
      }
    });

    it('should return 404 NOT_FOUND for non-existent observation', async () => {
      const originalDelete = observationService.deleteObservation;
      observationService.deleteObservation = async (id) => {
        throw new AppError('NOT_FOUND', `Observation with ID "${id}" was not found`, 404);
      };

      try {
        const res = await request(app)
          .delete('/api/v1/observations/999')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', validSession)
          .expect(404);

        assert.equal(res.body.error.code, 'NOT_FOUND');
      } finally {
        observationService.deleteObservation = originalDelete;
      }
    });
  });
  describe('PATCH /api/v1/observations/:observationId Update & Authorization', () => {
    it('should reject unauthenticated patch request with 401 UNAUTHORIZED', async () => {
      const res = await request(app)
        .patch('/api/v1/observations/101')
        .send({ description: 'New description' })
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should update observation successfully when requester is owner (matching session ID)', async () => {
      const originalUpdate = observationService.updateObservation;
      observationService.updateObservation = async (id, data, sessionId, isAdmin) => {
        assert.equal(id, '101');
        assert.ok(sessionId === validSession || sessionId === mockReporterRef);
        assert.equal(data.description, 'Updated street description');
        return { id: '101', description: data.description };
      };

      try {
        const res = await request(app)
          .patch('/api/v1/observations/101')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', validSession)
          .send({ description: 'Updated street description' })
          .expect(200);

        assert.equal(res.body.data.id, '101');
        assert.equal(res.body.data.description, 'Updated street description');
      } finally {
        observationService.updateObservation = originalUpdate;
      }
    });

    it('should reject forged X-Admin-Role header with 401 UNAUTHORIZED on patch when no session ID is provided', async () => {
      const res = await request(app)
        .patch('/api/v1/observations/101')
        .set('X-Admin-Role', 'true')
        .send({ description: 'Forged update' })
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should reject forged X-Admin-Role: admin header with 401 UNAUTHORIZED on patch when no session ID is provided', async () => {
      const res = await request(app)
        .patch('/api/v1/observations/101')
        .set('X-Admin-Role', 'admin')
        .send({ description: 'Forged update' })
        .expect(401);

      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should reject forged X-Admin-Role header with 403 FORBIDDEN on patch when authenticated as a non-owner reporter', async () => {
      const originalUpdate = observationService.updateObservation;
      observationService.updateObservation = async (id, data, sessionId, isAdmin) => {
        assert.equal(isAdmin, false, 'Client-controlled X-Admin-Role must NOT grant isAdmin');
        throw new AppError('FORBIDDEN', 'You do not have permission to update this observation', 403);
      };

      try {
        const res = await request(app)
          .patch('/api/v1/observations/101')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', 'some-other-reporter')
          .set('X-Admin-Role', 'admin')
          .send({ description: 'Forged update' })
          .expect(403);

        assert.equal(res.body.error.code, 'FORBIDDEN');
      } finally {
        observationService.updateObservation = originalUpdate;
      }
    });

    it('should update observation successfully when requester has verified server admin identity', async () => {
      const originalUpdate = observationService.updateObservation;
      observationService.updateObservation = async (id, data, sessionId, isAdmin) => {
        assert.equal(id, '101');
        assert.equal(isAdmin, true);
        assert.equal(data.description, 'Municipal officer verified update');
        return { id: '101', description: data.description };
      };

      try {
        const req = {
          params: { observationId: '101' },
          headers: {},
          body: { description: 'Municipal officer verified update' },
          user: { id: 'admin-1', role: 'admin' }
        };
        let status = 0;
        let responseJson = null;
        const res = {
          status: (code) => { status = code; return res; },
          json: (data) => { responseJson = data; return res; }
        };
        let error = null;
        const next = (err) => { error = err; };

        await observationController.updateObservation(req, res, next);
        assert.equal(status, 200);
        assert.deepEqual(responseJson, { data: { id: '101', description: 'Municipal officer verified update' } });
        assert.equal(error, null);
      } finally {
        observationService.updateObservation = originalUpdate;
      }
    });

    it('should reject unauthorized patch request with 403 FORBIDDEN', async () => {
      const originalUpdate = observationService.updateObservation;
      observationService.updateObservation = async () => {
        throw new AppError('FORBIDDEN', 'You do not have permission to update this observation', 403);
      };

      try {
        const res = await request(app)
          .patch('/api/v1/observations/101')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', 'unauthorized-session-id')
          .send({ description: 'Unauthorized attempt' })
          .expect(403);

        assert.equal(res.body.error.code, 'FORBIDDEN');
      } finally {
        observationService.updateObservation = originalUpdate;
      }
    });

    it('should return 404 NOT_FOUND for non-existent observation', async () => {
      const originalUpdate = observationService.updateObservation;
      observationService.updateObservation = async (id) => {
        throw new AppError('NOT_FOUND', `Observation with ID "${id}" was not found`, 404);
      };

      try {
        const res = await request(app)
          .patch('/api/v1/observations/999')
          .set('Cookie', `climora_session=${mockRawToken}`)
          .set('X-CSRF-Token', mockCsrfToken)
          .set('X-Session-ID', validSession)
          .send({ description: 'Update missing' })
          .expect(404);

        assert.equal(res.body.error.code, 'NOT_FOUND');
      } finally {
        observationService.updateObservation = originalUpdate;
      }
    });

    it('should return 400 VALIDATION_ERROR when description exceeds 2000 characters', async () => {
      const res = await request(app)
        .patch('/api/v1/observations/101')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('X-Session-ID', validSession)
        .send({ description: 'a'.repeat(2001) })
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  });
});

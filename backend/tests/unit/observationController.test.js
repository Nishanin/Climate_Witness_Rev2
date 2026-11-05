import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { observationService } from '../../src/services/observationService.js';
import {
  setStructuralAssessmentEngine,
  resetStructuralAssessmentEngine,
  createMockAssessmentEngine
} from '../../src/services/structuralAssessment.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Observation Controller & HTTP API Unit Tests (observationController.test.js)', () => {
  const app = createApp();

  const validUUID1 = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f';
  const validSession = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';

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
  });

  describe('POST /api/v1/observations HTTP Contract', () => {
    it('should reject non-JSON Content-Type with 400 INVALID_CONTENT_TYPE', async () => {
      const res = await request(app)
        .post('/api/v1/observations')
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
});

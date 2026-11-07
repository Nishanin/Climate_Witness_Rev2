import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ObservationService,
  computeCanonicalPayloadHash,
  deriveReporterRef
} from '../../src/services/observationService.js';
import {
  ObservationRepository,
  resetCitizenSourceCache,
  CANONICAL_CITIZEN_SOURCE
} from '../../src/repositories/observationRepository.js';
import {
  setStructuralAssessmentEngine,
  resetStructuralAssessmentEngine,
  restoreProductionAssessmentEngine,
  createMockAssessmentEngine,
  adaptStructuralAssessment,
  evaluateStructuralValidity
} from '../../src/services/structuralAssessment.js';
import { AppError } from '../../src/middleware/errorHandler.js';
import { REVIEW_THRESHOLD_AGE_MS } from '../../src/validators/observationValidator.js';

describe('Observation Service Unit Tests (observationService.test.js)', () => {
  const validUUID1 = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f';
  const validSession = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';

  const samplePayload = {
    observationType: 'flood_report',
    reportedSeverity: 'high',
    description: 'Road submerged near riverside road',
    observedAt: new Date(Date.now() - 3600000).toISOString(), // 1 hour ago
    location: {
      latitude: 18.5204,
      longitude: 73.8567,
      accuracyM: 10,
      method: 'gps'
    }
  };

  const sampleHeaders = {
    'idempotency-key': validUUID1,
    'x-session-id': validSession
  };

  beforeEach(() => {
    resetStructuralAssessmentEngine();
    resetCitizenSourceCache();
  });

  describe('Cryptographic Helpers & Hashing', () => {
    it('computeCanonicalPayloadHash should produce identical hash regardless of key ordering', () => {
      const payloadA = {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        description: 'Road submerged',
        observedAt: '2026-10-25T12:00:00.000Z',
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 10, method: 'gps' }
      };

      const payloadB = {
        description: 'Road submerged',
        location: { method: 'gps', accuracyM: 10, longitude: 73.85, latitude: 18.52 },
        observedAt: '2026-10-25T12:00:00.000Z',
        reportedSeverity: 'high',
        observationType: 'flood_report'
      };

      const hashA = computeCanonicalPayloadHash(payloadA);
      const hashB = computeCanonicalPayloadHash(payloadB);
      assert.equal(hashA, hashB, 'Hashes must be identical regardless of property ordering');
      assert.equal(typeof hashA, 'string');
      assert.equal(hashA.length, 64);
    });

    it('computeCanonicalPayloadHash should produce different hash on any field change', () => {
      const payloadA = {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        description: 'Road submerged',
        observedAt: '2026-10-25T12:00:00.000Z',
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 10, method: 'gps' }
      };

      const payloadDiffCoord = {
        ...payloadA,
        location: { ...payloadA.location, latitude: 18.53 }
      };

      assert.notEqual(
        computeCanonicalPayloadHash(payloadA),
        computeCanonicalPayloadHash(payloadDiffCoord)
      );
    });

    it('deriveReporterRef should create reproducible pseudonymous HMAC-SHA256 from session ID', () => {
      const ref1 = deriveReporterRef(validSession, 'test_secret_key_1234567890');
      const ref2 = deriveReporterRef(validSession, 'test_secret_key_1234567890');
      assert.equal(ref1, ref2);
      assert.equal(ref1.length, 64);
      assert.notEqual(ref1, validSession, 'Must never reveal raw session ID');
    });

    it('deriveReporterRef should reject empty session ID', () => {
      assert.throws(() => deriveReporterRef(''), AppError);
    });
  });

  describe('Observation Creation & Idempotency Workflows', () => {
    function createMockDeps(overrides = {}) {
      const mockObsRecord = {
        id: '101',
        sourceId: '1',
        studyAreaId: '1',
        spatialUnitId: '527',
        dataOrigin: 'live',
        observationType: samplePayload.observationType,
        description: samplePayload.description,
        reportedSeverity: samplePayload.reportedSeverity,
        observedAt: samplePayload.observedAt,
        receivedAt: new Date().toISOString(),
        availableAt: new Date().toISOString(),
        location: samplePayload.location,
        reporterRef: 'dummy_reporter_ref',
        requestHash: computeCanonicalPayloadHash(samplePayload),
        idempotencyKey: validUUID1
      };

      const observationRepo = {
        getOrCreateCitizenSource: async () => '1',
        findByIdempotency: async () => null,
        transaction: async (cb) => cb({}),
        createObservation: async (_client, data) => ({
          ...mockObsRecord,
          ...data,
          id: '101',
          spatialUnitId: '527'
        }),
        createAssessment: async (_client, data) => ({
          id: '201',
          observationId: '101',
          seq: 1,
          policyVersion: '0.1.0',
          assessedAt: new Date().toISOString(),
          evidenceCutoffAt: new Date().toISOString(),
          validityStatus: data.validityStatus || 'passed_structural_checks',
          flags: data.flags || [],
          checks: data.checks || {},
          reasonCodes: data.reasonCodes || [],
          qualityScore: 1.0
        }),
        findObservations: async () => ({
          items: [mockObsRecord],
          total: 1,
          hasMore: false,
          nextCursor: null
        }),
        findById: async (id) => (id === '101' ? mockObsRecord : null),
        ...overrides.observationRepository
      };

      const studyAreaRepo = {
        findByIdOrName: async () => ({
          id: '1',
          name: 'PMC_Pune',
          active: true
        }),
        ...overrides.studyAreaRepository
      };

      return { observationRepo, studyAreaRepo };
    }

    it('should create new observation with assessment atomically (201 Created workflow)', async () => {
      const { observationRepo, studyAreaRepo } = createMockDeps();
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      const result = await service.createObservation(samplePayload, sampleHeaders);
      assert.equal(result.isReplay, false);
      assert.equal(result.observation.id, '101');
      assert.equal(result.observation.spatialUnitId, '527');
      assert.equal(result.observation.assessment.validityStatus, 'passed_structural_checks');
      assert.equal(result.observation.assessment.policyVersion, '0.1.0');
    });

    it('should return idempotent replay (200 OK) when same key and same payload are submitted', async () => {
      const expectedHash = computeCanonicalPayloadHash(samplePayload);
      const existingRecord = {
        id: '101',
        sourceId: '1',
        studyAreaId: '1',
        spatialUnitId: '527',
        dataOrigin: 'live',
        observationType: samplePayload.observationType,
        description: samplePayload.description,
        reportedSeverity: samplePayload.reportedSeverity,
        observedAt: samplePayload.observedAt,
        receivedAt: new Date().toISOString(),
        availableAt: new Date().toISOString(),
        location: samplePayload.location,
        requestHash: expectedHash,
        idempotencyKey: validUUID1,
        assessment: {
          validityStatus: 'passed_structural_checks',
          policyVersion: '0.1.0'
        }
      };

      const { observationRepo, studyAreaRepo } = createMockDeps({
        observationRepository: {
          findByIdempotency: async () => existingRecord
        }
      });

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      const result = await service.createObservation(samplePayload, sampleHeaders);
      assert.equal(result.isReplay, true);
      assert.equal(result.observation.id, '101');
    });

    it('should throw 409 IDEMPOTENCY_KEY_REUSED when same key is submitted with different payload', async () => {
      const differentHash = 'different_sha256_hash_value_here_12345678901234567890123456789012';
      const existingRecord = {
        id: '101',
        sourceId: '1',
        requestHash: differentHash,
        idempotencyKey: validUUID1
      };

      const { observationRepo, studyAreaRepo } = createMockDeps({
        observationRepository: {
          findByIdempotency: async () => existingRecord
        }
      });

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      await assert.rejects(
        () => service.createObservation(samplePayload, sampleHeaders),
        (err) => {
          assert.equal(err.code, 'IDEMPOTENCY_KEY_REUSED');
          assert.equal(err.statusCode, 409);
          return true;
        }
      );
    });

    it('should fail closed with 503 when assessment engine is unavailable', async () => {
      // Ensure no assessment engine is registered
      resetStructuralAssessmentEngine();

      const { observationRepo, studyAreaRepo } = createMockDeps();
      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      await assert.rejects(
        () => service.createObservation(samplePayload, sampleHeaders),
        (err) => {
          assert.equal(err.code, 'ASSESSMENT_ENGINE_UNAVAILABLE');
          assert.equal(err.statusCode, 503);
          return true;
        }
      );
    });

    it('should NOT flag observation for review when exactly 24 hours old', async () => {
      const fixedRef = new Date('2026-10-25T12:00:00.000Z');
      const exact24hObs = new Date(fixedRef.getTime() - REVIEW_THRESHOLD_AGE_MS).toISOString();

      const { observationRepo, studyAreaRepo } = createMockDeps();
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      const payload = { ...samplePayload, observedAt: exact24hObs };
      const result = await service.createObservation(payload, sampleHeaders, fixedRef);
      assert.equal(result.isReplay, false);
      assert.equal(
        result.observation.assessment.flags.includes('STALE_OBSERVATION_GT_24H'),
        false,
        'Exactly 24h old observation must not be flagged as stale'
      );
      assert.equal(result.observation.assessment.validityStatus, 'passed_structural_checks');
    });

    it('should flag observation for review when older than 24 hours (24h + 1ms)', async () => {
      const fixedRef = new Date('2026-10-25T12:00:00.000Z');
      const olderThan24hObs = new Date(fixedRef.getTime() - REVIEW_THRESHOLD_AGE_MS - 1).toISOString();

      const { observationRepo, studyAreaRepo } = createMockDeps();
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      const payload = { ...samplePayload, observedAt: olderThan24hObs };
      const result = await service.createObservation(payload, sampleHeaders, fixedRef);
      assert.equal(result.isReplay, false);
      assert.ok(result.observation.assessment.flags.includes('STALE_OBSERVATION_GT_24H'));
      assert.equal(result.observation.assessment.validityStatus, 'needs_review');
    });

    it('should persist identical authoritative receivedAt across observation, assessment, and engine', async () => {
      const fixedRef = new Date('2026-10-25T14:30:00.000Z');
      let capturedObsData = null;
      let capturedAssessmentData = null;
      let capturedEngineRef = null;

      const { observationRepo, studyAreaRepo } = createMockDeps({
        observationRepository: {
          createObservation: async (_client, data) => {
            capturedObsData = data;
            return {
              id: '101',
              ...data,
              spatialUnitId: '527'
            };
          },
          createAssessment: async (_client, data) => {
            capturedAssessmentData = data;
            return {
              id: '201',
              observationId: '101',
              seq: 1,
              ...data
            };
          }
        }
      });

      setStructuralAssessmentEngine((input, refTime) => {
        capturedEngineRef = refTime;
        return {
          validityStatus: 'passed_structural_checks',
          policyVersion: '0.1.0',
          flags: [],
          reasonCodes: ['COORDINATES_VALID_WGS84'],
          qualityScore: 1.0,
          checks: { timestamp: { passed: true } },
          assessedAt: refTime instanceof Date ? refTime.toISOString() : new Date(refTime).toISOString()
        };
      });

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      // Simulate a time delay between validator and service persistence:
      // Even if Date.now() has advanced, the explicit receivedAt is preserved
      const result = await service.createObservation(samplePayload, sampleHeaders, fixedRef);
      assert.ok(result);

      // Verify observation persistence received exact ISO string
      assert.equal(capturedObsData.receivedAt, '2026-10-25T14:30:00.000Z');
      assert.equal(capturedObsData.availableAt, '2026-10-25T14:30:00.000Z');

      // Verify assessment persistence received exact ISO string
      assert.equal(capturedAssessmentData.assessedAt, '2026-10-25T14:30:00.000Z');
      assert.equal(capturedAssessmentData.evidenceCutoffAt, '2026-10-25T14:30:00.000Z');

      // Verify assessment engine received the exact Date instance
      assert.equal(
        capturedEngineRef instanceof Date ? capturedEngineRef.toISOString() : capturedEngineRef,
        '2026-10-25T14:30:00.000Z'
      );
    });

    it('should map PostGIS location outside study area trigger error to 422 OUTSIDE_STUDY_AREA', async () => {
      const { observationRepo, studyAreaRepo } = createMockDeps({
        observationRepository: {
          transaction: async () => {
            throw new Error('location outside study area 1');
          }
        }
      });
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      await assert.rejects(
        () => service.createObservation(samplePayload, sampleHeaders),
        (err) => {
          assert.equal(err.code, 'OUTSIDE_STUDY_AREA');
          assert.equal(err.statusCode, 422);
          return true;
        }
      );
    });

    it('should map spatial unit assignment failure trigger error to 422 OUTSIDE_SPATIAL_UNITS', async () => {
      const { observationRepo, studyAreaRepo } = createMockDeps({
        observationRepository: {
          transaction: async () => {
            throw new Error('does not fall inside any configured spatial unit');
          }
        }
      });
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      await assert.rejects(
        () => service.createObservation(samplePayload, sampleHeaders),
        (err) => {
          assert.equal(err.code, 'OUTSIDE_SPATIAL_UNITS');
          assert.equal(err.statusCode, 422);
          return true;
        }
      );
    });

    it('should handle concurrent retry race condition on unique index (code 23505)', async () => {
      const expectedHash = computeCanonicalPayloadHash(samplePayload);
      const existingRecord = {
        id: '101',
        sourceId: '1',
        requestHash: expectedHash,
        idempotencyKey: validUUID1,
        assessment: { validityStatus: 'passed_structural_checks' }
      };

      let findCount = 0;
      const { observationRepo, studyAreaRepo } = createMockDeps({
        observationRepository: {
          findByIdempotency: async () => {
            findCount++;
            // First call before insert: not found. Second call after 23505 collision: found.
            return findCount === 1 ? null : existingRecord;
          },
          transaction: async () => {
            const err = new Error('duplicate key value violates unique constraint');
            err.code = '23505';
            err.constraint = 'observations_idem_uidx';
            throw err;
          }
        }
      });
      setStructuralAssessmentEngine(createMockAssessmentEngine());

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: studyAreaRepo
      });

      const result = await service.createObservation(samplePayload, sampleHeaders);
      assert.equal(result.isReplay, true);
      assert.equal(result.observation.id, '101');
    });
  });

  describe('Observation Querying & Detail Workflows', () => {
    it('listObservations should return collection with cursor pagination metadata', async () => {
      const mockRecord = {
        id: '101',
        availableAt: '2026-10-25T12:00:00.000Z',
        observedAt: '2026-10-25T11:30:00.000Z',
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 10, method: 'gps' }
      };

      const observationRepo = {
        findObservations: async () => ({
          items: [mockRecord],
          total: 1,
          hasMore: false,
          nextCursor: null
        })
      };

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: {}
      });

      const res = await service.listObservations({ limit: 10 });
      assert.equal(res.items.length, 1);
      assert.equal(res.meta.pagination.total, 1);
      assert.equal(res.meta.pagination.limit, 10);
      assert.equal(res.meta.pagination.hasMore, false);
    });

    it('getObservation should return observation or throw 404', async () => {
      const mockRecord = { id: '101', observationType: 'flood_report' };
      const observationRepo = {
        findById: async (id) => (id === '101' ? mockRecord : null)
      };

      const service = new ObservationService({
        observationRepository: observationRepo,
        studyAreaRepository: {}
      });

      const found = await service.getObservation('101');
      assert.equal(found.id, '101');

      await assert.rejects(
        () => service.getObservation('999'),
        (err) => {
          assert.equal(err.code, 'NOT_FOUND');
          assert.equal(err.statusCode, 404);
          return true;
        }
      );
    });
  });

  describe('F-02 Canonical Citizen Source Resolution and In-Process Memoization', () => {
    it('first request should perform source resolution and cache the resolved ID', async () => {
      let queryCount = 0;
      const fakePool = {
        query: async () => {
          queryCount++;
          return { rows: [{ id: 42 }] };
        }
      };

      const repo = new ObservationRepository({ db: fakePool });
      const sourceId = await repo.getOrCreateCitizenSource();

      assert.equal(sourceId, '42');
      assert.equal(queryCount, 1, 'First call must query the database');
    });

    it('second request should reuse the cached source ID without performing a database query', async () => {
      let queryCount = 0;
      const fakePool = {
        query: async () => {
          queryCount++;
          return { rows: [{ id: 42 }] };
        }
      };

      const repo = new ObservationRepository({ db: fakePool });

      const firstId = await repo.getOrCreateCitizenSource();
      const secondId = await repo.getOrCreateCitizenSource();
      const thirdId = await repo.getOrCreateCitizenSource();

      assert.equal(firstId, '42');
      assert.equal(secondId, '42');
      assert.equal(thirdId, '42');
      assert.equal(queryCount, 1, 'Subsequent calls must reuse cached sourceId with 0 extra queries');
    });

    it('failed resolution should NOT be cached and subsequent requests should retry', async () => {
      let queryCount = 0;
      let shouldFail = true;

      const fakePool = {
        query: async () => {
          queryCount++;
          if (shouldFail) {
            throw new Error('Database connection timeout during source resolution');
          }
          return { rows: [{ id: 99 }] };
        }
      };

      const repo = new ObservationRepository({ db: fakePool });

      // First attempt fails
      await assert.rejects(
        () => repo.getOrCreateCitizenSource(),
        (err) => {
          assert.ok(err.message.includes('timeout'));
          return true;
        }
      );
      assert.equal(queryCount, 1);

      // Subsequent attempt after recovery succeeds
      shouldFail = false;
      const recoveredId = await repo.getOrCreateCitizenSource();
      assert.equal(recoveredId, '99');
      assert.equal(queryCount, 2, 'Failed attempt must not poison the cache');
    });

    it('resetCitizenSourceCache should clear memoization and force a fresh query', async () => {
      let queryCount = 0;
      const fakePool = {
        query: async () => {
          queryCount++;
          return { rows: [{ id: 55 }] };
        }
      };

      const repo = new ObservationRepository({ db: fakePool });

      const id1 = await repo.getOrCreateCitizenSource();
      assert.equal(id1, '55');
      assert.equal(queryCount, 1);

      // Reset cache
      repo.resetCitizenSourceCache();

      // Query again after reset
      const id2 = await repo.getOrCreateCitizenSource();
      assert.equal(id2, '55');
      assert.equal(queryCount, 2, 'Query must re-execute after cache reset');
    });

    it('concurrent first requests should resolve safely with single database query', async () => {
      let queryCount = 0;
      const fakePool = {
        query: async () => {
          queryCount++;
          // Simulate slight async I/O delay
          await new Promise((r) => setTimeout(r, 10));
          return { rows: [{ id: 77 }] };
        }
      };

      const repo = new ObservationRepository({ db: fakePool });

      // Fire 5 concurrent requests simultaneously
      const results = await Promise.all([
        repo.getOrCreateCitizenSource(),
        repo.getOrCreateCitizenSource(),
        repo.getOrCreateCitizenSource(),
        repo.getOrCreateCitizenSource(),
        repo.getOrCreateCitizenSource()
      ]);

      for (const id of results) {
        assert.equal(id, '77');
      }
      assert.equal(queryCount, 1, 'Concurrent first requests must share in-flight promise (only 1 DB query)');
    });

    it('falsy-looking valid source ID (e.g. "0" or 0) must be correctly treated as resolved', async () => {
      let queryCount = 0;
      const fakePool = {
        query: async () => {
          queryCount++;
          return { rows: [{ id: 0 }] };
        }
      };

      const repo = new ObservationRepository({ db: fakePool });

      const id1 = await repo.getOrCreateCitizenSource();
      assert.equal(id1, '0');
      assert.equal(queryCount, 1);

      // Second call must recognize '0' as cached, not false/null
      const id2 = await repo.getOrCreateCitizenSource();
      assert.equal(id2, '0');
      assert.equal(queryCount, 1, 'Valid sourceId of "0" must not trigger re-query');
    });

    it('cache must not leak between isolated repository instances', async () => {
      let queryCountRepoA = 0;
      let queryCountRepoB = 0;

      const repoA = new ObservationRepository({
        db: { query: async () => { queryCountRepoA++; return { rows: [{ id: 101 }] }; } }
      });
      const repoB = new ObservationRepository({
        db: { query: async () => { queryCountRepoB++; return { rows: [{ id: 202 }] }; } }
      });

      const idA = await repoA.getOrCreateCitizenSource();
      assert.equal(idA, '101');
      assert.equal(queryCountRepoA, 1);
      assert.equal(queryCountRepoB, 0, 'Repo B must not be queried when Repo A resolves');

      const idB = await repoB.getOrCreateCitizenSource();
      assert.equal(idB, '202');
      assert.equal(queryCountRepoB, 1);
    });
  });

  describe('Structural Assessment Engine Adapter & Runtime Validation', () => {
    const fixedRef = new Date('2026-10-25T12:00:00.000Z');

    it('adaptStructuralAssessment should correctly reconcile Pratik engine output with database schema', () => {
      const rawEngineOutput = {
        validityStatus: 'passed_structural_checks',
        qualityScore: 0.85,
        flags: ['uncertain_location'],
        reasonCodes: ['LOCATION_ACCURACY_OVER_200M'],
        checks: { location: { accuracyM: 250 } },
        assessedAt: '2026-10-25T12:00:00.000Z'
      };

      const cutoffTime = new Date('2026-10-25T11:59:50.000Z');
      const adapted = adaptStructuralAssessment(rawEngineOutput, cutoffTime, '0.1.0');

      assert.equal(adapted.validityStatus, 'passed_structural_checks');
      assert.equal(adapted.qualityScore, 0.85);
      assert.equal(adapted.policyVersion, '0.1.0');
      assert.equal(adapted.assessedAt, '2026-10-25T12:00:00.000Z');
      assert.equal(adapted.evidenceCutoffAt, '2026-10-25T11:59:50.000Z');
      assert.deepEqual(adapted.flags, ['uncertain_location']);
      assert.deepEqual(adapted.reasonCodes, ['LOCATION_ACCURACY_OVER_200M']);
      assert.deepEqual(adapted.checks, { location: { accuracyM: 250 } });
    });

    it('adaptStructuralAssessment should throw 502 when engine output violates schema (e.g. invalid status)', () => {
      const badOutput = {
        validityStatus: 'INVALID_STATUS_STRING',
        qualityScore: 1.0,
        flags: [],
        reasonCodes: [],
        checks: {},
        assessedAt: '2026-10-25T12:00:00.000Z'
      };

      assert.throws(
        () => adaptStructuralAssessment(badOutput, fixedRef),
        (err) => {
          assert.equal(err.code, 'INVALID_ASSESSMENT_RESULT');
          assert.equal(err.statusCode, 502);
          return true;
        }
      );
    });

    it('adaptStructuralAssessment should throw 502 when qualityScore is out of bounds', () => {
      const badOutput = {
        validityStatus: 'passed_structural_checks',
        qualityScore: 1.5,
        flags: [],
        reasonCodes: [],
        checks: {},
        assessedAt: '2026-10-25T12:00:00.000Z'
      };

      assert.throws(
        () => adaptStructuralAssessment(badOutput, fixedRef),
        (err) => {
          assert.equal(err.code, 'INVALID_ASSESSMENT_RESULT');
          assert.equal(err.statusCode, 502);
          return true;
        }
      );
    });

    it('evaluateStructuralValidity should throw 502 when engine throws unhandled exception', () => {
      setStructuralAssessmentEngine(() => {
        throw new Error('Unexpected internal engine runtime failure');
      });

      assert.throws(
        () => evaluateStructuralValidity(samplePayload, fixedRef),
        (err) => {
          assert.equal(err.code, 'ASSESSMENT_EVALUATION_FAILED');
          assert.equal(err.statusCode, 502);
          assert.ok(err.message.includes('Unexpected internal engine runtime failure'));
          return true;
        }
      );
    });

    it('evaluateStructuralValidity should throw 503 when engine is reset to null (fail-closed)', () => {
      resetStructuralAssessmentEngine();

      assert.throws(
        () => evaluateStructuralValidity(samplePayload, fixedRef),
        (err) => {
          assert.equal(err.code, 'ASSESSMENT_ENGINE_UNAVAILABLE');
          assert.equal(err.statusCode, 503);
          return true;
        }
      );
    });

    it('production engine integration: should evaluate sample payload using Pratik real engine', () => {
      restoreProductionAssessmentEngine();

      const result = evaluateStructuralValidity(samplePayload, fixedRef);
      assert.ok(result);
      assert.equal(typeof result.validityStatus, 'string');
      assert.ok(['passed_structural_checks', 'needs_review', 'rejected'].includes(result.validityStatus));
      assert.equal(result.policyVersion, '0.1.0');
      assert.equal(typeof result.qualityScore, 'number');
      assert.ok(result.qualityScore >= 0 && result.qualityScore <= 1);
      assert.equal(result.evidenceCutoffAt, fixedRef.toISOString());
      assert.ok(Array.isArray(result.flags));
      assert.ok(Array.isArray(result.reasonCodes));
      assert.equal(typeof result.checks, 'object');
    });
  });
  describe('Observation Deletion & Redaction (deleteObservation & redactObservation)', () => {
    it('should throw UNAUTHORIZED if neither session ID nor admin is provided', async () => {
      const service = new ObservationService();
      await assert.rejects(
        () => service.deleteObservation('101', null, false),
        (err) => {
          assert.equal(err.code, 'UNAUTHORIZED');
          assert.equal(err.statusCode, 401);
          return true;
        }
      );
    });

    it('should throw NOT_FOUND if observation does not exist', async () => {
      const mockRepo = {
        redactObservation: async () => ({ found: false, authorized: false, redacted: false })
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      await assert.rejects(
        () => service.deleteObservation('999', validSession, false),
        (err) => {
          assert.equal(err.code, 'NOT_FOUND');
          assert.equal(err.statusCode, 404);
          return true;
        }
      );
    });

    it('should throw FORBIDDEN if caller is not the owner and not admin', async () => {
      const mockRepo = {
        redactObservation: async () => ({ found: true, authorized: false, redacted: false })
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      await assert.rejects(
        () => service.deleteObservation('101', validSession, false),
        (err) => {
          assert.equal(err.code, 'FORBIDDEN');
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('should successfully soft-delete when caller is owner', async () => {
      const mockRepo = {
        redactObservation: async (id, reporterRef, isAdmin) => {
          assert.equal(id, '101');
          assert.ok(reporterRef);
          assert.equal(isAdmin, false);
          return { found: true, authorized: true, redacted: true, id: '101' };
        }
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      const res = await service.deleteObservation('101', validSession, false);
      assert.deepEqual(res, { id: '101', deleted: true });
    });

    it('should successfully soft-delete when caller is admin', async () => {
      const mockRepo = {
        redactObservation: async (id, reporterRef, isAdmin) => {
          assert.equal(id, '101');
          assert.equal(isAdmin, true);
          return { found: true, authorized: true, redacted: true, id: '101' };
        }
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      const res = await service.deleteObservation('101', null, true);
      assert.deepEqual(res, { id: '101', deleted: true });
    });

    it('ObservationRepository.redactObservation: handles non-existent record, already redacted, and successful redaction', async () => {
      // 1. Non-existent record
      const repo1 = new ObservationRepository({
        query: async () => ({ rows: [] })
      });
      const res1 = await repo1.redactObservation('999', 'ref123', false);
      assert.equal(res1.found, false);
      assert.equal(res1.redacted, false);

      // 2. Already redacted
      const repo2 = new ObservationRepository({
        query: async (sql) => {
          if (sql.includes('SELECT id, reporter_ref, redacted_at')) {
            return { rows: [{ id: '101', reporter_ref: 'ref123', redacted_at: new Date() }] };
          }
          return { rows: [] };
        }
      });
      const res2 = await repo2.redactObservation('101', 'ref123', false);
      assert.equal(res2.found, true);
      assert.equal(res2.authorized, true);
      assert.equal(res2.alreadyRedacted, true);

      // 3. Unauthorized caller
      const repo3 = new ObservationRepository({
        query: async (sql) => {
          if (sql.includes('SELECT id, reporter_ref, redacted_at')) {
            return { rows: [{ id: '101', reporter_ref: 'owner_ref', redacted_at: null }] };
          }
          return { rows: [] };
        }
      });
      const res3 = await repo3.redactObservation('101', 'different_ref', false);
      assert.equal(res3.found, true);
      assert.equal(res3.authorized, false);
      assert.equal(res3.redacted, false);

      // 4. Authorized owner caller
      const repo4 = new ObservationRepository({
        query: async (sql) => {
          if (sql.includes('SELECT id, reporter_ref, redacted_at')) {
            return { rows: [{ id: '101', reporter_ref: 'owner_ref', redacted_at: null }] };
          }
          if (sql.includes('UPDATE observations')) {
            return { rows: [{ id: '101', redacted_at: new Date() }] };
          }
          return { rows: [] };
        }
      });
      const res4 = await repo4.redactObservation('101', 'owner_ref', false);
      assert.equal(res4.found, true);
      assert.equal(res4.authorized, true);
      assert.equal(res4.redacted, true);
    });
  });
  describe('Observation Description Update (updateObservation)', () => {
    it('should throw UNAUTHORIZED if neither session ID nor admin is provided for update', async () => {
      const service = new ObservationService();
      await assert.rejects(
        () => service.updateObservation('101', { description: 'Updated' }, null, false),
        (err) => {
          assert.equal(err.code, 'UNAUTHORIZED');
          assert.equal(err.statusCode, 401);
          return true;
        }
      );
    });

    it('should throw NOT_FOUND if observation does not exist for update', async () => {
      const mockRepo = {
        updateObservation: async () => ({ found: false, authorized: false, observation: null })
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      await assert.rejects(
        () => service.updateObservation('999', { description: 'Updated' }, validSession, false),
        (err) => {
          assert.equal(err.code, 'NOT_FOUND');
          assert.equal(err.statusCode, 404);
          return true;
        }
      );
    });

    it('should throw FORBIDDEN if caller is not the owner and not admin for update', async () => {
      const mockRepo = {
        updateObservation: async () => ({ found: true, authorized: false, observation: null })
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      await assert.rejects(
        () => service.updateObservation('101', { description: 'Updated' }, validSession, false),
        (err) => {
          assert.equal(err.code, 'FORBIDDEN');
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('should successfully update observation description when caller is owner', async () => {
      const mockRepo = {
        updateObservation: async (id, data, reporterRef, isAdmin) => {
          assert.equal(id, '101');
          assert.ok(reporterRef);
          assert.equal(isAdmin, false);
          return { found: true, authorized: true, observation: { id: '101', description: data.description } };
        }
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      const res = await service.updateObservation('101', { description: 'Updated by owner' }, validSession, false);
      assert.deepEqual(res, { id: '101', description: 'Updated by owner' });
    });

    it('should successfully update observation description when caller is admin', async () => {
      const mockRepo = {
        updateObservation: async (id, data, reporterRef, isAdmin) => {
          assert.equal(id, '101');
          assert.equal(isAdmin, true);
          return { found: true, authorized: true, observation: { id: '101', description: data.description } };
        }
      };
      const service = new ObservationService({ observationRepository: mockRepo });
      const res = await service.updateObservation('101', { description: 'Updated by admin' }, null, true);
      assert.deepEqual(res, { id: '101', description: 'Updated by admin' });
    });

    it('ObservationRepository.updateObservation: handles non-existent record, unauthorized, and successful update', async () => {
      // 1. Non-existent record
      const repo1 = new ObservationRepository({
        query: async () => ({ rows: [] })
      });
      const res1 = await repo1.updateObservation('999', { description: 'Test' }, 'ref123', false);
      assert.equal(res1.found, false);

      // 2. Unauthorized caller
      const repo2 = new ObservationRepository({
        query: async (sql) => {
          if (sql.includes('SELECT id, reporter_ref, redacted_at')) {
            return { rows: [{ id: '101', reporter_ref: 'owner_ref', redacted_at: null }] };
          }
          return { rows: [] };
        }
      });
      const res2 = await repo2.updateObservation('101', { description: 'Test' }, 'different_ref', false);
      assert.equal(res2.found, true);
      assert.equal(res2.authorized, false);

      // 3. Authorized caller
      const repo3 = new ObservationRepository({
        query: async (sql) => {
          if (sql.includes('SELECT id, reporter_ref, redacted_at')) {
            return { rows: [{ id: '101', reporter_ref: 'owner_ref', redacted_at: null }] };
          }
          if (sql.includes('UPDATE observations')) {
            return { rows: [{
              id: '101',
              source_id: '1',
              study_area_id: '1',
              data_origin: 'live',
              observation_type: 'flood_report',
              description: 'Updated description',
              reported_severity: 'high',
              observed_at: new Date(),
              received_at: new Date(),
              available_at: new Date(),
              latitude: 18.5204,
              longitude: 73.8567,
              location_method: 'gps'
            }] };
          }
          return { rows: [] };
        }
      });
      const res3 = await repo3.updateObservation('101', { description: 'Updated description' }, 'owner_ref', false);
      assert.equal(res3.found, true);
      assert.equal(res3.authorized, true);
      assert.equal(res3.observation.description, 'Updated description');
    });
  });
});

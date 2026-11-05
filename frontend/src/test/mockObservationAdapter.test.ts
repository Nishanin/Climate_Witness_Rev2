import { describe, it, expect, beforeEach } from 'vitest';
import {
  mockCreateObservation,
  mockGetObservations,
  mockGetObservationById,
  resetMockObservationState,
  setSimulatedFailureMode
} from '../api/mockObservationAdapter';
import type { CreateObservationPayload } from '../api/types';
import { generateIdempotencyKey } from '../utils/session';
import { ApiClientError } from '../api/client';

describe('Isolated Mock Observation Adapter (Milestone 3A)', () => {
  beforeEach(() => {
    resetMockObservationState();
  });

  const validPayload: CreateObservationPayload = {
    observationType: 'flood_report',
    description: 'Road waterlogged up to ankle level on Karve Road',
    reportedSeverity: 'moderate',
    observedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    location: {
      latitude: 18.5028,
      longitude: 73.8180,
      accuracyM: 10,
      method: 'gps'
    }
  };

  it('submits a valid citizen observation and returns 201 Created format with assessment', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const sessionId = 'session-test-01';

    const res = await mockCreateObservation(validPayload, { idempotencyKey, sessionId });

    expect(res.data).toBeDefined();
    expect(res.data.id).toMatch(/^obs-pmc-/);
    expect(res.data.observationType).toBe('flood_report');
    expect(res.data.dataOrigin).toBe('synthetic');
    expect(res.data.dataOrigin).not.toBe('live');
    expect(res.idempotentReplay).toBe(false);
    expect(res.data.location.latitude).toBe(18.5028);
    expect(res.data.assessment).toBeDefined();
    expect(res.data.assessment?.validityStatus).toBe('passed_structural_checks');
    expect(res.data.assessment?.policyVersion).toBe('v1.0.0');
    expect(res.data.assessment?.qualityScore).toBeGreaterThan(0);
  });

  it('performs idempotent replay (200 OK) when same idempotency key and payload are resent', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const sessionId = 'session-test-02';

    // First submission
    const res1 = await mockCreateObservation(validPayload, { idempotencyKey, sessionId });
    expect(res1.idempotentReplay).toBe(false);

    // Replay with identical payload and same idempotency key
    const res2 = await mockCreateObservation(validPayload, { idempotencyKey, sessionId });
    expect(res2.idempotentReplay).toBe(true);
    expect(res2.data.id).toBe(res1.data.id);
  });

  it('rejects with 409 Conflict when same idempotency key is reused with modified payload', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const sessionId = 'session-test-03';

    await mockCreateObservation(validPayload, { idempotencyKey, sessionId });

    const alteredPayload: CreateObservationPayload = {
      ...validPayload,
      reportedSeverity: 'critical' // modified field
    };

    await expect(
      mockCreateObservation(alteredPayload, { idempotencyKey, sessionId })
    ).rejects.toThrowError(ApiClientError);

    try {
      await mockCreateObservation(alteredPayload, { idempotencyKey, sessionId });
    } catch (err: any) {
      expect(err.status).toBe(409);
      expect(err.code).toBe('IDEMPOTENCY_KEY_REUSED');
    }
  });

  it('rejects with 422 Unprocessable Entity when location is outside PMC study area', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const sessionId = 'session-test-04';

    const outsidePayload: CreateObservationPayload = {
      ...validPayload,
      location: {
        latitude: 19.0760, // Mumbai coordinates (outside PMC Pune)
        longitude: 72.8777,
        method: 'pin_drop'
      }
    };

    try {
      await mockCreateObservation(outsidePayload, { idempotencyKey, sessionId });
      expect.unreachable('Should have failed validation');
    } catch (err: any) {
      expect(err.status).toBe(422);
      expect(err.code).toBe('OUTSIDE_STUDY_AREA');
    }
  });

  it('rejects with 422 when timestamp is >5 minutes in future', async () => {
    const idempotencyKey = generateIdempotencyKey();
    const sessionId = 'session-test-05';

    const futurePayload: CreateObservationPayload = {
      ...validPayload,
      observedAt: new Date(Date.now() + 15 * 60 * 1000).toISOString() // 15 min in future
    };

    try {
      await mockCreateObservation(futurePayload, { idempotencyKey, sessionId });
      expect.unreachable('Should have failed validation');
    } catch (err: any) {
      expect(err.status).toBe(422);
      expect(err.code).toBe('TIME_POLICY_VIOLATION');
      expect(err.message).toContain('future');
    }
  });

  it('rejects with 422 when timestamp is older than 48 hours', async () => {
    const idempotencyKey = generateIdempotencyKey();

    const stalePayload: CreateObservationPayload = {
      ...validPayload,
      observedAt: new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString() // 49 hours in past
    };

    try {
      await mockCreateObservation(stalePayload, { idempotencyKey });
      expect.unreachable('Should have failed 48-hour stale check');
    } catch (err: any) {
      expect(err.status).toBe(422);
      expect(err.code).toBe('TIME_POLICY_VIOLATION');
      expect(err.message).toContain('48 hours');
    }
  });

  it('simulates network failure when failure mode is enabled', async () => {
    setSimulatedFailureMode('network');
    const idempotencyKey = generateIdempotencyKey();

    await expect(
      mockCreateObservation(validPayload, { idempotencyKey })
    ).rejects.toThrowError(/Network connection failed/);
  });

  it('lists observations in JSON and GeoJSON formats with cursor pagination metadata', async () => {
    const listRes = await mockGetObservations({ limit: 10 });
    expect('data' in listRes).toBe(true);
    if ('data' in listRes && listRes.meta) {
      expect(listRes.data.length).toBeGreaterThan(0);
      expect(listRes.meta?.pagination).toBeDefined();
      expect(listRes.meta.pagination?.total).toBeGreaterThan(0);
      expect(listRes.meta.pagination?.limit).toBe(10);
    }

    const geoRes = await mockGetObservations({ format: 'geojson' });
    expect('type' in geoRes && geoRes.type).toBe('FeatureCollection');
    if ('type' in geoRes) {
      expect(geoRes.features.length).toBeGreaterThan(0);
      expect(geoRes.features[0].geometry.type).toBe('Point');
      expect(geoRes.meta?.pagination).toBeDefined();
    }
  });

  it('fetches observation detail by id and returns 404 for missing records', async () => {
    const detail = await mockGetObservationById('obs-pmc-001');
    expect(detail.data.id).toBe('obs-pmc-001');
    expect(detail.data.assessment?.policyVersion).toBe('v1.0.0');

    await expect(
      mockGetObservationById('obs-missing-999')
    ).rejects.toThrow(ApiClientError);

    try {
      await mockGetObservationById('obs-missing-999');
    } catch (err: any) {
      expect(err.status).toBe(404);
      expect(err.code).toBe('NOT_FOUND');
    }
  });
});

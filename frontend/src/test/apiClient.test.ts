import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  apiClient,
  API_BASE_URL,
  ApiClientError,
  isObservationMockActive,
  setObservationMockMode
} from '../api/client';
import {
  mockHealthResponse,
  mockReadinessReadyResponse,
  mockReadinessDegradedResponse,
  mockStudyAreaListResponse,
  mockRainfallResponse
} from './fixtures/mockApiData';
import type { CreateObservationPayload } from '../api/types';

describe('Centralized Typed API Client (apiClient)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('getHealth should return 200 OK liveness response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockHealthResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-test-health-1' }
      })
    );

    const result = await apiClient.getHealth();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('climate-witness-backend');
    expect(result.version).toBe('0.1.0');
    expect(result.uptimeSeconds).toBe(120);
  });

  it('getReadiness should return 200 OK when DB and PostGIS are healthy', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockReadinessReadyResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-test-ready-1' }
      })
    );

    const result = await apiClient.getReadiness();
    expect(result.status).toBe('ready');
    expect(result.dependencies.database.status).toBe('connected');
    expect(result.dependencies.postgis.status).toBe('available');
    expect(result.dependencies.postgis.version).toBe('3.3.2');
  });

  it('getReadiness should handle 503 Service Unavailable when PostGIS or DB is degraded', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockReadinessDegradedResponse), {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-test-ready-degraded' }
      })
    );

    await expect(apiClient.getReadiness()).rejects.toThrow(ApiClientError);
  });

  it('getStudyAreas should return list of active study areas', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockStudyAreaListResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const result = await apiClient.getStudyAreas({ active: true });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].name).toBe('PMC_Pune');
    expect(result.data[0].configuration.boundaryStatus).toBe('provisional_historical_core');
    expect(result.meta.count).toBe(1);
  });

  it('getRainfall should return environmental observations and synthetic metadata', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockRainfallResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const result = await apiClient.getRainfall({ limit: 10 });
    expect(result.data).toHaveLength(2);
    expect(result.data[0].dataOrigin).toBe('synthetic');
    expect(result.meta.provenanceStatus).toBe('unverified_synthetic_fixture');
    expect(result.meta.nominalResolution).toContain('0.1 degree');
  });

  it('should parse centralized error envelope and surface requestId and details', async () => {
    const errorBody = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload or parameters',
        requestId: 'req-error-uuid-999',
        details: [{ path: 'bbox', message: 'Invalid bounds' }]
      }
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(errorBody), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-error-uuid-999' }
      })
    );

    try {
      await apiClient.getStudyArea('non_existent');
      expect.fail('Should have thrown ApiClientError');
    } catch (err: any) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect(err.status).toBe(400);
      expect(err.code).toBe('VALIDATION_ERROR');
      expect(err.requestId).toBe('req-error-uuid-999');
      expect(err.details).toEqual([{ path: 'bbox', message: 'Invalid bounds' }]);
    }
  });

  it('should handle network connection errors gracefully without crashing', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Failed to fetch'));

    try {
      await apiClient.getHealth();
      expect.fail('Should have thrown ApiClientError');
    } catch (err: any) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect(err.code).toBe('NETWORK_ERROR');
      expect(err.message).toBe('Failed to fetch');
    }
  });

  describe('Milestone 3A Citizen Observation Contract Tests (Phase 7)', () => {
    const samplePayload: CreateObservationPayload = {
      observationType: 'flood_report',
      description: 'Water accumulation across roadway',
      reportedSeverity: 'moderate',
      observedAt: '2026-10-25T14:30:00.000Z',
      location: {
        latitude: 18.5204,
        longitude: 73.8567,
        accuracyM: 12.5,
        method: 'gps'
      }
    };

    const sampleBackendObservation = {
      id: 'obs-backend-101',
      sourceId: 'src-1',
      studyAreaId: 'study-pmc-1',
      spatialUnitId: 'pmc_500m_c758_r4096',
      dataOrigin: 'live',
      observationType: 'flood_report',
      description: 'Water accumulation across roadway',
      reportedSeverity: 'moderate',
      observedAt: '2026-10-25T14:30:00.000Z',
      receivedAt: '2026-10-25T14:31:00.000Z',
      availableAt: '2026-10-25T14:31:00.000Z',
      location: {
        latitude: 18.5204,
        longitude: 73.8567,
        accuracyM: 12.5,
        method: 'gps'
      },
      assessment: {
        validityStatus: 'passed_structural_checks',
        policyVersion: 'v1.0.0',
        qualityScore: 0.95,
        flags: [],
        reasonCodes: [],
        assessedAt: '2026-10-25T14:31:01.000Z'
      }
    };

    // 1. Valid observation creation
    it('1. valid observation creation calls POST /observations with clean data', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 201,
          headers: {
            'Content-Type': 'application/json',
            'Location': '/api/v1/observations/obs-backend-101'
          }
        })
      );

      const res = await apiClient.createObservation(samplePayload, {
        idempotencyKey: '7c86a674-6b94-4d8e-9f33-66f6426466f1',
        sessionId: '550e8400-e29b-41d4-a716-446655440000',
        useMock: false
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(res.data.id).toBe('obs-backend-101');
      expect(res.data.assessment?.validityStatus).toBe('passed_structural_checks');
    });

    // 2. Required headers
    it('2. sends required headers: Content-Type, Idempotency-Key, and X-Session-ID', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      await apiClient.createObservation(samplePayload, {
        idempotencyKey: 'idemp-uuid-1234',
        sessionId: 'session-uuid-5678',
        useMock: false
      });

      const callArgs = fetchSpy.mock.calls[0];
      const headers = (callArgs[1]?.headers as Record<string, string>) || {};
      expect(headers['Content-Type']).toBe('application/json');
      expect(headers['Idempotency-Key']).toBe('idemp-uuid-1234');
      expect(headers['X-Session-ID']).toBe('session-uuid-5678');
    });

    // 3. Absence of authoritative fields in POST payload
    it('3. strictly excludes authoritative fields from POST request body', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      // Attempt to pass malicious/prohibited authoritative fields
      const dirtyPayload: any = {
        ...samplePayload,
        sourceId: 'malicious-source',
        reporterRef: 'forged-ref',
        spatialUnitId: 'hacked-unit',
        dataOrigin: 'live',
        receivedAt: '2020-01-01T00:00:00Z',
        availableAt: '2020-01-01T00:00:00Z',
        requestHash: 'fake-hash'
      };

      await apiClient.createObservation(dirtyPayload, {
        idempotencyKey: 'idemp-uuid-test',
        sessionId: 'session-uuid-test',
        useMock: false
      });

      const sentBody = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
      expect(sentBody.sourceId).toBeUndefined();
      expect(sentBody.reporterRef).toBeUndefined();
      expect(sentBody.spatialUnitId).toBeUndefined();
      expect(sentBody.dataOrigin).toBeUndefined();
      expect(sentBody.receivedAt).toBeUndefined();
      expect(sentBody.availableAt).toBeUndefined();
      expect(sentBody.requestHash).toBeUndefined();
      expect(sentBody.observationType).toBe('flood_report');
    });

    // 4. 201 creation response parsing
    it('4. handles 201 creation response and extracts Location header', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 201,
          headers: {
            'Content-Type': 'application/json',
            'Location': '/api/v1/observations/obs-backend-101'
          }
        })
      );

      const res = await apiClient.createObservation(samplePayload, {
        idempotencyKey: 'idemp-uuid-1',
        useMock: false
      });

      expect(res.idempotentReplay).toBeFalsy();
      expect(res.locationHeader).toBe('/api/v1/observations/obs-backend-101');
    });

    // 5. 200 idempotent replay
    it('5. handles 200 idempotent replay and reads Idempotent-Replay: true header', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Idempotent-Replay': 'true'
          }
        })
      );

      const res = await apiClient.createObservation(samplePayload, {
        idempotencyKey: 'idemp-uuid-replay',
        useMock: false
      });

      expect(res.idempotentReplay).toBe(true);
      expect(res.data.id).toBe('obs-backend-101');
    });

    // 6. 409 changed-payload conflict
    it('6. throws ApiClientError with code IDEMPOTENCY_KEY_REUSED on 409 Conflict', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'Idempotency key previously used with different payload',
              requestId: 'req-409'
            }
          }),
          {
            status: 409,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      );

      try {
        await apiClient.createObservation(samplePayload, {
          idempotencyKey: 'conflict-key',
          useMock: false
        });
        expect.fail('Should have thrown 409 error');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ApiClientError);
        expect(err.status).toBe(409);
        expect(err.code).toBe('IDEMPOTENCY_KEY_REUSED');
      }
    });

    // 7. 400 validation errors
    it('7. parses 400 validation errors and surfaces details array', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid coordinate values',
              details: [{ path: 'location.latitude', message: 'Latitude out of range' }]
            }
          }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      );

      try {
        await apiClient.createObservation(samplePayload, {
          idempotencyKey: 'val-err-key',
          useMock: false
        });
        expect.fail('Should have thrown 400 error');
      } catch (err: any) {
        expect(err.status).toBe(400);
        expect(err.code).toBe('VALIDATION_ERROR');
        expect(err.details).toEqual([{ path: 'location.latitude', message: 'Latitude out of range' }]);
      }
    });

    // 8. 422 spatial validation errors
    it('8. parses 422 OUTSIDE_STUDY_AREA spatial containment errors', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'OUTSIDE_STUDY_AREA',
              message: 'Location outside PMC study area boundary'
            }
          }),
          {
            status: 422,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      );

      try {
        await apiClient.createObservation(samplePayload, {
          idempotencyKey: 'outside-key',
          useMock: false
        });
        expect.fail('Should have thrown 422 error');
      } catch (err: any) {
        expect(err.status).toBe(422);
        expect(err.code).toBe('OUTSIDE_STUDY_AREA');
      }
    });

    // 9. 502/503 assessment errors
    it('9. handles 502/503 upstream assessment service failures', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Automated evidence assessment engine offline'
            }
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      );

      try {
        await apiClient.createObservation(samplePayload, {
          idempotencyKey: 'err-503-key',
          useMock: false
        });
        expect.fail('Should have thrown 503 error');
      } catch (err: any) {
        expect(err.status).toBe(503);
        expect(err.code).toBe('SERVICE_UNAVAILABLE');
      }
    });

    // 10. GET collection filters
    it('10. passes collection query filters and serializes bbox in minLon,minLat,maxLon,maxLat order', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [sampleBackendObservation],
            meta: {
              pagination: { total: 1, limit: 100, cursor: null, hasMore: false }
            }
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      );

      await apiClient.getObservations({
        from: '2026-10-25T00:00:00Z',
        to: '2026-10-26T00:00:00Z',
        asOf: '2026-10-25T12:00:00Z',
        limit: 300, // exceeds max 200, should be clamped to 200
        bbox: [73.75, 18.42, 73.98, 18.62], // [minLon, minLat, maxLon, maxLat]
        useMock: false
      });

      const calledUrl = fetchSpy.mock.calls[0][0] as string;
      expect(calledUrl).toContain('limit=200'); // Clamped
      expect(calledUrl).toContain('bbox=73.75%2C18.42%2C73.98%2C18.62'); // Formatted in minLon,minLat,maxLon,maxLat order
      expect(calledUrl).toContain('from=2026-10-25T00%3A00%3A00Z');
      expect(calledUrl).toContain('to=2026-10-26T00%3A00%3A00Z');
    });

    // 11. Opaque cursor pass-through
    it('11. passes opaque cursor unchanged in query string', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [],
            meta: { pagination: { total: 0, limit: 50, cursor: null, hasMore: false } }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const opaqueCursor = 'cursor_eyJhdnZfdGltZSI6IjIwMjYtMTAtMjUifQ==';
      await apiClient.getObservations({
        cursor: opaqueCursor,
        useMock: false
      });

      const calledUrl = fetchSpy.mock.calls[0][0] as string;
      expect(calledUrl).toContain(`cursor=${encodeURIComponent(opaqueCursor)}`);
    });

    // 12. GET detail success
    it('12. getObservationById fetches single observation record successfully', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const res = await apiClient.getObservationById('obs-backend-101', { useMock: false });
      expect(res.data.id).toBe('obs-backend-101');
      expect(res.data.assessment?.policyVersion).toBe('v1.0.0');
    });

    // 13. GET detail 404
    it('13. getObservationById throws 404 NOT_FOUND when observation is missing', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'NOT_FOUND',
              message: 'Observation obs-nonexistent not found'
            }
          }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      );

      try {
        await apiClient.getObservationById('obs-nonexistent', { useMock: false });
        expect.fail('Should have thrown 404');
      } catch (err: any) {
        expect(err.status).toBe(404);
        expect(err.code).toBe('NOT_FOUND');
      }
    });

    // 14. Optional accuracyM for manual pin submissions
    it('14. supports optional accuracyM as null for manual pin submissions', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const pinPayload: CreateObservationPayload = {
        observationType: 'road_condition',
        description: 'Road submerged',
        reportedSeverity: 'high',
        observedAt: '2026-10-25T14:30:00.000Z',
        location: {
          latitude: 18.5185,
          longitude: 73.8402,
          accuracyM: null,
          method: 'pin_drop'
        }
      };

      await apiClient.createObservation(pinPayload, {
        idempotencyKey: 'idemp-pin-test',
        useMock: false
      });

      const body = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
      expect(body.location.method).toBe('pin_drop');
      expect(body.location.accuracyM).toBeNull();
    });

    // 15. UTC timestamp serialization
    it('15. ensures observedAt timestamp is transmitted in UTC ISO 8601 format', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: sampleBackendObservation }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      await apiClient.createObservation(samplePayload, {
        idempotencyKey: 'idemp-utc-test',
        useMock: false
      });

      const body = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
      expect(body.observedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/);
    });

    // 16. Mock provenance
    it('16. mock observation returns synthetic dataOrigin without claiming live status', async () => {
      const freshPayload = { ...samplePayload, observedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
      const res = await apiClient.createObservation(freshPayload, {
        idempotencyKey: 'idemp-mock-prov-test',
        useMock: true
      });

      expect(res.data.dataOrigin).toBe('synthetic');
      expect(res.data.dataOrigin).not.toBe('live');
      expect(res.data.assessment).toBeDefined();
      expect(res.data.assessment?.validityStatus).toBe('passed_structural_checks');
    });
  });

  describe('Mock Provenance and Production Safety Guards', () => {
    it('isObservationMockActive strictly returns false in production even if VITE_USE_MOCK_OBSERVATIONS=true', () => {
      const originalProd = import.meta.env.PROD;
      const originalEnv = import.meta.env.VITE_USE_MOCK_OBSERVATIONS;

      try {
        (import.meta.env as any).PROD = true;
        (import.meta.env as any).VITE_USE_MOCK_OBSERVATIONS = 'true';

        expect(isObservationMockActive()).toBe(false);
      } finally {
        (import.meta.env as any).PROD = originalProd;
        (import.meta.env as any).VITE_USE_MOCK_OBSERVATIONS = originalEnv;
        setObservationMockMode(null);
      }
    });

    it('development mock configuration can be toggled and defaults to active in dev', () => {
      const originalProd = import.meta.env.PROD;

      try {
        (import.meta.env as any).PROD = false;

        setObservationMockMode(true);
        expect(isObservationMockActive()).toBe(true);

        setObservationMockMode(false);
        expect(isObservationMockActive()).toBe(false);

        setObservationMockMode(null);
        expect(typeof isObservationMockActive()).toBe('boolean');
      } finally {
        (import.meta.env as any).PROD = originalProd;
        setObservationMockMode(null);
      }
    });

    it('real API failures remain visible to caller and NEVER fall back to mock success', async () => {
      setObservationMockMode(false);

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
        new Error('Connection refused: Backend server is offline')
      );

      const payload = {
        observationType: 'flood_report' as const,
        description: 'Test street flooding',
        reportedSeverity: 'moderate' as const,
        observedAt: new Date().toISOString(),
        location: {
          latitude: 18.5135,
          longitude: 73.8475,
          method: 'gps' as const
        }
      };

      await expect(
        apiClient.createObservation(payload, {
          idempotencyKey: 'idemp-test-error-1',
          sessionId: 'session-test-error-1',
          useMock: false
        })
      ).rejects.toThrow(ApiClientError);

      expect(fetchSpy).toHaveBeenCalledTimes(1);

      fetchSpy.mockRejectedValueOnce(new Error('Gateway Timeout 504'));

      await expect(
        apiClient.getObservations({ useMock: false })
      ).rejects.toThrow(ApiClientError);

      setObservationMockMode(null);
    });

    it('interpretReport should send POST to /ai/interpret-report with Content-Type application/json', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({
          data: {
            status: 'completed',
            modelId: 'model_01m6s18yd1pk9sze',
            interpretation: {
              summary: 'Water accumulation on roadway',
              reported_condition: 'water_accumulation',
              reported_impact: null,
              reported_time: null,
              missing_information: [],
              requires_human_review: false
            },
            disclaimer: 'test disclaimer',
            latencyMs: 120,
            timestamp: new Date().toISOString()
          }
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const payload = {
        description: 'Water is collecting on a residential road.',
        observationId: 'obs-pmc-001'
      };

      const result = await apiClient.interpretReport(payload);
      expect(result.data.status).toBe('completed');
      expect(result.data.modelId).toBe('model_01m6s18yd1pk9sze');

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, requestInit] = fetchSpy.mock.calls[0];
      expect(url).toContain('/ai/interpret-report');
      expect(requestInit?.method).toBe('POST');
      expect((requestInit?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
      expect(JSON.parse(requestInit?.body as string)).toEqual(payload);
    });

    it('getAiStatus should send GET to /ai/status', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({
          data: {
            enabled: true,
            modelConfigured: true,
            modelId: 'model_01m6s18yd1pk9sze',
            apiUrl: 'https://api.nugen.in/api/v3/inference/chat/completions',
            timeoutMs: 30000,
            maxTokens: 500
          }
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const result = await apiClient.getAiStatus();
      expect(result.data.enabled).toBe(true);
      expect(result.data.modelId).toBe('model_01m6s18yd1pk9sze');

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toContain('/ai/status');
    });
  });
  describe('Observation Deletion (deleteObservation)', () => {
    it('deleteObservation sends DELETE to /observations/:id with X-Session-ID and X-Admin-Role', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 'obs-test-101', deleted: true } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const result = await apiClient.deleteObservation('obs-test-101', {
        sessionId: 'test-session-uuid',
        isAdmin: true,
        useMock: false
      });

      expect(result.data.id).toBe('obs-test-101');
      expect(result.data.deleted).toBe(true);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, requestInit] = fetchSpy.mock.calls[0];
      expect(url).toContain('/observations/obs-test-101');
      expect(requestInit?.method).toBe('DELETE');
      expect((requestInit?.headers as Record<string, string>)['X-Session-ID']).toBe('test-session-uuid');
      expect((requestInit?.headers as Record<string, string>)['X-Admin-Role']).toBe('true');
    });

    it('deleteObservation with mock adapter deletes record from in-memory mock', async () => {
      setObservationMockMode(true);

      // Create an observation first in mock
      const created = await apiClient.createObservation({
        observationType: 'flood_report',
        reportedSeverity: 'moderate',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.5204, longitude: 73.8567, method: 'pin_drop' }
      }, { useMock: true });

      const newId = created.data.id;

      // Delete it
      const deleteRes = await apiClient.deleteObservation(newId, { useMock: true });
      expect(deleteRes.data.id).toBe(newId);
      expect(deleteRes.data.deleted).toBe(true);

      // Verify it's no longer found
      await expect(apiClient.getObservationById(newId, { useMock: true })).rejects.toThrow(ApiClientError);

      setObservationMockMode(null);
    });
  });
  describe('Observation Description Update (updateObservation)', () => {
    it('updateObservation sends PATCH to /observations/:id with X-Session-ID and JSON body', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 'obs-test-101', description: 'Updated text' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const result = await apiClient.updateObservation('obs-test-101', {
        description: 'Updated text'
      }, {
        sessionId: 'test-session-uuid',
        isAdmin: true,
        useMock: false
      });

      expect(result.data.id).toBe('obs-test-101');
      expect(result.data.description).toBe('Updated text');

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, requestInit] = fetchSpy.mock.calls[0];
      expect(url).toContain('/observations/obs-test-101');
      expect(requestInit?.method).toBe('PATCH');
      expect((requestInit?.headers as Record<string, string>)['X-Session-ID']).toBe('test-session-uuid');
      expect((requestInit?.headers as Record<string, string>)['X-Admin-Role']).toBe('true');
      expect(JSON.parse(requestInit?.body as string)).toEqual({ description: 'Updated text' });
    });

    it('updateObservation with mock adapter updates record description in-memory', async () => {
      setObservationMockMode(true);

      const created = await apiClient.createObservation({
        observationType: 'flood_report',
        reportedSeverity: 'moderate',
        description: 'Initial text',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.5204, longitude: 73.8567, method: 'pin_drop' }
      }, { useMock: true });

      const newId = created.data.id;

      // Update description
      const updated = await apiClient.updateObservation(newId, { description: 'Patched text' }, { useMock: true });
      expect(updated.data.description).toBe('Patched text');

      // Verify fetched detail reflects update
      const fetched = await apiClient.getObservationById(newId, { useMock: true });
      expect(fetched.data.description).toBe('Patched text');

      setObservationMockMode(null);
    });

    it('getSanitizedImageUrl normalizes opaque public UUID paths without duplicating /api/v1', () => {
      const uuid = '4631e709-b700-4608-9dd6-bf2b64047116';
      expect(apiClient.getSanitizedImageUrl(`/api/v1/images/${uuid}/sanitized`)).toBe(`${API_BASE_URL}/images/${uuid}/sanitized`);
      expect(apiClient.getSanitizedImageUrl(`images/${uuid}/sanitized`)).toBe(`${API_BASE_URL}/images/${uuid}/sanitized`);
      expect(apiClient.getSanitizedImageUrl(null)).toBe('');
    });
  });
});

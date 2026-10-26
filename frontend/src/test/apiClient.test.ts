import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiClient, ApiClientError } from '../api/client';
import {
  mockHealthResponse,
  mockReadinessReadyResponse,
  mockReadinessDegradedResponse,
  mockStudyAreaListResponse,
  mockRainfallResponse
} from './fixtures/mockApiData';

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
});

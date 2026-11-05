/**
 * Climate Witness Rev 2 — Centralized Typed API Client
 *
 * Configurable via VITE_API_BASE_URL (defaults to '/api/v1').
 * Propagates X-Request-Id and transforms server error envelopes into ApiClientError.
 * Milestone 3A: Strictly adheres to observation API contracts, idempotency headers, and cursor pagination.
 */

import type {
  HealthResponse,
  ReadinessResponse,
  StudyAreaListResponse,
  StudyAreaGeoJsonResponse,
  StudyArea,
  SpatialUnitsResponse,
  SpatialUnitsGeoJsonResponse,
  RainfallResponse,
  RainfallGeoJsonResponse,
  ApiErrorBody,
  CreateObservationPayload,
  CreateObservationResponse,
  ObservationListResponse,
  ObservationDetailResponse,
  ObservationGeoJsonResponse,
  GetObservationsOptions
} from './types';
import {
  mockCreateObservation,
  mockGetObservations,
  mockGetObservationById
} from './mockObservationAdapter';
import { getReporterSessionId } from '../utils/session';
import { formatBBox } from '../utils/geo';

// State flag for isolated observation mock during development
let mockObservationOverride: boolean | null = null;

export function setObservationMockMode(enabled: boolean | null): void {
  mockObservationOverride = enabled;
}

export function isObservationMockActive(): boolean {
  // In production builds, mock mode is strictly prohibited under all circumstances
  if (import.meta.env.PROD) {
    return false;
  }
  if (mockObservationOverride !== null) {
    return mockObservationOverride;
  }
  // In development, default to true until backend endpoints are mounted
  return import.meta.env.VITE_USE_MOCK_OBSERVATIONS !== 'false';
}

export class ApiClientError extends Error {
  public status: number;
  public code: string;
  public requestId?: string;
  public details?: unknown;

  constructor(status: number, code: string, message: string, requestId?: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

/**
 * Base URL resolution:
 * Uses import.meta.env.VITE_API_BASE_URL if set; otherwise falls back to '/api/v1'
 * (which proxies to backend port 3001 in development mode).
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

export interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  onResponse?: (res: Response) => void;
}

/**
 * Robust fetch wrapper handling timeouts, headers, and structured error envelopes.
 */
export async function apiFetch<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { timeoutMs = 15000, onResponse, ...fetchOptions } = options;
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        'Accept': 'application/json',
        ...(fetchOptions.headers || {})
      }
    });

    if (onResponse) {
      onResponse(res);
    }

    const requestIdHeader = res.headers.get('x-request-id') || undefined;
    const isReplayHeader =
      res.headers.get('idempotent-replay') === 'true' ||
      res.headers.get('Idempotent-Replay') === 'true';
    const locationHeader = res.headers.get('location') || res.headers.get('Location') || undefined;

    let body: any = null;
    const contentType = res.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        body = await res.json();
      } catch {
        throw new ApiClientError(
          res.status,
          'INVALID_JSON',
          `Failed to parse response JSON from ${endpoint}`,
          requestIdHeader
        );
      }
    } else {
      const text = await res.text();
      if (!res.ok) {
        throw new ApiClientError(
          res.status,
          'NON_JSON_ERROR',
          text || `HTTP ${res.status} ${res.statusText}`,
          requestIdHeader
        );
      }
      body = text;
    }

    if (!res.ok) {
      const errorPayload: ApiErrorBody['error'] | undefined = body?.error;
      const code = errorPayload?.code || (res.status === 409 ? 'IDEMPOTENCY_KEY_REUSED' : `HTTP_${res.status}`);
      const message = errorPayload?.message || res.statusText || 'An unexpected API error occurred';
      const requestId = errorPayload?.requestId || requestIdHeader;
      const details = errorPayload?.details;

      throw new ApiClientError(res.status, code, message, requestId, details);
    }

    if (typeof body === 'object' && body !== null) {
      if (isReplayHeader) {
        body.idempotentReplay = true;
      }
      if (locationHeader && !body.locationHeader) {
        body.locationHeader = locationHeader;
      }
    }

    return body as T;
  } catch (err: any) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    if (err.name === 'AbortError') {
      throw new ApiClientError(408, 'REQUEST_TIMEOUT', `Request to ${endpoint} timed out after ${timeoutMs}ms`);
    }
    throw new ApiClientError(0, 'NETWORK_ERROR', err.message || 'Network connection failed');
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Typed Endpoint Handlers
 */
export const apiClient = {
  /**
   * Process Liveness: GET /api/v1/health
   */
  async getHealth(): Promise<HealthResponse> {
    return apiFetch<HealthResponse>('/health');
  },

  /**
   * Dependency Readiness: GET /api/v1/ready
   */
  async getReadiness(): Promise<ReadinessResponse> {
    return apiFetch<ReadinessResponse>('/ready');
  },

  /**
   * Study Areas List: GET /api/v1/study-areas
   */
  async getStudyAreas(options: { active?: boolean; format?: 'json' } = {}): Promise<StudyAreaListResponse> {
    const params = new URLSearchParams();
    if (options.active !== undefined) params.append('active', String(options.active));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<StudyAreaListResponse>(`/study-areas${query}`);
  },

  /**
   * Study Areas GeoJSON: GET /api/v1/study-areas?format=geojson
   */
  async getStudyAreasGeoJson(options: { active?: boolean } = {}): Promise<StudyAreaGeoJsonResponse> {
    const params = new URLSearchParams({ format: 'geojson' });
    if (options.active !== undefined) params.append('active', String(options.active));
    return apiFetch<StudyAreaGeoJsonResponse>(`/study-areas?${params.toString()}`);
  },

  /**
   * Single Study Area: GET /api/v1/study-areas/:studyAreaId
   */
  async getStudyArea(studyAreaId: string): Promise<{ data: StudyArea }> {
    return apiFetch<{ data: StudyArea }>(`/study-areas/${encodeURIComponent(studyAreaId)}`);
  },

  /**
   * Spatial Units (Grid Cells): GET /api/v1/study-areas/:studyAreaId/spatial-units
   */
  async getSpatialUnits(
    studyAreaId: string,
    options: { limit?: number; offset?: number; bbox?: string; format?: 'json' } = {}
  ): Promise<SpatialUnitsResponse> {
    const params = new URLSearchParams();
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    if (options.bbox) params.append('bbox', options.bbox);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<SpatialUnitsResponse>(`/study-areas/${encodeURIComponent(studyAreaId)}/spatial-units${query}`);
  },

  /**
   * Spatial Units GeoJSON: GET /api/v1/study-areas/:studyAreaId/spatial-units?format=geojson
   */
  async getSpatialUnitsGeoJson(
    studyAreaId: string,
    options: { limit?: number; offset?: number; bbox?: string } = {}
  ): Promise<SpatialUnitsGeoJsonResponse> {
    const params = new URLSearchParams({ format: 'geojson' });
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    if (options.bbox) params.append('bbox', options.bbox);
    return apiFetch<SpatialUnitsGeoJsonResponse>(`/study-areas/${encodeURIComponent(studyAreaId)}/spatial-units?${params.toString()}`);
  },

  /**
   * Environmental Rainfall: GET /api/v1/rainfall
   */
  async getRainfall(
    options: {
      variable?: string;
      origin?: 'historical' | 'synthetic' | 'all' | string;
      from?: string;
      to?: string;
      asOf?: string;
      bbox?: string;
      limit?: number;
      offset?: number;
      format?: 'json';
    } = {}
  ): Promise<RainfallResponse> {
    const params = new URLSearchParams();
    if (options.variable) params.append('variable', options.variable);
    if (options.origin) params.append('origin', options.origin);
    if (options.from) params.append('from', options.from);
    if (options.to) params.append('to', options.to);
    if (options.asOf) params.append('asOf', options.asOf);
    if (options.bbox) params.append('bbox', options.bbox);
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<RainfallResponse>(`/rainfall${query}`);
  },

  /**
   * Environmental Rainfall GeoJSON: GET /api/v1/rainfall?format=geojson
   */
  async getRainfallGeoJson(
    options: {
      variable?: string;
      origin?: 'historical' | 'synthetic' | 'all' | string;
      from?: string;
      to?: string;
      asOf?: string;
      bbox?: string;
      limit?: number;
      offset?: number;
    } = {}
  ): Promise<RainfallGeoJsonResponse> {
    const params = new URLSearchParams({ format: 'geojson' });
    if (options.variable) params.append('variable', options.variable);
    if (options.origin) params.append('origin', options.origin);
    if (options.from) params.append('from', options.from);
    if (options.to) params.append('to', options.to);
    if (options.asOf) params.append('asOf', options.asOf);
    if (options.bbox) params.append('bbox', options.bbox);
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    return apiFetch<RainfallGeoJsonResponse>(`/rainfall?${params.toString()}`);
  },

  /**
   * Citizen Observation Ingestion: POST /api/v1/observations
   * Submits a new citizen ground observation adhering strictly to the contract:
   * - Mandatory 'Idempotency-Key' and 'X-Session-ID' headers
   * - Sends ONLY citizen-authorized fields (never sourceId, reporterRef, spatialUnitId, dataOrigin, etc.)
   * - Handles 201 (creation), 200 (idempotent replay via Idempotent-Replay header), 409 (IDEMPOTENCY_KEY_REUSED)
   */
  async createObservation(
    payload: CreateObservationPayload,
    options: {
      idempotencyKey: string;
      sessionId?: string;
      useMock?: boolean;
    }
  ): Promise<CreateObservationResponse> {
    const { idempotencyKey, sessionId = getReporterSessionId(), useMock } = options;
    const shouldMock = import.meta.env.PROD ? false : (useMock ?? isObservationMockActive());

    // Defensive sanitation: Strictly ensure only citizen-authorized fields are sent
    const sanitizedPayload: CreateObservationPayload = {
      observationType: payload.observationType,
      description: payload.description !== undefined ? payload.description : null,
      reportedSeverity: payload.reportedSeverity,
      observedAt: payload.observedAt,
      location: {
        latitude: payload.location.latitude,
        longitude: payload.location.longitude,
        accuracyM: payload.location.accuracyM ?? null,
        method: payload.location.method
      }
    };

    if (shouldMock) {
      return mockCreateObservation(sanitizedPayload, { idempotencyKey, sessionId });
    }

    let isReplay = false;
    let locationHdr: string | undefined;

    const result = await apiFetch<CreateObservationResponse>('/observations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        'X-Session-ID': sessionId
      },
      body: JSON.stringify(sanitizedPayload),
      onResponse: (res) => {
        isReplay =
          res.headers.get('idempotent-replay') === 'true' ||
          res.headers.get('Idempotent-Replay') === 'true';
        locationHdr = res.headers.get('location') || res.headers.get('Location') || undefined;
      }
    });

    if (isReplay) {
      result.idempotentReplay = true;
    }
    if (locationHdr && !result.locationHeader) {
      result.locationHeader = locationHdr;
    }

    return result;
  },

  /**
   * Citizen Observations Listing: GET /api/v1/observations
   * Supports: limit (max 200), cursor (opaque pass-through), asOf, from, to, bbox (minLon,minLat,maxLon,maxLat)
   */
  async getObservations(
    options: GetObservationsOptions & { offset?: number } = {}
  ): Promise<ObservationListResponse | ObservationGeoJsonResponse> {
    const shouldMock = import.meta.env.PROD ? false : (options.useMock ?? isObservationMockActive());

    if (shouldMock) {
      return mockGetObservations(options);
    }

    const params = new URLSearchParams();
    if (options.limit !== undefined) {
      const clamped = Math.min(Math.max(1, options.limit), 200);
      params.append('limit', String(clamped));
    }
    if (options.cursor) params.append('cursor', options.cursor);
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    if (options.from) params.append('from', options.from);
    if (options.to) params.append('to', options.to);
    if (options.asOf) params.append('asOf', options.asOf);
    if (options.bbox) params.append('bbox', formatBBox(options.bbox));
    if (options.format) params.append('format', options.format);

    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<ObservationListResponse | ObservationGeoJsonResponse>(`/observations${query}`);
  },

  /**
   * Citizen Observation Detail: GET /api/v1/observations/:observationId
   */
  async getObservationById(
    observationId: string,
    options: { useMock?: boolean } = {}
  ): Promise<ObservationDetailResponse> {
    const shouldMock = import.meta.env.PROD ? false : (options.useMock ?? isObservationMockActive());

    if (shouldMock) {
      return mockGetObservationById(observationId);
    }

    return apiFetch<ObservationDetailResponse>(`/observations/${encodeURIComponent(observationId)}`);
  },

  /**
   * Single Observation Detail Alias
   */
  async getObservation(
    observationId: string,
    options: { useMock?: boolean } = {}
  ): Promise<ObservationDetailResponse> {
    return this.getObservationById(observationId, options);
  }
};

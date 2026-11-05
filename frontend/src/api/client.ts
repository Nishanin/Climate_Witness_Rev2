/**
 * Climate Witness Rev 2 — Centralized Typed API Client
 *
 * Configurable via VITE_API_BASE_URL (defaults to '/api/v1').
 * Propagates X-Request-Id and transforms server error envelopes into ApiClientError.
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
  WeatherCurrentResponse,
  WeatherForecastResponse,
  CreateObservationPayload,
  ObservationResponse,
  ObservationListResponse,
  UploadImageResponse,
  ObservationImageListResponse
} from './types';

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

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
}

/**
 * Robust fetch wrapper handling timeouts, headers, and structured error envelopes.
 */
export async function apiFetch<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { timeoutMs = 15000, ...fetchOptions } = options;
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

    const requestIdHeader = res.headers.get('x-request-id') || undefined;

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
      const code = errorPayload?.code || `HTTP_${res.status}`;
      const message = errorPayload?.message || res.statusText || 'An unexpected API error occurred';
      const requestId = errorPayload?.requestId || requestIdHeader;
      const details = errorPayload?.details ?? body;

      throw new ApiClientError(res.status, code, message, requestId, details);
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
   * Helper to get or initialize a persistent anonymous session ID.
   */
  getSessionId(): string {
    const KEY = 'climora_citizen_session_id';
    try {
      let id = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
      if (!id) {
        id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '11111111-2222-4333-8444-555555555555';
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(KEY, id);
        }
      }
      return id;
    } catch {
      return '11111111-2222-4333-8444-555555555555';
    }
  },

  /**
   * Current Weather: GET /api/v1/weather/current?lat={lat}&lon={lon}
   */
  async getCurrentWeather(lat: number, lon: number): Promise<WeatherCurrentResponse> {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    return apiFetch<WeatherCurrentResponse>(`/weather/current?${params.toString()}`);
  },

  /**
   * Weather Forecast: GET /api/v1/weather/forecast?lat={lat}&lon={lon}&hourly={true/false}
   */
  async getWeatherForecast(lat: number, lon: number, hourly: boolean = false): Promise<WeatherForecastResponse> {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    if (hourly) params.append('hourly', 'true');
    return apiFetch<WeatherForecastResponse>(`/weather/forecast?${params.toString()}`);
  },

  /**
   * Submit Citizen Observation: POST /api/v1/observations
   */
  async createObservation(
    payload: CreateObservationPayload,
    options: { sessionId?: string; idempotencyKey?: string } = {}
  ): Promise<ObservationResponse> {
    const sessionId = options.sessionId || this.getSessionId();
    const idempotencyKey = options.idempotencyKey || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '22222222-3333-4444-8555-666666666666');

    return apiFetch<ObservationResponse>('/observations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-ID': sessionId,
        'Idempotency-Key': idempotencyKey
      },
      body: JSON.stringify(payload)
    });
  },

  /**
   * List Observations: GET /api/v1/observations
   */
  async listObservations(
    options: { asOf?: string; bbox?: string; limit?: number; cursor?: string } = {}
  ): Promise<ObservationListResponse> {
    const params = new URLSearchParams();
    if (options.asOf) params.append('asOf', options.asOf);
    if (options.bbox) params.append('bbox', options.bbox);
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.cursor) params.append('cursor', options.cursor);
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<ObservationListResponse>(`/observations${query}`);
  },

  /**
   * Single Observation: GET /api/v1/observations/:id
   */
  async getObservation(observationId: string): Promise<ObservationResponse> {
    return apiFetch<ObservationResponse>(`/observations/${encodeURIComponent(observationId)}`);
  },

  /**
   * Upload Observation Image: POST /api/v1/observations/:id/images
   */
  async uploadObservationImage(
    observationId: string,
    file: File | Blob,
    filename: string = 'upload.jpg',
    sessionId?: string
  ): Promise<UploadImageResponse> {
    const session = sessionId || this.getSessionId();
    const formData = new FormData();
    formData.append('image', file, filename);

    const url = `${API_BASE_URL}/observations/${encodeURIComponent(observationId)}/images`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'X-Session-ID': session
      },
      body: formData
    });

    if (!res.ok) {
      let errBody: any = null;
      try {
        errBody = await res.json();
      } catch {}
      throw new ApiClientError(
        res.status,
        errBody?.error?.code || 'UPLOAD_FAILED',
        errBody?.error?.message || `Image upload failed with status ${res.status}`
      );
    }

    const json = await res.json();
    return json as UploadImageResponse;
  },

  /**
   * List Observation Images: GET /api/v1/observations/:id/images
   */
  async listObservationImages(observationId: string): Promise<ObservationImageListResponse> {
    return apiFetch<ObservationImageListResponse>(`/observations/${encodeURIComponent(observationId)}/images`);
  },

  /**
   * Get Sanitized Image URL: /api/v1/images/:imageId/sanitized
   */
  getSanitizedImageUrl(imageId: string): string {
    return `${API_BASE_URL}/images/${encodeURIComponent(imageId)}/sanitized`;
  }
};

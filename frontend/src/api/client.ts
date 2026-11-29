/**
 * Climate Witness Rev 2 — Centralized Typed API Client
 *
 * Configurable via VITE_API_BASE_URL (defaults to '/api/v1').
 * Propagates X-Request-Id, X-Session-ID, Idempotency-Key and transforms server error envelopes into ApiClientError.
 * Milestone 3A & Live Integrations: Full support for Open-Meteo live weather, citizen observation intake,
 * Model V2 ML image classification, study areas, PostGIS boundaries, and spatial grids.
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
  GetObservationsOptions,
  WeatherCurrentResponse,
  WeatherForecastResponse,
  ObservationResponse,
  UploadImageResponse,
  ObservationImageListResponse,
  HazardAssessmentsResponse,
  HazardAssessmentGeoJsonResponse,
  GetHazardAssessmentsOptions,
  AiInterpretationResponse,
  AiStatusResponse,
  VapidPublicKeyResponse,
  PushSubscriptionPayload,
  PushSubscriptionStatusResponse
} from './types';
import {
  mockCreateObservation,
  mockGetObservations,
  mockGetObservationById,
  mockDeleteObservation,
  mockUpdateObservation
} from './mockObservationAdapter';
import { getReporterSessionId, getCsrfToken, initializeSession, revokeSession } from '../utils/session';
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
  // In development, default to false (live backend API) unless explicitly enabled via env
  return import.meta.env.VITE_USE_MOCK_OBSERVATIONS === 'true';
}

/**
 * Polymorphic ApiClientError supporting both:
 * - (status: number, code: string, message: string, requestId?: string, details?: unknown)
 * - (code: string, message: string, status?: number, requestId?: string, details?: unknown)
 */
export class ApiClientError extends Error {
  public status: number;
  public code: string;
  public requestId?: string;
  public details?: unknown;

  constructor(
    statusOrCode: number | string,
    codeOrMessage: string,
    messageOrStatus?: string | number,
    requestId?: string,
    details?: unknown
  ) {
    if (typeof statusOrCode === 'string') {
      const code = statusOrCode;
      const message = codeOrMessage;
      const status = typeof messageOrStatus === 'number' ? messageOrStatus : 500;
      super(message);
      this.name = 'ApiClientError';
      this.status = status;
      this.code = code;
      this.requestId = requestId;
      this.details = details;
    } else {
      const status = statusOrCode;
      const code = codeOrMessage;
      const message = typeof messageOrStatus === 'string' ? messageOrStatus : `HTTP ${status}`;
      super(message);
      this.name = 'ApiClientError';
      this.status = status;
      this.code = code;
      this.requestId = requestId;
      this.details = details;
    }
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
  _isRetry?: boolean;
}

/**
 * Robust fetch wrapper handling timeouts, headers, and structured error envelopes.
 */
export async function apiFetch<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { timeoutMs = 15000, onResponse, _isRetry = false, ...fetchOptions } = options;
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Accept': 'application/json',
      ...(fetchOptions.headers as Record<string, string> || {})
    };

    if (
      fetchOptions.body &&
      typeof fetchOptions.body === 'string' &&
      !headers['Content-Type'] &&
      !headers['content-type']
    ) {
      headers['Content-Type'] = 'application/json';
    }

    const method = (fetchOptions.method || 'GET').toUpperCase();
    const isStateChanging = ['POST', 'PATCH', 'DELETE', 'PUT'].includes(method);
    if (isStateChanging && !headers['X-CSRF-Token']) {
      const csrf = getCsrfToken();
      if (csrf) {
        headers['X-CSRF-Token'] = csrf;
      }
    }

    const res = await fetch(url, {
      credentials: 'include',
      ...fetchOptions,
      signal: controller.signal,
      headers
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

      // Automatic session recovery on expiration
      if (
        res.status === 401 &&
        !_isRetry &&
        !endpoint.includes('/sessions/') &&
        (code === 'SESSION_EXPIRED' ||
          code === 'SESSION_REQUIRED' ||
          (details && typeof details === 'object' && ((details as any).code === 'SESSION_EXPIRED' || (details as any).code === 'SESSION_REQUIRED')) ||
          (code === 'UNAUTHORIZED' && typeof message === 'string' && (message.toLowerCase().includes('session') || message.toLowerCase().includes('initialize'))))
      ) {
        try {
          const session = await initializeSession(API_BASE_URL, true);
          if (session?.csrfToken) {
            return await apiFetch<T>(endpoint, {
              ...options,
              headers: {
                ...((options.headers as Record<string, string>) || {}),
                'X-CSRF-Token': session.csrfToken
              },
              _isRetry: true
            });
          }
        } catch {
          // Proceed to standard error throw
        }
      }

      throw new ApiClientError(res.status, code, message, requestId, details);
    }

    if (typeof body === 'object' && body !== null) {
      if (isReplayHeader && !('idempotentReplay' in body)) {
        body.idempotentReplay = true;
      }
      if (locationHeader && !('locationHeader' in body)) {
        body.locationHeader = locationHeader;
      }
    }

    return body as T;
  } catch (err: any) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    if (err.name === 'AbortError') {
      throw new ApiClientError(
        408,
        'REQUEST_TIMEOUT',
        `Request to ${endpoint} timed out after ${timeoutMs}ms`
      );
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      err.message || 'Network request failed. Is the backend running on port 3001?'
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Public ApiClient Interface with exact method signatures and overloads
 */
export interface ApiClient {
  getHealth(): Promise<HealthResponse>;
  getReadiness(): Promise<ReadinessResponse>;
  getStudyAreas(options?: { active?: boolean; format?: 'json' }): Promise<StudyAreaListResponse>;
  getStudyAreasGeoJson(options?: { active?: boolean }): Promise<StudyAreaGeoJsonResponse>;
  getStudyArea(studyAreaId: string): Promise<{ data: StudyArea }>;
  getSpatialUnits(studyAreaId: string, options?: { limit?: number; offset?: number; bbox?: string; format?: 'json' }): Promise<SpatialUnitsResponse>;
  getSpatialUnitsGeoJson(studyAreaId: string, options?: { limit?: number; offset?: number; bbox?: string }): Promise<SpatialUnitsGeoJsonResponse>;
  getRainfall(options?: { variable?: string; origin?: 'historical' | 'synthetic' | 'all' | string; from?: string; to?: string; asOf?: string; bbox?: string; limit?: number; offset?: number; format?: 'json'; }): Promise<RainfallResponse>;
  getRainfallGeoJson(options?: { variable?: string; origin?: 'historical' | 'synthetic' | 'all' | string; from?: string; to?: string; asOf?: string; bbox?: string; limit?: number; offset?: number; }): Promise<RainfallGeoJsonResponse>;
  getCurrentWeather(lat: number, lon: number): Promise<WeatherCurrentResponse>;
  getWeatherForecast(lat: number, lon: number, hourly?: boolean): Promise<WeatherForecastResponse>;
  createObservation(payload: CreateObservationPayload, options?: { idempotencyKey?: string; sessionId?: string; useMock?: boolean }): Promise<any>;
  getObservations(options: GetObservationsOptions & { format: 'geojson'; offset?: number }): Promise<ObservationGeoJsonResponse>;
  getObservations(options?: GetObservationsOptions & { format?: 'json'; offset?: number }): Promise<ObservationListResponse>;
  getObservations(options?: GetObservationsOptions & { offset?: number }): Promise<ObservationListResponse | ObservationGeoJsonResponse>;
  listObservations(params?: { limit?: number; offset?: number; cursor?: string; bbox?: string | [number, number, number, number]; useMock?: boolean; format?: 'json' }): Promise<ObservationListResponse>;
  getObservationById(observationId: string, options?: { useMock?: boolean }): Promise<ObservationDetailResponse>;
  getObservation(id: string): Promise<ObservationResponse>;
  updateObservation(observationId: string, payload: { description?: string | null }, options?: { sessionId?: string; isAdmin?: boolean; useMock?: boolean }): Promise<{ data: any }>;
  deleteObservation(observationId: string, options?: { sessionId?: string; isAdmin?: boolean; useMock?: boolean }): Promise<{ data: { id: string; deleted: boolean } }>;
  uploadObservationImage(observationId: string, file: File | Blob, originalFilename?: string): Promise<UploadImageResponse>;
  listObservationImages(observationId: string): Promise<ObservationImageListResponse>;
  getSanitizedImageUrl(imagePath?: string | null): string;
  getSessionId(): string;
  initializeSession(): Promise<any>;
  revokeSession(): Promise<void>;
  getHazardAssessments(studyAreaId?: string, options?: GetHazardAssessmentsOptions): Promise<HazardAssessmentsResponse>;
  getHazardAssessmentsGeoJson(studyAreaId?: string, options?: GetHazardAssessmentsOptions): Promise<HazardAssessmentGeoJsonResponse>;
  issueAttachmentCapability(observationId: string, options?: { leaseSeconds?: number }): Promise<{ data: any }>;
  reconcileAttachment(observationId: string, capabilityToken: string, options?: { capabilityId?: string; storageKey?: string; idempotencyKey?: string; metadata?: Record<string, any> }): Promise<{ data: any }>;
  interpretReport(payload: { description: string; observationId?: string | number }): Promise<{ data: AiInterpretationResponse }>;
  getAiStatus(): Promise<{ data: AiStatusResponse }>;
  getVapidPublicKey(): Promise<{ data: VapidPublicKeyResponse }>;
  subscribePush(subscription: PushSubscriptionPayload): Promise<{ data: PushSubscriptionStatusResponse }>;
  unsubscribePush(endpoint: string): Promise<{ data: PushSubscriptionStatusResponse }>;
}

/**
 * Centralized Typed API Client
 */
export const apiClient: ApiClient = {
  async getHealth(): Promise<HealthResponse> {
    return apiFetch<HealthResponse>('/health');
  },

  async getReadiness(): Promise<ReadinessResponse> {
    return apiFetch<ReadinessResponse>('/ready');
  },

  async getStudyAreas(options: { active?: boolean; format?: 'json' } = {}): Promise<StudyAreaListResponse> {
    const params = new URLSearchParams();
    if (options.active !== undefined) params.append('active', String(options.active));
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<StudyAreaListResponse>(`/study-areas${query}`);
  },

  async getStudyAreasGeoJson(options: { active?: boolean } = {}): Promise<StudyAreaGeoJsonResponse> {
    const params = new URLSearchParams({ format: 'geojson' });
    if (options.active !== undefined) params.append('active', String(options.active));
    return apiFetch<StudyAreaGeoJsonResponse>(`/study-areas?${params.toString()}`);
  },

  async getStudyArea(studyAreaId: string): Promise<{ data: StudyArea }> {
    return apiFetch<{ data: StudyArea }>(`/study-areas/${encodeURIComponent(studyAreaId)}`);
  },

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

  async getCurrentWeather(lat: number, lon: number): Promise<WeatherCurrentResponse> {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    return apiFetch<WeatherCurrentResponse>(`/weather/current?${params.toString()}`);
  },

  async getWeatherForecast(lat: number, lon: number, hourly: boolean = false): Promise<WeatherForecastResponse> {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    if (hourly) params.append('hourly', 'true');
    return apiFetch<WeatherForecastResponse>(`/weather/forecast?${params.toString()}`);
  },

  async createObservation(
    payload: CreateObservationPayload,
    options: {
      idempotencyKey?: string;
      sessionId?: string;
      useMock?: boolean;
    } = {}
  ): Promise<any> {
    const sessionId = options.sessionId || this.getSessionId();
    const idempotencyKey =
      options.idempotencyKey ||
      (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '22222222-3333-4444-8555-666666666666');
    const shouldMock = import.meta.env.PROD ? false : (options.useMock ?? isObservationMockActive());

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

  async getObservations(
    options: GetObservationsOptions & { offset?: number } = {}
  ): Promise<any> {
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

  async listObservations(params: {
    limit?: number;
    offset?: number;
    cursor?: string;
    bbox?: string | [number, number, number, number];
    useMock?: boolean;
    format?: 'json';
  } = {}): Promise<ObservationListResponse> {
    return this.getObservations(params as any) as unknown as Promise<ObservationListResponse>;
  },

  async updateObservation(
    observationId: string,
    payload: { description?: string | null },
    options: {
      sessionId?: string;
      isAdmin?: boolean;
      useMock?: boolean;
    } = {}
  ): Promise<{ data: any }> {
    const shouldMock = import.meta.env.PROD ? false : (options.useMock ?? isObservationMockActive());

    if (shouldMock) {
      return mockUpdateObservation(observationId, payload);
    }

    const sessionId = options.sessionId || this.getSessionId();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Session-ID': sessionId
    };
    if (options.isAdmin) {
      headers['X-Admin-Role'] = 'true';
    }

    return apiFetch<{ data: any }>(
      `/observations/${encodeURIComponent(observationId)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify(payload)
      }
    );
  },

  async deleteObservation(
    observationId: string,
    options: {
      sessionId?: string;
      isAdmin?: boolean;
      useMock?: boolean;
    } = {}
  ): Promise<{ data: { id: string; deleted: boolean } }> {
    const shouldMock = import.meta.env.PROD ? false : (options.useMock ?? isObservationMockActive());

    if (shouldMock) {
      return mockDeleteObservation(observationId);
    }

    const sessionId = options.sessionId || this.getSessionId();
    const headers: Record<string, string> = {
      'X-Session-ID': sessionId
    };
    if (options.isAdmin) {
      headers['X-Admin-Role'] = 'true';
    }

    return apiFetch<{ data: { id: string; deleted: boolean } }>(
      `/observations/${encodeURIComponent(observationId)}`,
      {
        method: 'DELETE',
        headers
      }
    );
  },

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

  async getObservation(id: string): Promise<ObservationResponse> {
    const res = await this.getObservationById(id);
    return res as unknown as ObservationResponse;
  },

  async uploadObservationImage(
    observationId: string,
    file: File | Blob,
    originalFilename?: string
  ): Promise<UploadImageResponse> {
    const formData = new FormData();
    formData.append('image', file, originalFilename || (file as File).name || 'upload.jpg');

    return apiFetch<UploadImageResponse>(`/observations/${encodeURIComponent(observationId)}/images`, {
      method: 'POST',
      body: formData
    });
  },

  async listObservationImages(observationId: string): Promise<ObservationImageListResponse> {
    return apiFetch<ObservationImageListResponse>(`/observations/${encodeURIComponent(observationId)}/images`);
  },

  getSanitizedImageUrl(imagePath?: string | null): string {
    if (imagePath?.startsWith('/api/v1/')) {
      return `${API_BASE_URL}/${imagePath.slice('/api/v1/'.length)}`;
    }
    if (!imagePath) return '';
    if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
      return imagePath;
    }
    const cleanPath = imagePath.replace(/^\/+/, '');
    return `${API_BASE_URL}/${cleanPath}`;
  },

  getSessionId(): string {
    return getReporterSessionId();
  },

  async initializeSession(): Promise<any> {
    return initializeSession(API_BASE_URL);
  },

  async revokeSession(): Promise<void> {
    return revokeSession(API_BASE_URL);
  },

  async getHazardAssessments(
    studyAreaId = '1',
    options: GetHazardAssessmentsOptions = {}
  ): Promise<HazardAssessmentsResponse> {
    const params = new URLSearchParams({ studyAreaId, format: 'json' });
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    if (options.bbox) params.append('bbox', options.bbox);
    if (options.asOf) params.append('asOf', options.asOf);
    if (options.activeOnly !== undefined) params.append('activeOnly', String(options.activeOnly));

    return apiFetch<HazardAssessmentsResponse>(`/hazards/assessments?${params.toString()}`);
  },

  async getHazardAssessmentsGeoJson(
    studyAreaId = '1',
    options: GetHazardAssessmentsOptions = {}
  ): Promise<HazardAssessmentGeoJsonResponse> {
    const params = new URLSearchParams({ studyAreaId, format: 'geojson' });
    if (options.limit !== undefined) params.append('limit', String(options.limit));
    if (options.offset !== undefined) params.append('offset', String(options.offset));
    if (options.bbox) params.append('bbox', options.bbox);
    if (options.asOf) params.append('asOf', options.asOf);
    if (options.activeOnly !== undefined) params.append('activeOnly', String(options.activeOnly));

    return apiFetch<HazardAssessmentGeoJsonResponse>(`/hazards/assessments?${params.toString()}`);
  },

  async issueAttachmentCapability(
    observationId: string,
    options: { leaseSeconds?: number } = {}
  ): Promise<{ data: any }> {
    return apiFetch<{ data: any }>(
      `/observations/${encodeURIComponent(observationId)}/capabilities`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(options)
      }
    );
  },

  async reconcileAttachment(
    observationId: string,
    capabilityToken: string,
    options: {
      capabilityId?: string;
      storageKey?: string;
      idempotencyKey?: string;
      metadata?: Record<string, any>;
    } = {}
  ): Promise<{ data: any }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Attachment-Capability': capabilityToken
    };
    if (options.capabilityId) {
      headers['X-Capability-ID'] = options.capabilityId;
    }
    if (options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }

    return apiFetch<{ data: any }>(
      `/observations/${encodeURIComponent(observationId)}/reconcile-image`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          storageKey: options.storageKey,
          metadata: options.metadata || {}
        })
      }
    );
  },

  async interpretReport(payload: { description: string; observationId?: string | number }): Promise<{ data: AiInterpretationResponse }> {
    return apiFetch<{ data: AiInterpretationResponse }>('/ai/interpret-report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
  },

  async getAiStatus(): Promise<{ data: AiStatusResponse }> {
    return apiFetch<{ data: AiStatusResponse }>('/ai/status');
  },

  async getVapidPublicKey(): Promise<{ data: VapidPublicKeyResponse }> {
    return apiFetch<{ data: VapidPublicKeyResponse }>('/push/vapid-public-key');
  },

  async subscribePush(subscription: PushSubscriptionPayload): Promise<{ data: PushSubscriptionStatusResponse }> {
    return apiFetch<{ data: PushSubscriptionStatusResponse }>('/push/subscriptions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(subscription)
    });
  },

  async unsubscribePush(endpoint: string): Promise<{ data: PushSubscriptionStatusResponse }> {
    return apiFetch<{ data: PushSubscriptionStatusResponse }>('/push/subscriptions', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ endpoint })
    });
  }
};

export default apiClient;

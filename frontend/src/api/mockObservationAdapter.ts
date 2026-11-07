/**
 * CLIMORA Citizen Reporting — Isolated Mock Adapter (Milestone 3A)
 *
 * Requirements:
 * - Kept strictly separate from production API client code.
 * - Does NOT silently fall back to mock submissions in production.
 * - Easily swappable with the real backend when endpoints become operational.
 * - Clearly indicates simulated / test fixture status.
 * - Conforms to Milestone 3A contracts: assessment objects, cursor pagination, detail lookups.
 */

import { ApiClientError } from './client';
import type {
  CreateObservationPayload,
  CreateObservationResponse,
  ObservationRecord,
  ObservationListResponse,
  ObservationDetailResponse,
  ObservationGeoJsonResponse,
  GetObservationsOptions
} from './types';
import { hashPayload } from '../utils/session';

// Realistic historical/live citizen observations in PMC core area with structural assessments
export const INITIAL_MOCK_OBSERVATIONS: ObservationRecord[] = [
  {
    id: 'obs-pmc-001',
    sourceId: '1',
    studyAreaId: '1',
    spatialUnitId: 'pmc_500m_c758_r4096',
    dataOrigin: 'fixture',
    observationType: 'flood_report',
    description: 'Waterlogging at Alka Talkies Chowk, water depth approx 25cm over roadway.',
    reportedSeverity: 'moderate',
    observedAt: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
    receivedAt: new Date(Date.now() - 34 * 60 * 1000).toISOString(),
    availableAt: new Date(Date.now() - 34 * 60 * 1000).toISOString(),
    location: {
      latitude: 18.5135,
      longitude: 73.8475,
      accuracyM: 8.5,
      method: 'gps'
    },
    assessment: {
      validityStatus: 'passed_structural_checks',
      policyVersion: 'v1.0.0',
      qualityScore: 0.95,
      flags: [],
      reasonCodes: [],
      assessedAt: new Date(Date.now() - 34 * 60 * 1000).toISOString()
    },
    validityStatus: 'passed_structural_checks',
    flags: [],
    createdAt: new Date(Date.now() - 34 * 60 * 1000).toISOString()
  },
  {
    id: 'obs-pmc-002',
    sourceId: '1',
    studyAreaId: '1',
    spatialUnitId: 'pmc_500m_c752_r4098',
    dataOrigin: 'fixture',
    observationType: 'road_condition',
    description: 'Deccan Gymkhana underpass submerged, traffic diverted to FC Road.',
    reportedSeverity: 'high',
    observedAt: new Date(Date.now() - 65 * 60 * 1000).toISOString(),
    receivedAt: new Date(Date.now() - 64 * 60 * 1000).toISOString(),
    availableAt: new Date(Date.now() - 64 * 60 * 1000).toISOString(),
    location: {
      latitude: 18.5185,
      longitude: 73.8402,
      accuracyM: null,
      method: 'pin_drop'
    },
    assessment: {
      validityStatus: 'needs_review',
      policyVersion: 'v1.0.0',
      qualityScore: 0.65,
      flags: ['proximity_cluster_unconfirmed'],
      reasonCodes: ['SINGLE_WITNESS'],
      assessedAt: new Date(Date.now() - 64 * 60 * 1000).toISOString()
    },
    validityStatus: 'needs_review',
    flags: ['proximity_cluster_unconfirmed'],
    createdAt: new Date(Date.now() - 64 * 60 * 1000).toISOString()
  },
  {
    id: 'obs-pmc-003',
    sourceId: '1',
    studyAreaId: '1',
    spatialUnitId: 'pmc_500m_c764_r4105',
    dataOrigin: 'fixture',
    observationType: 'water_level',
    description: 'Mutha river level touching bridge pier marker at Sangam Bridge.',
    reportedSeverity: 'critical',
    observedAt: new Date(Date.now() - 110 * 60 * 1000).toISOString(),
    receivedAt: new Date(Date.now() - 109 * 60 * 1000).toISOString(),
    availableAt: new Date(Date.now() - 109 * 60 * 1000).toISOString(),
    location: {
      latitude: 18.5284,
      longitude: 73.8643,
      accuracyM: 5.0,
      method: 'gps'
    },
    assessment: {
      validityStatus: 'passed_structural_checks',
      policyVersion: 'v1.0.0',
      qualityScore: 0.90,
      flags: [],
      reasonCodes: [],
      assessedAt: new Date(Date.now() - 109 * 60 * 1000).toISOString()
    },
    validityStatus: 'passed_structural_checks',
    flags: [],
    createdAt: new Date(Date.now() - 109 * 60 * 1000).toISOString()
  }
];

import {
  PMC_CORE_BOUNDS,
  isInsideBoundingBox,
  isPointInPolygonGeoJson,
  checkStudyAreaContainment
} from '../utils/geo';

// Approximate PMC 15-ward Core Bounding Box (WGS84 EPSG:4326)
export const PMC_CORE_BBOX = PMC_CORE_BOUNDS;

// In-memory / session storage for mock observations
let memoryObservations: ObservationRecord[] = [...INITIAL_MOCK_OBSERVATIONS];
const idempotencyStore = new Map<string, { payloadHash: string; record: ObservationRecord }>();

// Simulation error flag for tests
let simulatedFailureMode: 'network' | 'conflict' | 'outside_study_area' | 'rate_limited' | null = null;

export function setSimulatedFailureMode(mode: 'network' | 'conflict' | 'outside_study_area' | 'rate_limited' | null) {
  simulatedFailureMode = mode;
}

export function resetMockObservationState() {
  memoryObservations = [...INITIAL_MOCK_OBSERVATIONS];
  idempotencyStore.clear();
  simulatedFailureMode = null;
}

/**
 * Validates whether coordinates fall inside the provisional PMC core boundary box.
 * Note: A bounding box is NOT equivalent to the official PMC polygon boundary.
 */
export function isInsidePmcCoreStudyArea(lat: number, lon: number): boolean {
  return isInsideBoundingBox(lat, lon);
}

export { PMC_CORE_BOUNDS, isPointInPolygonGeoJson, checkStudyAreaContainment };

/**
 * Mock implementation of POST /api/v1/observations
 */
export async function mockCreateObservation(
  payload: CreateObservationPayload,
  headers: { idempotencyKey: string; sessionId?: string }
): Promise<CreateObservationResponse> {
  // Simulate network latency (250ms)
  await new Promise((resolve) => setTimeout(resolve, 250));

  // Check simulated failure flags for testing
  if (simulatedFailureMode === 'network') {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Network connection failed: Unable to reach CLIMORA observation service');
  }
  if (simulatedFailureMode === 'rate_limited') {
    throw new ApiClientError(429, 'RATE_LIMITED', 'Too many observation reports from this session. Please retry later.');
  }

  const { idempotencyKey, sessionId } = headers;
  if (!idempotencyKey) {
    throw new ApiClientError(400, 'MISSING_IDEMPOTENCY_KEY', 'Mandatory Idempotency-Key header was not provided.');
  }

  const payloadHash = hashPayload(payload);

  // 1. Idempotency Check
  const existing = idempotencyStore.get(idempotencyKey);
  if (existing) {
    if (existing.payloadHash === payloadHash) {
      // 200 OK: Idempotent replay of identical prior submission
      return {
        data: existing.record,
        idempotentReplay: true,
        meta: {
          receivedAt: existing.record.receivedAt
        }
      };
    } else {
      // 409 Conflict: Same idempotency key reused with different payload
      throw new ApiClientError(
        409,
        'IDEMPOTENCY_KEY_REUSED',
        `Idempotency-Key '${idempotencyKey}' was previously submitted with a different observation payload.`
      );
    }
  }

  // 2. Validate Coordinate Bounds
  const { latitude, longitude, accuracyM, method } = payload.location;
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || isNaN(latitude) || isNaN(longitude)) {
    throw new ApiClientError(400, 'INVALID_COORDINATES', 'Latitude and longitude must be valid floating point numbers.');
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new ApiClientError(400, 'COORDINATES_OUT_OF_RANGE', 'Coordinates exceed valid global geographic range.');
  }

  // Study area containment rule
  if (!isInsidePmcCoreStudyArea(latitude, longitude) || simulatedFailureMode === 'outside_study_area') {
    throw new ApiClientError(
      422,
      'OUTSIDE_STUDY_AREA',
      `Observation location (${latitude.toFixed(4)}, ${longitude.toFixed(4)}) is outside the provisional PMC study area.`
    );
  }

  // 3. Validate Observed Timestamp Policy (observed_at <= NOW + 5 minutes AND observed_at >= NOW - 48 hours)
  const observedTime = new Date(payload.observedAt).getTime();
  const now = Date.now();
  if (isNaN(observedTime)) {
    throw new ApiClientError(400, 'INVALID_TIMESTAMP', 'observedAt must be a valid ISO 8601 timestamp string.');
  }
  if (observedTime > now + 5 * 60 * 1000) {
    throw new ApiClientError(
      422,
      'TIME_POLICY_VIOLATION',
      'Observation timestamp cannot be more than 5 minutes in the future.'
    );
  }
  if (observedTime < now - 48 * 60 * 60 * 1000) {
    throw new ApiClientError(
      422,
      'TIME_POLICY_VIOLATION',
      'Observation timestamp cannot be more than 48 hours in the past.'
    );
  }

  // 4. Validate Description length
  if (payload.description && payload.description.length > 2000) {
    throw new ApiClientError(
      400,
      'DESCRIPTION_TOO_LONG',
      'Description must be 2000 characters or fewer.'
    );
  }

  // Create new persistent record with strict synthetic provenance
  const nowIso = new Date().toISOString();
  const newRecord: ObservationRecord = {
    id: `obs-pmc-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
    sourceId: '1',
    studyAreaId: '1',
    spatialUnitId: 'pmc_500m_assigned',
    dataOrigin: 'synthetic',
    observationType: payload.observationType,
    description: payload.description || null,
    reportedSeverity: payload.reportedSeverity,
    observedAt: new Date(payload.observedAt).toISOString(),
    receivedAt: nowIso,
    availableAt: nowIso,
    location: {
      latitude,
      longitude,
      accuracyM: accuracyM ?? null,
      method // Retain submitted method (e.g. gps or pin_drop)
    },
    assessment: {
      validityStatus: 'passed_structural_checks',
      policyVersion: 'v1.0.0',
      qualityScore: accuracyM && accuracyM <= 15 ? 0.95 : 0.85,
      flags: [],
      reasonCodes: [],
      assessedAt: nowIso
    },
    reporterRef: sessionId ? `hmac-${sessionId.slice(0, 8)}` : undefined,
    validityStatus: 'passed_structural_checks',
    flags: [],
    createdAt: nowIso
  };

  // Store in memory and idempotency cache
  idempotencyStore.set(idempotencyKey, { payloadHash, record: newRecord });
  memoryObservations.unshift(newRecord);

  return {
    data: newRecord,
    idempotentReplay: false,
    meta: {
      spatialUnitAssigned: 'pmc_500m_assigned',
      receivedAt: nowIso
    }
  };
}

/**
 * Mock implementation of GET /api/v1/observations
 */
export async function mockGetObservations(
  options: GetObservationsOptions & { offset?: number } = {}
): Promise<ObservationListResponse | ObservationGeoJsonResponse> {
  await new Promise((resolve) => setTimeout(resolve, 150));

  if (simulatedFailureMode === 'network') {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Network connection failed: Unable to fetch citizen observations');
  }

  // Support cursor resolution
  let startIndex = 0;
  if (options.cursor) {
    try {
      const decoded = typeof atob === 'function' ? atob(options.cursor) : options.cursor;
      const parsed = parseInt(decoded, 10);
      if (!isNaN(parsed) && parsed >= 0) {
        startIndex = parsed;
      }
    } catch {
      if (options.cursor.startsWith('cur_')) {
        const parsed = parseInt(options.cursor.replace('cur_', ''), 10);
        if (!isNaN(parsed)) startIndex = parsed;
      }
    }
  } else if (options.offset !== undefined) {
    startIndex = options.offset;
  }

  const rawLimit = options.limit !== undefined ? options.limit : 50;
  const limit = Math.min(Math.max(1, rawLimit), 200);
  const { format = 'json' } = options;

  const sliced = memoryObservations.slice(startIndex, startIndex + limit);
  const nextIndex = startIndex + limit;
  const hasMore = nextIndex < memoryObservations.length;
  const nextCursor = hasMore
    ? (typeof btoa === 'function' ? btoa(String(nextIndex)) : "cur_" + nextIndex)
    : null;

  if (format === 'geojson') {
    const geoJson: ObservationGeoJsonResponse = {
      type: 'FeatureCollection',
      features: sliced.map((obs) => ({
        type: 'Feature',
        id: obs.id,
        geometry: {
          type: 'Point',
          coordinates: [obs.location.longitude, obs.location.latitude]
        },
        properties: obs
      })),
      meta: {
        count: sliced.length,
        crs: 'urn:ogc:def:crs:OGC:1.3:CRS84',
        pagination: {
          total: memoryObservations.length,
          limit,
          cursor: nextCursor,
          hasMore
        }
      }
    };
    return geoJson;
  }

  return {
    data: sliced,
    meta: {
      count: sliced.length,
      pagination: {
        total: memoryObservations.length,
        limit,
        cursor: nextCursor,
        hasMore
      }
    }
  };
}

/**
 * Mock implementation of GET /api/v1/observations/:observationId
 */
export async function mockGetObservationById(observationId: string): Promise<ObservationDetailResponse> {
  await new Promise((resolve) => setTimeout(resolve, 100));

  if (simulatedFailureMode === 'network') {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Network connection failed: Unable to fetch observation detail');
  }

  const record = memoryObservations.find((obs) => obs.id === observationId);
  if (!record) {
    throw new ApiClientError(404, 'NOT_FOUND', `Observation '${observationId}' not found.`);
  }

  return { data: record };
}

/**
 * Mock implementation of DELETE /api/v1/observations/:observationId
 */
export async function mockDeleteObservation(observationId: string): Promise<{ data: { id: string; deleted: boolean } }> {
  await new Promise((resolve) => setTimeout(resolve, 80));

  if (simulatedFailureMode === 'network') {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Network connection failed: Unable to delete observation');
  }

  const idx = memoryObservations.findIndex((obs) => obs.id === observationId);
  if (idx === -1) {
    throw new ApiClientError(404, 'NOT_FOUND', `Observation '${observationId}' not found.`);
  }

  memoryObservations.splice(idx, 1);
  return { data: { id: observationId, deleted: true } };
}

/**
 * Mock implementation of PATCH /api/v1/observations/:observationId
 */
export async function mockUpdateObservation(
  observationId: string,
  payload: { description?: string | null }
): Promise<{ data: ObservationRecord }> {
  await new Promise((resolve) => setTimeout(resolve, 80));

  if (simulatedFailureMode === 'network') {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Network connection failed: Unable to update observation');
  }

  const record = memoryObservations.find((obs) => obs.id === observationId);
  if (!record) {
    throw new ApiClientError(404, 'NOT_FOUND', `Observation '${observationId}' not found.`);
  }

  if (payload.description !== undefined) {
    record.description = payload.description;
  }

  return { data: record };
}

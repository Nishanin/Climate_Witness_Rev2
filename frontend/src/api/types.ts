/**
 * Climate Witness Rev 2 — Centralized TypeScript API Contracts
 * Strictly aligned with backend runtime endpoints and PostGIS schemas.
 */

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface DatabaseCheck {
  status: 'connected' | 'disconnected';
  database?: string;
  user?: string;
  message?: string;
}

export interface PostgisCheck {
  status: 'available' | 'unavailable';
  version?: string;
}

export interface StudyAreaCheck {
  configured: boolean;
  activeName?: string;
  note: string;
}

export interface ReadinessResponse {
  status: 'ready' | 'unhealthy';
  service: string;
  dependencies: {
    database: DatabaseCheck;
    postgis: PostgisCheck;
    studyArea?: StudyAreaCheck;
  };
  timestamp: string;
}

export interface StudyAreaConfiguration {
  source: string;
  sha256?: string;
  boundaryStatus?: 'provisional_historical_core' | 'statutory_full_coverage' | string;
  jurisdictionCompleteness?: 'provisional_partial_coverage' | 'complete' | string;
  coverageLimitation?: string;
  wardCount?: number;
}

export interface StudyArea {
  id: string;
  name: string;
  displayName: string;
  country: string;
  timezone: string;
  active: boolean;
  areaSqKm: number;
  bboxWkt: string;
  geometry?: any;
  configuration: StudyAreaConfiguration;
}

export interface StudyAreaListResponse {
  data: StudyArea[];
  meta: {
    count: number;
  };
}

export interface StudyAreaGeoJsonResponse {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: any;
    properties: {
      id: string;
      name: string;
      active: boolean;
      timezone: string;
      areaSqKm: number;
      bbox: string;
      configuration: StudyAreaConfiguration;
    };
  }>;
  meta: {
    count: number;
    crs: string;
  };
}

export interface SpatialUnit {
  id: string;
  studyAreaId: string;
  cellKey: string;
  cellSizeM: number;
  geometry?: any;
}

export interface PaginationMeta {
  total: number;
  limit: number;
  offset: number;
  count: number;
  hasMore: boolean;
}

export interface SpatialUnitsResponse {
  data: SpatialUnit[];
  meta: {
    studyAreaId: string;
    studyAreaName: string;
    gridPurpose: string;
    scientificLimitation: string;
    pagination: PaginationMeta;
  };
}

export interface SpatialUnitsGeoJsonResponse {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: any;
    properties: {
      id: string;
      studyAreaId: string;
      cellKey: string;
      cellSizeM: number;
    };
  }>;
  meta: {
    studyAreaId: string;
    studyAreaName: string;
    gridPurpose: string;
    scientificLimitation: string;
    pagination: PaginationMeta;
    crs: string;
  };
}

export interface RainfallProvenance {
  doi?: string;
  parser?: string;
  product?: string;
  fileSha256?: string;
  algorithm_id?: string;
  product_version?: string;
  original_filename?: string;
  generation_date_time?: string;
}

export interface RainfallQuality {
  random_error?: number;
  probability_liquid?: number;
  calibration_status?: string;
  quality_index?: number;
  measurement_type?: string;
  ground_truth_status?: string;
  provenance?: RainfallProvenance;
}

export interface RainfallRecord {
  id: string;
  sourceId: string;
  sourceName: string;
  provider: string;
  dataOrigin: 'synthetic' | 'fixture' | 'live' | 'historical' | string;
  variable: string;
  value: number;
  unit: string;
  validStart: string;
  validEnd: string;
  availableAt: string;
  coverageKind?: string;
  productVersion: string;
  naturalKey: string;
  quality?: RainfallQuality;
  coverage?: any;
}

export interface RainfallMeta {
  dataset: string;
  variable: string;
  measurementType?: string;
  unit: string;
  nominalResolution: string;
  provenanceStatus: 'unverified_synthetic_fixture' | 'authenticated_satellite_estimate' | 'verified_observation' | string;
  sourceProvenance?: string;
  scientificValidation?: string;
  independentGroundValidation?: boolean;
  dataOrigin?: string;
  gridDecouplingNote: string;
  dataOriginCaveat: string;
  pagination: PaginationMeta;
}

export interface RainfallResponse {
  data: RainfallRecord[];
  meta: RainfallMeta;
}

export interface RainfallGeoJsonResponse {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: any;
    properties: RainfallRecord;
  }>;
  meta: RainfallMeta & {
    crs: string;
  };
}

export interface ApiErrorDetail {
  path?: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
    details?: ApiErrorDetail[] | Record<string, unknown> | unknown;
  };
}

/**
 * Citizen Ground Observations (Milestone 3A)
 * Conforms strictly to contract POST & GET /api/v1/observations
 */
export type ObservationType = 'flood_report' | 'water_level' | 'road_condition' | 'other';
export type ReportedSeverity = 'unknown' | 'low' | 'moderate' | 'high' | 'critical';
export type LocationMethod = 'gps' | 'pin_drop' | 'geocoded' | 'fixture';
export type ValidityStatus = 'passed_structural_checks' | 'needs_review' | 'rejected';

export interface ObservationLocation {
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  method: LocationMethod;
}

/**
 * Payload submitted by citizen client.
 * NOTE: The client MUST NOT set authoritative sourceId, reporterRef, or spatialUnitId fields.
 */
export interface CreateObservationPayload {
  observationType: ObservationType;
  description: string;
  reportedSeverity: ReportedSeverity;
  observedAt: string;
  location: ObservationLocation;
}

/**
 * Automated structural data-quality assessment for citizen ground observations.
 * Evaluates syntax, schema adherence, and spatio-temporal integrity.
 * NOTE: This is a data-quality metric, NOT a flood probability or predicted hazard severity.
 */
export interface EvidenceAssessment {
  validityStatus: ValidityStatus;
  policyVersion: string;
  qualityScore: number;
  flags: string[];
  reasonCodes?: string[];
  assessedAt?: string;
}

export interface ObservationRecord {
  id: string;
  sourceId: string;
  studyAreaId: string;
  spatialUnitId?: string | null;
  dataOrigin: 'live' | 'historical' | 'synthetic' | 'fixture' | string;
  observationType: ObservationType;
  description: string;
  reportedSeverity: ReportedSeverity;
  observedAt: string;
  receivedAt?: string;
  availableAt?: string;
  location: ObservationLocation;
  assessment?: EvidenceAssessment;
  reporterRef?: string;
  properties?: Record<string, any>;
  createdAt?: string;
  validityStatus?: ValidityStatus | string;
  flags?: string[];
}

export interface ObservationPaginationMeta {
  total?: number;
  limit: number;
  cursor: string | null;
  hasMore: boolean;
}

export interface ObservationListResponse {
  data: ObservationRecord[];
  meta: {
    pagination?: ObservationPaginationMeta;
    count?: number;
  };
}

export interface ObservationDetailResponse {
  data: ObservationRecord;
}

export interface ObservationGeoJsonResponse {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: {
      type: 'Point';
      coordinates: [number, number]; // [lon, lat] per RFC 7946
    };
    properties: ObservationRecord;
  }>;
  meta?: {
    count?: number;
    crs?: string;
    pagination?: ObservationPaginationMeta;
  };
}

export interface CreateObservationResponse {
  data: ObservationRecord;
  idempotentReplay: boolean;
  locationHeader?: string;
  meta?: {
    spatialUnitAssigned?: string | null;
    receivedAt?: string;
    [key: string]: unknown;
  };
}

export interface GetObservationsOptions {
  limit?: number;
  cursor?: string;
  asOf?: string;
  from?: string;
  to?: string;
  bbox?: string | [number, number, number, number] | { minLon: number; minLat: number; maxLon: number; maxLat: number };
  format?: 'json' | 'geojson';
  useMock?: boolean;
}

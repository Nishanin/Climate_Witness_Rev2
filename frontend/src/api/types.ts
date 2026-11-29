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
  message?: string;
}

export interface MLServiceCheck {
  status: 'available' | 'unavailable';
  endpoint?: string;
  device?: string;
  model?: string;
  version?: string;
  message?: string;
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
    mlService?: MLServiceCheck;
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

// ============================================================================
// Live Atmospheric Weather (Open-Meteo Integration)
// ============================================================================

export interface WeatherCurrentData {
  time: string;
  temperature_2m: number;
  relative_humidity_2m: number;
  apparent_temperature?: number;
  precipitation: number;
  rain?: number;
  weather_code: number;
  weather_description: string;
  wind_speed_10m: number;
  wind_direction_10m?: number;
}

export interface WeatherProvenance {
  provider: string;
  license: string;
  attribution: string;
  fetched_at: string;
  served_at?: string;
  cached: boolean;
}

export interface WeatherCurrentResponse {
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone: string;
  current: WeatherCurrentData;
  current_units: Record<string, string>;
  provenance: WeatherProvenance;
}

export interface WeatherDailyForecast {
  time: string[];
  weather_code: number[];
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  precipitation_sum: number[];
  precipitation_probability_max?: number[];
}

export interface WeatherForecastResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  daily: WeatherDailyForecast;
  daily_units: Record<string, string>;
  hourly?: {
    time: string[];
    temperature_2m: number[];
    precipitation: number[];
    precipitation_probability?: number[];
    weather_code: number[];
  };
  provenance: WeatherProvenance;
}

// ============================================================================
// Citizen Ground Observations & Structural Assessment (Milestone 3A)
// ============================================================================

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

export interface CreateObservationPayload {
  observationType: ObservationType;
  description?: string | null;
  reportedSeverity?: ReportedSeverity;
  observedAt: string;
  location: ObservationLocation;
}

export interface EvidenceAssessment {
  validityStatus: ValidityStatus;
  policyVersion?: string;
  qualityScore?: number;
  flags: string[];
  reasonCodes?: string[];
  assessedAt?: string;
}

export interface StructuralAssessmentResult {
  validityStatus: ValidityStatus | string;
  confidenceScore?: number;
  qualityScore?: number;
  flags: string[];
  engineVersion?: string;
  policyVersion?: string;
  assessedAt?: string;
}

export interface ObservationRecord {
  id: string;
  sourceId?: string;
  studyAreaId?: string;
  spatialUnitId?: string | null;
  dataOrigin?: 'live' | 'historical' | 'synthetic' | 'fixture' | string;
  observationType: ObservationType | string;
  description?: string | null;
  reportedSeverity?: ReportedSeverity | string;
  observedAt: string;
  receivedAt?: string;
  availableAt?: string;
  location: ObservationLocation;
  assessment?: EvidenceAssessment;
  structuralAssessment?: StructuralAssessmentResult;
  reporterRef?: string;
  canManage?: boolean;
  properties?: Record<string, any>;
  createdAt?: string;
  validityStatus?: ValidityStatus | string;
  flags?: string[];
  status?: string;
}

export type ObservationItem = ObservationRecord;

export interface ObservationPaginationMeta {
  total?: number;
  limit?: number;
  cursor?: string | null;
  hasMore?: boolean;
}

export interface ObservationListResponse {
  data: ObservationRecord[];
  meta?: {
    pagination?: ObservationPaginationMeta;
    count?: number;
    nextCursor?: string | null;
  };
}

export interface ObservationDetailResponse {
  data: ObservationRecord;
}

export type ObservationResponse = ObservationDetailResponse;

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
  idempotentReplay?: boolean;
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

// ============================================================================
// Observation Images & Model V2 Image Intelligence
// ============================================================================

export interface ImageClassificationResult {
  status: 'queued' | 'completed' | 'failed' | string;
  predictedClass?: 'flooded' | 'non_flooded' | null;
  decision?: 'flood_detected' | 'no_flood_detected' | 'uncertain' | null;
  confidence?: number | null;
  entropy?: number | null;
  modelName?: string | null;
  modelVersion?: string | null;
}

export interface ObservationImageRecord {
  id: string;
  observationId: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  width?: number | null;
  height?: number | null;
  uploadedAt: string;
  sanitizedUrl?: string;
  classification: ImageClassificationResult;
}

export interface UploadImageResponse {
  data: ObservationImageRecord;
}

export interface ObservationImageListResponse {
  data: ObservationImageRecord[];
  meta?: {
    count: number;
  };
}

// ============================================================================
// Milestone 4: Unsafe-Area Assessment & Hazard Choropleth Contracts
// ============================================================================

export type HazardState =
  | 'insufficient_evidence'
  | 'no_evidence_of_hazard'
  | 'weak_support'
  | 'corroborated';

export type HazardAssessmentCategory =
  | 'insufficient_evidence'
  | 'low_concern'
  | 'moderate_concern'
  | 'high_concern'
  | 'urgent_review';

export type HazardScoreKind = 'none' | 'uncalibrated_heuristic' | 'calibrated_probability';

export interface HazardEvidenceLink {
  evidenceId: string;
  sourceType: 'citizen_observation' | 'live_weather' | 'historical_rainfall';
  observationId?: string | null;
  evidenceAssessmentId?: string | null;
  measurementId?: string | null;
  role: 'supporting' | 'contradicting' | 'contextual' | 'excluded';
  reasonCode: string;
  independenceGroup?: string | null;
  contribution: number;
}

export interface HazardAssessment {
  studyAreaId: string;
  spatialUnitId: string;
  cellKey: string;
  geometry?: any;
  hazardType: 'urban_flooding';
  validAt: string;
  windowStart: string;
  evidenceCutoffAt: string;
  computedAt: string;
  method: string;
  methodVersion: string;
  configHash: string;
  state: HazardState;
  assessmentCategory: HazardAssessmentCategory;
  evidenceSupportScore: number | null;
  scoreKind: HazardScoreKind;
  explanation: string;
  evidenceSummary: {
    totalEvidenceItems: number;
    excludedEvidenceItems: number;
    uniqueWitnesses: number;
    passedQcCount: number;
    floodImageCount: number;
    hasLiveWeather: boolean;
    hasHistoricalRain: boolean;
  };
  evidenceLinks?: HazardEvidenceLink[];
  inputManifest?: any;
  limitations: string[];
}

export interface HazardAssessmentsResponse {
  data: HazardAssessment[];
  meta: {
    studyAreaId: string;
    algorithmVersion: string;
    method: string;
    referenceTime: string;
    pagination: {
      total: number;
      limit: number;
      offset: number;
      returned: number;
    };
    scientificDisclaimers: string[];
  };
}

export interface HazardAssessmentFeatureProperties {
  spatialUnitId: string;
  cellKey: string;
  studyAreaId: string;
  state: HazardState;
  assessmentCategory: HazardAssessmentCategory;
  evidenceSupportScore: number | null;
  scoreKind: HazardScoreKind;
  explanation: string;
  uniqueWitnesses: number;
  passedQcCount: number;
  floodImageCount: number;
  hasLiveWeather: boolean;
  hasHistoricalRain: boolean;
  validAt: string;
  computedAt: string;
  method: string;
  methodVersion: string;
  configHash: string;
  limitations: string[];
}

export interface HazardAssessmentGeoJsonResponse {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: {
      type: 'Polygon' | 'MultiPolygon';
      coordinates: any;
    };
    properties: HazardAssessmentFeatureProperties;
  }>;
  meta: {
    studyAreaId: string;
    algorithmVersion: string;
    method: string;
    referenceTime: string;
    pagination: {
      total: number;
      limit: number;
      offset: number;
      returned: number;
    };
    scientificDisclaimers: string[];
  };
}

export interface GetHazardAssessmentsOptions {
  limit?: number;
  offset?: number;
  bbox?: string;
  asOf?: string;
  format?: 'json' | 'geojson';
  activeOnly?: boolean;
}


// =============================================================================
// Nugen Intelligence AI Types (PCCOE Indradhanu Hackathon 2026)
// =============================================================================

export type NugenReportedCondition =
  | 'flood'
  | 'water_accumulation'
  | 'no_flood'
  | 'uncertain'
  | 'not_applicable';

export interface NugenInterpretationData {
  summary: string;
  reported_condition: NugenReportedCondition;
  reported_impact: string | null;
  reported_time: string | null;
  missing_information: string[];
  requires_human_review: boolean;
}

export interface AiInterpretationResponse {
  status: 'completed' | 'queued' | 'error';
  modelId: string;
  interpretation: NugenInterpretationData;
  disclaimer: string;
  latencyMs: number;
  timestamp: string;
}

export interface AiStatusResponse {
  enabled: boolean;
  modelConfigured: boolean;
  modelId: string | null;
  apiUrl: string;
  timeoutMs: number;
  maxTokens: number;
}

export interface VapidPublicKeyResponse {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushSubscriptionStatusResponse {
  subscribed: boolean;
  isActive?: boolean;
  revoked?: boolean;
  updatedAt?: string;
}

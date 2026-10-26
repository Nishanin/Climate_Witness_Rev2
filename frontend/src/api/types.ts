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
    details?: ApiErrorDetail[] | Record<string, unknown>;
  };
}

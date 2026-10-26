/**
 * Deterministic Test Fixtures for Frontend Unit & Component Testing
 * Explicitly labeled as test-only mocks.
 */

import type {
  HealthResponse,
  ReadinessResponse,
  StudyArea,
  StudyAreaListResponse,
  StudyAreaGeoJsonResponse,
  SpatialUnitsGeoJsonResponse,
  RainfallResponse
} from '../../api/types';

export const mockHealthResponse: HealthResponse = {
  status: 'ok',
  service: 'climate-witness-backend',
  version: '0.1.0',
  uptimeSeconds: 120,
  timestamp: '2026-10-24T18:00:00.000Z'
};

export const mockReadinessReadyResponse: ReadinessResponse = {
  status: 'ready',
  service: 'climate-witness-backend',
  dependencies: {
    database: {
      status: 'connected',
      database: 'climate_witness_dev',
      user: 'cw_app'
    },
    postgis: {
      status: 'available',
      version: '3.3.2'
    },
    studyArea: {
      configured: true,
      activeName: 'PMC_Pune',
      note: 'PMC study area active'
    }
  },
  timestamp: '2026-10-24T18:00:00.000Z'
};

export const mockReadinessDegradedResponse: ReadinessResponse = {
  status: 'unhealthy',
  service: 'climate-witness-backend',
  dependencies: {
    database: {
      status: 'connected',
      database: 'climate_witness_dev',
      user: 'cw_app'
    },
    postgis: {
      status: 'unavailable'
    }
  },
  timestamp: '2026-10-24T18:00:00.000Z'
};

export const mockPmcStudyArea: StudyArea = {
  id: '1',
  name: 'PMC_Pune',
  displayName: 'Pune Municipal Corporation',
  country: 'India',
  timezone: 'Asia/Kolkata',
  active: true,
  areaSqKm: 251.13,
  bboxWkt: 'POLYGON((73.751 18.428, 73.978 18.428, 73.978 18.620, 73.751 18.620, 73.751 18.428))',
  configuration: {
    source: 'DataMeet Pune Municipal Spatial Data',
    sha256: '8988021aa25b9c2655cb406c2e31d18d5da55725542bc47c29e6cce1c40fcd26',
    boundaryStatus: 'provisional_historical_core',
    jurisdictionCompleteness: 'provisional_partial_coverage',
    coverageLimitation: 'Covers historical 15 administrative wards (2017 delimitation, ~251.13 km²). Excludes 34 peripheral villages merged in late-2017 and June 2021 that expanded statutory PMC jurisdiction to ~516.18 km².',
    wardCount: 15
  }
};

export const mockStudyAreaListResponse: StudyAreaListResponse = {
  data: [mockPmcStudyArea],
  meta: { count: 1 }
};

export const mockStudyAreaGeoJsonResponse: StudyAreaGeoJsonResponse = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: '1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [73.80, 18.50],
            [73.90, 18.50],
            [73.90, 18.60],
            [73.80, 18.60],
            [73.80, 18.50]
          ]
        ]
      },
      properties: {
        id: '1',
        name: 'PMC_Pune',
        active: true,
        timezone: 'Asia/Kolkata',
        areaSqKm: 251.13,
        bbox: 'POLYGON((...))',
        configuration: mockPmcStudyArea.configuration
      }
    }
  ],
  meta: {
    count: 1,
    crs: 'urn:ogc:def:crs:OGC:1.3:CRS84'
  }
};

export const mockSpatialUnitsGeoJsonResponse: SpatialUnitsGeoJsonResponse = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: '101',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [73.84, 18.51],
            [73.845, 18.51],
            [73.845, 18.515],
            [73.84, 18.515],
            [73.84, 18.51]
          ]
        ]
      },
      properties: {
        id: '101',
        studyAreaId: '1',
        cellKey: 'pmc_500m_c01_r01',
        cellSizeM: 500
      }
    }
  ],
  meta: {
    studyAreaId: '1',
    studyAreaName: 'PMC_Pune',
    gridPurpose: 'spatial_indexing_and_aggregation',
    scientificLimitation: 'The 500m grid provides spatial indexing and citizen evidence aggregation. It does NOT represent environmental rainfall resolution (~10 km) or imply downscaled street-level flood predictions.',
    pagination: {
      total: 1168,
      limit: 100,
      offset: 0,
      count: 1,
      hasMore: true
    },
    crs: 'urn:ogc:def:crs:OGC:1.3:CRS84'
  }
};

export const mockRainfallResponse: RainfallResponse = {
  data: [
    {
      id: '25',
      sourceId: '8',
      sourceName: 'NASA_GPM_IMERG_Late_Sample',
      provider: 'Illustrative Test Fixture (Unverified)',
      dataOrigin: 'synthetic',
      variable: 'rain_rate',
      value: 18.4,
      unit: 'mm/hr',
      validStart: '2024-07-25T06:00:00.000Z',
      validEnd: '2024-07-25T06:30:00.000Z',
      availableAt: '2024-07-25T20:30:00.000Z',
      productVersion: '3B-HHR.MS.MRG.3IMERG.V07B',
      naturalKey: '3B-HHR.MS.MRG.3IMERG.V07B|rain_rate|imerg_0.1deg_c737_r184|2024-07-25T06:00:00Z/2024-07-25T06:30:00Z',
      quality: {
        random_error: 3.8,
        probability_liquid: 100,
        calibration_status: 'calibrated'
      }
    },
    {
      id: '26',
      sourceId: '8',
      sourceName: 'NASA_GPM_IMERG_Late_Sample',
      provider: 'Illustrative Test Fixture (Unverified)',
      dataOrigin: 'synthetic',
      variable: 'rain_rate',
      value: 24.2,
      unit: 'mm/hr',
      validStart: '2024-07-25T06:30:00.000Z',
      validEnd: '2024-07-25T07:00:00.000Z',
      availableAt: '2024-07-25T21:00:00.000Z',
      productVersion: '3B-HHR.MS.MRG.3IMERG.V07B',
      naturalKey: '3B-HHR.MS.MRG.3IMERG.V07B|rain_rate|imerg_0.1deg_c737_r185|2024-07-25T06:30:00Z/2024-07-25T07:00:00Z',
      quality: {
        random_error: 4.5,
        probability_liquid: 100,
        calibration_status: 'calibrated'
      }
    }
  ],
  meta: {
    dataset: 'NASA GPM IMERG Late Precipitation L3 (Illustrative Fixture)',
    variable: 'rain_rate',
    unit: 'mm/hr',
    nominalResolution: '0.1 degree (~10 km)',
    provenanceStatus: 'unverified_synthetic_fixture',
    gridDecouplingNote: 'Spatial unit grid (500m) is strictly for spatial indexing and citizen evidence aggregation. Environmental rainfall data (~10 km) is decoupled from the 500m grid and must not be interpreted as street-level resolution.',
    dataOriginCaveat: 'SYNTHETIC TEST FIXTURE: Rainfall values are illustrative test data structured according to the NASA GPM IMERG specification for pipeline verification. They are NOT authenticated NASA satellite observations and do NOT confirm localized street-level flooding.',
    pagination: {
      total: 2,
      limit: 50,
      offset: 0,
      count: 2,
      hasMore: false
    }
  }
};

export const mockHistoricalRainfallResponse: RainfallResponse = {
  data: [
    {
      id: '101',
      sourceId: '33',
      sourceName: 'NASA_GPM_IMERG_V07B',
      provider: 'NASA Goddard Earth Sciences Data and Information Services Center (GES DISC)',
      dataOrigin: 'historical',
      variable: 'rain_rate',
      value: 8.68,
      unit: 'mm/hr',
      validStart: '2024-07-25T09:00:00.000Z',
      validEnd: '2024-07-25T09:29:59.999Z',
      availableAt: '2025-01-10T07:00:09.000Z',
      productVersion: 'V07B',
      naturalKey: 'V07B|rain_rate|imerg_0.1deg_c7375_r1845|2024-07-25T09:00:00.000Z/2024-07-25T09:29:59.999Z',
      quality: {
        random_error: 26.76,
        probability_liquid: 100,
        calibration_status: 'calibrated'
      }
    }
  ],
  meta: {
    dataset: 'NASA GPM IMERG Final Precipitation L3 (V07B)',
    variable: 'rain_rate',
    measurementType: 'satellite_estimated_precipitation',
    unit: 'mm/hr',
    nominalResolution: '0.1 degree (~10 km)',
    provenanceStatus: 'authenticated_satellite_estimate',
    sourceProvenance: 'authenticated_nasa_earthdata_granule',
    scientificValidation: 'unverified_remote_sensing_estimate',
    independentGroundValidation: false,
    gridDecouplingNote:
      'Spatial unit grid (500m) is strictly for spatial indexing and citizen evidence aggregation. Environmental rainfall data (~10 km) is decoupled from the 500m grid and must not be interpreted as street-level resolution.',
    dataOriginCaveat:
      'AUTHENTICATED SATELLITE ESTIMATE: Precipitation estimates ingested directly from NASA GPM IMERG V07B granules. Represents regional satellite-estimated precipitation context (~10 km resolution). It is NOT independently verified ground observation and does NOT confirm localized street-level flooding.',
    pagination: {
      total: 1,
      limit: 50,
      offset: 0,
      count: 1,
      hasMore: false
    }
  }
};

export const mockHistoricalRainfallGeoJsonResponse = {
  type: 'FeatureCollection' as const,
  features: [
    {
      type: 'Feature' as const,
      id: '101',
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [73.8, 18.5],
            [73.9, 18.5],
            [73.9, 18.6],
            [73.8, 18.6],
            [73.8, 18.5]
          ]
        ]
      },
      properties: mockHistoricalRainfallResponse.data[0]
    }
  ],
  meta: {
    ...mockHistoricalRainfallResponse.meta,
    crs: 'urn:ogc:def:crs:OGC:1.3:CRS84'
  }
};

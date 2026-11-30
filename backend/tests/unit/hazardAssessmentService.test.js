import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HazardAssessmentService } from '../../src/services/hazard/hazardAssessmentService.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Hazard Assessment Service Orchestration & Contract Tests (hazardAssessmentService.js)', () => {
  const mockSpatialUnits = [
    {
      id: 'unit-1',
      studyAreaId: '1',
      cellKey: 'cell_500m_01',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [73.850, 18.515],
            [73.860, 18.515],
            [73.860, 18.525],
            [73.850, 18.525],
            [73.850, 18.515]
          ]
        ]
      }
    }
  ];

  const createSampleObs = (id = '1') => ({
    id,
    sourceId: 'src:1',
    studyAreaId: '1',
    spatialUnitId: 'unit-1',
    dataOrigin: 'citizen_witness',
    observationType: 'flood_depth',
    description: 'Water ponding near bus stop',
    reportedSeverity: 'high',
    observedAt: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    availableAt: new Date().toISOString(),
    latitude: 18.520,
    longitude: 73.855,
    locationAccuracyM: 10,
    locationMethod: 'gps',
    assessmentStatus: 'passed_structural_checks',
    assessmentFlags: [],
    assessmentReasonCodes: ['VALID_STRUCTURAL_REPORT'],
    assessmentQualityScore: 0.85
  });

  // 1. Repository returns documented structured result: { items: [...], total, hasMore, nextCursor }
  it('1. Handles observation repository returning documented structured result { items, total, hasMore }', async () => {
    const mockObs = createSampleObs('obs-struct-1');
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => mockSpatialUnits,
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => ({
          items: [mockObs],
          total: 1,
          hasMore: false,
          nextCursor: null
        })
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    const result = await service.getStudyAreaAssessments('1');
    assert.ok(result);
    assert.ok(Array.isArray(result.data));
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].spatialUnitId, 'unit-1');
    assert.equal(result.data[0].evidenceSummary.totalEvidenceItems, 1);
    assert.equal(result.meta.method, 'B2_qc_fusion');
  });

  // 2. Repository returns an array of observations
  it('2. Handles observation repository returning a plain array of observations', async () => {
    const mockObs = createSampleObs('obs-arr-1');
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => mockSpatialUnits,
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => [mockObs]
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    const result = await service.getStudyAreaAssessments('1');
    assert.ok(result);
    assert.ok(Array.isArray(result.data));
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].evidenceSummary.totalEvidenceItems, 1);
  });

  // 3. Repository returns zero observations (empty structured result or empty array)
  it('3. Handles zero observations gracefully without generating synthetic hazards', async () => {
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => mockSpatialUnits,
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => ({
          items: [],
          total: 0,
          hasMore: false,
          nextCursor: null
        })
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    const result = await service.getStudyAreaAssessments('1');
    assert.ok(result);
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].state, 'insufficient_evidence');
    assert.equal(result.data[0].evidenceSummary.totalEvidenceItems, 0);
  });

  // 4. Repository throws an error (fails closed with DATABASE_UNAVAILABLE)
  it('4. Converts observation repository failure into 503 DATABASE_UNAVAILABLE structured error', async () => {
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => mockSpatialUnits,
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => {
          throw new Error('Connection terminated unexpectedly');
        }
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    await assert.rejects(
      async () => {
        await service.getStudyAreaAssessments('1');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'DATABASE_UNAVAILABLE');
        assert.equal(err.statusCode, 503);
        assert.ok(err.message.includes('Observation repository unavailable'));
        return true;
      }
    );
  });

  // 5. Returns valid GeoJSON FeatureCollection when format=geojson
  it('5. Hazard assessment returns valid GeoJSON FeatureCollection for a valid study area', async () => {
    const mockObs = createSampleObs('obs-geojson-1');
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => mockSpatialUnits,
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => ({
          items: [mockObs],
          total: 1,
          hasMore: false,
          nextCursor: null
        })
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    const geojson = await service.getStudyAreaAssessments('1', { format: 'geojson' });
    assert.equal(geojson.type, 'FeatureCollection');
    assert.ok(Array.isArray(geojson.features));
    assert.equal(geojson.features.length, 1);
    assert.equal(geojson.features[0].type, 'Feature');
    assert.ok(geojson.features[0].geometry);
    assert.equal(geojson.features[0].properties.spatialUnitId, 'unit-1');
    assert.ok(geojson.meta);
    assert.equal(geojson.meta.method, 'B2_qc_fusion');
    assert.ok(geojson.meta.scientificDisclaimers);
  });

  // 6. Genuine dependency failure on spatial units or environmental returns structured error
  it('6. Genuine spatial unit dependency failure throws 503 DATABASE_UNAVAILABLE', async () => {
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => {
          throw new Error('connect ECONNREFUSED 127.0.0.1:5433');
        },
        countSpatialUnits: async () => 0
      },
      observationRepository: {
        findObservations: async () => ({ items: [], total: 0 })
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    await assert.rejects(
      async () => {
        await service.getStudyAreaAssessments('1');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'DATABASE_UNAVAILABLE');
        assert.equal(err.statusCode, 503);
        return true;
      }
    );
  });

  // 7. Invalid repository contract structure throws REPOSITORY_CONTRACT_ERROR
  it('7. Unrecognized observation repository structure throws 500 REPOSITORY_CONTRACT_ERROR', async () => {
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findSpatialUnits: async () => mockSpatialUnits,
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => 'unexpected string response'
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    await assert.rejects(
      async () => {
        await service.getStudyAreaAssessments('1');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'REPOSITORY_CONTRACT_ERROR');
        assert.equal(err.statusCode, 500);
        return true;
      }
    );
  });
  // 8. Resolves canonical study-area name (e.g. 'PMC_Pune') through findByIdOrName to numeric ID
  it('8. Resolves canonical study-area name "PMC_Pune" to numeric ID and passes numeric ID to findSpatialUnits', async () => {
    let capturedUnitSearchId = null;
    let capturedObsSearchId = null;
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findByIdOrName: async (idOrName) => {
          if (idOrName === 'PMC_Pune') {
            return { id: '42', name: 'PMC_Pune' };
          }
          return null;
        },
        findSpatialUnits: async (id) => {
          capturedUnitSearchId = id;
          return mockSpatialUnits.map((u) => ({ ...u, studyAreaId: id }));
        },
        countSpatialUnits: async (id) => {
          assert.equal(id, '42');
          return 1;
        }
      },
      observationRepository: {
        findObservations: async ({ studyAreaId }) => {
          capturedObsSearchId = studyAreaId;
          return [];
        }
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    const result = await service.getStudyAreaAssessments('PMC_Pune', { format: 'geojson' });
    assert.equal(capturedUnitSearchId, '42', 'Must pass resolved numeric ID to findSpatialUnits');
    assert.equal(capturedObsSearchId, '42', 'Must pass resolved numeric ID to observation repository');
    assert.equal(result.type, 'FeatureCollection');
    assert.equal(result.meta.studyAreaId, '42');
    assert.equal(result.meta.studyAreaName, 'PMC_Pune');
    assert.equal(result.features.length, 1);
  });

  // 9. Resolves numeric study-area ID through findByIdOrName
  it('9. Resolves numeric study-area ID "1" through findByIdOrName successfully', async () => {
    let capturedId = null;
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findByIdOrName: async (idOrName) => {
          if (idOrName === '1') {
            return { id: '1', name: 'PMC_Pune' };
          }
          return null;
        },
        findSpatialUnits: async (id) => {
          capturedId = id;
          return mockSpatialUnits;
        },
        countSpatialUnits: async () => 1
      },
      observationRepository: {
        findObservations: async () => []
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    const result = await service.getStudyAreaAssessments('1');
    assert.equal(capturedId, '1');
    assert.equal(result.meta.studyAreaId, '1');
    assert.equal(result.meta.studyAreaName, 'PMC_Pune');
  });

  // 10. Returns 404 NOT_FOUND when study area does not exist
  it('10. Throws 404 NOT_FOUND when study area identifier is unknown/nonexistent', async () => {
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findByIdOrName: async () => null,
        findSpatialUnits: async () => [],
        countSpatialUnits: async () => 0
      },
      observationRepository: {
        findObservations: async () => []
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    await assert.rejects(
      async () => {
        await service.getStudyAreaAssessments('unknown_area_999');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'NOT_FOUND');
        assert.equal(err.statusCode, 404);
        assert.ok(err.message.includes('unknown_area_999'));
        return true;
      }
    );
  });

  // 11. Throws 503 DATABASE_UNAVAILABLE when study area resolution repository fails
  it('11. Throws 503 DATABASE_UNAVAILABLE when findByIdOrName encounters database error', async () => {
    const service = new HazardAssessmentService({
      studyAreaRepository: {
        findByIdOrName: async () => {
          throw new Error('connection closed by peer');
        },
        findSpatialUnits: async () => [],
        countSpatialUnits: async () => 0
      },
      observationRepository: {
        findObservations: async () => []
      },
      environmentalRepository: {
        findMeasurements: async () => []
      },
      weatherService: {
        getCurrentWeather: async () => null
      }
    });

    await assert.rejects(
      async () => {
        await service.getStudyAreaAssessments('PMC_Pune');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'DATABASE_UNAVAILABLE');
        assert.equal(err.statusCode, 503);
        assert.ok(err.message.includes('Study area resolution service unavailable'));
        return true;
      }
    );
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { hazardAssessmentService } from '../../src/services/hazard/hazardAssessmentService.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Hazard Assessment Controller & API Routes (hazardController.js)', () => {
  const app = createApp();

  const mockAssessmentData = [
    {
      studyAreaId: '1',
      spatialUnitId: '1',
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
      },
      hazardType: 'urban_flooding',
      state: 'weak_support',
      assessmentCategory: 'moderate_concern',
      evidenceSupportScore: 0.45,
      scoreKind: 'uncalibrated_heuristic',
      explanation: 'Moderate Concern: Single ground observation passed format validation.',
      evidenceSummary: {
        totalEvidenceItems: 1,
        excludedEvidenceItems: 0,
        uniqueWitnesses: 1,
        passedQcCount: 1,
        floodImageCount: 0,
        hasLiveWeather: false,
        hasHistoricalRain: false
      },
      evidenceLinks: [],
      inputManifest: { rulesApplied: ['RULE_SINGLE_UNCORROBORATED_REPORT'] },
      limitations: ['Assessment scores are uncalibrated deterministic heuristics, NOT calibrated flood probabilities.']
    }
  ];

  it('GET /api/v1/hazards/assessments returns 503 DATABASE_UNAVAILABLE when spatial unit database is unreachable (AUD-06)', async () => {
    const originalFind = hazardAssessmentService.studyAreaRepo.findSpatialUnits;
    hazardAssessmentService.studyAreaRepo.findSpatialUnits = async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:5433');
    };

    try {
      const res = await request(app)
        .get('/api/v1/hazards/assessments?studyAreaId=1')
        .expect(503);

      assert.ok(res.body.error);
      assert.equal(res.body.error.code, 'DATABASE_UNAVAILABLE');
      assert.ok(res.body.error.message.includes('unavailable'));
    } finally {
      hazardAssessmentService.studyAreaRepo.findSpatialUnits = originalFind;
    }
  });

  it('GET /api/v1/hazards/assessments returns 200 with structured JSON assessments and scientific disclaimers', async () => {
    const originalGet = hazardAssessmentService.getStudyAreaAssessments;
    hazardAssessmentService.getStudyAreaAssessments = async (studyAreaId, options = {}) => {
      if (options.format === 'geojson') {
        return {
          type: 'FeatureCollection',
          features: mockAssessmentData.map((a) => ({
            type: 'Feature',
            geometry: a.geometry,
            properties: { ...a }
          })),
          meta: {
            studyAreaId: String(studyAreaId),
            method: 'B2_qc_fusion',
            scientificDisclaimers: ['Assessment scores are uncalibrated deterministic heuristics.']
          }
        };
      }
      return {
        data: mockAssessmentData,
        meta: {
          studyAreaId: String(studyAreaId),
          method: 'B2_qc_fusion',
          scientificDisclaimers: ['Assessment scores are uncalibrated deterministic heuristics.']
        }
      };
    };

    try {
      const res = await request(app)
        .get('/api/v1/hazards/assessments?studyAreaId=1')
        .expect('Content-Type', /json/)
        .expect(200);

      assert.ok(Array.isArray(res.body.data));
      assert.ok(res.body.meta);
      assert.equal(res.body.meta.method, 'B2_qc_fusion');
      assert.ok(res.body.meta.scientificDisclaimers);
      assert.ok(res.body.meta.scientificDisclaimers.some((d) => d.includes('uncalibrated')));

      const item = res.body.data[0];
      assert.equal(item.spatialUnitId, '1');
      assert.equal(item.state, 'weak_support');
      assert.equal(item.assessmentCategory, 'moderate_concern');
      assert.equal(item.scoreKind, 'uncalibrated_heuristic');
      assert.ok(item.limitations);
    } finally {
      hazardAssessmentService.getStudyAreaAssessments = originalGet;
    }
  });

  it('GET /api/v1/hazards/assessments?format=geojson returns valid GeoJSON FeatureCollection', async () => {
    const originalGet = hazardAssessmentService.getStudyAreaAssessments;
    hazardAssessmentService.getStudyAreaAssessments = async (studyAreaId, options = {}) => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: mockAssessmentData[0].geometry,
          properties: {
            spatialUnitId: '1',
            cellKey: 'cell_500m_01',
            state: 'weak_support',
            assessmentCategory: 'moderate_concern',
            scoreKind: 'uncalibrated_heuristic'
          }
        }
      ],
      meta: {
        studyAreaId: String(studyAreaId),
        method: 'B2_qc_fusion'
      }
    });

    try {
      const res = await request(app)
        .get('/api/v1/hazards/assessments?studyAreaId=1&format=geojson')
        .expect('Content-Type', /json/)
        .expect(200);

      assert.equal(res.body.type, 'FeatureCollection');
      assert.ok(Array.isArray(res.body.features));
      assert.ok(res.body.meta);
      assert.equal(res.body.meta.method, 'B2_qc_fusion');

      const feature = res.body.features[0];
      assert.equal(feature.type, 'Feature');
      assert.ok(feature.properties);
      assert.equal(feature.properties.assessmentCategory, 'moderate_concern');
      assert.equal(feature.properties.state, 'weak_support');
      assert.equal(feature.properties.scoreKind, 'uncalibrated_heuristic');
    } finally {
      hazardAssessmentService.getStudyAreaAssessments = originalGet;
    }
  });

  it('GET /api/v1/hazards/areas/1/spatial-units/1 returns unit assessment or 404', async () => {
    const originalGetUnit = hazardAssessmentService.getSpatialUnitAssessment;
    hazardAssessmentService.getSpatialUnitAssessment = async (studyAreaId, spatialUnitId) => {
      if (spatialUnitId === '1') {
        return {
          data: {
            ...mockAssessmentData[0],
            spatialUnitId: '1',
            inputManifest: { method: 'B2_qc_fusion' }
          },
          meta: { studyAreaId: '1' }
        };
      }
      throw new AppError('SPATIAL_UNIT_NOT_FOUND', `Unit ${spatialUnitId} not found`, 404);
    };

    try {
      const res = await request(app).get('/api/v1/hazards/areas/1/spatial-units/1').expect(200);
      assert.equal(res.body.data.spatialUnitId, '1');
      assert.ok(res.body.data.inputManifest);

      const notFoundRes = await request(app).get('/api/v1/hazards/areas/1/spatial-units/nonexistent-999').expect(404);
      assert.equal(notFoundRes.body.error.code, 'SPATIAL_UNIT_NOT_FOUND');
    } finally {
      hazardAssessmentService.getSpatialUnitAssessment = originalGetUnit;
    }
  });

  it('verifies weatherService is called with { lat, lon } object signature (AUD-01)', async () => {
    let capturedArgs = null;
    const originalWeather = hazardAssessmentService.weatherSvc.getCurrentWeather;
    hazardAssessmentService.weatherSvc.getCurrentWeather = async (args) => {
      capturedArgs = args;
      return {
        latitude: 18.5204,
        longitude: 73.8567,
        current: { precipitation: 0, weather_code: 0, time: new Date().toISOString() }
      };
    };

    const originalFindUnits = hazardAssessmentService.studyAreaRepo.findSpatialUnits;
    const originalCount = hazardAssessmentService.studyAreaRepo.countSpatialUnits;
    const originalFindById = hazardAssessmentService.studyAreaRepo.findByIdOrName;
    const originalObs = hazardAssessmentService.observationRepo.findObservations;
    const originalEnv = hazardAssessmentService.environmentalRepo.findMeasurements;
    hazardAssessmentService.studyAreaRepo.findByIdOrName = async (id) => ({ id: String(id), name: 'PMC_Pune' });
    hazardAssessmentService.studyAreaRepo.findSpatialUnits = async () => [
      { id: '1', cellKey: 'cell_01', geometry: null }
    ];
    hazardAssessmentService.studyAreaRepo.countSpatialUnits = async () => 1;
    hazardAssessmentService.observationRepo.findObservations = async () => [];
    hazardAssessmentService.environmentalRepo.findMeasurements = async () => [];

    try {
      await hazardAssessmentService.getStudyAreaAssessments('1');
      assert.ok(capturedArgs, 'weatherService should be called');
      assert.equal(typeof capturedArgs, 'object');
      assert.equal(capturedArgs.lat, 18.5204);
      assert.equal(capturedArgs.lon, 73.8567);
    } finally {
      hazardAssessmentService.weatherSvc.getCurrentWeather = originalWeather;
      hazardAssessmentService.studyAreaRepo.findSpatialUnits = originalFindUnits;
      hazardAssessmentService.studyAreaRepo.countSpatialUnits = originalCount;
      hazardAssessmentService.studyAreaRepo.findByIdOrName = originalFindById;
      hazardAssessmentService.observationRepo.findObservations = originalObs;
      hazardAssessmentService.environmentalRepo.findMeasurements = originalEnv;
    }
  });

  it('GET /api/v1/hazards/assessments returns 400 for invalid format query', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/assessments?format=unsupported')
      .expect(400);

    assert.ok(res.body.error);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(JSON.stringify(res.body.error).includes('format'));
  });

  it('GET /api/v1/hazards/assessments returns 400 for invalid bbox format', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/assessments?bbox=18.5,73.8') // Only 2 numbers instead of 4
      .expect(400);

    assert.ok(res.body.error);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(JSON.stringify(res.body.error).includes('bbox'));
  });
  it('GET /api/v1/hazards/assessments supports limit up to 2000 and defaults to 1200', async () => {
    let capturedOptions = null;
    let capturedId = null;
    const originalGet = hazardAssessmentService.getStudyAreaAssessments;
    hazardAssessmentService.getStudyAreaAssessments = async (studyAreaId, options = {}) => {
      capturedId = studyAreaId;
      capturedOptions = options;
      return { data: [], meta: { count: 0 } };
    };

    try {
      // Test default limit is 1200
      await request(app).get('/api/v1/hazards/assessments?studyAreaId=PMC_Pune').expect(200);
      assert.equal(capturedId, 'PMC_Pune');
      assert.equal(capturedOptions.limit, 1200);

      // Test explicit limit=2000
      await request(app).get('/api/v1/hazards/assessments?studyAreaId=PMC_Pune&limit=2000').expect(200);
      assert.equal(capturedOptions.limit, 2000);
    } finally {
      hazardAssessmentService.getStudyAreaAssessments = originalGet;
    }
  });

  it('GET /api/v1/hazards/assessments returns 400 when limit exceeds 2000', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/assessments?limit=2500')
      .expect(400);

    assert.ok(res.body.error);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(JSON.stringify(res.body.error).includes('limit'));
  });
});

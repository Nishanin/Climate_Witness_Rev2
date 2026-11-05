import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';

describe('Hazard Assessment Controller & API Routes (hazardController.js)', () => {
  const app = createApp();

  it('GET /api/v1/hazards/assessments returns 200 with structured JSON assessments and scientific disclaimers', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/assessments?studyAreaId=1')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.meta);
    assert.equal(res.body.meta.method, 'B2_qc_fusion');
    assert.ok(res.body.meta.scientificDisclaimers);
    assert.ok(res.body.meta.scientificDisclaimers.some((d) => d.includes('uncalibrated')));

    if (res.body.data.length > 0) {
      const item = res.body.data[0];
      assert.ok(item.spatialUnitId);
      assert.ok(item.state);
      assert.ok(item.assessmentCategory);
      assert.ok(item.scoreKind === 'none' || item.scoreKind === 'uncalibrated_heuristic');
      assert.ok(item.limitations);
    }
  });

  it('GET /api/v1/hazards/assessments?format=geojson returns valid GeoJSON FeatureCollection', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/assessments?studyAreaId=1&format=geojson')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.equal(res.body.type, 'FeatureCollection');
    assert.ok(Array.isArray(res.body.features));
    assert.ok(res.body.meta);
    assert.equal(res.body.meta.method, 'B2_qc_fusion');

    if (res.body.features.length > 0) {
      const feature = res.body.features[0];
      assert.equal(feature.type, 'Feature');
      assert.ok(feature.properties);
      assert.ok(feature.properties.assessmentCategory);
      assert.ok(feature.properties.state);
      assert.ok(feature.properties.scoreKind);
    }
  });

  it('GET /api/v1/hazards/areas/1/spatial-units/1 returns unit assessment or 404', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/areas/1/spatial-units/1');

    assert.ok(res.status === 200 || res.status === 404);
    if (res.status === 200) {
      assert.equal(res.body.data.spatialUnitId, '1');
      assert.ok(res.body.data.inputManifest);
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

  it('GET /api/v1/hazards/areas/1/spatial-units/nonexistent-999 returns 404', async () => {
    const res = await request(app)
      .get('/api/v1/hazards/areas/1/spatial-units/nonexistent-999')
      .expect(404);

    assert.ok(res.body.error);
    assert.equal(res.body.error.code, 'SPATIAL_UNIT_NOT_FOUND');
  });
});

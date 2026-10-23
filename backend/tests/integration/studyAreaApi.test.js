import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../../src/app.js';

describe('Study Area and Spatial Units API Routes (studyAreaApi.test.js)', () => {
  it('GET /api/v1/study-areas should return active study areas with metadata and geometry', async () => {
    const res = await request(app)
      .get('/api/v1/study-areas')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.ok(res.body.data, 'Expected response to contain data array');
    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.data.length >= 1, 'Expected at least one study area');

    const pmc = res.body.data.find((sa) => sa.name === 'PMC_Pune');
    assert.ok(pmc, 'Expected PMC_Pune study area to be present');
    assert.equal(pmc.active, true);
    assert.equal(pmc.timezone, 'Asia/Kolkata');
    assert.ok(pmc.areaSqKm > 200 && pmc.areaSqKm < 350, `Expected PMC area ~250 sq km, got ${pmc.areaSqKm}`);
    assert.ok(pmc.geometry);
    assert.equal(pmc.geometry.type, 'MultiPolygon');
    assert.ok(pmc.configuration.source);
    assert.equal(pmc.configuration.wardCount, 15);
    assert.equal(pmc.configuration.boundaryStatus, 'provisional_historical_core');
    assert.equal(pmc.configuration.jurisdictionCompleteness, 'provisional_partial_coverage');
    assert.ok(pmc.configuration.coverageLimitation.includes('15 administrative wards'));
  });

  it('GET /api/v1/study-areas?format=geojson should return GeoJSON FeatureCollection', async () => {
    const res = await request(app)
      .get('/api/v1/study-areas?format=geojson')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.equal(res.body.type, 'FeatureCollection');
    assert.ok(Array.isArray(res.body.features));
    assert.ok(res.body.features.length >= 1);

    const feature = res.body.features[0];
    assert.equal(feature.type, 'Feature');
    assert.equal(feature.geometry.type, 'MultiPolygon');
    assert.equal(feature.properties.name, 'PMC_Pune');
  });

  it('GET /api/v1/study-areas/:studyAreaId should return a single study area by name or ID', async () => {
    const resByName = await request(app)
      .get('/api/v1/study-areas/PMC_Pune')
      .expect(200);

    assert.equal(resByName.body.data.name, 'PMC_Pune');

    const resById = await request(app)
      .get(`/api/v1/study-areas/${resByName.body.data.id}`)
      .expect(200);

    assert.equal(resById.body.data.id, resByName.body.data.id);
  });

  it('GET /api/v1/study-areas/999999 should return 404 NOT_FOUND for non-existent study area', async () => {
    const res = await request(app)
      .get('/api/v1/study-areas/999999')
      .expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.ok(res.body.error.message.includes('not found'));
    assert.ok(res.body.error.requestId);
  });

  it('GET /api/v1/study-areas/PMC_Pune/spatial-units should return paginated spatial units', async () => {
    const res = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?limit=50&offset=0')
      .expect(200);

    assert.ok(Array.isArray(res.body.data));
    assert.equal(res.body.data.length, 50);
    assert.ok(res.body.meta.pagination.total >= 1100, `Expected > 1100 cells, got ${res.body.meta.pagination.total}`);
    assert.equal(res.body.meta.pagination.limit, 50);
    assert.equal(res.body.meta.pagination.offset, 0);
    assert.equal(res.body.meta.pagination.hasMore, true);
    assert.equal(res.body.meta.gridPurpose, 'spatial_indexing_and_aggregation');
    assert.ok(res.body.meta.scientificLimitation.includes('spatial indexing'));

    const cell = res.body.data[0];
    assert.ok(cell.id);
    assert.ok(cell.cellKey.startsWith('pmc_500m_c'));
    assert.equal(cell.cellSizeM, 500);
    assert.equal(cell.geometry.type, 'Polygon');
  });

  it('GET /api/v1/study-areas/PMC_Pune/spatial-units?format=geojson should return FeatureCollection for Leaflet', async () => {
    const res = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?format=geojson&limit=25')
      .expect(200);

    assert.equal(res.body.type, 'FeatureCollection');
    assert.equal(res.body.features.length, 25);
    assert.ok(res.body.meta.pagination);
    assert.equal(res.body.meta.gridPurpose, 'spatial_indexing_and_aggregation');
    assert.ok(res.body.meta.scientificLimitation.includes('spatial indexing'));

    const feature = res.body.features[0];
    assert.equal(feature.type, 'Feature');
    assert.equal(feature.geometry.type, 'Polygon');
    assert.ok(feature.properties.cellKey);
    assert.equal(feature.properties.cellSizeM, 500);
  });

  it('GET /api/v1/study-areas/PMC_Pune/spatial-units with bbox should filter units within bounds', async () => {
    // Small bounding box around Central Pune (Shivajinagar): [73.84, 18.51, 73.86, 18.53]
    const res = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?bbox=73.84,18.51,73.86,18.53&limit=50')
      .expect(200);

    assert.ok(res.body.data.length > 0 && res.body.data.length < 50);
    assert.ok(res.body.meta.pagination.total > 0 && res.body.meta.pagination.total < 100);
  });

  it('should reject invalid bbox parameter or limit > 2000 with 400 VALIDATION_ERROR', async () => {
    const resLimit = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?limit=5000')
      .expect(400);

    assert.equal(resLimit.body.error.code, 'VALIDATION_ERROR');

    const resBbox = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?bbox=not-a-bbox')
      .expect(400);

    assert.equal(resBbox.body.error.code, 'VALIDATION_ERROR');

    // Test inverted bounding box coordinates (minLon >= maxLon)
    const resInverted = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?bbox=100,20,50,40')
      .expect(400);

    assert.equal(resInverted.body.error.code, 'VALIDATION_ERROR');
    assert.equal(resInverted.body.error.details[0].path, 'bbox');

    // Test out of range coordinate bounds
    const resOutOfRange = await request(app)
      .get('/api/v1/study-areas/PMC_Pune/spatial-units?bbox=200,20,250,40')
      .expect(400);

    assert.equal(resOutOfRange.body.error.code, 'VALIDATION_ERROR');
    assert.equal(resOutOfRange.body.error.details[0].path, 'bbox');
  });

  it('GET /api/v1/study-areas/:studyAreaId/spatial-units for non-existent area should return 404 NOT_FOUND', async () => {
    const res = await request(app)
      .get('/api/v1/study-areas/non_existent_study_area_xyz/spatial-units')
      .expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.ok(res.body.error.message.includes('not found'));
    assert.ok(res.body.error.requestId);
    assert.ok(res.headers['x-request-id']);
  });
});

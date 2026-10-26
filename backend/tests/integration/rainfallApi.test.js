import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../../src/app.js';

describe('Environmental Rainfall API Routes (rainfallApi.test.js)', () => {
  it('GET /api/v1/rainfall?origin=synthetic should return imported IMERG rainfall observations with synthetic metadata', async () => {
    const res = await request(app)
      .get('/api/v1/rainfall?origin=synthetic')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.ok(res.body.data, 'Expected response to contain data array');
    assert.ok(Array.isArray(res.body.data));
    assert.equal(res.body.data.length, 6, 'Expected 6 valid IMERG observations (1 missing was preserved and excluded from measurements)');

    // Verify metadata and scientific caveats
    assert.equal(res.body.meta.dataset, 'NASA GPM IMERG Late Precipitation L3 (Illustrative Fixture)');
    assert.equal(res.body.meta.unit, 'mm/hr');
    assert.equal(res.body.meta.nominalResolution, '0.1 degree (~10 km)');
    assert.equal(res.body.meta.provenanceStatus, 'unverified_synthetic_fixture');
    assert.equal(res.body.meta.dataOrigin, 'synthetic');
    assert.ok(res.body.meta.gridDecouplingNote.includes('decoupled from the 500m grid'));
    assert.ok(res.body.meta.dataOriginCaveat.includes('SYNTHETIC TEST FIXTURE'));

    // Check first measurement record
    const record = res.body.data[0];
    assert.ok(record.id);
    assert.ok(['synthetic', 'fixture'].includes(record.dataOrigin));
    assert.equal(record.variable, 'rain_rate');
    assert.equal(record.unit, 'mm/hr');
    assert.ok(record.value > 0);
    assert.equal(record.coverageKind, 'grid_cell');
    assert.equal(record.coverage.type, 'Polygon');
    assert.equal(record.productVersion, '3B-HHR.MS.MRG.3IMERG.V07B');
    assert.ok(record.validStart);
    assert.ok(record.validEnd);
    assert.ok(record.availableAt);
    assert.ok(record.quality);
  });

  it('GET /api/v1/rainfall?origin=historical should return authentic NASA GPM IMERG observations', async () => {
    // Query scoped to the known 7-granule baseline window (7 intervals x 8 cells = 56 observations)
    const res = await request(app)
      .get('/api/v1/rainfall?origin=historical&from=2024-07-25T09:00:00Z&to=2024-07-25T12:30:00Z')
      .expect(200);

    assert.ok(res.body.data);
    assert.equal(res.body.meta.dataOrigin, 'historical');
    assert.equal(res.body.meta.provenanceStatus, 'authenticated_satellite_estimate');
    assert.equal(res.body.meta.measurementType, 'satellite_estimated_precipitation');
    assert.equal(res.body.meta.sourceProvenance, 'authenticated_nasa_earthdata_granule');
    assert.equal(res.body.meta.scientificValidation, 'unverified_remote_sensing_estimate');
    assert.equal(res.body.meta.independentGroundValidation, false);
    assert.equal(res.body.meta.dataset, 'NASA GPM IMERG Final Precipitation L3 (V07B)');
    assert.equal(res.body.meta.pagination.total, 56);
    assert.equal(res.body.data.length, 50); // Default limit is 50

    const record = res.body.data[0];
    assert.equal(record.dataOrigin, 'historical');
    assert.equal(record.unit, 'mm/hr');
    assert.ok(record.value >= 0);
    assert.ok(record.quality.provenance.doi.includes('10.5067/GPM/IMERG'));
    assert.ok(record.quality.provenance.fileSha256);

    // Unscoped historical query also validates authentic satellite estimates across full available dataset
    const resUnscoped = await request(app)
      .get('/api/v1/rainfall?origin=historical')
      .expect(200);
    assert.ok(resUnscoped.body.meta.pagination.total >= 56, 'Historical observations count must be at least 56');
    assert.equal(resUnscoped.body.data.length, 50);
  });

  it('GET /api/v1/environmental/measurements should be an exact alias of /rainfall', async () => {
    const res = await request(app)
      .get('/api/v1/environmental/measurements?origin=synthetic')
      .expect(200);

    assert.equal(res.body.data.length, 6);
    assert.equal(res.body.meta.unit, 'mm/hr');
  });

  it('GET /api/v1/rainfall?format=geojson should return GeoJSON FeatureCollection for Leaflet map overlay', async () => {
    const res = await request(app)
      .get('/api/v1/rainfall?origin=synthetic&format=geojson')
      .expect(200);

    assert.equal(res.body.type, 'FeatureCollection');
    assert.equal(res.body.features.length, 6);

    const feature = res.body.features[0];
    assert.equal(feature.type, 'Feature');
    assert.equal(feature.geometry.type, 'Polygon');
    assert.ok(feature.properties.value > 0);
    assert.equal(feature.properties.unit, 'mm/hr');
  });

  it('GET /api/v1/rainfall with asOf replay cutoff should respect availability time', async () => {
    // Records have available_at: 2024-07-25T20:30:00Z.
    // Querying asOf before publication should return empty set (no hindsight leak).
    const resBefore = await request(app)
      .get('/api/v1/rainfall?asOf=2024-07-25T12:00:00Z')
      .expect(200);

    assert.equal(resBefore.body.data.length, 0);
    assert.equal(resBefore.body.meta.pagination.total, 0);

    // Querying asOf after publication should return all 6 records
    const resAfter = await request(app)
      .get('/api/v1/rainfall?asOf=2024-07-26T00:00:00Z')
      .expect(200);

    assert.equal(resAfter.body.data.length, 6);
  });

  it('GET /api/v1/rainfall should return empty data array when no records match time filter', async () => {
    const res = await request(app)
      .get('/api/v1/rainfall?from=2025-01-01T00:00:00Z&to=2025-01-02T00:00:00Z')
      .expect(200);

    assert.deepEqual(res.body.data, []);
    assert.equal(res.body.meta.pagination.total, 0);
  });

  it('should reject invalid query parameters with 400 VALIDATION_ERROR', async () => {
    const resInvalidTime = await request(app)
      .get('/api/v1/rainfall?from=not-a-timestamp')
      .expect(400);

    assert.equal(resInvalidTime.body.error.code, 'VALIDATION_ERROR');

    const resInvalidVar = await request(app)
      .get('/api/v1/rainfall?variable=invalid_var')
      .expect(400);

    assert.equal(resInvalidVar.body.error.code, 'VALIDATION_ERROR');

    // Reject inverted bbox bounds (minLon >= maxLon)
    const resInvertedBbox = await request(app)
      .get('/api/v1/rainfall?bbox=100,20,50,40')
      .expect(400);

    assert.equal(resInvertedBbox.body.error.code, 'VALIDATION_ERROR');
    assert.equal(resInvertedBbox.body.error.details[0].path, 'bbox');

    // Reject limit > 200
    const resExcessLimit = await request(app)
      .get('/api/v1/rainfall?limit=500')
      .expect(400);

    assert.equal(resExcessLimit.body.error.code, 'VALIDATION_ERROR');
  });

  it('GET /api/v1/rainfall should always attach X-Request-Id header to responses', async () => {
    const res = await request(app)
      .get('/api/v1/rainfall')
      .expect(200);

    assert.ok(res.headers['x-request-id']);
  });
});

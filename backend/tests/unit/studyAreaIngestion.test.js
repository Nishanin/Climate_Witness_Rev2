import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PMC_DATA_SOURCE, verifyOrDownloadPmcBoundary } from '../../src/ingestion/seedStudyArea.js';

describe('Study Area Ingestion & Verification Unit Tests (studyAreaIngestion.test.js)', () => {
  it('should have documented authoritative source metadata and expected SHA-256', () => {
    assert.ok(PMC_DATA_SOURCE.url.includes('pune-admin-wards_2017.geojson'));
    assert.equal(PMC_DATA_SOURCE.expectedSha256, '8988021aa25b9c2655cb406c2e31d18d5da55725542bc47c29e6cce1c40fcd26');
    assert.ok(PMC_DATA_SOURCE.attribution.includes('15 Administrative Wards'));
    assert.ok(PMC_DATA_SOURCE.license.includes('ODbL'));
    assert.equal(PMC_DATA_SOURCE.boundaryStatus, 'provisional_historical_core');
    assert.equal(PMC_DATA_SOURCE.jurisdictionCompleteness, 'provisional_partial_coverage');
    assert.ok(PMC_DATA_SOURCE.coverageLimitation.includes('15 administrative wards'));
  });

  it('should verify local PMC boundary GeoJSON and validate feature collection', async () => {
    const { sha256, geojson } = await verifyOrDownloadPmcBoundary();

    assert.equal(sha256, PMC_DATA_SOURCE.expectedSha256);
    assert.equal(geojson.type, 'FeatureCollection');
    assert.equal(Array.isArray(geojson.features), true);
    assert.equal(geojson.features.length, 15, 'Official PMC delimitation contains exactly 15 administrative wards');

    for (const feature of geojson.features) {
      assert.equal(feature.type, 'Feature');
      assert.ok(feature.geometry);
      assert.ok(['Polygon', 'MultiPolygon'].includes(feature.geometry.type));
      assert.ok(feature.properties);
    }
  });
});

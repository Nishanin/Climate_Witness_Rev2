import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../../src/config/db.js';
import { seedPmcStudyArea } from '../../src/ingestion/seedStudyArea.js';
import { generateSpatialGrid } from '../../src/ingestion/generateGrid.js';
import { ingestImergSample } from '../../src/ingestion/providers/imergAdapter.js';

describe('Spatial Representation and Idempotency Tests (spatialCoverage.test.js)', () => {
  it('should verify repeated study area seeding is strictly idempotent', async () => {
    const beforeCountRes = await query('SELECT count(*) FROM study_areas WHERE name = $1', ['PMC_Pune']);
    const beforeCount = parseInt(beforeCountRes.rows[0].count, 10);
    assert.equal(beforeCount, 1);

    // Re-run seed
    const seedResult = await seedPmcStudyArea();
    assert.equal(seedResult.name, 'PMC_Pune');

    const afterCountRes = await query('SELECT count(*) FROM study_areas WHERE name = $1', ['PMC_Pune']);
    const afterCount = parseInt(afterCountRes.rows[0].count, 10);
    assert.equal(afterCount, 1, 'Study area count must remain 1 after repeated seeding');
  });

  it('should verify repeated grid generation is strictly idempotent and retains stable keys', async () => {
    const beforeRes = await query('SELECT count(*) FROM spatial_units');
    const beforeCount = parseInt(beforeRes.rows[0].count, 10);
    assert.ok(beforeCount >= 1100);

    // Re-run grid generation
    const gridResult = await generateSpatialGrid({ cellSizeM: 500 });
    assert.equal(gridResult.cellCount, beforeCount);

    const afterRes = await query('SELECT count(*) FROM spatial_units');
    const afterCount = parseInt(afterRes.rows[0].count, 10);
    assert.equal(afterCount, beforeCount, 'Spatial unit count must remain unchanged after repeated generation');
  });

  it('should verify all spatial units fall within or intersect the PMC study area boundary', async () => {
    const res = await query(`
      SELECT COUNT(*) AS non_intersecting_count
      FROM spatial_units u
      JOIN study_areas s ON s.id = u.study_area_id
      WHERE NOT ST_Intersects(u.geom, s.boundary)
    `);

    const nonIntersecting = parseInt(res.rows[0].non_intersecting_count, 10);
    assert.equal(nonIntersecting, 0, 'All spatial units must intersect the study area boundary');
  });

  it('should verify spatial units completely cover the study area (fail-closed trigger safety)', async () => {
    const res = await query(`
      WITH sa AS (
        SELECT id, boundary FROM study_areas WHERE name = 'PMC_Pune'
      ),
      units AS (
        SELECT ST_Union(geom) AS all_cells FROM spatial_units
      )
      SELECT ST_CoveredBy(sa.boundary, units.all_cells) AS is_covered
      FROM sa, units
    `);

    assert.equal(res.rows[0].is_covered, true, 'Spatial grid must completely cover the study area boundary');
  });

  it('should verify repeated IMERG ingestion creates no duplicate observations', async () => {
    const beforeRes = await query('SELECT count(*) FROM environmental_measurements');
    const beforeCount = parseInt(beforeRes.rows[0].count, 10);
    assert.equal(beforeCount, 6);

    // Ingest sample again
    const ingestResult = await ingestImergSample();
    assert.equal(ingestResult.recordsIngested, 6);
    assert.equal(ingestResult.recordsSkippedMissing, 1);

    const afterRes = await query('SELECT count(*) FROM environmental_measurements');
    const afterCount = parseInt(afterRes.rows[0].count, 10);
    assert.equal(afterCount, 6, 'Environmental measurement count must remain 6 after repeated ingestion');
  });
});

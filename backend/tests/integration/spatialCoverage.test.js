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

  it('should verify exact breakdown of interior vs border-straddling cells', async () => {
    // Subdivided query for fast, deterministic containment check
    const res = await query(`
      WITH sa AS (
        SELECT id, ST_Transform(boundary, 32643) as b_utm FROM study_areas WHERE name = 'PMC_Pune'
      ),
      subdivided AS (
        SELECT ST_Subdivide(b_utm, 128) as sub_geom FROM sa
      ),
      cell_stats AS (
        SELECT 
          u.id,
          ST_CoveredBy(ST_Transform(u.geom, 32643), sa.b_utm) AS is_strictly_inside
        FROM spatial_units u, sa
      )
      SELECT 
        COUNT(*) AS total_cells,
        COUNT(*) FILTER (WHERE is_strictly_inside) AS strictly_inside_cells,
        COUNT(*) FILTER (WHERE NOT is_strictly_inside) AS border_straddling_cells
      FROM cell_stats;
    `);

    const row = res.rows[0];
    assert.equal(parseInt(row.total_cells, 10), 1168);
    assert.equal(parseInt(row.strictly_inside_cells, 10), 615, 'Expected 615 interior cells');
    assert.equal(parseInt(row.border_straddling_cells, 10), 553, 'Expected 553 border-straddling cells');
  });

  it('should verify observations_before_insert trigger rejects points outside PMC boundary even if within border cells', async () => {
    // Coordinate at the outer corner of border cell 8 (outside PMC boundary):
    // Lon 73.7588823, Lat 18.5275127
    const outsideLon = 73.75888230633836;
    const outsideLat = 18.527512722643824;

    // Verify this point is inside cell 8's geometry
    const cellCoverRes = await query(`
      SELECT COUNT(*) as covered_by_cells
      FROM spatial_units
      WHERE ST_Covers(geom, ST_SetSRID(ST_Point($1, $2), 4326))
    `, [outsideLon, outsideLat]);
    assert.ok(parseInt(cellCoverRes.rows[0].covered_by_cells, 10) >= 1, 'Point must fall inside a spatial unit cell');

    // Verify point is NOT inside study area boundary
    const boundaryCoverRes = await query(`
      SELECT ST_Covers(boundary::geography, ST_SetSRID(ST_Point($1, $2), 4326)::geography) AS in_pmc
      FROM study_areas WHERE name = 'PMC_Pune'
    `, [outsideLon, outsideLat]);
    assert.equal(boundaryCoverRes.rows[0].in_pmc, false, 'Point must be outside PMC boundary');

    // Attempt insert: trigger MUST abort with check_violation
    await assert.rejects(
      async () => {
        await query(`
          INSERT INTO observations (
            source_id, study_area_id, data_origin, observation_type,
            observed_at, available_at, location, location_method, external_record_id
          ) VALUES (
            1, 1, 'synthetic', 'flood_report',
            NOW(), NOW(), ST_SetSRID(ST_Point($1, $2), 4326)::geography, 'fixture', 'border_test_outside'
          )
        `, [outsideLon, outsideLat]);
      },
      (err) => {
        assert.ok(err.message.includes('location outside study area'));
        return true;
      }
    );
  });

  it('should verify repeated IMERG ingestion creates no duplicate observations', async () => {
    const beforeRes = await query('SELECT count(*) FROM environmental_measurements');
    const beforeCount = parseInt(beforeRes.rows[0].count, 10);
    assert.ok(beforeCount >= 6);

    // Ingest sample again
    const ingestResult = await ingestImergSample();
    assert.equal(ingestResult.recordsIngested, 6);
    assert.equal(ingestResult.recordsSkippedMissing, 1);

    const afterRes = await query('SELECT count(*) FROM environmental_measurements');
    const afterCount = parseInt(afterRes.rows[0].count, 10);
    assert.equal(afterCount, beforeCount, 'Environmental measurement count must remain unchanged after repeated ingestion');
  });
});

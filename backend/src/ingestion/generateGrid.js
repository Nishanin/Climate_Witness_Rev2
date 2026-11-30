import pg from 'pg';
import { env } from '../config/env.js';
import { buildPoolConfig } from '../config/db.js';

const { Pool } = pg;

/**
 * Generates an uncertainty-aware, deterministic regular spatial grid across the study area boundary.
 *
 * SCIENTIFIC DESIGN RATIONALE:
 * - NASA GPM IMERG rainfall has a nominal resolution of ~0.1 deg (~10 km).
 * - Generating fine spatial units (e.g. 500m or 1000m) does NOT downscale or increase rainfall observation resolution.
 * - These spatial units serve strictly as:
 *   1. Spatial indexing units for citizen observations and localized flood impact evidence.
 *   2. Bounded display geometries for the interactive map.
 *   3. Aggregation containers for multi-source evidence fusion.
 * - Metric grid is constructed in UTM Zone 43N (EPSG:32643), which provides minimal conformal distortion
 *   over Pune (~73.8°E, 18.5°N), and then transformed to WGS 84 (EPSG:4326) for PostGIS storage.
 * - Grid cells that intersect the study area boundary are preserved as regular POLYGON geometries (not MULTIPOLYGON),
 *   guaranteeing complete spatial coverage (fail-closed trigger safety) while strictly respecting the schema's
 *   `GEOMETRY(POLYGON,4326)` constraint.
 *
 * @param {object} options
 * @param {import('pg').Pool} [options.pool]
 * @param {string} [options.studyAreaName='PMC_Pune']
 * @param {number} [options.cellSizeM=500] Metric grid cell size in meters (e.g. 500 or 1000)
 * @returns {Promise<{
 *   studyAreaId: string;
 *   studyAreaName: string;
 *   cellSizeM: number;
 *   cellCount: number;
 * }>}
 */
export async function generateSpatialGrid({
  pool,
  studyAreaName = 'PMC_Pune',
  cellSizeM = 500
} = {}) {
  if (cellSizeM <= 0) {
    throw new Error(`cellSizeM must be greater than 0, got ${cellSizeM}`);
  }

  const adminPool = pool || new Pool(
    env.DATABASE_URL
      ? buildPoolConfig(env)
      : {
          host: env.PGHOST,
          port: env.PGPORT,
          database: env.PGDATABASE,
          user: process.env.PGADMIN_USER || 'postgres',
          password: process.env.PGADMIN_PASSWORD || env.PGPASSWORD
        }
  );

  try {
    // 1. Verify study area exists
    const saRes = await adminPool.query(
      'SELECT id, name FROM study_areas WHERE name = $1',
      [studyAreaName]
    );

    if (saRes.rows.length === 0) {
      throw new Error(`Study area "${studyAreaName}" not found. Seed study area first.`);
    }

    const studyArea = saRes.rows[0];

    // 2. Generate and idempotently insert grid cells using UTM 43N (32643) and ST_Subdivide optimization
    const insertGridQuery = `
      WITH sa AS (
        SELECT id, ST_Transform(boundary, 32643) AS b_utm
        FROM study_areas
        WHERE id = $1
      ),
      subdivided AS (
        SELECT ST_Subdivide(b_utm, 128) AS sub_geom FROM sa
      ),
      cells AS (
        SELECT DISTINCT
          sa.id AS study_area_id,
          'pmc_' || $2 || 'm_c' || g.i || '_r' || g.j AS cell_key,
          $2::int AS cell_size_m,
          ST_Transform(g.geom, 4326) AS geom
        FROM sa,
             LATERAL ST_SquareGrid($2, sa.b_utm) g
        JOIN subdivided s ON ST_Intersects(g.geom, s.sub_geom)
      )
      INSERT INTO spatial_units (study_area_id, cell_key, cell_size_m, geom)
      SELECT study_area_id, cell_key, cell_size_m, geom FROM cells
      ON CONFLICT (study_area_id, cell_key) DO UPDATE SET
        cell_size_m = EXCLUDED.cell_size_m,
        geom = EXCLUDED.geom
      RETURNING id, cell_key;
    `;

    const gridRes = await adminPool.query(insertGridQuery, [studyArea.id, cellSizeM]);

    console.log(
      `[GenerateGrid] Successfully generated ${gridRes.rowCount} spatial units for "${studyArea.name}" (cell_size=${cellSizeM}m).`
    );

    return {
      studyAreaId: studyArea.id,
      studyAreaName: studyArea.name,
      cellSizeM,
      cellCount: gridRes.rowCount
    };
  } finally {
    if (!pool) {
      await adminPool.end();
    }
  }
}

// Execute directly if run as a CLI script
if (process.argv[1] && process.argv[1].endsWith('generateGrid.js')) {
  const cellSizeArg = parseInt(process.argv[2] || '500', 10);
  generateSpatialGrid({ cellSizeM: cellSizeArg })
    .then((result) => {
      console.log('Grid generation completed successfully:', result);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[GenerateGrid Error]:', err.message);
      process.exit(1);
    });
}

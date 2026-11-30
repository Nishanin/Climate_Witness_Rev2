import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import pg from 'pg';
import { env } from '../config/env.js';
import { buildPoolConfig } from '../config/db.js';

const { Pool } = pg;

export const PMC_DATA_SOURCE = {
  url: 'https://raw.githubusercontent.com/datameet/Municipal_Spatial_Data/master/Pune/pune-admin-wards_2017.geojson',
  expectedSha256: '8988021aa25b9c2655cb406c2e31d18d5da55725542bc47c29e6cce1c40fcd26',
  license: 'ODbL / CC-BY (DataMeet Municipal Spatial Data)',
  attribution: 'DataMeet Pune Municipal Spatial Data project (15 Administrative Wards 2017 Delimitation)',
  description: 'Pune Municipal Corporation (PMC) historical 15 administrative ward boundaries (2017 delimitation, ~251.13 km²). Provisional study area for core urban Pune; excludes post-2017 village mergers.',
  boundaryStatus: 'provisional_historical_core',
  jurisdictionCompleteness: 'provisional_partial_coverage',
  coverageLimitation: 'Covers historical 15 administrative wards (2017 delimitation, ~251.13 km²). Excludes 34 peripheral villages merged in late-2017 and June 2021 that expanded statutory PMC jurisdiction to ~516.18 km².'
};

/**
 * Downloads a file over HTTPS, following redirects if needed.
 * @param {string} url
 * @param {string} destPath
 * @returns {Promise<Buffer>}
 */
export function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadFile(res.headers.location, destPath).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Download failed with HTTP status ${res.statusCode} from ${url}`));
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, buffer);
        resolve(buffer);
      });
    }).on('error', reject);
  });
}

/**
 * Ensures the PMC boundary GeoJSON is present and valid against its known SHA-256 checksum.
 * @param {object} options
 * @param {string} [options.dataDir] Directory to store downloaded boundary file
 * @param {boolean} [options.forceDownload] If true, re-download even if file exists
 * @returns {Promise<{ filePath: string; sha256: string; geojson: object }>}
 */
export async function verifyOrDownloadPmcBoundary({ dataDir, forceDownload = false } = {}) {
  const resolvedDir = dataDir || path.resolve(process.cwd(), '../data');
  const filePath = path.join(resolvedDir, 'pmc_admin_wards_2017.geojson');

  let buffer;
  if (!fs.existsSync(filePath) || forceDownload) {
    console.log(`[SeedStudyArea] Downloading PMC administrative wards GeoJSON from ${PMC_DATA_SOURCE.url}...`);
    buffer = await downloadFile(PMC_DATA_SOURCE.url, filePath);
  } else {
    buffer = fs.readFileSync(filePath);
  }

  const computedHash = crypto.createHash('sha256').update(buffer).digest('hex');
  if (computedHash !== PMC_DATA_SOURCE.expectedSha256) {
    throw new Error(
      `PMC boundary checksum mismatch! Expected ${PMC_DATA_SOURCE.expectedSha256}, got ${computedHash}. Data source may have been altered.`
    );
  }

  const geojson = JSON.parse(buffer.toString('utf8'));
  if (!geojson || geojson.type !== 'FeatureCollection' || !Array.isArray(geojson.features)) {
    throw new Error('Invalid GeoJSON structure: expected FeatureCollection with features array');
  }

  return { filePath, sha256: computedHash, geojson };
}

/**
 * Validates and seeds the verified PMC study area into PostgreSQL.
 * Idempotent: re-running updates configuration and geometry without creating duplicates.
 *
 * @param {object} options
 * @param {import('pg').Pool} [options.pool] Optional pg pool. If omitted, uses admin pool.
 * @param {string} [options.studyAreaName='PMC_Pune'] Name of study area
 * @param {string} [options.dataDir] Path to local data directory
 * @returns {Promise<{
 *   id: string;
 *   name: string;
 *   active: boolean;
 *   areaSqKm: number;
 *   bbox: string;
 *   wardCount: number;
 * }>}
 */
export async function seedPmcStudyArea({
  pool,
  studyAreaName = 'PMC_Pune',
  dataDir
} = {}) {
  const { sha256, geojson } = await verifyOrDownloadPmcBoundary({ dataDir });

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

  const wardNames = geojson.features.map(
    (f) => f.properties?.name || f.properties?.ward_name || `Ward_${f.properties?.ward_no || 'unknown'}`
  );

  const geomCollection = {
    type: 'GeometryCollection',
    geometries: geojson.features.map((f) => f.geometry)
  };

  const configuration = {
    source: 'DataMeet Pune Municipal Spatial Data',
    sourceUrl: PMC_DATA_SOURCE.url,
    retrievedAt: new Date().toISOString(),
    license: PMC_DATA_SOURCE.license,
    attribution: PMC_DATA_SOURCE.attribution,
    sha256,
    description: PMC_DATA_SOURCE.description,
    boundaryStatus: PMC_DATA_SOURCE.boundaryStatus,
    jurisdictionCompleteness: PMC_DATA_SOURCE.jurisdictionCompleteness,
    coverageLimitation: PMC_DATA_SOURCE.coverageLimitation,
    wardCount: geojson.features.length,
    wards: wardNames,
    gridResolutionPlannedM: 500
  };

  try {
    // 1. Validate geometry, SRID, validity, and area in PostGIS first
    const validationQuery = `
      WITH unioned AS (
        SELECT ST_Multi(ST_CollectionExtract(
          ST_MakeValid(ST_UnaryUnion(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326))),
          3
        )) AS geom
      )
      SELECT
        ST_IsValid(geom) AS is_valid,
        ST_GeometryType(geom) AS geom_type,
        ST_SRID(geom) AS srid,
        ST_Area(geom::geography) AS area_sq_m,
        ST_Area(geom::geography) / 1e6 AS area_sq_km,
        ST_AsText(ST_Envelope(geom)) AS bbox
      FROM unioned;
    `;

    const valResult = await adminPool.query(validationQuery, [JSON.stringify(geomCollection)]);
    const val = valResult.rows[0];

    if (!val || !val.is_valid) {
      throw new Error(`PostGIS geometry validation failed for dissolved PMC boundary.`);
    }

    if (val.geom_type !== 'ST_MultiPolygon') {
      throw new Error(`Unexpected geometry type: expected ST_MultiPolygon, got ${val.geom_type}`);
    }

    const areaSqKm = parseFloat(val.area_sq_km);
    // PMC area is ~250-330 sq km (post-2017 wards). Must be between 1 km² and 2000 km² per schema check.
    if (areaSqKm < 1 || areaSqKm > 2000) {
      throw new Error(`PMC area ${areaSqKm} km² is outside the permitted range (1 to 2000 km²)`);
    }

    // 2. Idempotent upsert into study_areas
    const upsertQuery = `
      INSERT INTO study_areas (name, boundary, timezone, active, configuration)
      VALUES (
        $1,
        ST_Multi(ST_CollectionExtract(
          ST_MakeValid(ST_UnaryUnion(ST_SetSRID(ST_GeomFromGeoJSON($2), 4326))),
          3
        )),
        'Asia/Kolkata',
        TRUE,
        $3::jsonb
      )
      ON CONFLICT (name) DO UPDATE SET
        boundary = EXCLUDED.boundary,
        timezone = EXCLUDED.timezone,
        active = EXCLUDED.active,
        configuration = EXCLUDED.configuration
      RETURNING id, name, active, ST_Area(boundary::geography) / 1e6 AS area_sq_km, ST_AsText(ST_Envelope(boundary)) AS bbox;
    `;

    const res = await adminPool.query(upsertQuery, [
      studyAreaName,
      JSON.stringify(geomCollection),
      JSON.stringify(configuration)
    ]);

    const row = res.rows[0];
    console.log(`[SeedStudyArea] Successfully seeded study area "${row.name}" (ID: ${row.id}, Area: ${parseFloat(row.area_sq_km).toFixed(2)} km², Wards: ${geojson.features.length}).`);

    return {
      id: row.id,
      name: row.name,
      active: row.active,
      areaSqKm: parseFloat(row.area_sq_km),
      bbox: row.bbox,
      wardCount: geojson.features.length
    };
  } finally {
    if (!pool) {
      await adminPool.end();
    }
  }
}

// Execute directly if run as a CLI script
if (process.argv[1] && process.argv[1].endsWith('seedStudyArea.js')) {
  seedPmcStudyArea()
    .then((result) => {
      console.log('Seed completed successfully:', result);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[SeedStudyArea Error]:', err.message);
      process.exit(1);
    });
}

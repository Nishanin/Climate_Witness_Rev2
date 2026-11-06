import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { env } from '../../config/env.js';

const { Pool } = pg;

/**
 * Validates ISO 8601 UTC timestamp format and logical range.
 * @param {string} dateStr
 * @returns {Date}
 */
function parseAndValidateUtcDate(dateStr, fieldName) {
  if (!dateStr || typeof dateStr !== 'string') {
    throw new Error(`Invalid timestamp for ${fieldName}: must be a non-empty ISO 8601 string`);
  }
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) {
    throw new Error(`Malformed timestamp for ${fieldName}: "${dateStr}" could not be parsed`);
  }
  return date;
}

/**
 * Registers or retrieves the NASA GPM IMERG data source record in data_sources.
 * @param {import('pg').PoolClient | import('pg').Pool} client
 * @param {object} payload
 * @returns {Promise<string>} sourceId
 */
export async function getOrCreateImergDataSource(client, payload) {
  const name = payload.source_name || 'NASA_GPM_IMERG_Late_Sample';
  const sourceType = 'satellite';
  const dataOrigin = payload.data_origin || 'synthetic';
  const provider = payload.provider || 'Illustrative Test Fixture (Unverified)';
  const license = payload.license || 'NASA Open Data Policy (Specification Reference)';
  const attribution = 'NASA Global Precipitation Measurement (GPM) Mission specification (Illustrative Test Data)';
  const termsUrl = 'https://gpm.nasa.gov/data/terms';

  const metadata = {
    product: payload.product || '3B-HHR.MS.MRG.3IMERG',
    product_version: payload.product_version || '3B-HHR.MS.MRG.3IMERG.V07B',
    spatial_resolution_deg: payload.spatial_resolution_deg || 0.1,
    spatial_resolution_km_nominal: payload.spatial_resolution_km_nominal || 10.0,
    provenance_status: payload.provenance_status || 'unverified_synthetic_fixture',
    authenticity_note: payload.authenticity_note || 'This fixture contains synthetic/illustrative rainfall values for pipeline verification and is NOT an authenticated NASA observation.',
    scientific_limitation: 'NASA GPM IMERG represents regional precipitation context (~10 km resolution). It does not provide street-level flood detection or urban runoff modeling.'
  };

  const insertSql = `
    INSERT INTO data_sources (
      name, source_type, data_origin, provider,
      license, attribution, terms_url,
      expected_interval, stale_after, nominal_latency,
      metadata
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7,
      INTERVAL '30 minutes', INTERVAL '3 hours', INTERVAL '14 hours',
      $8::jsonb
    )
    ON CONFLICT (name, source_type, provider, data_origin) DO NOTHING
    RETURNING id;
  `;

  const insertRes = await client.query(insertSql, [
    name,
    sourceType,
    dataOrigin,
    provider,
    license,
    attribution,
    termsUrl,
    JSON.stringify(metadata)
  ]);

  if (insertRes.rows.length > 0) {
    return insertRes.rows[0].id;
  }

  const selectRes = await client.query(
    'SELECT id FROM data_sources WHERE name = $1 AND source_type = $2 AND provider = $3 AND data_origin = $4',
    [name, sourceType, provider, dataOrigin]
  );
  return selectRes.rows[0].id;
}

/**
 * Ingests a validated NASA GPM IMERG dataset artifact into environmental_measurements.
 *
 * Adheres strictly to scientific requirements:
 * 1. Missing data (-9999.9 or null) are NEVER coerced to 0.0. They are explicitly preserved as missing.
 * 2. Natural keys are deterministic to ensure repeatable, idempotent imports.
 * 3. Temporal validity: valid_end > valid_start, and available_at >= valid_end.
 * 4. Geometry coordinates: verified WGS 84 (EPSG:4326) bounding envelopes.
 *
 * @param {object} options
 * @param {import('pg').Pool} [options.pool]
 * @param {string} [options.filePath] Path to raw JSON fixture file
 * @param {object} [options.payload] Raw JSON object directly
 * @returns {Promise<{
 *   sourceId: string;
 *   productVersion: string;
 *   validStart: string;
 *   validEnd: string;
 *   availableAt: string;
 *   recordsIngested: number;
 *   recordsSkippedMissing: number;
 *   recordsTotal: number;
 *   sha256?: string;
 * }>}
 */
export async function ingestImergSample({ pool, filePath, payload } = {}) {
  let rawData = payload;
  let fileSha256 = null;

  if (!rawData) {
    const resolvedPath = filePath || path.resolve(process.cwd(), '../test_data/nasa_imerg_sample_20240725.json');
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`IMERG sample file not found at: ${resolvedPath}`);
    }
    const buffer = fs.readFileSync(resolvedPath);
    fileSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    rawData = JSON.parse(buffer.toString('utf8'));
  }

  // 1. Structure validation
  if (!rawData || typeof rawData !== 'object') {
    throw new Error('Invalid payload: expected JSON object');
  }

  const {
    product_version,
    data_origin = 'fixture',
    mapped_variable = 'rain_rate',
    unit = 'mm/hr',
    valid_start,
    valid_end,
    available_at,
    records
  } = rawData;

  if (!product_version) {
    throw new Error('Missing required field: product_version');
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('Invalid or empty records array in IMERG dataset');
  }

  // 2. Validate timestamps
  const startDt = parseAndValidateUtcDate(valid_start, 'valid_start');
  const endDt = parseAndValidateUtcDate(valid_end, 'valid_end');
  const availDt = parseAndValidateUtcDate(available_at, 'available_at');

  if (endDt <= startDt) {
    throw new Error(`Temporal constraint violation: valid_end (${valid_end}) must be strictly after valid_start (${valid_start})`);
  }

  if (availDt < endDt) {
    throw new Error(`Publication constraint violation: available_at (${available_at}) cannot precede valid_end (${valid_end})`);
  }

  // 3. Validate variable and units
  const allowedVariables = ['rain_rate', 'rain_accum', 'water_level'];
  if (!allowedVariables.includes(mapped_variable)) {
    throw new Error(`Unsupported variable "${mapped_variable}". Allowed: ${allowedVariables.join(', ')}`);
  }

  if (mapped_variable === 'rain_rate' && unit !== 'mm/hr') {
    throw new Error(`Invalid unit "${unit}" for rain_rate. Expected "mm/hr"`);
  }

  // 4. Validate records structure and bounding box coordinates prior to acquiring DB connection
  for (const record of records) {
    if (!record.cell_id || !Array.isArray(record.bbox) || record.bbox.length !== 4) {
      throw new Error('Malformed record: missing cell_id or invalid bbox [minLon, minLat, maxLon, maxLat]');
    }

    const [minLon, minLat, maxLon, maxLat] = record.bbox;
    if (
      typeof minLon !== 'number' || typeof minLat !== 'number' ||
      typeof maxLon !== 'number' || typeof maxLat !== 'number' ||
      minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90 ||
      minLon >= maxLon || minLat >= maxLat
    ) {
      throw new Error(`Invalid bounding box coordinates in record ${record.cell_id}: [${record.bbox.join(', ')}]`);
    }
  }

  const targetPool = pool || new Pool({
    host: env.PGHOST,
    port: env.PGPORT,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD
  });

  const client = await targetPool.connect();

  try {
    await client.query('BEGIN');

    // 4. Get or create data source record
    const sourceId = await getOrCreateImergDataSource(client, rawData);

    let ingestedCount = 0;
    let missingCount = 0;

    // 5. Ingest valid records and preserve missing records
    for (const record of records) {
      if (!record.cell_id || !Array.isArray(record.bbox) || record.bbox.length !== 4) {
        throw new Error(`Malformed record: missing cell_id or invalid bbox [minLon, minLat, maxLon, maxLat]`);
      }

      const [minLon, minLat, maxLon, maxLat] = record.bbox;
      if (
        typeof minLon !== 'number' || typeof minLat !== 'number' ||
        typeof maxLon !== 'number' || typeof maxLat !== 'number' ||
        minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90 ||
        minLon >= maxLon || minLat >= maxLat
      ) {
        throw new Error(`Invalid bounding box coordinates in record ${record.cell_id}: [${record.bbox.join(', ')}]`);
      }

      // CRITICAL: Preserve missing-data semantics.
      // If value is null, undefined, or negative fill value (-9999.9), NEVER replace with zero.
      if (record.value === null || record.value === undefined || record.value < 0) {
        missingCount++;
        // Explicitly skip inserting a false measurement while preserving the missing count
        continue;
      }

      const valueNum = Number(record.value);
      if (isNaN(valueNum) || valueNum < 0) {
        throw new Error(`Invalid non-negative measurement value: ${record.value}`);
      }

      // Deterministic natural key: product|variable|cell_id|valid_start/valid_end
      const naturalKey = `${product_version}|${mapped_variable}|${record.cell_id}|${valid_start}/${valid_end}`;

      const qualityJson = {
        ...(record.quality || {}),
        provenance: {
          fileSha256,
          source_url: rawData.source_url,
          retrieval_timestamp: rawData.retrieval_timestamp
        }
      };

      const insertMeasurementSql = `
        INSERT INTO environmental_measurements (
          source_id, data_origin, variable, value, unit,
          valid_start, valid_end, available_at,
          coverage, coverage_kind, product_version,
          natural_key, quality
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8,
          ST_SetSRID(ST_MakeEnvelope($9, $10, $11, $12), 4326),
          'grid_cell', $13,
          $14, $15::jsonb
        )
        ON CONFLICT (source_id, natural_key) DO NOTHING
        RETURNING id;
      `;

      await client.query(insertMeasurementSql, [
        sourceId,
        data_origin,
        mapped_variable,
        valueNum,
        unit,
        valid_start,
        valid_end,
        available_at,
        minLon, minLat, maxLon, maxLat,
        product_version,
        naturalKey,
        JSON.stringify(qualityJson)
      ]);

      ingestedCount++;
    }

    // 6. Record ingestion run
    const runSql = `
      INSERT INTO ingestion_runs (
        source_id, finished_at, status, requested_from, requested_to
      ) VALUES (
        $1, NOW(), $2, $3, $4
      );
    `;

    const runStatus = missingCount > 0 ? 'partial' : 'succeeded';
    await client.query(runSql, [sourceId, runStatus, valid_start, valid_end]);

    await client.query('COMMIT');

    console.log(
      `[IMERG Ingest] Source: ${sourceId}, Ingested: ${ingestedCount}, Skipped Missing: ${missingCount}, Total: ${records.length}`
    );

    return {
      sourceId,
      productVersion: product_version,
      validStart: valid_start,
      validEnd: valid_end,
      availableAt: available_at,
      recordsIngested: ingestedCount,
      recordsSkippedMissing: missingCount,
      recordsTotal: records.length,
      sha256: fileSha256
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    if (!pool) {
      await targetPool.end();
    }
  }
}

// Execute directly if run as a CLI script
if (process.argv[1] && process.argv[1].endsWith('imergAdapter.js')) {
  ingestImergSample()
    .then((result) => {
      console.log('IMERG Ingestion completed successfully:', result);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[IMERG Ingest Error]:', err.message);
      process.exit(1);
    });
}

import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { env } from '../../config/env.js';
import {
  parseImergFileMetadata,
  extractImergGridData,
  parseAndValidateUtcDate
} from './imergHdf5Parser.js';

const { Pool } = pg;

/**
 * Registers or retrieves the authentic NASA GPM IMERG data source record in data_sources.
 *
 * @param {import('pg').PoolClient | import('pg').Pool} client
 * @param {object} [options]
 * @returns {Promise<string>} sourceId
 */
export async function getOrCreateAuthenticImergDataSource(client, options = {}) {
  const name = options.name || 'NASA_GPM_IMERG_V07B';
  const sourceType = 'satellite';
  const dataOrigin = 'historical';
  const provider = 'NASA Goddard Earth Sciences Data and Information Services Center (GES DISC)';
  const license = 'NASA Open Data Policy';
  const attribution = 'NASA Global Precipitation Measurement (GPM) Mission (3B-HHR.MS.MRG.3IMERG.V07B Final Run)';
  const termsUrl = 'https://gpm.nasa.gov/data/terms';

  const metadata = {
    product: '3B-HHR.MS.MRG.3IMERG',
    product_version: '3B-HHR.MS.MRG.3IMERG.V07B',
    run_type: 'final',
    doi: '10.5067/GPM/IMERG/3B-HH/07',
    algorithm_id: '3IMERGHH',
    measurement_type: 'satellite_estimated_precipitation',
    spatial_resolution_deg: 0.1,
    spatial_resolution_km_nominal: 10.0,
    provenance_status: 'authenticated_satellite_granule',
    data_authenticity: 'authenticated_nasa_earthdata_granule',
    scientific_validation: 'unverified_remote_sensing_estimate',
    independent_validation: false,
    authenticity_note: 'Extracted from local NASA GPM IMERG V07B Final Run HDF5 granules for 25 July 2024. File integrity verified by SHA-256 and internal HDF5 FileHeader metadata; acquisition session logs/direct download URLs were not recorded in repository provenance. Satellite remote sensing estimates are not independently verified ground observations.',
    scientific_limitation: 'NASA GPM IMERG represents regional satellite-estimated precipitation context (~10 km resolution). It is NOT an independently verified ground observation, does not confirm localized street-level flooding, and must not be interpreted as urban runoff ground truth.'
  };

  const upsertSql = `
    INSERT INTO data_sources (
      name, source_type, data_origin, provider,
      license, attribution, terms_url,
      expected_interval, stale_after, nominal_latency,
      metadata
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7,
      INTERVAL '30 minutes', INTERVAL '3 hours', INTERVAL '105 days',
      $8::jsonb
    )
    ON CONFLICT (name, source_type, provider, data_origin)
    DO UPDATE SET
      license = EXCLUDED.license,
      attribution = EXCLUDED.attribution,
      terms_url = EXCLUDED.terms_url,
      expected_interval = EXCLUDED.expected_interval,
      stale_after = EXCLUDED.stale_after,
      nominal_latency = EXCLUDED.nominal_latency,
      metadata = EXCLUDED.metadata
    RETURNING id;
  `;

  try {
    const insertRes = await client.query(upsertSql, [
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
  } catch (err) {
    // If the database role lacks UPDATE on data_sources, fallback to SELECT
    if (err.code === '42501') {
      const selectRes = await client.query(
        'SELECT id FROM data_sources WHERE name = $1 AND source_type = $2 AND provider = $3 AND data_origin = $4',
        [name, sourceType, provider, dataOrigin]
      );
      if (selectRes.rows.length > 0) {
        return selectRes.rows[0].id;
      }
    }
    throw err;
  }

  const selectRes = await client.query(
    'SELECT id FROM data_sources WHERE name = $1 AND source_type = $2 AND provider = $3 AND data_origin = $4',
    [name, sourceType, provider, dataOrigin]
  );
  return selectRes.rows[0].id;
}

/**
 * Convenience helper to ensure authentic IMERG data source record is upserted.
 * @param {import('pg').Pool} [pool]
 * @returns {Promise<string>}
 */
export async function seedAuthenticImergDataSource(pool) {
  const targetPool = pool || new Pool({
    host: env.PGHOST,
    port: env.PGPORT,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD
  });
  const client = await targetPool.connect();
  try {
    return await getOrCreateAuthenticImergDataSource(client);
  } finally {
    client.release();
    if (!pool) {
      await targetPool.end();
    }
  }
}

/**
 * Validates that an array of IMERG file metadata entries forms a consecutive, non-overlapping sequence.
 *
 * @param {Array<{ filePath: string; validStart: string; validEnd: string; fileName: string }>} fileMetaList
 */
export function validateConsecutiveIntervals(fileMetaList) {
  if (!Array.isArray(fileMetaList) || fileMetaList.length === 0) {
    throw new Error('No files provided for sequence validation');
  }

  // Sort by start timestamp ascending
  const sorted = [...fileMetaList].sort((a, b) => new Date(a.validStart).getTime() - new Date(b.validStart).getTime());

  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i];
    const startMs = new Date(current.validStart).getTime();
    const endMs = new Date(current.validEnd).getTime();

    // Check duration: must be approximately 30 minutes (1800000 ms, or 1799999 ms with .999Z)
    const durationMs = endMs - startMs;
    if (durationMs < 1790000 || durationMs > 1810000) {
      throw new Error(`File ${current.fileName} interval duration is ${durationMs}ms, expected ~30 minutes (1,800,000ms)`);
    }

    if (i > 0) {
      const prev = sorted[i - 1];
      const prevEndMs = new Date(prev.validEnd).getTime();

      // Consecutive check: current start should equal previous end (tolerance: 2 seconds)
      const gapMs = Math.abs(startMs - prevEndMs);
      if (gapMs > 2000) {
        throw new Error(
          `Non-consecutive or overlapping intervals detected: ${prev.fileName} ends at ${prev.validEnd}, but ${current.fileName} starts at ${current.validStart} (gap: ${gapMs}ms)`
        );
      }
    }
  }

  return sorted;
}

/**
 * Validates a NASA GPM IMERG acquisition manifest file.
 *
 * Checks:
 * 1. File existence and valid JSON array format.
 * 2. Non-empty array of entries.
 * 3. Required interval fields: validStart, validEnd, fileName/filePath.
 * 4. Resolves and checks existence and non-zero size of all granule files on disk.
 * 5. Validates half-hourly interval duration (~30 min).
 * 6. Detects duplicate intervals (start/end timestamp collisions).
 * 7. Enforces strictly consecutive, non-overlapping sequence across all entries.
 *
 * @param {string} manifestPath Path to manifest JSON file
 * @param {object} [options]
 * @param {string} [options.baseDir] Optional base directory for relative file paths
 * @param {number} [options.expectedCount] Optional expected number of granules
 * @returns {Promise<Array<{
 *   intervalIndex: number;
 *   validStart: string;
 *   validEnd: string;
 *   fileName: string;
 *   filePath: string;
 *   date?: string;
 *   sha256?: string;
 * }>>}
 */
export async function validateImergManifest(manifestPath, { baseDir, expectedCount } = {}) {
  if (!manifestPath || typeof manifestPath !== 'string') {
    throw new Error('Manifest path must be a non-empty string');
  }

  const resolvedManifestPath = path.resolve(manifestPath);
  if (!fs.existsSync(resolvedManifestPath)) {
    throw new Error(`Manifest file does not exist: ${resolvedManifestPath}`);
  }

  let entries;
  try {
    const rawContent = fs.readFileSync(resolvedManifestPath, 'utf8');
    entries = JSON.parse(rawContent);
  } catch (err) {
    throw new Error(`Failed to parse manifest JSON at ${resolvedManifestPath}: ${err.message}`);
  }

  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(`Manifest must contain a non-empty array of granule entries: ${resolvedManifestPath}`);
  }

  if (expectedCount && entries.length !== expectedCount) {
    throw new Error(`Manifest contains ${entries.length} entries, expected exactly ${expectedCount}`);
  }

  const manifestDir = path.dirname(resolvedManifestPath);
  const seenStarts = new Set();
  const seenEnds = new Set();
  const validatedList = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Manifest entry at index ${idx} is not an object`);
    }

    if (!entry.validStart || !entry.validEnd) {
      throw new Error(`Manifest entry at index ${idx} missing validStart or validEnd`);
    }

    // Validate UTC timestamps
    const startDate = parseAndValidateUtcDate(entry.validStart, `manifest[${idx}].validStart`);
    const endDate = parseAndValidateUtcDate(entry.validEnd, `manifest[${idx}].validEnd`);
    const durationMs = endDate.getTime() - startDate.getTime();

    if (durationMs < 1790000 || durationMs > 1810000) {
      throw new Error(
        `Manifest entry at index ${idx} (${entry.fileName || 'unknown'}) interval duration is ${durationMs}ms, expected ~30 minutes`
      );
    }

    // Check duplicate intervals
    if (seenStarts.has(entry.validStart)) {
      throw new Error(`Duplicate interval start timestamp detected in manifest: ${entry.validStart} (index ${idx})`);
    }
    seenStarts.add(entry.validStart);

    if (seenEnds.has(entry.validEnd)) {
      throw new Error(`Duplicate interval end timestamp detected in manifest: ${entry.validEnd} (index ${idx})`);
    }
    seenEnds.add(entry.validEnd);

    // Resolve file path on disk
    let resolvedFilePath = null;
    const candidates = [];

    if (entry.filePath) {
      candidates.push(entry.filePath);
      if (!path.isAbsolute(entry.filePath)) {
        candidates.push(path.resolve(manifestDir, entry.filePath));
        if (baseDir) candidates.push(path.resolve(baseDir, entry.filePath));
      }
    }

    if (entry.fileName) {
      candidates.push(path.resolve(manifestDir, entry.fileName));
      if (entry.date) {
        const dateFolder = entry.date.replace(/-/g, '');
        candidates.push(path.resolve(manifestDir, dateFolder, entry.fileName));
        if (baseDir) candidates.push(path.resolve(baseDir, dateFolder, entry.fileName));
      }
      if (baseDir) {
        candidates.push(path.resolve(baseDir, entry.fileName));
      }
    }

    for (const c of candidates) {
      const normalized = path.resolve(c);
      if (fs.existsSync(normalized)) {
        resolvedFilePath = normalized;
        break;
      }
    }

    if (!resolvedFilePath) {
      throw new Error(
        `Granule file does not exist on disk for interval ${entry.validStart}: ${entry.fileName || entry.filePath}`
      );
    }

    const fileStat = fs.statSync(resolvedFilePath);
    if (fileStat.size === 0) {
      throw new Error(`Granule file is empty (0 bytes): ${resolvedFilePath}`);
    }

    validatedList.push({
      intervalIndex: entry.intervalIndex ?? idx,
      validStart: entry.validStart,
      validEnd: entry.validEnd,
      fileName: entry.fileName || path.basename(resolvedFilePath),
      filePath: resolvedFilePath,
      date: entry.date,
      sha256: entry.sha256 || null
    });
  }

  // Sequence and continuity validation
  const sorted = validateConsecutiveIntervals(validatedList);
  return sorted;
}

/**
 * Ingests a single authentic NASA GPM IMERG HDF5 file for a study area.
 *
 * @param {object} options
 * @param {string} options.filePath Path to HDF5 file
 * @param {string} [options.studyAreaName='PMC_Pune']
 * @param {import('pg').Pool} [options.pool]
 * @param {import('pg').PoolClient} [options.client]
 * @param {boolean} [options.dryRun=false]
 * @returns {Promise<{
 *   sourceId: string;
 *   fileName: string;
 *   sha256: string;
 *   validStart: string;
 *   validEnd: string;
 *   availableAt: string;
 *   cellsEvaluated: number;
 *   cellsIntersected: number;
 *   recordsInserted: number;
 *   recordsSkippedConflict: number;
 *   recordsSkippedMissing: number;
 *   dryRun: boolean;
 *   rolledBack: boolean;
 * }>}
 */
export async function ingestSingleImergHdf5File({
  filePath,
  studyAreaName = 'PMC_Pune',
  pool,
  client: externalClient,
  dryRun = false
}) {
  const targetPool = pool || (externalClient ? null : new Pool({
    host: env.PGHOST,
    port: env.PGPORT,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD
  }));

  const client = externalClient || await targetPool.connect();
  const shouldManageTx = !externalClient;

  try {
    if (shouldManageTx) {
      await client.query('BEGIN');
    }

    // 1. Get study area boundary and bounding box
    const saRes = await client.query(
      `SELECT id, name,
              ST_XMin(boundary::geometry) as min_lon,
              ST_YMin(boundary::geometry) as min_lat,
              ST_XMax(boundary::geometry) as max_lon,
              ST_YMax(boundary::geometry) as max_lat
       FROM study_areas
       WHERE name = $1`,
      [studyAreaName]
    );

    if (saRes.rows.length === 0) {
      throw new Error(`Study area '${studyAreaName}' not found in database`);
    }

    const sa = saRes.rows[0];
    const studyAreaId = sa.id;
    const bboxFilter = {
      minLon: Number(sa.min_lon),
      minLat: Number(sa.min_lat),
      maxLon: Number(sa.max_lon),
      maxLat: Number(sa.max_lat)
    };

    // 2. Parse and extract grid data for the study area envelope
    const gridData = await extractImergGridData(filePath, bboxFilter);
    const { metadata, records, unit, variable } = gridData;

    // 3. Register or get data source record for authentic NASA IMERG
    const sourceId = await getOrCreateAuthenticImergDataSource(client, {
      name: 'NASA_GPM_IMERG_V07B'
    });

    let cellsIntersected = 0;
    let recordsInserted = 0;
    let recordsSkippedConflict = 0;
    let recordsSkippedMissing = 0;

    // 4. Spatial filter and insert observations
    for (const record of records) {
      const [minLon, minLat, maxLon, maxLat] = record.bbox;

      // Filter: cell must intersect the study area boundary polygon
      const intersectRes = await client.query(
        `SELECT ST_Intersects(
           ST_SetSRID(ST_MakeEnvelope($1, $2, $3, $4), 4326),
           boundary
         ) as intersects
         FROM study_areas WHERE id = $5`,
        [minLon, minLat, maxLon, maxLat, studyAreaId]
      );

      const intersects = Boolean(intersectRes.rows[0]?.intersects);
      if (!intersects) {
        continue;
      }

      cellsIntersected++;

      // Check missing-value semantics (NEVER coerce missing to zero)
      if (record.isMissing || record.value === null) {
        recordsSkippedMissing++;
        continue;
      }

      const valueNum = Number(record.value);
      if (isNaN(valueNum) || valueNum < 0) {
        throw new Error(`Invalid non-negative measurement value: ${record.value}`);
      }

      // Deterministic natural key
      const naturalKey = `${metadata.productVersion}|${variable}|${record.cellId}|${metadata.validStart}/${metadata.validEnd}`;

      const qualityJson = {
        ...record.quality,
        measurement_type: 'satellite_estimated_precipitation',
        ground_truth_status: 'unverified_remotely_sensed',
        provenance: {
          fileSha256: metadata.sha256,
          original_filename: metadata.fileName,
          product: metadata.product,
          product_version: metadata.productVersion,
          algorithm_id: metadata.algorithmId,
          doi: metadata.doi,
          generation_date_time: metadata.availableAt,
          parser: 'h5wasm-imerg-v07b-v1.0'
        }
      };

      const insertSql = `
        INSERT INTO environmental_measurements (
          source_id, data_origin, variable, value, unit,
          valid_start, valid_end, available_at,
          coverage, coverage_kind, product_version,
          natural_key, quality
        ) VALUES (
          $1, 'historical', $2, $3, $4,
          $5, $6, $7,
          ST_SetSRID(ST_MakeEnvelope($8, $9, $10, $11), 4326),
          'grid_cell', $12,
          $13, $14::jsonb
        )
        ON CONFLICT (source_id, natural_key) DO NOTHING
        RETURNING id;
      `;

      const insertRes = await client.query(insertSql, [
        sourceId,
        variable,
        valueNum,
        unit,
        metadata.validStart,
        metadata.validEnd,
        metadata.availableAt,
        minLon, minLat, maxLon, maxLat,
        metadata.productVersion,
        naturalKey,
        JSON.stringify(qualityJson)
      ]);

      if (insertRes.rows.length > 0) {
        recordsInserted++;
      } else {
        recordsSkippedConflict++;
      }
    }

    // 5. Record ingestion run
    const runSql = `
      INSERT INTO ingestion_runs (
        source_id, finished_at, status, requested_from, requested_to,
        records_fetched, records_inserted, records_skipped, metadata
      ) VALUES (
        $1, NOW(), $2, $3, $4, $5, $6, $7, $8::jsonb
      );
    `;

    const runStatus = recordsSkippedMissing > 0 ? 'partial' : 'succeeded';
    const runMetadata = {
      filename: metadata.fileName,
      file_size_bytes: metadata.fileSizeBytes,
      sha256: metadata.sha256,
      cells_evaluated: records.length,
      cells_intersected: cellsIntersected,
      dry_run: Boolean(dryRun)
    };

    await client.query(runSql, [
      sourceId,
      runStatus,
      metadata.validStart,
      metadata.validEnd,
      records.length,
      recordsInserted,
      recordsSkippedMissing + recordsSkippedConflict,
      JSON.stringify(runMetadata)
    ]);

    if (shouldManageTx) {
      if (dryRun) {
        await client.query('ROLLBACK');
      } else {
        await client.query('COMMIT');
      }
    }

    return {
      sourceId,
      fileName: metadata.fileName,
      sha256: metadata.sha256,
      validStart: metadata.validStart,
      validEnd: metadata.validEnd,
      availableAt: metadata.availableAt,
      cellsEvaluated: records.length,
      cellsIntersected,
      recordsInserted,
      recordsSkippedConflict,
      recordsSkippedMissing,
      dryRun: Boolean(dryRun),
      rolledBack: Boolean(dryRun)
    };
  } catch (err) {
    if (shouldManageTx) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        // ignore rollback error on closed client
      }
    }
    throw err;
  } finally {
    if (shouldManageTx) {
      if (dryRun) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error if already rolled back
        }
      }
      client.release();
      if (!pool) {
        await targetPool.end();
      }
    }
  }
}

/**
 * Discovers, validates, and ingests (or dry-runs) all IMERG HDF5 files in a directory.
 *
 * @param {string} directoryPath Directory containing .HDF5 files
 * @param {object} [options]
 * @param {string} [options.studyAreaName='PMC_Pune']
 * @param {import('pg').Pool} [options.pool]
 * @param {boolean} [options.dryRun=false]
 * @returns {Promise<{
 *   totalFilesDiscovered: number;
 *   filesIngested: number;
 *   totalCellsProcessed: number;
 *   totalObservationsInserted: number;
 *   totalConflictsSkipped: number;
 *   totalMissingObservationsSkipped: number;
 *   temporalSpan: { start: string; end: string };
 *   fileResults: Array<Awaited<ReturnType<typeof ingestSingleImergHdf5File>>>;
 *   dryRun: boolean;
 *   rolledBack: boolean;
 * }>}
 */
export async function ingestImergDirectory(directoryPath, { studyAreaName = 'PMC_Pune', pool, dryRun = false } = {}) {
  const resolvedDir = path.resolve(directoryPath);
  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Directory not found: ${resolvedDir}`);
  }

  // 1. Discover all HDF5 files
  const fileNames = fs.readdirSync(resolvedDir).filter((f) => f.endsWith('.HDF5') || f.endsWith('.h5') || f.endsWith('.hdf5'));
  if (fileNames.length === 0) {
    throw new Error(`No HDF5 files found in: ${resolvedDir}`);
  }

  // 2. Parse metadata and validate consecutive intervals
  const fileMetaList = [];
  for (const f of fileNames) {
    const fullPath = path.join(resolvedDir, f);
    const meta = await parseImergFileMetadata(fullPath);
    fileMetaList.push(meta);
  }

  const sortedFiles = validateConsecutiveIntervals(fileMetaList);

  const targetPool = pool || new Pool({
    host: env.PGHOST,
    port: env.PGPORT,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD
  });

  const fileResults = [];
  let totalObservationsInserted = 0;
  let totalConflictsSkipped = 0;
  let totalMissingSkipped = 0;
  let totalCellsProcessed = 0;

  // In dryRun mode, use a dedicated client in a single transaction that is always rolled back
  const client = dryRun ? await targetPool.connect() : null;

  try {
    if (dryRun) {
      await client.query('BEGIN');
    }

    for (const f of sortedFiles) {
      const result = await ingestSingleImergHdf5File({
        filePath: f.filePath,
        studyAreaName,
        client: dryRun ? client : undefined,
        pool: dryRun ? undefined : targetPool,
        dryRun
      });
      fileResults.push(result);
      totalObservationsInserted += result.recordsInserted;
      totalConflictsSkipped += (result.recordsSkippedConflict || 0);
      totalMissingSkipped += result.recordsSkippedMissing;
      totalCellsProcessed += result.cellsIntersected;
    }

    if (dryRun) {
      await client.query('ROLLBACK');
    }

    const temporalSpan = {
      start: sortedFiles[0].validStart,
      end: sortedFiles[sortedFiles.length - 1].validEnd
    };

    return {
      totalFilesDiscovered: fileNames.length,
      filesIngested: fileResults.length,
      totalCellsProcessed,
      totalObservationsInserted,
      totalConflictsSkipped,
      totalMissingObservationsSkipped: totalMissingSkipped,
      temporalSpan,
      fileResults,
      dryRun: Boolean(dryRun),
      rolledBack: Boolean(dryRun)
    };
  } catch (err) {
    if (dryRun && client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        // ignore rollback error
      }
    }
    throw err;
  } finally {
    if (client) {
      if (dryRun) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error if already rolled back
        }
      }
      client.release();
    }
    if (!pool) {
      await targetPool.end();
    }
  }
}

/**
 * Ingests or dry-runs all NASA GPM IMERG granules referenced in a manifest.
 *
 * @param {string} manifestPath Path to manifest JSON file
 * @param {object} [options]
 * @param {string} [options.studyAreaName='PMC_Pune']
 * @param {import('pg').Pool} [options.pool]
 * @param {boolean} [options.dryRun=false]
 * @returns {Promise<{
 *   manifestPath: string;
 *   totalFilesDiscovered: number;
 *   filesIngested: number;
 *   totalCellsProcessed: number;
 *   totalObservationsInserted: number;
 *   totalConflictsSkipped: number;
 *   totalMissingObservationsSkipped: number;
 *   temporalSpan: { start: string; end: string };
 *   fileResults: Array<Awaited<ReturnType<typeof ingestSingleImergHdf5File>>>;
 *   dryRun: boolean;
 *   rolledBack: boolean;
 * }>}
 */
export async function ingestImergManifest(manifestPath, { studyAreaName = 'PMC_Pune', pool, dryRun = false } = {}) {
  // 1. Validate manifest entries and verify all referenced files exist
  const validatedEntries = await validateImergManifest(manifestPath);

  const targetPool = pool || new Pool({
    host: env.PGHOST,
    port: env.PGPORT,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD
  });

  const fileResults = [];
  let totalObservationsInserted = 0;
  let totalConflictsSkipped = 0;
  let totalMissingSkipped = 0;
  let totalCellsProcessed = 0;

  // In dryRun mode, use a dedicated client in a single transaction that is always rolled back
  const client = dryRun ? await targetPool.connect() : null;

  try {
    if (dryRun) {
      await client.query('BEGIN');
    }

    for (const entry of validatedEntries) {
      const result = await ingestSingleImergHdf5File({
        filePath: entry.filePath,
        studyAreaName,
        client: dryRun ? client : undefined,
        pool: dryRun ? undefined : targetPool,
        dryRun
      });
      fileResults.push(result);
      totalObservationsInserted += result.recordsInserted;
      totalConflictsSkipped += (result.recordsSkippedConflict || 0);
      totalMissingSkipped += result.recordsSkippedMissing;
      totalCellsProcessed += result.cellsIntersected;
    }

    if (dryRun) {
      await client.query('ROLLBACK');
    }

    const temporalSpan = {
      start: validatedEntries[0].validStart,
      end: validatedEntries[validatedEntries.length - 1].validEnd
    };

    return {
      manifestPath: path.resolve(manifestPath),
      totalFilesDiscovered: validatedEntries.length,
      filesIngested: fileResults.length,
      totalCellsProcessed,
      totalObservationsInserted,
      totalConflictsSkipped,
      totalMissingObservationsSkipped: totalMissingSkipped,
      temporalSpan,
      fileResults,
      dryRun: Boolean(dryRun),
      rolledBack: Boolean(dryRun)
    };
  } catch (err) {
    if (dryRun && client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        // ignore rollback error
      }
    }
    throw err;
  } finally {
    if (client) {
      if (dryRun) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error if already rolled back
        }
      }
      client.release();
    }
    if (!pool) {
      await targetPool.end();
    }
  }
}

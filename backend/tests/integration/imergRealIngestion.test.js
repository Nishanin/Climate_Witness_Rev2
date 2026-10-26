import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { app } from '../../src/app.js';
import { getPool, closePool } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import {
  ingestSingleImergHdf5File,
  validateConsecutiveIntervals
} from '../../src/ingestion/providers/imergRealIngestion.js';
import { parseImergFileMetadata } from '../../src/ingestion/providers/imergHdf5Parser.js';
import { environmentalRepository } from '../../src/repositories/environmentalRepository.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RAW_DIR = path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg/20240725');
const SAMPLE_FILE_1 = path.join(RAW_DIR, '3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5');
const SAMPLE_FILE_2 = path.join(RAW_DIR, '3B-HHR.MS.MRG.3IMERG.20240725-S093000-E095959.0570.V07B.HDF5');

describe('Real NASA GPM IMERG Ingestion Pipeline Tests (imergRealIngestion.test.js)', () => {
  after(async () => {
    await closePool();
  });

  it('should validate consecutive 30-minute intervals from raw metadata', async () => {
    const meta1 = await parseImergFileMetadata(SAMPLE_FILE_1);
    const meta2 = await parseImergFileMetadata(SAMPLE_FILE_2);

    const sequence = validateConsecutiveIntervals([meta1, meta2]);
    assert.equal(sequence.length, 2);
    assert.equal(sequence[0].validStart, '2024-07-25T09:00:00.000Z');
    assert.equal(sequence[0].validEnd, '2024-07-25T09:29:59.999Z');
    assert.equal(sequence[1].validStart, '2024-07-25T09:30:00.000Z');
    assert.equal(sequence[1].validEnd, '2024-07-25T09:59:59.999Z');
  });

  it('should ingest authentic HDF5 file with PostGIS boundary filtering and idempotent re-run', async (t) => {
    const pool = getPool();
    // Fail-safe protection: A database name containing 'test' is NOT sufficient proof of isolation.
    // Live persistence is strictly disabled by default and forbidden on 'climate_witness_dev'.
    // Live writes require explicit opt-in (ALLOW_LIVE_INGESTION_TEST=true) AND an isolated non-dev database.
    const isExplicitOptIn = process.env.ALLOW_LIVE_INGESTION_TEST === 'true';
    const isTargetingDevDb = (env.PGDATABASE || '').toLowerCase() === 'climate_witness_dev';
    const canWriteLive = isExplicitOptIn && !isTargetingDevDb;

    if (!canWriteLive) {
      const reason = isTargetingDevDb
        ? `Target database is protected development database "${env.PGDATABASE}"`
        : `ALLOW_LIVE_INGESTION_TEST=true opt-in flag is not set`;
      t.diagnostic(
        `[FAIL-SAFE] Live writes disabled (${reason}). Executing in verified dry-run mode (transaction rollback) to protect database integrity.`
      );
    }

    // Re-ingest sample file 1 (fail-safe: dryRun protects dev DB unless isolated test DB or explicit opt-in is provided)
    const res = await ingestSingleImergHdf5File({
      filePath: SAMPLE_FILE_1,
      studyAreaName: 'PMC_Pune',
      pool,
      dryRun: !canWriteLive
    });

    assert.ok(res.sourceId);
    assert.equal(res.fileName, '3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5');
    assert.equal(res.validStart, '2024-07-25T09:00:00.000Z');
    assert.equal(res.validEnd, '2024-07-25T09:29:59.999Z');
    assert.equal(res.cellsEvaluated, 9, 'Envelope has 9 cells');
    assert.equal(res.cellsIntersected, 8, 'Exactly 8 cells intersect the 15-ward PMC_Pune polygon');

    // Strict idempotency verification: because data was already ingested, recordsInserted is 0
    assert.equal(res.recordsInserted, 0, 'Re-ingestion must not create duplicate observations');

    if (!canWriteLive) {
      assert.equal(res.dryRun, true, 'dryRun must be active when live write opt-in is missing');
      assert.equal(res.rolledBack, true, 'transaction must be rolled back to protect development database');
      assert.equal(res.recordsSkippedConflict, 8, 'All 8 existing cells detected as conflicts');
    }
  });

  it('should query ingested historical measurements via environmentalRepository with origin filter', async () => {
    const historicalRecords = await environmentalRepository.findMeasurements({
      origin: 'historical',
      from: '2024-07-25T09:00:00Z',
      to: '2024-07-25T12:30:00Z',
      limit: 100
    });

    assert.equal(historicalRecords.length, 56, '7 files x 8 intersected cells = 56 observations');

    const first = historicalRecords[0];
    assert.equal(first.dataOrigin, 'historical');
    assert.equal(first.unit, 'mm/hr');
    assert.ok(first.value >= 0);
    assert.equal(first.productVersion, 'V07B');
    assert.ok(first.quality.provenance);
    assert.equal(first.quality.provenance.parser, 'h5wasm-imerg-v07b-v1.0');
    assert.equal(first.quality.provenance.algorithm_id, '3IMERGHH');
  });

  it('API: GET /api/v1/rainfall?origin=historical should return paginated observations with verified metadata', async () => {
    // Query scoped to the 7-granule baseline interval window (7 files x 8 cells = 56 observations)
    const res = await request(app)
      .get('/api/v1/rainfall?origin=historical&from=2024-07-25T09:00:00Z&to=2024-07-25T12:30:00Z&limit=10')
      .expect(200);

    assert.equal(res.body.meta.dataOrigin, 'historical');
    assert.equal(res.body.meta.provenanceStatus, 'authenticated_satellite_estimate');
    assert.equal(res.body.meta.measurementType, 'satellite_estimated_precipitation');
    assert.equal(res.body.meta.dataset, 'NASA GPM IMERG Final Precipitation L3 (V07B)');
    assert.ok(res.body.meta.dataOriginCaveat.includes('AUTHENTICATED SATELLITE ESTIMATE'));
    assert.equal(res.body.meta.pagination.total, 56);
    assert.equal(res.body.meta.pagination.limit, 10);
    assert.equal(res.body.data.length, 10);

    // Verify record properties
    const r = res.body.data[0];
    assert.equal(r.dataOrigin, 'historical');
    assert.equal(r.coverageKind, 'grid_cell');
    assert.equal(r.coverage.type, 'Polygon');
    assert.ok(r.quality.provenance.fileSha256);

    // Unscoped query also validates pagination and metadata against full available dataset
    const resUnscoped = await request(app)
      .get('/api/v1/rainfall?origin=historical&limit=10')
      .expect(200);
    assert.ok(resUnscoped.body.meta.pagination.total >= 56, 'Historical observations count must be at least 56');
    assert.equal(resUnscoped.body.meta.pagination.limit, 10);
    assert.equal(resUnscoped.body.data.length, 10);
  });

  it('API: GET /api/v1/rainfall?origin=historical&format=geojson should return GeoJSON polygon features', async () => {
    const res = await request(app)
      .get('/api/v1/rainfall?origin=historical&format=geojson&limit=10')
      .expect(200);

    assert.equal(res.body.type, 'FeatureCollection');
    assert.equal(res.body.meta.dataOrigin, 'historical');
    assert.equal(res.body.features.length, 10);

    const f = res.body.features[0];
    assert.equal(f.type, 'Feature');
    assert.equal(f.geometry.type, 'Polygon');
    assert.equal(f.properties.dataOrigin, 'historical');
    assert.ok(f.properties.quality.provenance.doi.includes('10.5067/GPM/IMERG'));
  });

  it('API: GET /api/v1/rainfall should distinguish synthetic from historical when queried by origin', async () => {
    const resSynthetic = await request(app)
      .get('/api/v1/rainfall?origin=synthetic')
      .expect(200);

    const resHistorical = await request(app)
      .get('/api/v1/rainfall?origin=historical')
      .expect(200);

    assert.equal(resSynthetic.body.meta.provenanceStatus, 'unverified_synthetic_fixture');
    assert.equal(resSynthetic.body.meta.dataOrigin, 'synthetic');

    assert.equal(resHistorical.body.meta.provenanceStatus, 'authenticated_satellite_estimate');
    assert.equal(resHistorical.body.meta.measurementType, 'satellite_estimated_precipitation');
    assert.equal(resHistorical.body.meta.dataOrigin, 'historical');
  });
});

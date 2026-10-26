import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { getPool, closePool, query } from '../../src/config/db.js';
import {
  validateImergManifest,
  ingestSingleImergHdf5File,
  ingestImergDirectory,
  ingestImergManifest
} from '../../src/ingestion/providers/imergRealIngestion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RAW_DIR = path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg/20240725');
const SAMPLE_FILE_1 = path.join(RAW_DIR, '3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5');
const SAMPLE_FILE_2 = path.join(RAW_DIR, '3B-HHR.MS.MRG.3IMERG.20240725-S093000-E095959.0570.V07B.HDF5');

describe('IMERG Manifest Validation and Safe Dry-Run Tests (imergManifestDryRun.test.js)', () => {
  let tempDir;

  before(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'climora-manifest-test-'));
  });

  after(async () => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    await closePool();
  });

  describe('Manifest Parsing and Validation', () => {
    it('should successfully validate a well-formed manifest with existing files', async () => {
      const manifestPath = path.join(tempDir, 'valid_manifest.json');
      const manifestData = [
        {
          intervalIndex: 0,
          date: '2024-07-25',
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          fileName: path.basename(SAMPLE_FILE_1),
          filePath: SAMPLE_FILE_1
        },
        {
          intervalIndex: 1,
          date: '2024-07-25',
          validStart: '2024-07-25T09:30:00.000Z',
          validEnd: '2024-07-25T09:59:59.999Z',
          fileName: path.basename(SAMPLE_FILE_2),
          filePath: SAMPLE_FILE_2
        }
      ];

      fs.writeFileSync(manifestPath, JSON.stringify(manifestData, null, 2), 'utf8');

      const validated = await validateImergManifest(manifestPath);
      assert.equal(validated.length, 2);
      assert.equal(validated[0].validStart, '2024-07-25T09:00:00.000Z');
      assert.equal(validated[0].validEnd, '2024-07-25T09:29:59.999Z');
      assert.equal(validated[0].filePath, SAMPLE_FILE_1);
      assert.equal(validated[1].validStart, '2024-07-25T09:30:00.000Z');
      assert.equal(validated[1].validEnd, '2024-07-25T09:59:59.999Z');
      assert.equal(validated[1].filePath, SAMPLE_FILE_2);
    });

    it('should reject non-existent manifest file path', async () => {
      const nonExistent = path.join(tempDir, 'does_not_exist.json');
      await assert.rejects(
        () => validateImergManifest(nonExistent),
        /Manifest file does not exist/
      );
    });

    it('should reject malformed JSON', async () => {
      const badJsonPath = path.join(tempDir, 'bad_json.json');
      fs.writeFileSync(badJsonPath, '{ invalid json', 'utf8');
      await assert.rejects(
        () => validateImergManifest(badJsonPath),
        /Failed to parse manifest JSON/
      );
    });

    it('should reject non-array JSON structure', async () => {
      const objJsonPath = path.join(tempDir, 'object_json.json');
      fs.writeFileSync(objJsonPath, JSON.stringify({ entries: [] }), 'utf8');
      await assert.rejects(
        () => validateImergManifest(objJsonPath),
        /Manifest must contain a non-empty array/
      );
    });

    it('should reject empty array manifest', async () => {
      const emptyJsonPath = path.join(tempDir, 'empty_array.json');
      fs.writeFileSync(emptyJsonPath, '[]', 'utf8');
      await assert.rejects(
        () => validateImergManifest(emptyJsonPath),
        /Manifest must contain a non-empty array/
      );
    });

    it('should reject manifest entry missing validStart or validEnd', async () => {
      const missingFieldsPath = path.join(tempDir, 'missing_fields.json');
      fs.writeFileSync(missingFieldsPath, JSON.stringify([
        {
          date: '2024-07-25',
          validStart: '2024-07-25T09:00:00.000Z',
          filePath: SAMPLE_FILE_1
        }
      ]), 'utf8');
      await assert.rejects(
        () => validateImergManifest(missingFieldsPath),
        /missing validStart or validEnd/
      );
    });

    it('should reject manifest with abnormal interval duration (e.g. 60 min instead of 30 min)', async () => {
      const wrongDurationPath = path.join(tempDir, 'wrong_duration.json');
      fs.writeFileSync(wrongDurationPath, JSON.stringify([
        {
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T10:00:00.000Z',
          filePath: SAMPLE_FILE_1
        }
      ]), 'utf8');
      await assert.rejects(
        () => validateImergManifest(wrongDurationPath),
        /expected ~30 minutes/
      );
    });

    it('should reject manifest when referenced granule file does not exist on disk', async () => {
      const missingFilePath = path.join(tempDir, 'missing_granule.json');
      fs.writeFileSync(missingFilePath, JSON.stringify([
        {
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          fileName: '3B-HHR.MS.MRG.3IMERG.20240725-S090000-NONEXISTENT.HDF5',
          filePath: path.join(tempDir, 'nonexistent.hdf5')
        }
      ]), 'utf8');
      await assert.rejects(
        () => validateImergManifest(missingFilePath),
        /Granule file does not exist on disk/
      );
    });

    it('should reject manifest when referenced granule file is empty (0 bytes)', async () => {
      const emptyGranuleFile = path.join(tempDir, 'empty_granule.hdf5');
      fs.writeFileSync(emptyGranuleFile, Buffer.alloc(0));

      const emptyGranuleManifest = path.join(tempDir, 'empty_file_manifest.json');
      fs.writeFileSync(emptyGranuleManifest, JSON.stringify([
        {
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          filePath: emptyGranuleFile
        }
      ]), 'utf8');

      await assert.rejects(
        () => validateImergManifest(emptyGranuleManifest),
        /Granule file is empty \(0 bytes\)/
      );
    });

    it('should reject manifest with duplicate interval start timestamps', async () => {
      const duplicatePath = path.join(tempDir, 'duplicate_interval.json');
      fs.writeFileSync(duplicatePath, JSON.stringify([
        {
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          filePath: SAMPLE_FILE_1
        },
        {
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          filePath: SAMPLE_FILE_1
        }
      ]), 'utf8');
      await assert.rejects(
        () => validateImergManifest(duplicatePath),
        /Duplicate interval start timestamp detected/
      );
    });

    it('should reject manifest with gap in consecutive intervals', async () => {
      const gapPath = path.join(tempDir, 'gap_intervals.json');
      fs.writeFileSync(gapPath, JSON.stringify([
        {
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          filePath: SAMPLE_FILE_1
        },
        {
          // 30 minute gap (starts at 10:00 instead of 09:30)
          validStart: '2024-07-25T10:00:00.000Z',
          validEnd: '2024-07-25T10:29:59.999Z',
          filePath: SAMPLE_FILE_2
        }
      ]), 'utf8');
      await assert.rejects(
        () => validateImergManifest(gapPath),
        /Non-consecutive or overlapping intervals detected/
      );
    });
  });

  describe('Database Dry-Run Transaction Rollback and Conflict Guarantees', () => {
    it('Single Granule Dry-Run: must detect conflicts against existing baseline and guarantee zero DB persistence', async () => {
      const pool = getPool();

      // Measure baseline row counts before dry-run
      const countBeforeRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsBeforeRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countBefore = countBeforeRes.rows[0].count;
      const runsBefore = runsBeforeRes.rows[0].count;

      // Execute single granule dry run on baseline file 1 (which was already ingested)
      const dryResult = await ingestSingleImergHdf5File({
        filePath: SAMPLE_FILE_1,
        studyAreaName: 'PMC_Pune',
        pool,
        dryRun: true
      });

      // Verify dry-run output flags and metrics
      assert.equal(dryResult.dryRun, true, 'dryRun flag must be true');
      assert.equal(dryResult.rolledBack, true, 'rolledBack flag must be true');
      assert.equal(dryResult.cellsEvaluated, 9, 'Envelope evaluates 9 cells');
      assert.equal(dryResult.cellsIntersected, 8, '8 cells intersect Pune boundary');
      assert.equal(dryResult.recordsInserted, 0, 'No records inserted because baseline file is already in DB');
      assert.equal(dryResult.recordsSkippedConflict, 8, 'All 8 records detected as existing conflict');
      assert.equal(dryResult.recordsSkippedMissing, 0, 'No missing values');

      // Verify database row counts AFTER dry run: MUST BE 100% IDENTICAL
      const countAfterRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsAfterRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countAfter = countAfterRes.rows[0].count;
      const runsAfter = runsAfterRes.rows[0].count;

      assert.equal(countAfter, countBefore, 'environmental_measurements row count must NOT change after dry run');
      assert.equal(runsAfter, runsBefore, 'ingestion_runs audit row count must NOT change after dry run');
    });

    it('Manifest Dry-Run: must evaluate consecutive files, detect conflicts, and guarantee full rollback', async () => {
      const pool = getPool();

      // Create a 2-file manifest with real baseline files
      const manifestPath = path.join(tempDir, 'manifest_dry_test.json');
      fs.writeFileSync(manifestPath, JSON.stringify([
        {
          intervalIndex: 0,
          date: '2024-07-25',
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          fileName: path.basename(SAMPLE_FILE_1),
          filePath: SAMPLE_FILE_1
        },
        {
          intervalIndex: 1,
          date: '2024-07-25',
          validStart: '2024-07-25T09:30:00.000Z',
          validEnd: '2024-07-25T09:59:59.999Z',
          fileName: path.basename(SAMPLE_FILE_2),
          filePath: SAMPLE_FILE_2
        }
      ], null, 2), 'utf8');

      const countBeforeRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsBeforeRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countBefore = countBeforeRes.rows[0].count;
      const runsBefore = runsBeforeRes.rows[0].count;

      const summary = await ingestImergManifest(manifestPath, {
        studyAreaName: 'PMC_Pune',
        pool,
        dryRun: true
      });

      assert.equal(summary.dryRun, true);
      assert.equal(summary.rolledBack, true);
      assert.equal(summary.totalFilesDiscovered, 2);
      assert.equal(summary.filesIngested, 2);
      assert.equal(summary.totalCellsProcessed, 16);
      assert.equal(summary.totalObservationsInserted, 0, 'Baseline files already present in DB');
      assert.equal(summary.totalConflictsSkipped, 16, 'All 16 measurements already exist');

      const countAfterRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsAfterRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countAfter = countAfterRes.rows[0].count;
      const runsAfter = runsAfterRes.rows[0].count;

      assert.equal(countAfter, countBefore, 'environmental_measurements row count must remain completely unchanged');
      assert.equal(runsAfter, runsBefore, 'ingestion_runs row count must remain completely unchanged');
    });

    it('Single-Directory Dry-Run: must support dryRun flag and preserve database state', async () => {
      const pool = getPool();

      const countBeforeRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsBeforeRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countBefore = countBeforeRes.rows[0].count;
      const runsBefore = runsBeforeRes.rows[0].count;

      const summary = await ingestImergDirectory(RAW_DIR, {
        studyAreaName: 'PMC_Pune',
        pool,
        dryRun: true
      });

      assert.equal(summary.dryRun, true);
      assert.equal(summary.rolledBack, true);
      assert.equal(summary.totalFilesDiscovered, 48, '48 granules in 20240725 date directory');
      assert.equal(summary.filesIngested, 48);
      assert.equal(summary.totalCellsProcessed, 384, '48 granules x 8 cells = 384 total cells');
      assert.equal(
        summary.totalConflictsSkipped + summary.totalObservationsInserted,
        384,
        'All evaluated cells must be accounted for as either conflicts or eligible inserts'
      );
      assert.ok(
        summary.totalConflictsSkipped === 56 || summary.totalConflictsSkipped === 384,
        `Conflict count (${summary.totalConflictsSkipped}) must match either 56 (baseline-only fixture) or 384 (populated database)`
      );
      assert.ok(
        summary.totalObservationsInserted === 328 || summary.totalObservationsInserted === 0,
        `Inserted count (${summary.totalObservationsInserted}) must match either 328 (baseline-only fixture) or 0 (populated database)`
      );

      const countAfterRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsAfterRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countAfter = countAfterRes.rows[0].count;
      const runsAfter = runsAfterRes.rows[0].count;

      assert.equal(countAfter, countBefore, 'environmental_measurements row count must remain completely unchanged');
      assert.equal(runsAfter, runsBefore, 'ingestion_runs row count must remain completely unchanged');
    });

    it('Isolated Directory Dry-Run: must process fixture directory files and guarantee zero DB persistence', async () => {
      const pool = getPool();
      const fixtureDir = path.join(tempDir, 'isolated_granules');
      fs.mkdirSync(fixtureDir, { recursive: true });
      fs.copyFileSync(SAMPLE_FILE_1, path.join(fixtureDir, path.basename(SAMPLE_FILE_1)));
      fs.copyFileSync(SAMPLE_FILE_2, path.join(fixtureDir, path.basename(SAMPLE_FILE_2)));

      const countBeforeRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsBeforeRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countBefore = countBeforeRes.rows[0].count;
      const runsBefore = runsBeforeRes.rows[0].count;

      const summary = await ingestImergDirectory(fixtureDir, {
        studyAreaName: 'PMC_Pune',
        pool,
        dryRun: true
      });

      assert.equal(summary.dryRun, true);
      assert.equal(summary.rolledBack, true);
      assert.equal(summary.totalFilesDiscovered, 2);
      assert.equal(summary.filesIngested, 2);
      assert.equal(summary.totalCellsProcessed, 16);
      assert.equal(summary.totalConflictsSkipped, 16, 'Both files exist in DB under both fixture and populated states');
      assert.equal(summary.totalObservationsInserted, 0);

      const countAfterRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsAfterRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countAfter = countAfterRes.rows[0].count;
      const runsAfter = runsAfterRes.rows[0].count;

      assert.equal(countAfter, countBefore, 'environmental_measurements row count must remain completely unchanged');
      assert.equal(runsAfter, runsBefore, 'ingestion_runs row count must remain completely unchanged');
    });

    it('Dry-Run Exception Safety: rolls back immediately if an invalid study area is provided', async () => {
      const pool = getPool();

      const countBeforeRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsBeforeRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countBefore = countBeforeRes.rows[0].count;
      const runsBefore = runsBeforeRes.rows[0].count;

      await assert.rejects(
        () => ingestSingleImergHdf5File({
          filePath: SAMPLE_FILE_1,
          studyAreaName: 'NONEXISTENT_STUDY_AREA_999',
          pool,
          dryRun: true
        }),
        /Study area 'NONEXISTENT_STUDY_AREA_999' not found in database/
      );

      const countAfterRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsAfterRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countAfter = countAfterRes.rows[0].count;
      const runsAfter = runsAfterRes.rows[0].count;

      assert.equal(countAfter, countBefore, 'environmental_measurements row count must be preserved on error');
      assert.equal(runsAfter, runsBefore, 'ingestion_runs row count must be preserved on error');
    });

    it('Manifest Dry-Run Exception Safety: rolls back all state if an exception occurs during manifest processing', async () => {
      const pool = getPool();

      const countBeforeRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsBeforeRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countBefore = countBeforeRes.rows[0].count;
      const runsBefore = runsBeforeRes.rows[0].count;

      const manifestPath = path.join(tempDir, 'manifest_error_test.json');
      fs.writeFileSync(manifestPath, JSON.stringify([
        {
          intervalIndex: 0,
          date: '2024-07-25',
          validStart: '2024-07-25T09:00:00.000Z',
          validEnd: '2024-07-25T09:29:59.999Z',
          fileName: path.basename(SAMPLE_FILE_1),
          filePath: SAMPLE_FILE_1
        }
      ], null, 2), 'utf8');

      // Call manifest with an invalid study area to trigger an error mid-transaction
      await assert.rejects(
        () => ingestImergManifest(manifestPath, {
          studyAreaName: 'INVALID_AREA_FOR_ROLLBACK_TEST',
          pool,
          dryRun: true
        }),
        /Study area 'INVALID_AREA_FOR_ROLLBACK_TEST' not found in database/
      );

      const countAfterRes = await query('SELECT count(*)::int as count FROM environmental_measurements');
      const runsAfterRes = await query('SELECT count(*)::int as count FROM ingestion_runs');
      const countAfter = countAfterRes.rows[0].count;
      const runsAfter = runsAfterRes.rows[0].count;

      assert.equal(countAfter, countBefore, 'environmental_measurements must not change when manifest throws');
      assert.equal(runsAfter, runsBefore, 'ingestion_runs must not change when manifest throws');
    });
  });
});

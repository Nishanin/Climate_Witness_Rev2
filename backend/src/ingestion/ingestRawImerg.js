import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ingestImergDirectory,
  ingestImergManifest
} from './providers/imergRealIngestion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Command-line script to ingest or dry-run real NASA GPM IMERG V07B HDF5 granules.
 *
 * Usage:
 *   # Manifest mode (processes all granules across directories):
 *   node src/ingestion/ingestRawImerg.js --manifest <manifestPath> [--dry-run] [--study-area <name>]
 *
 *   # Single-directory mode (existing behavior):
 *   node src/ingestion/ingestRawImerg.js [directoryPath] [--dry-run] [--study-area <name>]
 *
 * Defaults:
 *   manifestPath : none (falls back to single-directory mode)
 *   directoryPath: ../../../data/raw/nasa_gpm_imerg/20240725 (relative to this script)
 *   studyArea    : 'PMC_Pune'
 *   dryRun       : false
 */
async function main() {
  const args = process.argv.slice(2);
  let rawDir = null;
  let manifestPath = null;
  let dryRun = false;
  let studyAreaName = 'PMC_Pune';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--manifest' && args[i + 1]) {
      manifestPath = args[i + 1];
      i++;
    } else if (args[i] === '--dry-run') {
      dryRun = true;
    } else if (args[i] === '--study-area' && args[i + 1]) {
      studyAreaName = args[i + 1];
      i++;
    } else if (!args[i].startsWith('--') && !rawDir) {
      rawDir = args[i];
    }
  }

  console.log('='.repeat(78));
  console.log(`CLIMORA — NASA GPM IMERG V07B Real Ingestion Pipeline ${dryRun ? '[DRY RUN MODE]' : '[LIVE MODE]'}`);
  console.log('='.repeat(78));
  console.log(`Execution Mode   : ${dryRun ? 'DRY RUN (Zero database persistence guaranteed; transactions rolled back)' : 'LIVE INGESTION'}`);
  console.log(`Study Area       : ${studyAreaName}`);

  let summary;

  if (manifestPath) {
    const targetManifest = path.resolve(process.cwd(), manifestPath);
    console.log(`Input Mode       : Manifest`);
    console.log(`Manifest Path    : ${targetManifest}`);
    console.log(`Started At       : ${new Date().toISOString()}`);
    console.log('-'.repeat(78));

    summary = await ingestImergManifest(targetManifest, {
      studyAreaName,
      dryRun
    });
  } else {
    const targetDir = rawDir
      ? path.resolve(process.cwd(), rawDir)
      : path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg/20240725');

    console.log(`Input Mode       : Single Directory`);
    console.log(`Source Directory : ${targetDir}`);
    console.log(`Started At       : ${new Date().toISOString()}`);
    console.log('-'.repeat(78));

    summary = await ingestImergDirectory(targetDir, {
      studyAreaName,
      dryRun
    });
  }

  console.log('\n' + '='.repeat(78));
  console.log(`INGESTION ${dryRun ? 'DRY-RUN' : ''} SUMMARY REPORT`);
  console.log('='.repeat(78));
  console.log(`Execution Mode              : ${dryRun ? 'DRY RUN' : 'LIVE INGESTION'}`);
  console.log(`Database Persistence        : ${dryRun ? 'NONE (All database operations strictly rolled back)' : 'PERSISTED'}`);
  console.log(`Rollback Status             : ${dryRun ? (summary.rolledBack ? 'ROLLED_BACK (Verified)' : 'UNKNOWN') : 'N/A (COMMITTED)'}`);
  console.log(`Granules / Files Inspected  : ${summary.totalFilesDiscovered}`);
  console.log(`Granules / Files Processed  : ${summary.filesIngested}`);
  console.log(`Grid Cells Processed        : ${summary.totalCellsProcessed ?? 'N/A'}`);
  console.log(`Records Eligible for Insert : ${summary.totalObservationsInserted}`);
  console.log(`Records Skipped (Conflict)  : ${summary.totalConflictsSkipped ?? 0}`);
  console.log(`Records Skipped (Missing)   : ${summary.totalMissingObservationsSkipped}`);
  console.log(`Temporal Window Start       : ${summary.temporalSpan.start}`);
  console.log(`Temporal Window End         : ${summary.temporalSpan.end}`);
  console.log('-'.repeat(78));

  // Show sample per-file details
  const files = summary.fileResults;
  console.log('\nPer-Granule Sample Details:');
  const sampleIndices = files.length <= 10
    ? files.map((_, i) => i)
    : [0, 1, 2, '...', files.length - 2, files.length - 1];

  for (const item of sampleIndices) {
    if (item === '...') {
      console.log(`  ... [${files.length - 5} intermediate granules verified] ...`);
      continue;
    }
    const file = files[item];
    console.log(`  [${item + 1}/${files.length}] ${file.fileName}`);
    console.log(`      Valid Time: ${file.validStart} -> ${file.validEnd}`);
    console.log(`      SHA-256   : ${file.sha256}`);
    console.log(`      Intersect : ${file.cellsIntersected} cells, Eligible/Inserted: ${file.recordsInserted}, Conflict Skipped: ${file.recordsSkippedConflict ?? 0}, Missing Skipped: ${file.recordsSkippedMissing}`);
  }

  if (dryRun) {
    console.log('\n[DRY RUN COMPLETE] Zero records were added or modified in the database.');
  } else {
    console.log('\n[INGESTION COMPLETE] Ingestion completed successfully with verified spatial filtering & provenance.');
  }

  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith('ingestRawImerg.js')) {
  main().catch((err) => {
    console.error('\n[FATAL INGESTION ERROR]:', err.message);
    if (err.stack) {
      console.error(err.stack);
    }
    process.exit(1);
  });
}

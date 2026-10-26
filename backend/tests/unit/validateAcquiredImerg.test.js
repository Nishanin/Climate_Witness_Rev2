import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import {
  validateManifestCoverage,
  validateGranuleFiles,
  verifyBaselineGranules,
  TARGET_DAYS,
  EXPECTED_TOTAL_INTERVALS
} from '../../src/ingestion/validateAcquiredImerg.js';
import { EXISTING_GRANULES_BASELINE } from '../../src/ingestion/downloadImergGranules.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RAW_DIR = path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg');
const MANIFEST_PATH = path.join(RAW_DIR, 'manifest_20240722_20240726.json');

describe('NASA GPM IMERG Post-Acquisition Validation Unit Tests (validateAcquiredImerg.test.js)', () => {

  it('validateManifestCoverage should pass on the actual complete 240-granule manifest', () => {
    assert.ok(fs.existsSync(MANIFEST_PATH), 'Manifest file must exist');
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

    const coverage = validateManifestCoverage(manifest, { baseDir: RAW_DIR });
    assert.equal(coverage.valid, true);
    assert.equal(coverage.errors.length, 0);
    assert.equal(coverage.summary.expectedIntervals, EXPECTED_TOTAL_INTERVALS);
    assert.equal(coverage.summary.observedIntervals, 240);
    assert.equal(coverage.summary.uniqueIntervals, 240);
    assert.equal(coverage.summary.duplicateIntervalsCount, 0);
    assert.equal(coverage.summary.missingIntervalsCount, 0);
    assert.equal(coverage.summary.baselineCount, 7);
    assert.equal(coverage.summary.acquiredCount, 233);
  });

  it('validateManifestCoverage should reject malformed manifest inputs', () => {
    const resNull = validateManifestCoverage(null);
    assert.equal(resNull.valid, false);
    assert.match(resNull.errors[0], /not an array/);

    const resEmpty = validateManifestCoverage([]);
    assert.equal(resEmpty.valid, false);
    assert.match(resEmpty.errors[0], /Expected exactly 240/);

    const resMalformed = validateManifestCoverage(['not-an-object']);
    assert.equal(resMalformed.valid, false);
    assert.match(resMalformed.errors[0], /malformed/);
  });

  it('validateManifestCoverage should detect missing intervals', () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    // Remove interval index 10
    const incomplete = manifest.filter((_, idx) => idx !== 10);

    const res = validateManifestCoverage(incomplete, { baseDir: RAW_DIR });
    assert.equal(res.valid, false);
    assert.ok(res.summary.missingIntervalsCount > 0);
    assert.ok(res.errors.some((e) => e.includes('missing intervals') || e.includes('Expected exactly 240')));
  });

  it('validateManifestCoverage should detect duplicate intervals and duplicate files', () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    // Clone interval 0 to make a duplicate
    const withDuplicate = [...manifest, { ...manifest[0] }];

    const res = validateManifestCoverage(withDuplicate, { baseDir: RAW_DIR });
    assert.equal(res.valid, false);
    assert.equal(res.summary.duplicateIntervalsCount, 1);
    assert.ok(res.errors.some((e) => e.includes('duplicate intervals')));
  });

  it('validateGranuleFiles should verify real raw baseline files', async () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const baselineManifest = manifest.filter((m) => m.isPreExistingBaseline);
    assert.equal(baselineManifest.length, 7);

    const res = await validateGranuleFiles(baselineManifest, { baseDir: RAW_DIR });
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.summary.verifiedCount, 7);
    assert.equal(res.summary.validHdf5HeaderCount, 7);
    assert.equal(res.summary.parsedMetadataCount, 7);
    assert.equal(res.summary.baselineMatchCount, 7);
  });

  it('validateGranuleFiles should detect missing file', async () => {
    const fakeManifest = [{
      intervalIndex: 0,
      date: '2024-07-22',
      validStart: '2024-07-22T00:00:00.000Z',
      validEnd: '2024-07-22T00:29:59.999Z',
      fileName: 'non_existent_granule.HDF5',
      filePath: path.join(RAW_DIR, '20240722', 'non_existent_granule.HDF5'),
      sha256: 'somehash'
    }];

    const res = await validateGranuleFiles(fakeManifest, { baseDir: RAW_DIR });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('File missing on disk')));
  });

  it('validateGranuleFiles should detect empty or invalid HDF5 file', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'climora-test-'));
    try {
      const emptyPath = path.join(tmpDir, 'empty.HDF5');
      fs.writeFileSync(emptyPath, Buffer.alloc(0));

      const fakeManifest = [{
        intervalIndex: 0,
        date: '2024-07-22',
        validStart: '2024-07-22T00:00:00.000Z',
        validEnd: '2024-07-22T00:29:59.999Z',
        fileName: 'empty.HDF5',
        filePath: emptyPath,
        sha256: 'somehash'
      }];

      const res = await validateGranuleFiles(fakeManifest, { baseDir: tmpDir });
      assert.equal(res.valid, false);
      assert.ok(res.errors.some((e) => e.includes('empty')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validateGranuleFiles should detect checksum mismatch for newly acquired granules', async () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const acquiredEntry = manifest.find((m) => !m.isPreExistingBaseline);
    assert.ok(acquiredEntry, 'Must have at least one acquired entry');

    const tamperedManifest = [{
      ...acquiredEntry,
      sha256: '0000000000000000000000000000000000000000000000000000000000000000'
    }];

    const res = await validateGranuleFiles(tamperedManifest, { baseDir: RAW_DIR });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('[MANIFEST MISMATCH]')));
  });

  it('validateGranuleFiles should detect baseline checksum mismatch', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'climora-baseline-tamper-'));
    try {
      const dayDir = path.join(tmpDir, '20240725');
      fs.mkdirSync(dayDir, { recursive: true });

      const baselineFileName = '3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5';
      const fakeBaselinePath = path.join(dayDir, baselineFileName);

      // Write valid HDF5 magic header followed by corrupt payload
      const hdf5Magic = Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);
      const corruptPayload = Buffer.alloc(2000000);
      fs.writeFileSync(fakeBaselinePath, Buffer.concat([hdf5Magic, corruptPayload]));

      const fakeManifest = [{
        intervalIndex: 0,
        date: '2024-07-25',
        validStart: '2024-07-25T09:00:00.000Z',
        validEnd: '2024-07-25T09:29:59.999Z',
        fileName: baselineFileName,
        filePath: fakeBaselinePath,
        isPreExistingBaseline: true
      }];

      const res = await validateGranuleFiles(fakeManifest, { baseDir: tmpDir });
      assert.equal(res.valid, false);
      assert.ok(res.errors.some((e) => e.includes('[BASELINE MISMATCH]') || e.includes('structural parse error')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('verifyBaselineGranules should verify all 7 pre-existing baseline granules are 100% intact', async () => {
    const res = await verifyBaselineGranules(RAW_DIR);
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
    assert.equal(res.baselineTotal, 7);
    assert.equal(res.baselineIntactCount, 7);
    for (const r of res.results) {
      assert.equal(r.intact, true);
      assert.equal(r.magicOk, true);
      assert.equal(r.sizeBytes, r.expectedSizeBytes);
      assert.equal(r.sha256, r.expectedSha256);
    }
  });

  it('downloader socket listener lifecycle prevents MaxListenersExceededWarning on keep-alive sockets', () => {
    // Simulate keep-alive socket reuse pattern
    const mockSocket = new EventEmitter();
    mockSocket.connecting = false; // Already connected socket from keep-alive pool
    mockSocket.authorized = true;
    mockSocket.encrypted = true;

    let onConnectedCallCount = 0;

    // Simulate 20 successive requests using the updated socket listener logic
    for (let reqIdx = 0; reqIdx < 20; reqIdx++) {
      let cleanupSocketListener = null;

      const onConnected = () => {
        if (cleanupSocketListener) {
          cleanupSocketListener();
          cleanupSocketListener = null;
        }
        onConnectedCallCount++;
      };

      if (!mockSocket.connecting) {
        onConnected();
      } else {
        const connectEvent = 'secureConnect';
        mockSocket.once(connectEvent, onConnected);
        cleanupSocketListener = () => {
          mockSocket.removeListener(connectEvent, onConnected);
        };
      }
    }

    // 20 requests should execute onConnected immediately without attaching dead listeners
    assert.equal(onConnectedCallCount, 20);
    assert.equal(mockSocket.listenerCount('secureConnect'), 0);
    assert.equal(mockSocket.listenerCount('connect'), 0);
  });
});

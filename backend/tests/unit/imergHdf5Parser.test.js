import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  computeFileSha256,
  parseFileHeader,
  parseAndValidateUtcDate,
  parseImergFileMetadata,
  extractImergGridData
} from '../../src/ingestion/providers/imergHdf5Parser.js';
import { validateConsecutiveIntervals } from '../../src/ingestion/providers/imergRealIngestion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RAW_DIR = path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg/20240725');
const SAMPLE_FILE = path.join(RAW_DIR, '3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5');

describe('NASA GPM IMERG HDF5 Parser Unit Tests (imergHdf5Parser.test.js)', () => {
  it('computeFileSha256 should compute deterministic hex digest', () => {
    assert.ok(fs.existsSync(SAMPLE_FILE), 'Sample HDF5 file must exist in data/raw/');
    const hash1 = computeFileSha256(SAMPLE_FILE);
    const hash2 = computeFileSha256(SAMPLE_FILE);
    assert.equal(typeof hash1, 'string');
    assert.equal(hash1.length, 64);
    assert.equal(hash1, hash2);
  });

  it('parseFileHeader should parse NASA FileHeader key-value pairs', () => {
    const rawHeader = `DOI=10.5067/GPM/IMERG/3B-HH/07;\nAlgorithmID=3IMERGHH;\nProductVersion=V07B;\n`;
    const parsed = parseFileHeader(rawHeader);
    assert.equal(parsed.DOI, '10.5067/GPM/IMERG/3B-HH/07');
    assert.equal(parsed.AlgorithmID, '3IMERGHH');
    assert.equal(parsed.ProductVersion, 'V07B');
  });

  it('parseAndValidateUtcDate should accept valid ISO timestamps and reject invalid ones', () => {
    const valid = parseAndValidateUtcDate('2024-07-25T09:00:00.000Z', 'testField');
    assert.ok(valid instanceof Date);
    assert.equal(valid.toISOString(), '2024-07-25T09:00:00.000Z');

    assert.throws(() => parseAndValidateUtcDate('', 'emptyField'), /must be a non-empty ISO 8601 string/);
    assert.throws(() => parseAndValidateUtcDate('not-a-date', 'badField'), /could not be parsed/);
  });

  it('validateConsecutiveIntervals should validate sequence and reject gaps/overlaps/irregular intervals', () => {
    const validList = [
      { fileName: 'f1.HDF5', validStart: '2024-07-25T09:00:00.000Z', validEnd: '2024-07-25T09:29:59.999Z' },
      { fileName: 'f2.HDF5', validStart: '2024-07-25T09:30:00.000Z', validEnd: '2024-07-25T09:59:59.999Z' }
    ];
    const validated = validateConsecutiveIntervals(validList);
    assert.equal(validated.length, 2);

    // Overlapping intervals
    const overlapping = [
      { fileName: 'f1.HDF5', validStart: '2024-07-25T09:00:00.000Z', validEnd: '2024-07-25T09:29:59.999Z' },
      { fileName: 'f2.HDF5', validStart: '2024-07-25T09:15:00.000Z', validEnd: '2024-07-25T09:44:59.999Z' }
    ];
    assert.throws(() => validateConsecutiveIntervals(overlapping), /Non-consecutive or overlapping intervals detected/);

    // Gap between intervals
    const withGap = [
      { fileName: 'f1.HDF5', validStart: '2024-07-25T09:00:00.000Z', validEnd: '2024-07-25T09:29:59.999Z' },
      { fileName: 'f2.HDF5', validStart: '2024-07-25T10:00:00.000Z', validEnd: '2024-07-25T10:29:59.999Z' }
    ];
    assert.throws(() => validateConsecutiveIntervals(withGap), /Non-consecutive or overlapping intervals detected/);

    // Irregular interval (10 min instead of 30 min)
    const irregular = [
      { fileName: 'f1.HDF5', validStart: '2024-07-25T09:00:00.000Z', validEnd: '2024-07-25T09:10:00.000Z' }
    ];
    assert.throws(() => validateConsecutiveIntervals(irregular), /expected ~30 minutes/);
  });

  it('parseImergFileMetadata should extract verified metadata from real NASA HDF5 file', async () => {
    const meta = await parseImergFileMetadata(SAMPLE_FILE);
    assert.equal(meta.productVersion, 'V07B');
    assert.equal(meta.algorithmId, '3IMERGHH');
    assert.equal(meta.validStart, '2024-07-25T09:00:00.000Z');
    assert.equal(meta.validEnd, '2024-07-25T09:29:59.999Z');
    assert.equal(meta.timeInterval, 'HALF_HOUR');
    assert.equal(meta.emptyGranule, 'NOT_EMPTY');
    assert.ok(meta.doi.includes('10.5067/GPM/IMERG'));
    assert.ok(meta.sha256);
    assert.ok(meta.fileSizeBytes > 8000000);
  });

  it('parseImergFileMetadata should reject non-existent, 0-byte or corrupt files', async () => {
    await assert.rejects(
      async () => parseImergFileMetadata('non_existent_file.HDF5'),
      /IMERG HDF5 file does not exist/
    );

    // Empty file test
    const emptyFile = path.join(os.tmpdir(), `empty_${Date.now()}.HDF5`);
    fs.writeFileSync(emptyFile, Buffer.alloc(0));
    try {
      await assert.rejects(
        async () => parseImergFileMetadata(emptyFile),
        /IMERG HDF5 file is empty/
      );
    } finally {
      fs.unlinkSync(emptyFile);
    }

    // Corrupt / non-HDF5 file test
    const corruptFile = path.join(os.tmpdir(), `corrupt_${Date.now()}.HDF5`);
    fs.writeFileSync(corruptFile, Buffer.from('NOT_A_VALID_HDF5_SIGNATURE_DATA'));
    try {
      await assert.rejects(
        async () => parseImergFileMetadata(corruptFile)
      );
    } finally {
      fs.unlinkSync(corruptFile);
    }
  });

  it('extractImergGridData should extract grid observations and preserve fill values', async () => {
    // Bounding box matching PMC study area envelope: lon ~ 73.75 to 73.96, lat ~ 18.43 to 18.62
    const bbox = { minLon: 73.7516, minLat: 18.4288, maxLon: 73.9630, maxLat: 18.6216 };
    const gridData = await extractImergGridData(SAMPLE_FILE, bbox);

    assert.equal(gridData.unit, 'mm/hr');
    assert.equal(gridData.variable, 'rain_rate');
    assert.equal(gridData.metadata.productVersion, 'V07B');
    assert.ok(Array.isArray(gridData.records));
    assert.equal(gridData.records.length, 9, 'Expected 3x3=9 cells covering the envelope');

    for (const record of gridData.records) {
      assert.ok(record.cellId.startsWith('imerg_0.1deg_'));
      assert.ok(record.bbox.length === 4);
      assert.ok(record.bbox[0] < record.bbox[2]);
      assert.ok(record.bbox[1] < record.bbox[3]);

      // STRICT VALIDATION: If value is fillValue (-9999.9), isMissing must be true and value must be null
      if (record.isMissing) {
        assert.equal(record.value, null, 'Fill values must NEVER be converted to zero rainfall');
      } else {
        assert.ok(record.value >= 0, 'Rainfall rate must be non-negative');
      }

      // Quality fields
      assert.ok(record.quality);
      assert.equal(record.quality.calibration_status, 'calibrated');
    }
  });
});

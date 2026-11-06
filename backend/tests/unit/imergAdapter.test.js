import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ingestImergSample } from '../../src/ingestion/providers/imergAdapter.js';

describe('NASA GPM IMERG Ingestion Adapter Unit Tests (imergAdapter.test.js)', () => {
  const baseValidPayload = {
    product: '3B-HHR.MS.MRG.3IMERG',
    product_version: '3B-HHR.MS.MRG.3IMERG.V07B',
    data_origin: 'fixture',
    mapped_variable: 'rain_rate',
    unit: 'mm/hr',
    valid_start: '2024-07-25T06:00:00Z',
    valid_end: '2024-07-25T06:30:00Z',
    available_at: '2024-07-25T20:30:00Z',
    records: [
      {
        cell_id: 'imerg_0.1deg_c738_r185',
        bbox: [73.8, 18.5, 73.9, 18.6],
        value: 27.6,
        unit: 'mm/hr'
      }
    ]
  };

  it('should reject malformed or non-ISO timestamp in valid_start', async () => {
    const invalidPayload = {
      ...baseValidPayload,
      valid_start: 'invalid-not-a-date'
    };

    await assert.rejects(
      async () => ingestImergSample({ payload: invalidPayload }),
      /Malformed timestamp for valid_start/
    );
  });

  it('should reject invalid temporal interval where valid_end is before or equal to valid_start', async () => {
    const invalidPayload = {
      ...baseValidPayload,
      valid_start: '2024-07-25T06:30:00Z',
      valid_end: '2024-07-25T06:00:00Z'
    };

    await assert.rejects(
      async () => ingestImergSample({ payload: invalidPayload }),
      /Temporal constraint violation: valid_end .* must be strictly after valid_start/
    );
  });

  it('should reject publication timestamp available_at occurring before valid_end', async () => {
    const invalidPayload = {
      ...baseValidPayload,
      valid_start: '2024-07-25T06:00:00Z',
      valid_end: '2024-07-25T06:30:00Z',
      available_at: '2024-07-25T06:15:00Z' // publication cannot precede interval close
    };

    await assert.rejects(
      async () => ingestImergSample({ payload: invalidPayload }),
      /Publication constraint violation: available_at .* cannot precede valid_end/
    );
  });

  it('should reject unsupported measurement variables', async () => {
    const invalidPayload = {
      ...baseValidPayload,
      mapped_variable: 'unsupported_variable'
    };

    await assert.rejects(
      async () => ingestImergSample({ payload: invalidPayload }),
      /Unsupported variable "unsupported_variable"/
    );
  });

  it('should reject invalid unit for rain_rate', async () => {
    const invalidPayload = {
      ...baseValidPayload,
      mapped_variable: 'rain_rate',
      unit: 'inches_per_minute'
    };

    await assert.rejects(
      async () => ingestImergSample({ payload: invalidPayload }),
      /Invalid unit "inches_per_minute" for rain_rate. Expected "mm\/hr"/
    );
  });

  it('should reject invalid bounding box coordinates', async () => {
    const invalidPayload = {
      ...baseValidPayload,
      records: [
        {
          cell_id: 'cell_out_of_bounds',
          bbox: [200.0, 18.5, 73.9, 18.6], // minLon > 180
          value: 10.0,
          unit: 'mm/hr'
        }
      ]
    };

    await assert.rejects(
      async () => ingestImergSample({ payload: invalidPayload }),
      /Invalid bounding box coordinates/
    );
  });

  it('should verify fixture file declares synthetic provenance and authenticity note', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const p1 = path.resolve(process.cwd(), 'test_data/nasa_imerg_sample_20240725.json');
    const p2 = path.resolve(process.cwd(), '../test_data/nasa_imerg_sample_20240725.json');
    const fixturePath = fs.existsSync(p1) ? p1 : p2;
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

    assert.equal(fixture.data_origin, 'synthetic');
    assert.equal(fixture.provenance_status, 'unverified_synthetic_fixture');
    assert.ok(fixture.authenticity_note.includes('NOT extracted from an authentic NASA'));
    assert.equal(fixture.provider, 'Illustrative Test Fixture (Unverified)');
  });
});

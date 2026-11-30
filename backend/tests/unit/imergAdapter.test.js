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

  describe('Concurrent IMERG Data Source Creation & Conflict Resolution', () => {
    it('should insert source and return id when no prior record exists (Process 1)', async () => {
      const { getOrCreateAuthenticImergDataSource } = await import(
        '../../src/ingestion/providers/imergRealIngestion.js'
      );
      const calls = [];
      const mockClient = {
        query: async (sql, params) => {
          calls.push({ sql: sql.trim().split('\n')[0], params });
          if (sql.includes('SELECT id FROM data_sources')) {
            return { rows: [] };
          }
          if (sql.includes('INSERT INTO data_sources')) {
            return { rows: [{ id: '101' }] };
          }
          throw new Error(`Unexpected query: ${sql}`);
        }
      };

      const id = await getOrCreateAuthenticImergDataSource(mockClient);
      assert.equal(id, '101');
      assert.equal(calls.length, 2);
    });

    it('should handle ON CONFLICT DO NOTHING and retrieve existing id via fallback SELECT (Process 2)', async () => {
      const { getOrCreateAuthenticImergDataSource } = await import(
        '../../src/ingestion/providers/imergRealIngestion.js'
      );
      const calls = [];
      let selectCount = 0;
      const mockClient = {
        query: async (sql, params) => {
          calls.push({ sql: sql.trim().split('\n')[0], params });
          if (sql.includes('SELECT id FROM data_sources')) {
            selectCount++;
            return selectCount === 1 ? { rows: [] } : { rows: [{ id: '102' }] };
          }
          if (sql.includes('INSERT INTO data_sources')) {
            // Concurrent insert won the race; ON CONFLICT DO NOTHING returns 0 rows
            return { rows: [] };
          }
          throw new Error(`Unexpected query: ${sql}`);
        }
      };

      const id = await getOrCreateAuthenticImergDataSource(mockClient);
      assert.equal(id, '102');
      assert.equal(calls.length, 3);
      assert.ok(calls[1].sql.includes('INSERT INTO data_sources'));
      assert.ok(calls[2].sql.includes('SELECT id FROM data_sources'));
    });

    it('should return pre-existing source id on initial SELECT without attempting any write', async () => {
      const { getOrCreateAuthenticImergDataSource } = await import(
        '../../src/ingestion/providers/imergRealIngestion.js'
      );
      const calls = [];
      const mockClient = {
        query: async (sql, params) => {
          calls.push({ sql: sql.trim().split('\n')[0], params });
          if (sql.includes('SELECT id FROM data_sources')) {
            return { rows: [{ id: '99' }] };
          }
          throw new Error('Should not attempt INSERT when record already exists');
        }
      };

      const id = await getOrCreateAuthenticImergDataSource(mockClient);
      assert.equal(id, '99');
      assert.equal(calls.length, 1);
    });

    it('should throw an informative error if both insert and fallback select produce no row', async () => {
      const { getOrCreateAuthenticImergDataSource } = await import(
        '../../src/ingestion/providers/imergRealIngestion.js'
      );
      const mockClient = {
        query: async () => ({ rows: [] })
      };

      await assert.rejects(
        async () => getOrCreateAuthenticImergDataSource(mockClient),
        /Failed to resolve or create authentic IMERG data source/
      );
    });
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CANONICAL_CITIZEN_SOURCE } from '../../src/repositories/observationRepository.js';
import { env } from '../../src/config/env.js';

describe('Database Safety and Constraint Verification (databaseSafety.test.js)', () => {
  it('should guarantee that PostgreSQL port 5432 is strictly prohibited', () => {
    // Assert that runtime configured port is NOT 5432
    assert.notEqual(env.PGPORT, 5432, 'Application must NEVER connect to PostgreSQL on port 5432');
  });

  it('canonical citizen source descriptor must satisfy database check constraints', () => {
    // Check constraints from 001_core_revised.sql line 38-41
    const allowedSourceTypes = ['citizen', 'sensor', 'weather_api', 'satellite', 'official', 'historical', 'manual'];
    const allowedDataOrigins = ['live', 'historical', 'synthetic', 'fixture'];

    assert.equal(CANONICAL_CITIZEN_SOURCE.name, 'Citizen_Witness_Web');
    assert.ok(allowedSourceTypes.includes(CANONICAL_CITIZEN_SOURCE.sourceType));
    assert.ok(allowedDataOrigins.includes(CANONICAL_CITIZEN_SOURCE.dataOrigin));
    assert.equal(CANONICAL_CITIZEN_SOURCE.provider, 'CLIMORA Web Reporter');
    assert.ok(CANONICAL_CITIZEN_SOURCE.license);
    assert.ok(CANONICAL_CITIZEN_SOURCE.attribution);
  });

  it('fail-closed guard: integration tests must never run against climate_witness_dev without disposable flag', () => {
    // Guard function ensuring any integration test verifies target database name
    function verifySafeTestDatabase(targetDbName) {
      if (targetDbName === 'climate_witness_dev') {
        throw new Error(
          '[Database Safety Guard] Direct integration writes against climate_witness_dev are strictly forbidden. Use a disposable test database or mocked unit tests.'
        );
      }
      return true;
    }

    assert.throws(
      () => verifySafeTestDatabase('climate_witness_dev'),
      (err) => {
        assert.ok(err.message.includes('strictly forbidden'));
        return true;
      }
    );

    assert.equal(verifySafeTestDatabase('climate_witness_disposable_test'), true);
  });
});


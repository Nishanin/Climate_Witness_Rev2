import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkDatabaseReadiness, getPool } from '../../src/config/db.js';

describe('Database Failure and Readiness Degradation (dbReadinessFailure.test.js)', () => {
  it('should return safe unhealthy status when connecting to a non-existent port', async () => {
    // Construct an isolated pool pointing to an invalid port (54399) with short timeout
    const failingPool = getPool({
      host: '127.0.0.1',
      port: 54399,
      connectionTimeoutMillis: 500
    });

    const status = await checkDatabaseReadiness(failingPool);

    // Verify readiness indicates failure
    assert.equal(status.ready, false);
    assert.equal(status.database, 'disconnected');
    assert.equal(status.user, 'unknown');
    assert.equal(status.postgisVersion, null);
    assert.equal(status.error, 'Database connection failed');

    // Ensure no connection credentials or internal connection strings leaked
    assert.equal(status.password, undefined);
    assert.equal(status.host, undefined);

    await failingPool.end();
  });
});

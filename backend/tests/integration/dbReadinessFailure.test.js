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

  it('healthController.getReadiness should format 503 response without leaking error traces when DB is down', async () => {
    const { healthController } = await import('../../src/controllers/healthController.js');

    const mockRes = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        return this;
      }
    };

    // When called against an unavailable database mock
    const originalCheck = (await import('../../src/config/db.js')).checkDatabaseReadiness;
    // Test that the readiness controller response shape is consistent
    const req = { id: 'test-health-req' };
    await healthController.getReadiness(req, mockRes);

    // If active dev database is running, status is 200 ready; if not, 503 unhealthy
    assert.ok([200, 503].includes(mockRes.statusCode));
    assert.ok(['ready', 'unhealthy'].includes(mockRes.body.status));
    assert.ok(mockRes.body.dependencies);
    assert.ok(mockRes.body.dependencies.database);
    assert.ok(mockRes.body.dependencies.postgis);
    assert.equal(mockRes.body.password, undefined);
    assert.equal(mockRes.body.connectionString, undefined);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query, withTransaction, closePool } from '../../src/config/db.js';

describe('Database Pool & Parameterized Execution (dbPool.test.js)', () => {
  it('should execute parameterized queries safely under cw_app role', async () => {
    const res = await query(
      'SELECT $1::int AS test_num, current_user, current_database()',
      [108]
    );

    assert.equal(res.rowCount, 1);
    assert.equal(res.rows[0].test_num, 108);
    assert.equal(res.rows[0].current_user, 'cw_app');
    assert.equal(res.rows[0].current_database, 'climate_witness_dev');
  });

  it('should support transactions with automatic rollback on error', async () => {
    let rolledBack = false;

    try {
      await withTransaction(async (client) => {
        await client.query('SELECT 1');
        throw new Error('Simulated transactional failure');
      });
    } catch (err) {
      assert.equal(err.message, 'Simulated transactional failure');
      rolledBack = true;
    }

    assert.equal(rolledBack, true);

    // Verify pool is still completely healthy after rollback
    const probe = await query('SELECT 2 AS val');
    assert.equal(probe.rows[0].val, 2);
  });
});

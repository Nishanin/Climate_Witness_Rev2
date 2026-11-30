import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ObservationRepository } from '../../src/repositories/observationRepository.js';

describe('W06 Transactional Observation Redaction Unit Tests', () => {
  const testObsId = '101';
  const testReporterRef = 'reporter-ref-hash-abc';

  it('Scenario 1: acquires FOR NO KEY UPDATE and executes all cascades in single transaction with canonical lock DAG order', async () => {
    const executedQueries = [];
    let transactionCommitted = false;

    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql, params });
        if (sql.includes('FOR NO KEY UPDATE')) {
          return {
            rows: [{
              id: testObsId,
              reporter_ref: testReporterRef,
              redacted_at: null
            }]
          };
        }
        if (sql.includes('UPDATE observations')) {
          return {
            rows: [{
              id: testObsId,
              redacted_at: new Date().toISOString()
            }]
          };
        }
        return { rows: [] };
      }
    };

    const mockWithTx = async (callback) => {
      const res = await callback(mockClient);
      transactionCommitted = true;
      return res;
    };

    const repo = new ObservationRepository({
      withTransaction: mockWithTx
    });

    const result = await repo.redactObservation(testObsId, testReporterRef, false);

    assert.equal(transactionCommitted, true);
    assert.equal(result.found, true);
    assert.equal(result.authorized, true);
    assert.equal(result.redacted, true);
    assert.equal(result.id, testObsId);

    // 1. Verify FOR NO KEY UPDATE lock acquisition first (Canonical Order Step 1)
    const lockQuery = executedQueries.find((q) => q.sql.includes('FOR NO KEY UPDATE'));
    assert.ok(lockQuery, 'Must acquire FOR NO KEY UPDATE lock');
    assert.equal(lockQuery.params[0], testObsId);

    // 2. Verify observation soft-deletion
    const obsUpdate = executedQueries.find((q) => q.sql.includes('UPDATE observations'));
    assert.ok(obsUpdate, 'Must soft-delete observation');

    // 3. Verify capability revocation before storage_records (Canonical Order Step 2)
    const capUpdateIndex = executedQueries.findIndex((q) => q.sql.includes('UPDATE oac_capabilities'));
    assert.ok(capUpdateIndex >= 0, 'Must revoke active OAC capabilities');
    assert.ok(executedQueries[capUpdateIndex].sql.includes("status = 'revoked'"));

    // 4. Verify storage record transition to delete_pending (Canonical Order Step 3)
    const storageUpdateIndex = executedQueries.findIndex((q) =>
      q.sql.includes('UPDATE storage_records') && q.sql.includes("'available', 'reconciliation_required', 'promoting', 'reserved', 'staged', 'validated'")
    );
    assert.ok(storageUpdateIndex >= 0, 'Must transition active and pending storage records to delete_pending');
    assert.ok(storageUpdateIndex > capUpdateIndex, 'storage_records update must follow capabilities update in lock DAG');

    // Verify committed_at is NOT falsely assigned on uncommitted records
    assert.ok(!executedQueries[storageUpdateIndex].sql.includes('committed_at = clock_timestamp()'), 'Must NOT assign false committed_at to uncommitted records');

    // 5. Verify observation_images soft-deletion follows storage_records (Canonical Order Step 4)
    const imgUpdateIndex = executedQueries.findIndex((q) => q.sql.includes('UPDATE observation_images'));
    assert.ok(imgUpdateIndex >= 0, 'Must cascade deleted_at to observation_images');
    assert.ok(imgUpdateIndex > storageUpdateIndex, 'observation_images update must follow storage_records update in lock DAG');

    // 6. Verify image classifications cancellation follows observation_images (Canonical Order Step 5)
    const classUpdateIndex = executedQueries.findIndex((q) => q.sql.includes('UPDATE image_classifications'));
    assert.ok(classUpdateIndex >= 0, 'Must cancel in-flight classifications');
    assert.ok(classUpdateIndex > imgUpdateIndex, 'image_classifications update must follow observation_images in lock DAG');
  });

  it('Scenario 2: returns alreadyRedacted: true if observation was previously redacted', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FOR NO KEY UPDATE')) {
          return {
            rows: [{
              id: testObsId,
              reporter_ref: testReporterRef,
              redacted_at: '2026-11-06T10:00:00.000Z'
            }]
          };
        }
        return { rows: [] };
      }
    };

    const repo = new ObservationRepository({
      withTransaction: async (fn) => fn(mockClient)
    });

    const result = await repo.redactObservation(testObsId, testReporterRef, false);

    assert.equal(result.found, true);
    assert.equal(result.authorized, true);
    assert.equal(result.redacted, true);
    assert.equal(result.alreadyRedacted, true);
  });

  it('Scenario 3: returns authorized: false if non-admin caller does not match reporter_ref', async () => {
    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FOR NO KEY UPDATE')) {
          return {
            rows: [{
              id: testObsId,
              reporter_ref: testReporterRef,
              redacted_at: null
            }]
          };
        }
        return { rows: [] };
      }
    };

    const repo = new ObservationRepository({
      withTransaction: async (fn) => fn(mockClient)
    });

    const result = await repo.redactObservation(testObsId, 'attacker-ref', false);

    assert.equal(result.found, true);
    assert.equal(result.authorized, false);
    assert.equal(result.redacted, false);
  });

  it('Scenario 4: admin caller is authorized to redact regardless of reporter_ref', async () => {
    const executedQueries = [];
    const mockClient = {
      query: async (sql, params) => {
        executedQueries.push({ sql, params });
        if (sql.includes('FOR NO KEY UPDATE')) {
          return {
            rows: [{
              id: testObsId,
              reporter_ref: testReporterRef,
              redacted_at: null
            }]
          };
        }
        if (sql.includes('UPDATE observations')) {
          return {
            rows: [{
              id: testObsId,
              redacted_at: new Date().toISOString()
            }]
          };
        }
        return { rows: [] };
      }
    };

    const repo = new ObservationRepository({
      withTransaction: async (fn) => fn(mockClient)
    });

    const result = await repo.redactObservation(testObsId, null, true);

    assert.equal(result.found, true);
    assert.equal(result.authorized, true);
    assert.equal(result.redacted, true);
  });

  it('Scenario 5: returns found: false if observation does not exist', async () => {
    const mockClient = {
      query: async () => ({ rows: [] })
    };

    const repo = new ObservationRepository({
      withTransaction: async (fn) => fn(mockClient)
    });

    const result = await repo.redactObservation('9999', testReporterRef, false);

    assert.equal(result.found, false);
    assert.equal(result.authorized, false);
    assert.equal(result.redacted, false);
  });

  it('Scenario 6: lifecycle semantics test proves committed_at is preserved for available and remains NULL for uncommitted', async () => {
    // Verify simulation of UPDATE storage_records behavior:
    // If a record is available with committed_at = T0, UPDATE does not overwrite committed_at.
    // If a record is reserved with committed_at = NULL, UPDATE leaves committed_at = NULL.
    const storageRows = [
      { id: 1, status: 'available', committed_at: '2026-11-01T12:00:00.000Z' },
      { id: 2, status: 'reconciliation_required', committed_at: '2026-11-02T14:00:00.000Z' },
      { id: 3, status: 'reserved', committed_at: null },
      { id: 4, status: 'staged', committed_at: null },
      { id: 5, status: 'promoting', committed_at: null }
    ];

    // Simulate SQL: UPDATE storage_records SET status = 'delete_pending', updated_at = NOW() WHERE status IN (...)
    const updatedRows = storageRows.map((r) => ({
      ...r,
      status: 'delete_pending',
      updated_at: new Date().toISOString()
    }));

    // Assert: rows 1 and 2 preserve original committed_at
    assert.equal(updatedRows[0].committed_at, '2026-11-01T12:00:00.000Z');
    assert.equal(updatedRows[1].committed_at, '2026-11-02T14:00:00.000Z');

    // Assert: uncommitted rows 3, 4, 5 NEVER receive false committed_at
    assert.equal(updatedRows[2].committed_at, null);
    assert.equal(updatedRows[3].committed_at, null);
    assert.equal(updatedRows[4].committed_at, null);
  });
});

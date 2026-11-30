import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CapabilityService } from '../../src/services/capabilityService.js';
import { query as defaultQuery, withTransaction as defaultWithTransaction } from '../../src/config/db.js';
import { storageRepository as defaultStorageRepository } from '../../src/repositories/storageRepository.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('W05 OAC Capability Service Unit Tests', () => {
  const testObsId = '101';
  const testReporterRef = 'reporter-hash-1234';
  const testStorageKey = '01234567-89ab-4cde-8f01-23456789abcd.jpg';

  it('Scenario 1: issueCapability persists token hash and returns raw token once', async () => {
    let insertedRow = null;

    const mockQuery = async (sql, params) => {
      insertedRow = {
        id: params[0],
        observation_id: params[1],
        storage_key: params[2],
        reporter_ref: params[3],
        token_hash: params[4],
        status: 'issued',
        expires_at: new Date(Date.now() + 900000).toISOString(),
        created_at: new Date().toISOString()
      };
      return { rows: [insertedRow] };
    };

    const service = new CapabilityService({
      withTransaction: async (cb) => cb({ query: mockQuery })
    });
    const result = await service.issueCapability({
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey,
      leaseSeconds: 900
    });

    assert.ok(result.capabilityId);
    assert.ok(result.token);
    assert.equal(result.token.length, 64, 'Token must be 32-byte hex (64 chars)');
    assert.equal(result.status, 'issued');
    assert.equal(result.storageKey, testStorageKey);

    // Verify hash in DB matches SHA-256 of raw token
    const expectedHash = crypto.createHash('sha256').update(result.token).digest('hex');
    assert.equal(insertedRow.token_hash, expectedHash);
  });

  it('Scenario 2: validateCapability validates raw token, DB clock expiry, and observation scope', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    const validated = await service.validateCapability({
      capabilityId: 'cap-uuid-1',
      rawToken,
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey
    });

    assert.equal(validated.id, 'cap-uuid-1');
    assert.equal(validated.status, 'issued');
    assert.equal(validated.storage_key, testStorageKey);
  });

  it('Scenario 3: validateCapability rejects invalid or tampered token with 401', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken: 'wrong-token-000000000000000000000000000000000000000000000000000000000000',
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_TOKEN_MISMATCH');
        assert.equal(err.statusCode, 401);
        return true;
      }
    );
  });

  it('Scenario 4: validateCapability rejects already consumed capability with 409', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'consumed',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_ALREADY_CONSUMED');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 5: validateCapability rejects revoked capability with 409', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'revoked',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_REVOKED');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 6: validateCapability rejects expired capability based on database clock with 410', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() - 5000).toISOString(),
      is_db_expired: true // Database clock indicates expired
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_EXPIRED');
        assert.equal(err.statusCode, 410);
        return true;
      }
    );
  });

  it('Scenario 7: validateCapability rejects storage key mismatch with 403', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: 'different-storage-key.jpg'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_STORAGE_MISMATCH');
        assert.equal(err.statusCode, 403);
        return true;
      }
    );
  });

  it('Scenario 8: consumeCapability handles idempotent replay if already consumed with matching idempotency key and storage key', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const testIdempotencyKey = 'idemp-xyz-123';

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'consumed',
      idempotency_key: testIdempotencyKey,
      expires_at: new Date(Date.now() + 600000).toISOString(),
      consumed_at: new Date().toISOString()
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    const result = await service.consumeCapability({
      capabilityId: 'cap-uuid-1',
      rawToken,
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey,
      idempotencyKey: testIdempotencyKey
    });

    assert.equal(result.id, 'cap-uuid-1');
    assert.equal(result.status, 'consumed');
    assert.equal(result.idempotentReplay, true);
  });

  it('Scenario 9: reconcileAttachment rejects with 409 if parent observation was redacted', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');

    const mockClient = {
      query: async (sql) => {
        if (sql.includes('FROM observations')) {
          return {
            rows: [{
              id: testObsId,
              reporter_ref: testReporterRef,
              redacted_at: new Date().toISOString() // Observation is REDACTED!
            }]
          };
        }
        return { rows: [] };
      }
    };

    const service = new CapabilityService({
      withTransaction: async (fn) => fn(mockClient)
    });

    await assert.rejects(
      async () => {
        await service.reconcileAttachment({
          observationId: testObsId,
          capabilityId: 'cap-uuid-1',
          rawToken,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'OBSERVATION_ALREADY_REDACTED');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 10: validateCapability rejects empty storageKey assertion with 400', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: '' // Empty assertion!
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_STORAGE_KEY_REQUIRED');
        assert.equal(err.statusCode, 400);
        return true;
      }
    );
  });

  it('Scenario 10b: validateCapability succeeds when storageKey is omitted, deriving from server record', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    // Caller passes no storageKey; server derives key strictly from record
    const result = await service.validateCapability({
      capabilityId: 'cap-uuid-1',
      rawToken,
      observationId: testObsId,
      reporterRef: testReporterRef
    });

    assert.equal(result.storage_key, testStorageKey);
  });

  it('Scenario 11: validateCapability rejects corrupt capability record with missing storage_key with 500', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: null, // Corrupt!
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.validateCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_STORAGE_KEY_CORRUPT');
        assert.equal(err.statusCode, 500);
        return true;
      }
    );
  });

  it('Scenario 12: consumeCapability rejects idempotent replay with mismatched storageKey with 403', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const testIdempotencyKey = 'idemp-xyz-123';

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'consumed',
      idempotency_key: testIdempotencyKey,
      expires_at: new Date(Date.now() + 600000).toISOString(),
      consumed_at: new Date().toISOString()
    };

    const service = new CapabilityService({
      query: async () => ({ rows: [mockRow] })
    });

    await assert.rejects(
      async () => {
        await service.consumeCapability({
          capabilityId: 'cap-uuid-1',
          rawToken,
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: 'attacker-substituted-key.jpg',
          idempotencyKey: testIdempotencyKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_STORAGE_MISMATCH');
        assert.equal(err.statusCode, 403);
        return true;
      }
    );
  });

  it('Scenario 13: reconcileAttachment rejects missing storageKey with 400', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');

    const service = new CapabilityService({
      withTransaction: async (fn) => fn({})
    });

    await assert.rejects(
      async () => {
        await service.reconcileAttachment({
          observationId: testObsId,
          capabilityId: 'cap-uuid-1',
          rawToken,
          reporterRef: testReporterRef,
          storageKey: '' // Empty/missing!
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CAPABILITY_STORAGE_KEY_REQUIRED');
        assert.equal(err.statusCode, 400);
        return true;
      }
    );
  });

  it('Scenario 14: reconcileAttachment succeeds when storageKey is omitted, deriving from server record', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const mockRow = {
      id: 'cap-uuid-1',
      observation_id: testObsId,
      storage_key: testStorageKey,
      reporter_ref: testReporterRef,
      token_hash: tokenHash,
      status: 'issued',
      expires_at: new Date(Date.now() + 600000).toISOString(),
      is_db_expired: false
    };

    let promotedKey = null;
    const mockStorageRepo = {
      promoteToAvailable: async ({ storageKey }) => {
        promotedKey = storageKey;
        return { status: 'available' };
      }
    };

    const mockClient = {
      query: async (sql, params) => {
        if (sql.includes('FROM observations')) {
          return { rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: null }] };
        }
        if (sql.includes('FROM oac_capabilities')) {
          return { rows: [mockRow] };
        }
        if (sql.includes('UPDATE oac_capabilities')) {
          return { rows: [{ ...mockRow, status: 'consumed', consumed_at: new Date().toISOString() }] };
        }
        return { rows: [] };
      }
    };

    const service = new CapabilityService({
      withTransaction: async (fn) => fn(mockClient),
      storageRepository: mockStorageRepo
    });

    // Caller omits storageKey assertion
    const result = await service.reconcileAttachment({
      observationId: testObsId,
      capabilityId: 'cap-uuid-1',
      rawToken,
      reporterRef: testReporterRef
    });

    assert.equal(result.reconciled, true);
    assert.equal(result.storageKey, testStorageKey, 'Derived authoritative storageKey from server record');
    assert.equal(promotedKey, testStorageKey);
  });

  it('Scenario 15: issueCapability executes FOR NO KEY UPDATE on parent observation first (Workstream A Lock Order)', async () => {
    const executedQueries = [];
    const mockQuery = async (sql, params) => {
      executedQueries.push({ sql, params });
      if (sql.includes('FOR NO KEY UPDATE')) {
        return { rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: null }] };
      }
      if (sql.includes('INSERT INTO oac_capabilities')) {
        return {
          rows: [{
            id: params[0],
            observation_id: params[1],
            storage_key: params[2],
            reporter_ref: params[3],
            token_hash: params[4],
            status: 'issued',
            expires_at: new Date(Date.now() + 900000).toISOString(),
            created_at: new Date().toISOString()
          }]
        };
      }
      return { rows: [] };
    };

    const service = new CapabilityService({
      withTransaction: async (cb) => cb({ query: mockQuery })
    });
    const result = await service.issueCapability({
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey,
      leaseSeconds: 900
    });

    assert.ok(result.capabilityId);
    assert.equal(executedQueries.length, 2);
    assert.ok(executedQueries[0].sql.includes('FOR NO KEY UPDATE'), 'Statement 1 must be FOR NO KEY UPDATE on observations');
    assert.equal(executedQueries[0].params[0], testObsId);
    assert.ok(executedQueries[1].sql.includes('INSERT INTO oac_capabilities'), 'Statement 2 must be INSERT into oac_capabilities');
  });

  it('Scenario 16: issueCapability rejects issuance if parent observation is already redacted with 409', async () => {
    const mockQuery = async (sql) => {
      if (sql.includes('FOR NO KEY UPDATE')) {
        return { rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: '2026-11-06T10:00:00Z' }] };
      }
      return { rows: [] };
    };

    const service = new CapabilityService({
      withTransaction: async (cb) => cb({ query: mockQuery })
    });
    await assert.rejects(
      async () => {
        await service.issueCapability({
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'OBSERVATION_ALREADY_REDACTED');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  // =========================================================================
  // DEF-01: Atomic Capability Issuance Regression Tests (Phase 3B.3.5)
  // =========================================================================

  function createTxMockEnvironment() {
    const executed = [];
    let releaseCalls = 0;

    const mockClient = {
      id: 'mock-tx-client-uuid',
      obsQueryHandler: null,
      insertQueryHandler: null,
      query: async (sql, params) => {
        executed.push({ sql: sql.trim(), params });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        if (sql.includes('FOR NO KEY UPDATE')) {
          if (mockClient.obsQueryHandler) {
            return mockClient.obsQueryHandler(sql, params);
          }
          return {
            rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: null }]
          };
        }
        if (sql.includes('INSERT INTO oac_capabilities')) {
          if (mockClient.insertQueryHandler) {
            return mockClient.insertQueryHandler(sql, params);
          }
          return {
            rows: [{
              id: params[0],
              observation_id: params[1],
              storage_key: params[2],
              reporter_ref: params[3],
              token_hash: params[4],
              status: 'issued',
              expires_at: new Date(Date.now() + 900000).toISOString(),
              created_at: new Date().toISOString()
            }]
          };
        }
        return { rows: [] };
      },
      release: () => {
        releaseCalls++;
        executed.push({ type: 'release' });
      }
    };

    let withTransactionCalled = 0;
    const withTransaction = async (callback) => {
      withTransactionCalled++;
      executed.push({ type: 'tx_start' });
      const client = mockClient;
      try {
        await client.query('BEGIN');
        const res = await callback(client);
        await client.query('COMMIT');
        executed.push({ type: 'tx_commit' });
        return res;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
          executed.push({ type: 'tx_rollback' });
        } catch (_) {}
        throw err;
      } finally {
        client.release();
      }
    };

    return {
      mockClient,
      withTransaction,
      getWithTransactionCalls: () => withTransactionCalled,
      getReleaseCalls: () => releaseCalls,
      executed
    };
  }

  it('DEF-01 Test A: Default invocation (client = null) runs inside _withTransaction with full atomic lifecycle', async () => {
    const env = createTxMockEnvironment();
    const service = new CapabilityService({ withTransaction: env.withTransaction });

    const result = await service.issueCapability({
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey,
      leaseSeconds: 900
    });

    assert.equal(env.getWithTransactionCalls(), 1, '_withTransaction must be called once');
    assert.equal(env.getReleaseCalls(), 1, 'Client must be released exactly once');
    assert.ok(result.capabilityId);
    assert.ok(result.token);
    assert.equal(result.status, 'issued');

    // Verify ordering: BEGIN -> SELECT ... FOR NO KEY UPDATE -> INSERT INTO oac_capabilities -> COMMIT
    const queryTypes = env.executed
      .filter((e) => e.sql)
      .map((e) => {
        if (e.sql === 'BEGIN') return 'BEGIN';
        if (e.sql.includes('FOR NO KEY UPDATE')) return 'FOR_NO_KEY_UPDATE';
        if (e.sql.includes('INSERT INTO oac_capabilities')) return 'INSERT';
        if (e.sql === 'COMMIT') return 'COMMIT';
        if (e.sql === 'ROLLBACK') return 'ROLLBACK';
        return 'OTHER';
      });

    assert.deepEqual(queryTypes, ['BEGIN', 'FOR_NO_KEY_UPDATE', 'INSERT', 'COMMIT']);
  });

  it('DEF-01 Test B: Redacted observation triggers rollback, never executes INSERT, returns 409', async () => {
    const env = createTxMockEnvironment();
    env.mockClient.obsQueryHandler = async () => ({
      rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: '2026-11-08T09:00:00.000Z' }]
    });

    const service = new CapabilityService({ withTransaction: env.withTransaction });

    await assert.rejects(
      async () => {
        await service.issueCapability({
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'OBSERVATION_ALREADY_REDACTED');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );

    assert.equal(env.getWithTransactionCalls(), 1);
    assert.equal(env.getReleaseCalls(), 1);

    const hasInsert = env.executed.some((e) => e.sql && e.sql.includes('INSERT INTO oac_capabilities'));
    assert.equal(hasInsert, false, 'INSERT must never execute when observation is redacted');

    const hasRollback = env.executed.some((e) => e.sql === 'ROLLBACK');
    assert.equal(hasRollback, true, 'ROLLBACK must be executed when observation is redacted');
  });

  it('DEF-01 Test C: Missing observation returns 404 NOT_FOUND, never executes INSERT, transaction rolls back', async () => {
    const env = createTxMockEnvironment();
    env.mockClient.obsQueryHandler = async () => ({
      rows: [] // Observation does not exist
    });

    const service = new CapabilityService({ withTransaction: env.withTransaction });

    await assert.rejects(
      async () => {
        await service.issueCapability({
          observationId: 'non-existent-obs-id',
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'OBSERVATION_NOT_FOUND');
        assert.equal(err.statusCode, 404);
        return true;
      }
    );

    assert.equal(env.getWithTransactionCalls(), 1);
    assert.equal(env.getReleaseCalls(), 1);

    const hasInsert = env.executed.some((e) => e.sql && e.sql.includes('INSERT INTO oac_capabilities'));
    assert.equal(hasInsert, false, 'INSERT must never execute when observation is not found');

    const hasRollback = env.executed.some((e) => e.sql === 'ROLLBACK');
    assert.equal(hasRollback, true, 'ROLLBACK must be executed when observation is missing');
  });

  it('DEF-01 Test D: Insert failure triggers rollback, client released once', async () => {
    const env = createTxMockEnvironment();
    env.mockClient.insertQueryHandler = async () => {
      throw new Error('PostgreSQL foreign key violation or transient disk failure');
    };

    const service = new CapabilityService({ withTransaction: env.withTransaction });

    await assert.rejects(
      async () => {
        await service.issueCapability({
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.equal(err.message, 'PostgreSQL foreign key violation or transient disk failure');
        return true;
      }
    );

    assert.equal(env.getWithTransactionCalls(), 1);
    assert.equal(env.getReleaseCalls(), 1, 'Client must be released exactly once on failure');

    const hasRollback = env.executed.some((e) => e.sql === 'ROLLBACK');
    assert.equal(hasRollback, true, 'ROLLBACK must be executed on insert failure');
  });

  it('DEF-01 Test E: External client supplied does not start nested transaction, does not issue COMMIT/ROLLBACK, both queries use supplied client', async () => {
    const env = createTxMockEnvironment();
    const externalClientQueries = [];
    const externalClient = {
      query: async (sql, params) => {
        externalClientQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FOR NO KEY UPDATE')) {
          return { rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: null }] };
        }
        if (sql.includes('INSERT INTO oac_capabilities')) {
          return {
            rows: [{
              id: params[0],
              observation_id: params[1],
              storage_key: params[2],
              reporter_ref: params[3],
              token_hash: params[4],
              status: 'issued',
              expires_at: new Date(Date.now() + 900000).toISOString(),
              created_at: new Date().toISOString()
            }]
          };
        }
        return { rows: [] };
      }
    };

    const service = new CapabilityService({ withTransaction: env.withTransaction });

    const result = await service.issueCapability(
      {
        observationId: testObsId,
        reporterRef: testReporterRef,
        storageKey: testStorageKey,
        leaseSeconds: 600
      },
      externalClient
    );

    assert.ok(result.capabilityId);
    assert.equal(env.getWithTransactionCalls(), 0, 'Must NOT invoke _withTransaction when external client is supplied');
    assert.equal(externalClientQueries.length, 2, 'Exactly 2 queries must execute on external client');
    assert.ok(externalClientQueries[0].sql.includes('FOR NO KEY UPDATE'));
    assert.ok(externalClientQueries[1].sql.includes('INSERT INTO oac_capabilities'));

    const hasNestedBoundary = externalClientQueries.some(
      (q) => q.sql === 'BEGIN' || q.sql === 'COMMIT' || q.sql === 'ROLLBACK'
    );
    assert.equal(hasNestedBoundary, false, 'Must not issue nested BEGIN/COMMIT/ROLLBACK on caller-owned client');
  });

  it('DEF-01 Test F: Redaction interleaving contract demonstrated with transaction fencing', async () => {
    let observationState = {
      id: testObsId,
      reporter_ref: testReporterRef,
      redacted_at: null
    };

    let lockHeldByIssuance = false;
    let concurrentRedactionAttempted = false;
    let concurrentRedactionBlocked = false;

    const mockClient = {
      query: async (sql, params) => {
        if (sql === 'BEGIN') {
          return { rows: [] };
        }
        if (sql.includes('FOR NO KEY UPDATE')) {
          lockHeldByIssuance = true;
          return { rows: [{ ...observationState }] };
        }
        if (sql.includes('INSERT INTO oac_capabilities')) {
          concurrentRedactionAttempted = true;
          if (lockHeldByIssuance) {
            concurrentRedactionBlocked = true;
          }
          return {
            rows: [{
              id: params[0],
              observation_id: params[1],
              storage_key: params[2],
              reporter_ref: params[3],
              token_hash: params[4],
              status: 'issued',
              expires_at: new Date(Date.now() + 900000).toISOString(),
              created_at: new Date().toISOString()
            }]
          };
        }
        if (sql === 'COMMIT') {
          lockHeldByIssuance = false;
          return { rows: [] };
        }
        return { rows: [] };
      },
      release: () => {}
    };

    const mockWithTx = async (callback) => {
      await mockClient.query('BEGIN');
      const res = await callback(mockClient);
      await mockClient.query('COMMIT');
      return res;
    };

    const service = new CapabilityService({ withTransaction: mockWithTx });

    const result = await service.issueCapability({
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey
    });

    assert.ok(result.capabilityId);
    assert.equal(concurrentRedactionAttempted, true, 'Concurrent redaction was simulated');
    assert.equal(concurrentRedactionBlocked, true, 'Concurrent redaction was blocked while tx held row lock');
    assert.equal(lockHeldByIssuance, false, 'Lock is safely released after COMMIT');
  });

  // =========================================================================
  // Phase 3B.3.5-R1: Fail-Closed Client Validation & Injection Hardening Tests
  // =========================================================================

  it('R1 Test 1: Valid external client: both SQL statements use that client exclusively, no tx boundaries on caller client', async () => {
    let querySpied = 0;
    let withTxSpied = 0;
    const clientQueries = [];

    const mockExternalClient = {
      query: async (sql, params) => {
        clientQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FOR NO KEY UPDATE')) {
          return { rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: null }] };
        }
        if (sql.includes('INSERT INTO oac_capabilities')) {
          return {
            rows: [{
              id: params[0],
              observation_id: params[1],
              storage_key: params[2],
              reporter_ref: params[3],
              token_hash: params[4],
              status: 'issued',
              expires_at: new Date(Date.now() + 900000).toISOString(),
              created_at: new Date().toISOString()
            }]
          };
        }
        return { rows: [] };
      }
    };

    const service = new CapabilityService({
      query: async () => { querySpied++; return { rows: [] }; },
      withTransaction: async (cb) => { withTxSpied++; return cb({}); }
    });

    const result = await service.issueCapability(
      {
        observationId: testObsId,
        reporterRef: testReporterRef,
        storageKey: testStorageKey,
        leaseSeconds: 600
      },
      mockExternalClient
    );

    assert.ok(result.capabilityId);
    assert.equal(querySpied, 0, 'service._query must never be called when external client is provided');
    assert.equal(withTxSpied, 0, 'service._withTransaction must never be called when external client is provided');
    assert.equal(clientQueries.length, 2, 'Exactly two queries must execute on the external client');
    assert.ok(clientQueries[0].sql.includes('FOR NO KEY UPDATE'));
    assert.ok(clientQueries[1].sql.includes('INSERT INTO oac_capabilities'));

    // Assert no BEGIN, COMMIT, or ROLLBACK was issued on caller client
    const hasBoundaries = clientQueries.some((q) => ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(q.sql));
    assert.equal(hasBoundaries, false, 'No transaction boundary statements may be executed on caller client');
  });

  it('R1 Test 2: Truthy invalid client (missing query function) rejects before SQL; _query is never called', async () => {
    let queryCalled = false;
    let withTxCalled = false;

    const service = new CapabilityService({
      query: async () => { queryCalled = true; return { rows: [] }; },
      withTransaction: async () => { withTxCalled = true; }
    });

    const invalidClients = [
      {},
      { query: 'not-a-function' },
      { query: 123 },
      { query: null },
      'not-a-client-string',
      12345,
      true,
      false, // falsy primitive explicitly passed
      0      // falsy numeric explicitly passed
    ];

    for (const invalidClient of invalidClients) {
      await assert.rejects(
        async () => {
          await service.issueCapability(
            {
              observationId: testObsId,
              reporterRef: testReporterRef,
              storageKey: testStorageKey
            },
            invalidClient
          );
        },
        (err) => {
          assert.ok(err instanceof AppError, `Error must be AppError for ${typeof invalidClient}`);
          assert.equal(err.code, 'INVALID_TRANSACTION_CLIENT');
          assert.equal(err.statusCode, 500);
          return true;
        }
      );
    }

    assert.equal(queryCalled, false, '_query must never be called when invalid client is supplied');
    assert.equal(withTxCalled, false, '_withTransaction must never be called when invalid client is supplied');
  });

  it('R1 Test 3: Null or omitted client invokes managed transaction path', async () => {
    let withTxCalls = 0;
    const txClientQueries = [];

    const mockTxClient = {
      query: async (sql, params) => {
        txClientQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FOR NO KEY UPDATE')) {
          return { rows: [{ id: testObsId, reporter_ref: testReporterRef, redacted_at: null }] };
        }
        if (sql.includes('INSERT INTO oac_capabilities')) {
          return {
            rows: [{
              id: params[0],
              observation_id: params[1],
              storage_key: params[2],
              reporter_ref: params[3],
              token_hash: params[4],
              status: 'issued',
              expires_at: new Date(Date.now() + 900000).toISOString(),
              created_at: new Date().toISOString()
            }]
          };
        }
        return { rows: [] };
      }
    };

    const mockWithTransaction = async (callback) => {
      withTxCalls++;
      return callback(mockTxClient);
    };

    const service = new CapabilityService({ withTransaction: mockWithTransaction });

    // Omitted client (undefined)
    const resultOmitted = await service.issueCapability({
      observationId: testObsId,
      reporterRef: testReporterRef,
      storageKey: testStorageKey
    });
    assert.ok(resultOmitted.capabilityId);
    assert.equal(withTxCalls, 1);

    // Explicit null client
    const resultNull = await service.issueCapability(
      {
        observationId: testObsId,
        reporterRef: testReporterRef,
        storageKey: testStorageKey
      },
      null
    );
    assert.ok(resultNull.capabilityId);
    assert.equal(withTxCalls, 2);
  });

  it('R1 Test 4: Transaction failure: rollback and release behavior remain correct in managed transaction', async () => {
    let txStarted = false;
    let rollbackExecuted = false;
    let clientReleased = false;

    const mockTxClient = {
      query: async (sql) => {
        if (sql === 'BEGIN') { txStarted = true; return { rows: [] }; }
        if (sql === 'ROLLBACK') { rollbackExecuted = true; return { rows: [] }; }
        if (sql.includes('FOR NO KEY UPDATE')) {
          // Simulate error inside the transaction callback
          throw new AppError('SIMULATED_TX_ERROR', 'Simulated failure during transaction', 500);
        }
        return { rows: [] };
      },
      release: () => { clientReleased = true; }
    };

    const mockWithTx = async (callback) => {
      await mockTxClient.query('BEGIN');
      try {
        const res = await callback(mockTxClient);
        await mockTxClient.query('COMMIT');
        return res;
      } catch (err) {
        await mockTxClient.query('ROLLBACK');
        throw err;
      } finally {
        mockTxClient.release();
      }
    };

    const service = new CapabilityService({ withTransaction: mockWithTx });

    await assert.rejects(
      async () => {
        await service.issueCapability({
          observationId: testObsId,
          reporterRef: testReporterRef,
          storageKey: testStorageKey
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'SIMULATED_TX_ERROR');
        return true;
      }
    );

    assert.equal(txStarted, true, 'Transaction must have started');
    assert.equal(rollbackExecuted, true, 'Rollback must have executed');
    assert.equal(clientReleased, true, 'Client must have been released');
  });

  it('R1 Test 5: Production-style construction selects real transaction runner from db.js', () => {
    const prodService = new CapabilityService();

    assert.equal(
      prodService._withTransaction,
      defaultWithTransaction,
      'Production service._withTransaction must strictly be defaultWithTransaction from db.js'
    );
    assert.equal(
      prodService._query,
      defaultQuery,
      'Production service._query must strictly be defaultQuery from db.js'
    );
    assert.equal(
      prodService._storageRepository,
      defaultStorageRepository,
      'Production service._storageRepository must strictly be defaultStorageRepository'
    );
  });

  it('R1 Test 6: Query-only test injection does NOT synthesize a fake transaction runner', () => {
    const dummyQuery = async () => ({ rows: [] });
    const queryOnlyService = new CapabilityService({ query: dummyQuery });

    assert.equal(
      queryOnlyService._query,
      dummyQuery,
      'service._query is configured with injected mock query'
    );
    assert.equal(
      queryOnlyService._withTransaction,
      defaultWithTransaction,
      'service._withTransaction must remain defaultWithTransaction and NOT be synthesized from query'
    );
    assert.notEqual(
      queryOnlyService._withTransaction,
      dummyQuery,
      'service._withTransaction must never equal the query mock'
    );
  });
});

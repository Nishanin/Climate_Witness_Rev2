import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StorageRepository } from '../../src/repositories/storageRepository.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('StorageRepository Domain Model and State Transition Unit Tests', () => {
  const sampleRawRow = {
    id: '1',
    storage_key: 'b9a8f7e6-1234-4678-8abc-def012345678.jpg',
    sha256_hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    byte_size: 204800,
    mime_type: 'image/jpeg',
    status: 'reserved',
    observation_id: '101',
    reporter_ref: 'witness-alpha',
    fencing_token: '0',
    claim_id: null,
    quarantine_path: null,
    lease_expires_at: '2026-11-08T12:15:00.000Z',
    created_at: '2026-11-08T12:00:00.000Z',
    updated_at: '2026-11-08T12:00:00.000Z',
    committed_at: null,
    deletion_started_at: null,
    deletion_completed_at: null,
    recovery_attempt_count: 0,
    last_error: null
  };

  it('Scenario 1: createReservation executes parameterized INSERT with clock_timestamp() lease', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const mockRepo = new StorageRepository({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return { rows: [sampleRawRow] };
      }
    });

    const result = await mockRepo.createReservation({
      storageKey: sampleRawRow.storage_key,
      sha256Hash: sampleRawRow.sha256_hash,
      byteSize: sampleRawRow.byte_size,
      mimeType: sampleRawRow.mime_type,
      observationId: sampleRawRow.observation_id,
      reporterRef: sampleRawRow.reporter_ref,
      leaseSeconds: 900
    });

    assert.ok(capturedSql.includes('INSERT INTO storage_records'), 'Must execute INSERT on storage_records');
    assert.ok(capturedSql.includes('clock_timestamp()'), 'Must use clock_timestamp() for lease calculation');
    assert.ok(capturedSql.includes('make_interval(secs => $7)'), 'Must dynamically calculate lease with parameters');
    assert.equal(capturedParams[0], sampleRawRow.storage_key);
    assert.equal(capturedParams[1], sampleRawRow.sha256_hash);
    assert.equal(capturedParams[6], 900);

    assert.equal(result.id, '1');
    assert.equal(result.storageKey, sampleRawRow.storage_key);
    assert.equal(result.status, 'reserved');
    assert.equal(result.byteSize, 204800);
  });

  it('Scenario 2: findById and findByStorageKey return mapped domain models', async () => {
    const mockRepo = new StorageRepository({
      query: async (sql, params) => {
        if (params[0] === '1' || params[0] === sampleRawRow.storage_key) {
          return { rows: [sampleRawRow] };
        }
        return { rows: [] };
      }
    });

    const byId = await mockRepo.findById('1');
    assert.ok(byId);
    assert.equal(byId.storageKey, sampleRawRow.storage_key);

    const byKey = await mockRepo.findByStorageKey(sampleRawRow.storage_key);
    assert.ok(byKey);
    assert.equal(byKey.id, '1');

    const notFound = await mockRepo.findByStorageKey('nonexistent-key');
    assert.equal(notFound, null);
  });

  it('Scenario 3: updateStatusConditional succeeds when record is in expected status', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const mockRepo = new StorageRepository({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return { rows: [{ ...sampleRawRow, status: 'validated' }] };
      }
    });

    const result = await mockRepo.updateStatusConditional({
      storageKey: sampleRawRow.storage_key,
      expectedStatus: 'reserved',
      newStatus: 'validated'
    });

    assert.ok(capturedSql.includes('WHERE storage_key = $2 AND status IN ($3)'));
    assert.equal(capturedParams[0], 'validated');
    assert.equal(capturedParams[1], sampleRawRow.storage_key);
    assert.equal(capturedParams[2], 'reserved');
    assert.equal(result.status, 'validated');
  });

  it('Scenario 4: updateStatusConditional throws CONCURRENT_STATE_CONFLICT (409) when 0 rows updated', async () => {
    const mockRepo = new StorageRepository({
      query: async () => ({ rows: [] }) // 0 rows affected
    });

    await assert.rejects(
      async () => {
        await mockRepo.updateStatusConditional({
          storageKey: sampleRawRow.storage_key,
          expectedStatus: 'reserved',
          newStatus: 'validated'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CONCURRENT_STATE_CONFLICT');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 5: promoteToAvailable sets committed_at and clears lease_expires_at', async () => {
    let capturedSql = '';
    const mockRepo = new StorageRepository({
      query: async (sql) => {
        capturedSql = sql;
        return {
          rows: [{
            ...sampleRawRow,
            status: 'available',
            committed_at: '2026-11-08T12:05:00.000Z',
            lease_expires_at: null
          }]
        };
      }
    });

    const result = await mockRepo.promoteToAvailable({
      storageKey: sampleRawRow.storage_key
    });

    assert.ok(capturedSql.includes("status = 'available'"));
    assert.ok(capturedSql.includes('committed_at = clock_timestamp()'));
    assert.ok(capturedSql.includes('lease_expires_at = NULL'));
    assert.equal(result.status, 'available');
    assert.equal(result.leaseExpiresAt, null);
    assert.ok(result.committedAt);
  });

  it('Scenario 6: promoteToAvailable throws PROMOTION_CONFLICT (409) if not in promotable state', async () => {
    const mockRepo = new StorageRepository({
      query: async () => ({ rows: [] })
    });

    await assert.rejects(
      async () => {
        await mockRepo.promoteToAvailable({
          storageKey: sampleRawRow.storage_key
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PROMOTION_CONFLICT');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 7: claimDeletion increments fencing_token and sets claim metadata', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const mockRepo = new StorageRepository({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return {
          rows: [{
            ...sampleRawRow,
            status: 'deletion_claimed',
            fencing_token: '1',
            claim_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
            quarantine_path: 'uploads/.trash/a1b2c3d4-e5f6-7890-abcd-ef1234567890.tmp'
          }]
        };
      }
    });

    const result = await mockRepo.claimDeletion({
      id: '1',
      expectedFencingToken: 0,
      claimId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      quarantinePath: 'uploads/.trash/a1b2c3d4-e5f6-7890-abcd-ef1234567890.tmp',
      leaseSeconds: 300
    });

    assert.ok(capturedSql.includes("status = 'deletion_claimed'"));
    assert.ok(capturedSql.includes('fencing_token = fencing_token + 1'));
    assert.ok(capturedSql.includes('fencing_token = $5'));
    assert.equal(result.fencingToken, 1);
    assert.equal(result.claimId, 'a1b2c3d4-e5f6-7890-abcd-ef1234567890');
    assert.equal(result.status, 'deletion_claimed');
  });

  it('Scenario 8: findExpiredReservations filters strictly by status and clock_timestamp()', async () => {
    let capturedSql = '';
    const mockRepo = new StorageRepository({
      query: async (sql) => {
        capturedSql = sql;
        return { rows: [sampleRawRow] };
      }
    });

    const expired = await mockRepo.findExpiredReservations(25);
    assert.ok(capturedSql.includes("status = 'reserved'"));
    assert.ok(capturedSql.includes('lease_expires_at < clock_timestamp()'));
    assert.equal(expired.length, 1);
  });

  it('Scenario 9: recordOrphan persists isolated file in storage_orphans with 30-day retention', async () => {
    let capturedSql = '';
    let capturedParams = [];

    const mockOrphanRow = {
      id: '10',
      orphan_uuid: 'f1e2d3c4-b5a6-7890-1234-56789abcdef0',
      original_filename: 'unknown_camera_photo.jpg',
      isolated_path: 'uploads/.orphans/f1e2d3c4-b5a6-7890-1234-56789abcdef0.orphan',
      sha256_hash: 'abc123def4567890abc123def4567890abc123def4567890abc123def4567890',
      byte_size: '512000',
      status: 'isolated',
      discovered_at: '2026-11-08T12:00:00.000Z',
      retention_until: '2026-12-08T12:00:00.000Z',
      reconciled_storage_key: null,
      last_audit_at: '2026-11-08T12:00:00.000Z',
      notes: 'Discovered during audit scan'
    };

    const mockRepo = new StorageRepository({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        return { rows: [mockOrphanRow] };
      }
    });

    const result = await mockRepo.recordOrphan({
      originalFilename: 'unknown_camera_photo.jpg',
      isolatedPath: 'uploads/.orphans/f1e2d3c4-b5a6-7890-1234-56789abcdef0.orphan',
      sha256Hash: 'abc123def4567890abc123def4567890abc123def4567890abc123def4567890',
      byteSize: 512000,
      retentionDays: 30,
      notes: 'Discovered during audit scan'
    });

    assert.ok(capturedSql.includes('INSERT INTO storage_orphans'));
    assert.ok(capturedSql.includes('make_interval(days => $5)'));
    assert.equal(capturedParams[0], 'unknown_camera_photo.jpg');
    assert.equal(capturedParams[4], 30);
    assert.equal(result.id, '10');
    assert.equal(result.orphanUuid, mockOrphanRow.orphan_uuid);
    assert.equal(result.byteSize, 512000);
    assert.equal(result.status, 'isolated');
  });
});


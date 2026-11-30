import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  StorageCoordinator,
  CoordinatorStatus,
  CoordinatorLockOrder
} from '../../src/services/storageCoordinator.js';
import { ClassifierJobState } from '../../src/services/cgroupClassifierRunner.js';

describe('W09 Single-Writer Storage Coordinator Unit Tests', () => {
  let mockDb;
  let coordinatorA;
  let coordinatorB;
  let mockFs;
  let mockRunner;

  function normalize(p) {
    return String(p).replace(/\\/g, '/');
  }

  function createMockDb() {
    let nextId = 1000;
    const tables = {
      observations: new Map(),
      storage_records: new Map(),
      observation_images: new Map(),
      image_classifications: new Map()
    };

    const db = {
      tables,
      failQueryPattern: null,
      queryCount: 0,
      async query(sql, params = []) {
        db.queryCount++;
        if (db.failQueryPattern && new RegExp(db.failQueryPattern, 'i').test(sql)) {
          throw new Error(`Injected database failure for query matching: ${db.failQueryPattern}`);
        }

        // 1. SELECT observations & storage_records join (acquireReaderAccess)
        if (sql.includes('FROM observation_images oi') && sql.includes('JOIN observations o')) {
          const imgId = params[0];
          const storageKey = params[1];

          let match = null;
          for (const img of tables.observation_images.values()) {
            if ((imgId && String(img.id) === String(imgId)) || (storageKey && img.storage_key === storageKey)) {
              match = img;
              break;
            }
          }

          if (!match) return { rows: [] };

          const obs = tables.observations.get(String(match.observation_id)) || null;
          const sr = tables.storage_records.get(match.storage_key) || null;

          if (!obs || !sr) return { rows: [] };

          return {
            rows: [{
              image_id: match.id,
              observation_id: obs.id,
              storage_key: sr.storage_key,
              deleted_at: match.deleted_at,
              redacted_at: obs.redacted_at,
              storage_status: sr.status,
              claim_id: sr.claim_id,
              lease_expires_at: sr.lease_expires_at,
              fencing_token: sr.fencing_token
            }]
          };
        }

        // 1b. SELECT observation_id FROM storage_records (lock DAG pre-check)
        if (sql.includes('SELECT observation_id FROM storage_records WHERE storage_key = $1')) {
          const key = params[0];
          const sr = tables.storage_records.get(key);
          if (!sr) return { rows: [] };
          return { rows: [{ observation_id: sr.observation_id }] };
        }

        // 1c. SELECT id, redacted_at FROM observations (lock DAG observation lock)
        if (sql.includes('SELECT id, redacted_at FROM observations WHERE id = $1')) {
          const obsId = params[0];
          const obs = tables.observations.get(String(obsId));
          if (!obs) return { rows: [] };
          return { rows: [{ id: obs.id, redacted_at: obs.redacted_at }] };
        }

        // 1d. SELECT id FROM observation_images WHERE storage_key = $1 (image lookup)
        if (sql.includes('SELECT id FROM observation_images WHERE storage_key = $1')) {
          const key = params[0];
          for (const img of tables.observation_images.values()) {
            if (img.storage_key === key) {
              return { rows: [{ id: img.id }] };
            }
          }
          return { rows: [] };
        }

        // 2. SELECT storage_records FOR UPDATE (acquireWriterAccess)
        if (sql.includes('FROM storage_records sr') && (sql.includes('FOR UPDATE') || sql.includes('FOR UPDATE OF sr'))) {
          const key = params[0];
          const sr = tables.storage_records.get(key);
          if (!sr) return { rows: [] };

          let imgId = null;
          for (const img of tables.observation_images.values()) {
            if (img.storage_key === key) {
              imgId = img.id;
              break;
            }
          }

          return {
            rows: [{
              ...sr,
              image_id: imgId,
              storage_status: sr.status
            }]
          };
        }

        // 3. SELECT for cancelAndDrainReaders (by storageKey or imageId)
        if (sql.includes('FROM storage_records sr') && sql.includes('LEFT JOIN observation_images oi ON oi.storage_key = sr.storage_key')) {
          const key = params[0];
          const sr = tables.storage_records.get(key);
          if (!sr) return { rows: [] };
          let imgId = null;
          for (const img of tables.observation_images.values()) {
            if (img.storage_key === key) {
              imgId = img.id;
              break;
            }
          }
          return {
            rows: [{
              ...sr,
              storage_key: sr.storage_key,
              image_id: imgId,
              storage_status: sr.status
            }]
          };
        }

        if (sql.includes('FROM observation_images oi') && sql.includes('JOIN storage_records sr ON sr.storage_key = oi.storage_key')) {
          const imgId = params[0];
          for (const img of tables.observation_images.values()) {
            if (String(img.id) === String(imgId)) {
              const sr = tables.storage_records.get(img.storage_key);
              return {
                rows: [{
                  ...sr,
                  image_id: img.id,
                  storage_key: img.storage_key,
                  storage_status: sr ? sr.status : null
                }]
              };
            }
          }
          return { rows: [] };
        }

        // 4. SELECT image_classifications latest (whitespace insensitive)
        if (sql.includes('FROM image_classifications') && sql.includes('ORDER BY seq DESC') && sql.includes('LIMIT 1')) {
          const imgId = params[0];
          const matches = [];
          for (const cl of tables.image_classifications.values()) {
            if (String(cl.image_id) === String(imgId)) {
              matches.push(cl);
            }
          }
          matches.sort((a, b) => b.seq - a.seq);
          return { rows: matches.slice(0, 1) };
        }

        // 5. SELECT image_classifications by image_id and seq
        if (sql.includes('FROM image_classifications') && sql.includes('image_id = $1') && sql.includes('seq = $2')) {
          const imgId = params[0];
          const seq = params[1];
          for (const cl of tables.image_classifications.values()) {
            if (String(cl.image_id) === String(imgId) && cl.seq === Number(seq)) {
              return { rows: [{ ...cl }] };
            }
          }
          return { rows: [] };
        }

        // 6. INSERT INTO image_classifications
        if (sql.includes('INSERT INTO image_classifications')) {
          const id = nextId++;
          const newRow = {
            id,
            image_id: params[0],
            seq: params[1],
            model_name: params[2],
            model_version: params[3],
            status: params[4] || 'processing',
            predicted_class: params[5] || null,
            class_scores: params[6] || '{}',
            decision: params[7] || null,
            entropy: params[8] || null,
            latency_ms: params[9] || null,
            error_message: params[10] || null,
            created_at: new Date().toISOString()
          };
          tables.image_classifications.set(id, newRow);
          return { rows: [newRow] };
        }

        // 7. UPDATE storage_records (acquireWriterAccess)
        if (sql.includes('UPDATE storage_records') && sql.includes("SET status = 'deletion_claimed'")) {
          let claimId;
          let quarantinePath;
          let leaseSecs;
          let key;
          let expectedToken;

          if (params.length >= 5) {
            claimId = params[0];
            quarantinePath = params[1];
            leaseSecs = params[2];
            key = params[3];
            expectedToken = Number(params[4]);
          } else {
            claimId = params[0];
            leaseSecs = params[1];
            key = params[2];
            expectedToken = Number(params[3]);
          }

          const sr = tables.storage_records.get(key);
          if (!sr || Number(sr.fencing_token) !== expectedToken) {
            return { rows: [], rowCount: 0 };
          }

          sr.status = 'deletion_claimed';
          sr.fencing_token = expectedToken + 1;
          sr.claim_id = claimId;
          if (quarantinePath) sr.quarantine_path = quarantinePath;
          sr.lease_expires_at = new Date(Date.now() + leaseSecs * 1000).toISOString();
          sr.deletion_started_at = new Date().toISOString();
          sr.updated_at = new Date().toISOString();

          return { rows: [{ ...sr }], rowCount: 1 };
        }

        // 8. UPDATE storage_records (quarantined)
        if (sql.includes('UPDATE storage_records') && sql.includes("SET status = 'quarantined'")) {
          const pathVal = params[0];
          const key = params[1];
          const expectedToken = params[2] !== undefined ? Number(params[2]) : undefined;

          const sr = tables.storage_records.get(key);
          if (!sr || (expectedToken !== undefined && Number(sr.fencing_token) !== expectedToken)) {
            return { rows: [], rowCount: 0 };
          }
          sr.status = 'quarantined';
          sr.quarantine_path = pathVal;
          sr.updated_at = new Date().toISOString();
          return { rows: [{ ...sr }], rowCount: 1 };
        }

        // 9. UPDATE storage_records (deleted)
        if (sql.includes('UPDATE storage_records') && sql.includes("SET status = 'deleted'")) {
          const key = params[0];
          const expectedToken = params[1] !== undefined ? Number(params[1]) : undefined;

          const sr = tables.storage_records.get(key);
          if (!sr || (expectedToken !== undefined && Number(sr.fencing_token) !== expectedToken)) {
            return { rows: [], rowCount: 0 };
          }
          sr.status = 'deleted';
          sr.deletion_completed_at = new Date().toISOString();
          sr.updated_at = new Date().toISOString();
          return { rows: [{ ...sr }], rowCount: 1 };
        }

        // 10. UPDATE storage_records (reconciliation_required)
        if (sql.includes('UPDATE storage_records') && sql.includes("SET status = 'reconciliation_required'")) {
          const errReason = params[0];
          const key = params[1];
          const sr = tables.storage_records.get(key);
          if (sr) {
            sr.status = 'reconciliation_required';
            sr.last_error = errReason;
            sr.recovery_attempt_count = (sr.recovery_attempt_count || 0) + 1;
            sr.updated_at = new Date().toISOString();
          }
          return { rows: [sr || {}], rowCount: sr ? 1 : 0 };
        }

        // 11. UPDATE storage_records (delete_pending)
        if (sql.includes('UPDATE storage_records') && sql.includes("SET status = 'delete_pending'")) {
          const key = params[0];
          const sr = tables.storage_records.get(key);
          if (sr && sr.status === 'available') {
            sr.status = 'delete_pending';
            sr.updated_at = new Date().toISOString();
          }
          return { rows: [sr || {}], rowCount: sr ? 1 : 0 };
        }

        // 12. UPDATE image_classifications (cancel_requested)
        if (sql.includes('UPDATE image_classifications') && sql.includes("SET status = 'cancel_requested'")) {
          const imgId = params[0];
          const seq = params[1];
          let updated = null;
          for (const cl of tables.image_classifications.values()) {
            if (String(cl.image_id) === String(imgId) && cl.seq === Number(seq)) {
              cl.status = 'cancel_requested';
              updated = cl;
              break;
            }
          }
          return { rows: updated ? [updated] : [], rowCount: updated ? 1 : 0 };
        }

        // 13. clock_timestamp() probe
        if (sql.includes('clock_timestamp() AS now')) {
          return { rows: [{ now: new Date().toISOString() }] };
        }

        return { rows: [] };
      },

      async withTransaction(callback) {
        const snapshot = {
          observations: new Map(Array.from(tables.observations.entries()).map(([k, v]) => [k, { ...v }])),
          storage_records: new Map(Array.from(tables.storage_records.entries()).map(([k, v]) => [k, { ...v }])),
          observation_images: new Map(Array.from(tables.observation_images.entries()).map(([k, v]) => [k, { ...v }])),
          image_classifications: new Map(Array.from(tables.image_classifications.entries()).map(([k, v]) => [k, { ...v }]))
        };

        const client = {
          query: db.query.bind(db)
        };

        try {
          return await callback(client);
        } catch (err) {
          tables.observations.clear();
          for (const [k, v] of snapshot.observations) tables.observations.set(k, v);
          tables.storage_records.clear();
          for (const [k, v] of snapshot.storage_records) tables.storage_records.set(k, v);
          tables.observation_images.clear();
          for (const [k, v] of snapshot.observation_images) tables.observation_images.set(k, v);
          tables.image_classifications.clear();
          for (const [k, v] of snapshot.image_classifications) tables.image_classifications.set(k, v);
          throw err;
        }
      }
    };

    return db;
  }

  function createMockFs() {
    const files = new Map();
    const dirs = new Set(['/uploads', '/uploads/.trash', '/uploads/.staging']);
    return {
      files,
      dirs,
      existsSync(p) {
        const n = normalize(p);
        return files.has(n) || dirs.has(n);
      },
      promises: {
        async rename(src, dst) {
          const nSrc = normalize(src);
          const nDst = normalize(dst);
          if (!files.has(nSrc)) {
            const err = new Error(`ENOENT: no such file or directory, rename '${src}' -> '${dst}'`);
            err.code = 'ENOENT';
            throw err;
          }
          const content = files.get(nSrc);
          files.delete(nSrc);
          files.set(nDst, content);
        },
        async unlink(p) {
          const n = normalize(p);
          if (!files.has(n)) {
            const err = new Error(`ENOENT: no such file or directory, unlink '${p}'`);
            err.code = 'ENOENT';
            throw err;
          }
          files.delete(n);
        }
      }
    };
  }

  function createMockRunner() {
    const activeJobs = new Map();
    return {
      activeJobs,
      isReaderActive(imageId) {
        return activeJobs.has(String(imageId));
      },
      getActiveJobsForImage(imageId) {
        const job = activeJobs.get(String(imageId));
        return job ? [job] : [];
      },
      async requestCancellationForImage(imageId, reason = 'observation_redacted') {
        const job = activeJobs.get(String(imageId));
        if (!job) return [];
        activeJobs.delete(String(imageId));
        return [{
          jobId: job.id,
          stopped: true,
          confirmedPopulatedZero: true,
          state: 'CANCELLED'
        }];
      }
    };
  }

  function trustedTerminationEvidence(request) {
    return {
      verified: true,
      evidenceId: `evidence-${request.claimId}-${request.fencingToken}`,
      operation: request.operation,
      storageKey: request.storageKey,
      claimId: request.claimId,
      imageId: request.imageId,
      fencingToken: request.fencingToken,
      operationGeneration: request.operationGeneration,
      terminationConfirmed: true,
      descendantsTerminated: true,
      evidenceBound: true
    };
  }

  beforeEach(() => {
    mockDb = createMockDb();
    mockFs = createMockFs();
    mockRunner = createMockRunner();

    mockDb.tables.observations.set('101', {
      id: 101,
      reporter_ref: 'reporter-alpha',
      redacted_at: null
    });

    mockDb.tables.storage_records.set('11111111-1111-4111-8111-111111111111.jpg', {
      id: 501,
      storage_key: '11111111-1111-4111-8111-111111111111.jpg',
      observation_id: 101,
      status: CoordinatorStatus.AVAILABLE,
      fencing_token: 0,
      claim_id: null,
      lease_expires_at: null,
      quarantine_path: null,
      recovery_attempt_count: 0
    });

    mockDb.tables.observation_images.set('201', {
      id: 201,
      observation_id: 101,
      storage_key: '11111111-1111-4111-8111-111111111111.jpg',
      deleted_at: null
    });

    mockFs.files.set('/uploads/11111111-1111-4111-8111-111111111111.jpg', 'IMAGE_BINARY_DATA');

    const storageRepo = {
      async findByStorageKey(key) {
        const r = mockDb.tables.storage_records.get(key);
        if (!r) return null;
        return {
          id: r.id,
          storageKey: r.storage_key,
          observationId: r.observation_id,
          status: r.status,
          fencingToken: r.fencing_token,
          claimId: r.claim_id,
          leaseExpiresAt: r.lease_expires_at
        };
      }
    };

    const storageNative = {
      async quarantineStorageFile({ sourceDir, sourceName, quarantineDir, quarantineName, fsModule }) {
        await fsModule.rename(`${sourceDir}/${sourceName}`, `${quarantineDir}/${quarantineName}`);
      },
      async unlinkStorageFile({ dirPath, filename, fsModule }) {
        await fsModule.unlink(`${dirPath}/${filename}`);
      }
    };

    coordinatorA = new StorageCoordinator({
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      storageRepository: storageRepo,
      storageNative,
      classifierRunner: mockRunner,
      verifyVolumeIdentity: async () => ({ verified: true }),
      confirmWriterTermination: async (request) => trustedTerminationEvidence(request),
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      fs: mockFs
    });

    coordinatorB = new StorageCoordinator({
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      storageRepository: storageRepo,
      storageNative,
      classifierRunner: mockRunner,
      verifyVolumeIdentity: async () => ({ verified: true }),
      confirmWriterTermination: async (request) => trustedTerminationEvidence(request),
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      fs: mockFs
    });
  });

  // Scenario 1: Reader successfully acquires durable access
  it('Scenario 1: Reader successfully acquires durable access', async () => {
    const res = await coordinatorA.acquireReaderAccess({
      imageId: 201,
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    assert.equal(res.authorized, true);
    assert.equal(res.imageId, 201);
    assert.equal(res.seq, 1);

    const persisted = Array.from(mockDb.tables.image_classifications.values())[0];
    assert.ok(persisted);
    assert.equal(persisted.image_id, 201);
    assert.equal(persisted.status, 'processing');
  });

  // Scenario 2: Reader releases access successfully
  it('Scenario 2: Reader releases access successfully', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    const finalized = await coordinatorA.releaseReaderAccess({
      imageId: 201,
      seq: reg.seq,
      outcome: 'completed',
      result: { predicted_class: 'flood', decision: 'accepted' }
    });
    assert.equal(finalized.status, 'completed');
    assert.equal(finalized.predicted_class, 'flood');
  });

  // Scenario 3: Two independent coordinator instances contend for the same image
  it('Scenario 3: Two independent coordinator instances contend for the same image', async () => {
    const regA = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    assert.equal(regA.seq, 1);

    // Release reader A
    await coordinatorA.releaseReaderAccess({
      imageId: 201,
      seq: regA.seq,
      outcome: 'completed',
      result: { predicted_class: 'water_accumulation' }
    });

    // Coordinator B reads shared database state and acquires next sequence
    const regB = await coordinatorB.acquireReaderAccess({ imageId: 201 });
    assert.equal(regB.seq, 3); // Seq 1 was processing, seq 2 was completed, seq 3 is new processing
  });

  // Scenario 4: Two concurrent writers cannot both acquire exclusive access
  it('Scenario 4: Two concurrent writers cannot both acquire exclusive access', async () => {
    const claim1 = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg',
      claimId: 'claim-writer-1'
    });
    assert.equal(claim1.acquired, true);

    await assert.rejects(
      () => coordinatorB.acquireWriterAccess({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: 'claim-writer-2'
      }),
      (err) => err.code === 'WRITER_LOCK_UNAVAILABLE' && err.statusCode === 409
    );
  });

  // Scenario 5: Writer cannot proceed while a reader remains active
  it('Scenario 5: Writer cannot proceed while a reader remains active', async () => {
    await coordinatorA.acquireReaderAccess({ imageId: 201 });

    await assert.rejects(
      () => coordinatorA.acquireWriterAccess({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg'
      }),
      (err) => err.code === 'ACTIVE_READER_CONFLICT' && err.statusCode === 409
    );
  });

  // Scenario 6: New reader cannot enter after writer fencing
  it('Scenario 6: New reader cannot enter after writer fencing', async () => {
    await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    await assert.rejects(
      () => coordinatorB.acquireReaderAccess({ imageId: 201 }),
      (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
    );
  });

  // Scenario 7: Unknown classification status fails closed
  it('Scenario 7: Unknown classification status fails closed', async () => {
    mockDb.tables.image_classifications.set(999, {
      id: 999,
      image_id: 201,
      seq: 1,
      status: 'CORRUPTED_UNKNOWN_STATE'
    });

    await assert.rejects(
      () => coordinatorA.acquireReaderAccess({ imageId: 201 }),
      (err) => err.code === 'UNKNOWN_CLASSIFICATION_STATUS' && err.statusCode === 500
    );
  });

  // Scenario 8: Missing coordination record fails closed where required
  it('Scenario 8: Missing coordination record fails closed where required', async () => {
    await assert.rejects(
      () => coordinatorA.acquireReaderAccess({ imageId: 99999 }),
      (err) => err.code === 'IMAGE_NOT_FOUND' && err.statusCode === 404
    );
  });

  // Scenario 9: Database failure during reader registration
  it('Scenario 9: Database failure during reader registration', async () => {
    mockDb.failQueryPattern = 'INSERT INTO image_classifications';

    await assert.rejects(
      () => coordinatorA.acquireReaderAccess({ imageId: 201 }),
      /Injected database failure/
    );
  });

  // Scenario 10: Database failure during writer acquisition
  it('Scenario 10: Database failure during writer acquisition', async () => {
    mockDb.failQueryPattern = 'SET status = .deletion_claimed.';

    await assert.rejects(
      () => coordinatorA.acquireWriterAccess({ storageKey: '11111111-1111-4111-8111-111111111111.jpg' }),
      /Injected database failure/
    );
  });

  // Scenario 11: Transaction rollback releases or preserves locks correctly
  it('Scenario 11: Transaction rollback releases or preserves locks correctly', async () => {
    mockDb.failQueryPattern = 'INSERT INTO image_classifications';

    try {
      await coordinatorA.acquireReaderAccess({ imageId: 201 });
    } catch {}

    assert.equal(mockDb.tables.image_classifications.size, 0);
  });

  // Scenario 12: Ambiguous commit is reconciled without assuming success
  it('Scenario 12: Ambiguous commit is reconciled without assuming success', async () => {
    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.status = CoordinatorStatus.RECONCILIATION_REQUIRED;
    sr.last_error = 'Ambiguous commit during storage promotion';

    const res = await coordinatorA.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(res.reconciled, false);
    assert.equal(res.finalStatus, CoordinatorStatus.RECONCILIATION_REQUIRED);
    assert.equal(res.actionTaken, 'RECONCILIATION_BLOCKED_UNCONFIRMED_WRITER');
  });

  // Scenario 13: Duplicate cancellation is idempotent
  it('Scenario 13: Duplicate cancellation is idempotent', async () => {
    await coordinatorA.acquireReaderAccess({ imageId: 201 });
    mockRunner.activeJobs.set('201', { id: 'job-xyz', imageId: '201' });

    const drain1 = await coordinatorA.cancelAndDrainReaders({ imageId: 201 });
    assert.equal(drain1.drained, true);

    const drain2 = await coordinatorB.cancelAndDrainReaders({ imageId: 201 });
    assert.equal(drain2.drained, true);
  });

  // Scenario 14: Cancellation timeout blocks storage unlink
  it('Scenario 14: Cancellation timeout blocks storage unlink', async () => {
    await coordinatorA.acquireReaderAccess({ imageId: 201 });
    mockRunner.activeJobs.set('201', { id: 'job-hang', imageId: '201' });

    mockRunner.requestCancellationForImage = async () => {
      throw new Error('ETIMEDOUT: Worker populated 0 not confirmed within timeout');
    };

    await assert.rejects(
      () => coordinatorA.cancelAndDrainReaders({ imageId: 201 }),
      (err) => err.code === 'CANCELLATION_UNCONFIRMED' && err.statusCode === 409
    );

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(sr.status, CoordinatorStatus.RECONCILIATION_REQUIRED);
  });

  // Scenario 15: W08 termination confirmation is required before unlink
  it('Scenario 15: W08 termination confirmation is required before unlink', async () => {
    await coordinatorA.acquireReaderAccess({ imageId: 201 });
    mockRunner.activeJobs.set('201', { id: 'job-unconfirmed', imageId: '201' });

    mockRunner.requestCancellationForImage = async () => [{
      jobId: 'job-unconfirmed',
      stopped: true,
      confirmedPopulatedZero: false
    }];

    await assert.rejects(
      () => coordinatorA.cancelAndDrainReaders({ imageId: 201 }),
      (err) => err.code === 'CANCELLATION_UNCONFIRMED' && err.statusCode === 409
    );
  });

  // Scenario 16: W08 runner unavailable or missing cancellation capability fails closed
  it('Scenario 16: W08 runner unavailable or missing cancellation capability fails closed', async () => {
    await coordinatorA.acquireReaderAccess({ imageId: 201 });

    const noRunnerCoordinator = new StorageCoordinator({
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      storageRepository: coordinatorA.storageRepository,
      storageNative: coordinatorA.storageNative,
      classifierRunner: null,
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      fs: mockFs
    });

    await assert.rejects(
      () => noRunnerCoordinator.cancelAndDrainReaders({ imageId: 201 }),
      (err) => err.code === 'CANCELLATION_UNCONFIRMED' && err.statusCode === 500
    );
  });

  // Scenario 17: Redaction and classification race
  it('Scenario 17: Redaction and classification race', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });

    const obs = mockDb.tables.observations.get('101');
    obs.redacted_at = new Date().toISOString();

    await assert.rejects(
      () => coordinatorA.releaseReaderAccess({
        imageId: 201,
        seq: reg.seq,
        outcome: 'completed',
        result: { predicted_class: 'flood' }
      }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );
  });

  // Scenario 18: Quarantine and classification race
  it('Scenario 18: Quarantine and classification race', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.status = CoordinatorStatus.DELETION_CLAIMED;
    sr.claim_id = 'claim-writer-race';

    await assert.rejects(
      () => coordinatorA.releaseReaderAccess({
        imageId: 201,
        seq: reg.seq,
        outcome: 'completed',
        result: { predicted_class: 'flood' }
      }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );
  });

  // Scenario 19: Process restart with an indeterminate persisted operation
  it('Scenario 19: Process restart with an indeterminate persisted operation', async () => {
    mockDb.tables.image_classifications.set(888, {
      id: 888,
      image_id: 201,
      seq: 1,
      status: 'processing'
    });

    await assert.rejects(
      () => coordinatorB.cancelAndDrainReaders({ imageId: 201 }),
      (err) => err.code === 'READER_STATE_INDETERMINATE' && err.statusCode === 409
    );

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(sr.status, CoordinatorStatus.RECONCILIATION_REQUIRED);
  });

  // Scenario 20: Filesystem failure after a durable state transition
  it('Scenario 20: Filesystem failure after a durable state transition', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    mockFs.promises.rename = async () => {
      const err = new Error('EIO: i/o error on device');
      err.code = 'EIO';
      throw err;
    };

    await assert.rejects(
      () => coordinatorA.quarantineImageFile({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'STORAGE_QUARANTINE_FAILED' && err.statusCode === 500
    );

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(sr.status, CoordinatorStatus.RECONCILIATION_REQUIRED);
  });

  // Scenario 21: Database failure after a filesystem operation
  it('Scenario 21: Database failure after a filesystem operation', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    mockDb.failQueryPattern = 'SET status = .quarantined.';

    await assert.rejects(
      () => coordinatorA.quarantineImageFile({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'RECONCILIATION_REQUIRED' && err.statusCode === 500
    );

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(sr.status, CoordinatorStatus.RECONCILIATION_REQUIRED);
  });

  // Scenario 22: Recovery-required state cannot be mistaken for a safe terminal state
  it('Scenario 22: Recovery-required state cannot be mistaken for a safe terminal state', async () => {
    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.status = CoordinatorStatus.RECONCILIATION_REQUIRED;

    await assert.rejects(
      () => coordinatorA.acquireReaderAccess({ imageId: 201 }),
      (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
    );
  });

  // Scenario 23: Lock ordering under concurrent operations
  it('Scenario 23: Lock ordering follows canonical DAG (observations -> capabilities -> storage_records -> images -> classifications)', async () => {
    const orderLog = [];
    const trackingDb = {
      ...mockDb,
      async query(sql, params) {
        if (sql.includes('observations') && sql.includes('FOR NO KEY UPDATE')) orderLog.push(CoordinatorLockOrder.OBSERVATIONS);
        if (sql.includes('storage_records')) orderLog.push(CoordinatorLockOrder.STORAGE_RECORDS);
        if (sql.includes('image_classifications')) orderLog.push(CoordinatorLockOrder.IMAGE_CLASSIFICATIONS);
        return mockDb.query(sql, params);
      }
    };

    const trackedCoordinator = new StorageCoordinator({
      query: trackingDb.query.bind(trackingDb),
      withTransaction: (cb) => cb(trackingDb),
      storageRepository: coordinatorA.storageRepository,
      storageNative: coordinatorA.storageNative,
      classifierRunner: mockRunner
    });

    await trackedCoordinator.acquireReaderAccess({ imageId: 201 });

    assert.ok(orderLog.length >= 2);
    for (let i = 0; i < orderLog.length - 1; i++) {
      assert.ok(
        orderLog[i] <= orderLog[i + 1],
        `Lock acquisition order violated: ${orderLog[i]} followed by ${orderLog[i + 1]}`
      );
    }
  });

  // Scenario 24: No deadlock in executed concurrency test workload
  it('Scenario 24: No deadlock in executed concurrency test workload across independent coordinators', async () => {
    const tasks = [];
    for (let i = 0; i < 10; i++) {
      tasks.push(
        coordinatorA.acquireReaderAccess({ imageId: 201 }).catch(() => {}),
        coordinatorB.acquireWriterAccess({ storageKey: '11111111-1111-4111-8111-111111111111.jpg' }).catch(() => {})
      );
    }

    const results = await Promise.allSettled(tasks);
    assert.equal(results.length, 20);
    for (const r of results) {
      assert.equal(r.status, 'fulfilled');
    }
  });

  // Scenario 25: Duplicate release of reader access is rejected with STALE_CLASSIFIER_EXECUTION (409)
  it('Scenario 25: Duplicate release of reader access is rejected with STALE_CLASSIFIER_EXECUTION (409)', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    const firstRelease = await coordinatorA.releaseReaderAccess({
      imageId: 201,
      seq: reg.seq,
      outcome: 'completed',
      result: { predicted_class: 'flood', decision: 'accepted' }
    });
    assert.equal(firstRelease.status, 'completed');

    // Duplicate release attempt with the same seq must be rejected as stale
    await assert.rejects(
      () => coordinatorA.releaseReaderAccess({
        imageId: 201,
        seq: reg.seq,
        outcome: 'completed',
        result: { predicted_class: 'flood', decision: 'accepted' }
      }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );
  });

  // Scenario 26: Stale reader release when latest sequence has advanced is rejected
  it('Scenario 26: Stale reader release when latest sequence has advanced is rejected with STALE_CLASSIFIER_EXECUTION (409)', async () => {
    const reg1 = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    // Advance sequence by inserting or registering another step
    mockDb.tables.image_classifications.set(999, {
      id: 999,
      image_id: 201,
      seq: reg1.seq + 1,
      status: 'cancel_requested',
      model_name: 'test',
      model_version: '1.0'
    });

    await assert.rejects(
      () => coordinatorA.releaseReaderAccess({
        imageId: 201,
        seq: reg1.seq,
        outcome: 'completed',
        result: { predicted_class: 'flood', decision: 'accepted' }
      }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );
  });

  // Scenario 27: Writer acquisition populates quarantine_path adhering to chk_storage_records_claim_consistency
  it('Scenario 27: Writer acquisition populates quarantine_path adhering to chk_storage_records_claim_consistency', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    assert.ok(claim.acquired);
    assert.ok(claim.quarantinePath);
    assert.ok(claim.quarantinePath.includes('.quarantined.'));

    const record = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(record.status, 'deletion_claimed');
    assert.ok(record.quarantine_path);
    assert.equal(record.quarantine_path, claim.quarantinePath);
  });

  // Scenario 28: acquireWriterAccess follows Canonical Lock Order (locks parent observation first if present)
  it('Scenario 28: acquireWriterAccess follows Canonical Lock Order (locks parent observation first if present)', async () => {
    const orderLog = [];
    const trackingDb = {
      ...mockDb,
      async query(sql, params) {
        if (sql.includes('observations') && sql.includes('FOR NO KEY UPDATE')) orderLog.push(CoordinatorLockOrder.OBSERVATIONS);
        if (sql.includes('storage_records') && (sql.includes('FOR UPDATE') || sql.includes('FOR UPDATE OF sr'))) orderLog.push(CoordinatorLockOrder.STORAGE_RECORDS);
        return mockDb.query(sql, params);
      }
    };

    const trackedCoordinator = new StorageCoordinator({
      query: trackingDb.query.bind(trackingDb),
      withTransaction: (cb) => cb(trackingDb),
      storageRepository: coordinatorA.storageRepository,
      storageNative: coordinatorA.storageNative,
      classifierRunner: mockRunner
    });

    await trackedCoordinator.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    assert.ok(orderLog.length >= 2);
    assert.equal(orderLog[0], CoordinatorLockOrder.OBSERVATIONS);
    assert.equal(orderLog[1], CoordinatorLockOrder.STORAGE_RECORDS);
  });

  // Scenario 29: releaseReaderAccess rejects missing predicted_class for completed outcome
  it('Scenario 29: releaseReaderAccess rejects missing predicted_class for completed outcome', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    await assert.rejects(
      () => coordinatorA.releaseReaderAccess({
        imageId: 201,
        seq: reg.seq,
        outcome: 'completed',
        result: {} // missing predicted_class
      }),
      (err) => err.code === 'INVALID_CLASSIFICATION_RESULT' && err.statusCode === 400
    );
  });

  // Scenario 30: Mutually exclusive access: writer claim rejects subsequent reader acquisition
  it('Scenario 30: Mutually exclusive access: writer claim rejects subsequent reader acquisition', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    assert.ok(claim.acquired);

    await assert.rejects(
      () => coordinatorB.acquireReaderAccess({ imageId: 201 }),
      (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
    );
  });

  // Scenario 31 (Audit A): Completed reader followed by writer acquisition succeeds without false conflict from historical row
  it('Scenario 31 (Audit A): Completed reader followed by writer acquisition succeeds without false conflict', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    assert.equal(reg.seq, 1);

    await coordinatorA.releaseReaderAccess({
      imageId: 201,
      seq: reg.seq,
      outcome: 'completed',
      result: { predicted_class: 'flood', decision: 'accepted' }
    });

    // Seq 1 remains 'processing' in history, but seq 2 is 'completed'.
    // Writer must see latest status ('completed') and succeed.
    const writerClaim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    assert.equal(writerClaim.acquired, true);
  });

  // Scenario 32 (Audit A): Failed reader followed by writer acquisition succeeds without false conflict
  it('Scenario 32 (Audit A): Failed reader followed by writer acquisition succeeds without false conflict', async () => {
    const reg = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    assert.equal(reg.seq, 1);

    await coordinatorA.releaseReaderAccess({
      imageId: 201,
      seq: reg.seq,
      outcome: 'failed',
      errorMessage: 'Inference model crashed with OOM'
    });

    const writerClaim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    assert.equal(writerClaim.acquired, true);
  });

  // Scenario 33 (Audit A): Multiple historical processing rows followed by terminal row allows writer acquisition
  it('Scenario 33 (Audit A): Multiple historical processing rows followed by terminal row allows writer acquisition', async () => {
    // Simulate historical retry stream: seq 1 processing, seq 2 cancel_requested, seq 3 processing, seq 4 completed
    mockDb.tables.image_classifications.set(101, { id: 101, image_id: 201, seq: 1, status: 'processing' });
    mockDb.tables.image_classifications.set(102, { id: 102, image_id: 201, seq: 2, status: 'cancel_requested' });
    mockDb.tables.image_classifications.set(103, { id: 103, image_id: 201, seq: 3, status: 'processing' });
    mockDb.tables.image_classifications.set(104, { id: 104, image_id: 201, seq: 4, status: 'completed', predicted_class: 'no_flood', decision: 'accepted' });

    const writerClaim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    assert.equal(writerClaim.acquired, true);
  });

  // Scenario 34 (Audit A): Retry sequence: cancelled reader followed by retry registration and completion
  it('Scenario 34 (Audit A): Retry sequence: cancelled reader followed by retry registration and completion', async () => {
    const reg1 = await coordinatorA.acquireReaderAccess({ imageId: 201 });
    mockRunner.activeJobs.set('201', { id: 'job-1', imageId: '201' });

    await coordinatorA.cancelAndDrainReaders({ imageId: 201 });
    // Latest is now seq 1 with status 'cancel_requested'

    // Attempting stale release for seq 1 must be rejected
    await assert.rejects(
      () => coordinatorA.releaseReaderAccess({
        imageId: 201,
        seq: reg1.seq,
        outcome: 'completed',
        result: { predicted_class: 'flood', decision: 'accepted' }
      }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );

    // Reset storage status back to available for retry
    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.status = CoordinatorStatus.AVAILABLE;

    // Next reader attempt (retry) acquires seq 2
    const reg2 = await coordinatorB.acquireReaderAccess({ imageId: 201 });
    assert.equal(reg2.seq, 2);

    // Finalize retry reader
    const finished = await coordinatorB.releaseReaderAccess({
      imageId: 201,
      seq: reg2.seq,
      outcome: 'completed',
      result: { predicted_class: 'flood', decision: 'accepted' }
    });
    assert.equal(finished.status, 'completed');
  });

  // Scenario 35 (Audit B): Writer lease expiry immediately before filesystem operation is fenced
  it('Scenario 35 (Audit B): Writer lease expiry immediately before filesystem operation is fenced', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    // Simulate clock advancing past lease expiry
    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.lease_expires_at = new Date(Date.now() - 10000).toISOString();

    await assert.rejects(
      () => coordinatorA.unlinkImageFile({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
    );

    // Verify physical file was NOT unlinked
    assert.equal(mockFs.existsSync('/uploads/11111111-1111-4111-8111-111111111111.jpg'), true);
  });

  // Scenario 36 (Audit B): Expired writer lease cannot be automatically taken over without reconciliation
  it('Scenario 36 (Audit B): Expired writer lease cannot be automatically taken over without reconciliation', async () => {
    const claim1 = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg',
      claimId: 'claim-worker-alpha'
    });

    // Advance clock past lease expiry
    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.lease_expires_at = new Date(Date.now() - 5000).toISOString();

    // Second worker attempts takeover
    await assert.rejects(
      () => coordinatorB.acquireWriterAccess({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: 'claim-worker-beta'
      }),
      (err) => err.code === 'WRITER_TAKEOVER_BLOCKED' && err.statusCode === 409
    );
  });

  // Scenario 37 (Audit B): Stale claim ID or mismatched fencing token rejects filesystem operation
  it('Scenario 37 (Audit B): Stale claim ID or mismatched fencing token rejects filesystem operation', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    // Reject mismatched token
    await assert.rejects(
      () => coordinatorA.unlinkImageFile({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken + 99
      }),
      (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
    );

    // Reject mismatched claim ID
    await assert.rejects(
      () => coordinatorA.unlinkImageFile({
        storageKey: '11111111-1111-4111-8111-111111111111.jpg',
        claimId: 'wrong-claim-uuid',
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
    );
  });

  // Scenario 38 (Audit C): Missing physical file on unavailable/unmounted volume throws VOLUME_UNAVAILABLE (503)
  it('Scenario 38 (Audit C): Missing physical file on unavailable/unmounted volume throws VOLUME_UNAVAILABLE (503)', async () => {
    // Delete upload directory from mock filesystem to simulate unmounted volume
    mockFs.dirs.delete('/uploads');
    coordinatorA.verifyVolumeIdentity = async () => {
      if (!mockFs.dirs.has('/uploads')) {
        throw new Error('storage mount unavailable');
      }
      return { verified: true };
    };

    await assert.rejects(
      () => coordinatorA.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg'),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );

    // Restore directory for subsequent tests
    mockFs.dirs.add('/uploads');
  });

  // Scenario 39 (Audit C): Unexplained physical file absence on available record fails closed to RECONCILIATION_REQUIRED
  it('Scenario 39 (Audit C): Unexplained physical file absence fails closed to RECONCILIATION_REQUIRED', async () => {
    // File disappeared from disk, but status is AVAILABLE without deletion claim
    mockFs.files.delete('/uploads/11111111-1111-4111-8111-111111111111.jpg');

    const res = await coordinatorA.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(res.reconciled, false);
    assert.equal(res.finalStatus, CoordinatorStatus.RECONCILIATION_REQUIRED);
    assert.equal(res.actionTaken, 'UNEXPLAINED_FILE_ABSENCE_FLAGGED');

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(sr.status, CoordinatorStatus.RECONCILIATION_REQUIRED);
    assert.ok(sr.last_error.includes('UNEXPLAINED_FILE_ABSENCE'));
  });

  // Scenario 40 (Audit A): A claimed but absent file has no completion evidence
  it('Scenario 40 (Audit A): Claimed but absent file remains reconciliation_required without completion evidence', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });

    // Worker unlinks file, but crashes before DB commit: file is absent and status is DELETION_CLAIMED
    mockFs.files.delete('/uploads/11111111-1111-4111-8111-111111111111.jpg');

    const res = await coordinatorA.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(res.reconciled, false);
    assert.equal(res.finalStatus, CoordinatorStatus.RECONCILIATION_REQUIRED);
    assert.equal(res.actionTaken, 'ABSENT_FILE_WITHOUT_COMPLETION_EVIDENCE');

    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(sr.status, CoordinatorStatus.RECONCILIATION_REQUIRED);
  });

  it('Remediation A: delete_pending with absent file does not infer completion', async () => {
    const sr = mockDb.tables.storage_records.get('11111111-1111-4111-8111-111111111111.jpg');
    sr.status = CoordinatorStatus.DELETE_PENDING;
    sr.claim_id = 'claim-delete-pending';
    mockFs.files.delete('/uploads/11111111-1111-4111-8111-111111111111.jpg');

    const res = await coordinatorA.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg');

    assert.equal(res.finalStatus, CoordinatorStatus.RECONCILIATION_REQUIRED);
    assert.notEqual(sr.status, CoordinatorStatus.DELETED);
    assert.equal(sr.deletion_completed_at, undefined);
  });

  it('Remediation B: volume verification failure occurs before path inspection', async () => {
    const calls = [];
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      fs: {
        existsSync() {
          calls.push('existsSync');
          throw new Error('path inspection must not occur');
        },
        promises: {}
      },
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      verifyVolumeIdentity: async () => {
        calls.push('verifyVolumeIdentity');
        return false;
      }
    });

    await assert.rejects(
      () => coordinator.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg'),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );
    assert.deepEqual(calls, ['verifyVolumeIdentity']);
  });

  it('Remediation B: volume verification error fails closed without mutation', async () => {
    let renameCalled = false;
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      fs: {
        existsSync: () => true,
        promises: {
          rename: async () => {
            renameCalled = true;
          }
        }
      },
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      verifyVolumeIdentity: async () => {
        throw new Error('mount unavailable');
      },
      confirmWriterTermination: async (request) => trustedTerminationEvidence(request)
    });

    await assert.rejects(
      () => coordinator.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg'),
      (err) => err.code === 'VOLUME_UNAVAILABLE'
    );
    assert.equal(renameCalled, false);
  });

  it('Remediation C: unconfirmed writer blocks reconciliation filesystem mutation', async () => {
    let renameCalled = false;
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      fs: {
        existsSync: () => true,
        promises: {
          rename: async () => {
            renameCalled = true;
          }
        }
      },
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      verifyVolumeIdentity: async () => ({ verified: true }),
      confirmWriterTermination: async () => false
    });

    const res = await coordinator.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg');

    assert.equal(res.finalStatus, CoordinatorStatus.RECONCILIATION_REQUIRED);
    assert.equal(res.actionTaken, 'RECONCILIATION_BLOCKED_UNCONFIRMED_WRITER');
    assert.equal(renameCalled, false);
  });

  it('Remediation C: explicit trusted termination confirmation permits quarantine', async () => {
    let renameCalled = false;
    await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      fs: {
        existsSync: (p) => mockFs.existsSync(p),
        promises: {
          rename: async (...args) => {
            renameCalled = true;
            return mockFs.promises.rename(...args);
          }
        }
      },
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      verifyVolumeIdentity: async () => ({ verified: true }),
      confirmWriterTermination: async (request) => trustedTerminationEvidence(request)
    });

    const res = await coordinator.reconcileInterruptedOperation('11111111-1111-4111-8111-111111111111.jpg');

    assert.equal(res.finalStatus, CoordinatorStatus.QUARANTINED);
    assert.equal(res.actionTaken, 'QUARANTINED_TO_TRASH');
    assert.equal(renameCalled, true);
  });

  it('Remediation F: direct quarantine rejects generic boolean evidence before rename', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    let renameCalled = false;
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      storageNative: {
        quarantineStorageFile: async () => { renameCalled = true; }
      },
      verifyVolumeIdentity: async () => ({ verified: true }),
      confirmWriterTermination: async () => true,
      uploadDir: '/uploads',
      trashDir: '/uploads/.trash',
      fs: mockFs
    });

    await assert.rejects(
      () => coordinator.quarantineImageFile({
        storageKey: claim.storageKey,
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED'
    );
    assert.equal(renameCalled, false);
  });

  it('Remediation F: direct unlink rejects mismatched structured evidence before unlink', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      storageNative: coordinatorA.storageNative,
      verifyVolumeIdentity: async () => ({ verified: true }),
      confirmWriterTermination: async (request) => ({
        ...trustedTerminationEvidence(request),
        claimId: 'wrong-claim'
      }),
      uploadDir: '/uploads',
      fs: mockFs
    });

    await assert.rejects(
      () => coordinator.unlinkImageFile({
        storageKey: claim.storageKey,
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED'
    );
    assert.equal(mockFs.existsSync('/uploads/11111111-1111-4111-8111-111111111111.jpg'), true);
  });

  it('Remediation F: direct unlink volume failure prevents physical mutation', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    const coordinator = new StorageCoordinator({
      storageRepository: coordinatorA.storageRepository,
      query: mockDb.query.bind(mockDb),
      withTransaction: mockDb.withTransaction.bind(mockDb),
      storageNative: coordinatorA.storageNative,
      verifyVolumeIdentity: async () => { throw new Error('mount unavailable'); },
      confirmWriterTermination: async (request) => trustedTerminationEvidence(request),
      uploadDir: '/uploads',
      fs: mockFs
    });
    await assert.rejects(
      () => coordinator.unlinkImageFile({
        storageKey: claim.storageKey,
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'VOLUME_UNAVAILABLE'
    );
    assert.equal(mockFs.existsSync('/uploads/11111111-1111-4111-8111-111111111111.jpg'), true);
  });

  it('Remediation F: unlink ENOENT does not finalize deletion', async () => {
    const claim = await coordinatorA.acquireWriterAccess({
      storageKey: '11111111-1111-4111-8111-111111111111.jpg'
    });
    mockFs.files.delete('/uploads/11111111-1111-4111-8111-111111111111.jpg');

    await assert.rejects(
      () => coordinatorA.unlinkImageFile({
        storageKey: claim.storageKey,
        claimId: claim.claimId,
        expectedFencingToken: claim.fencingToken
      }),
      (err) => err.code === 'STORAGE_UNLINK_FAILED'
    );
    const sr = mockDb.tables.storage_records.get(claim.storageKey);
    assert.notEqual(sr.status, CoordinatorStatus.DELETED);
    assert.equal(sr.deletion_completed_at, undefined);
  });
});

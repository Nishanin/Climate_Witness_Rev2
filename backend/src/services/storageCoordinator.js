import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppError } from '../middleware/errorHandler.js';
import { withTransaction as defaultWithTransaction, query as defaultQuery } from '../config/db.js';
import { storageRepository as defaultStorageRepository } from '../repositories/storageRepository.js';
import * as defaultStorageNative from '../native/storageNative.js';
import { cgroupClassifierRunner as defaultClassifierRunner, ClassifierJobState } from './cgroupClassifierRunner.js';
import { observationRepository as defaultObservationRepository } from '../repositories/observationRepository.js';
import { verifyVolumeIdentity as defaultVerifyVolumeIdentity } from '../utils/volumeIdentity.js';
import { getUploadDirectory, getTrashDirectory } from './imageUploadService.js';

/**
 * Coordination and lock state constants for W09 Single-Writer Storage Coordinator.
 */
export const CoordinatorLockOrder = {
  OBSERVATIONS: 1,
  OAC_CAPABILITIES: 2,
  STORAGE_RECORDS: 3,
  OBSERVATION_IMAGES: 4,
  IMAGE_CLASSIFICATIONS: 5
};

export const CoordinatorStatus = {
  AVAILABLE: 'available',
  PROMOTING: 'promoting',
  DELETE_PENDING: 'delete_pending',
  DELETION_CLAIMED: 'deletion_claimed',
  QUARANTINED: 'quarantined',
  DELETED: 'deleted',
  RECONCILIATION_REQUIRED: 'reconciliation_required'
};

export const ActiveReaderStatuses = new Set(['queued', 'processing', 'cancel_requested']);
export const TerminalReaderStatuses = new Set(['completed', 'needs_review', 'failed']);

/**
 * Single-Writer Storage Coordinator (W09).
 *
 * Enforces cross-process mutual exclusion between classification readers and
 * storage mutation writers using PostgreSQL as the authoritative single source of truth.
 * Integrates with W08 cgroup v2 Classifier Runner to enforce confirmed process termination
 * before unlinking or quarantining underlying image files.
 */
export class StorageCoordinator {
  /**
   * @param {object} [deps]
   * @param {object} [deps.db] Database pool or connection
   * @param {Function} [deps.withTransaction] Transaction runner callback
   * @param {Function} [deps.query] Parameterized SQL query executor
   * @param {object} [deps.storageRepository] Storage repository interface
   * @param {object} [deps.storageNative] Native/portable filesystem atomicity helper
   * @param {object} [deps.classifierRunner] W08 cgroup v2 runner instance
   * @param {object} [deps.observationRepository] Observation repository interface
   * @param {Function} [deps.verifyVolumeIdentity] Storage volume identity verifier
   * @param {Function} [deps.confirmWriterTermination] Structured, operation-bound writer termination verifier
   * @param {string} [deps.expectedVolumeUuid] Independently configured storage volume UUID
   * @param {string} [deps.expectedMountPoint] Independently configured storage mount point
   * @param {string} [deps.uploadDir] Uploads directory path override
   * @param {string} [deps.trashDir] Trash/quarantine directory path override
   * @param {object} [deps.fs] Filesystem module interface for dependency injection
   */
  constructor(deps = {}) {
    this.withTransaction = deps.withTransaction || defaultWithTransaction;
    this.query = deps.query || defaultQuery;
    this.storageRepository = deps.storageRepository || defaultStorageRepository;
    this.storageNative = deps.storageNative || defaultStorageNative;
    this.classifierRunner = deps.classifierRunner !== undefined ? deps.classifierRunner : defaultClassifierRunner;
    this.observationRepository = deps.observationRepository || defaultObservationRepository;
    this.expectedVolumeUuid = deps.expectedVolumeUuid || process.env.STORAGE_VOLUME_UUID || null;
    this.expectedMountPoint = deps.expectedMountPoint || process.env.STORAGE_VOLUME_MOUNT_POINT || null;
    this.verifyVolumeIdentity = deps.verifyVolumeIdentity || ((storageDir) => {
      if (!this.expectedVolumeUuid || !this.expectedMountPoint) {
        throw new AppError(
          'STORAGE_VOLUME_EXPECTED_IDENTITY_MISSING',
          'Expected storage volume UUID and mount point must be configured before filesystem mutation',
          500
        );
      }
      return defaultVerifyVolumeIdentity(storageDir, {
        fsModule: this.fs.promises,
        expectedVolumeUuid: this.expectedVolumeUuid,
        expectedMountPoint: this.expectedMountPoint
      });
    });
    this.confirmWriterTermination = deps.confirmWriterTermination || (async () => false);
    this.uploadDir = deps.uploadDir || null;
    this.trashDir = deps.trashDir || null;
    this.fs = deps.fs || fs;
    this.consumedEvidenceIds = new Set();
  }

  /**
   * Resolves the configured upload storage directory.
   *
   * @returns {string}
   */
  getUploadDir() {
    if (this.uploadDir) return this.uploadDir;
    try {
      return getUploadDirectory();
    } catch {
      return path.resolve(process.cwd(), 'uploads');
    }
  }

  /**
   * Resolves the configured trash/quarantine directory.
   *
   * @returns {string}
   */
  getTrashDir() {
    if (this.trashDir) return this.trashDir;
    try {
      return getTrashDirectory();
    } catch {
      return path.resolve(this.getUploadDir(), '.trash');
    }
  }

  /**
   * Executes a query against an external transaction client or the pool query runner.
   *
   * @param {string} sql
   * @param {any[]} [params]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<import('pg').QueryResult>}
   */
  async _exec(sql, params = [], client = null) {
    if (client && typeof client.query === 'function') {
      return client.query(sql, params);
    }
    return this.query(sql, params);
  }

  // ==========================================================================
  // 1. READER REGISTRATION & AUTHORIZATION
  // ==========================================================================

  /**
   * Acquires durable reader authorization for an image before classification starts.
   * Follows Canonical Lock Order:
   * 1. observations (FOR NO KEY UPDATE)
   * 2. storage_records (status check)
   * 3. observation_images (deleted_at check)
   * 4. image_classifications (insert/record status = 'processing')
   *
   * @param {object} params
   * @param {number|string} [params.imageId] Primary key of observation_images
   * @param {string} [params.storageKey] Storage key
   * @param {string} [params.modelName='mobilenet_v3_large_augmented']
   * @param {string} [params.modelVersion='2.0.0']
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<{ authorized: boolean, imageId: number|string, storageKey: string, seq: number, classificationId: string|number }>}
   */
  async acquireReaderAccess(
    {
      imageId = null,
      storageKey = null,
      modelName = 'mobilenet_v3_large_augmented',
      modelVersion = '2.0.0'
    },
    client = null
  ) {
    if (!imageId && !storageKey) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'Either imageId or storageKey must be provided', 400);
    }

    const run = async (txClient) => {
      const querySql = `
        SELECT oi.id AS image_id, oi.observation_id, oi.storage_key, oi.deleted_at,
               o.redacted_at,
               sr.status AS storage_status, sr.claim_id, sr.lease_expires_at, sr.fencing_token
        FROM observation_images oi
        JOIN observations o ON o.id = oi.observation_id
        JOIN storage_records sr ON sr.storage_key = oi.storage_key
        WHERE ($1::BIGINT IS NULL OR oi.id = $1::BIGINT)
          AND ($2::TEXT IS NULL OR oi.storage_key = $2::TEXT)
        FOR NO KEY UPDATE;
      `;
      const res = await this._exec(querySql, [imageId || null, storageKey || null], txClient);
      if (res.rows.length === 0) {
        throw new AppError('IMAGE_NOT_FOUND', `Observation image not found for imageId=${imageId} storageKey=${storageKey}`, 404);
      }

      const row = res.rows[0];

      if (row.redacted_at !== null) {
        throw new AppError(
          'OBSERVATION_REDACTED',
          `Cannot acquire reader access: parent observation ${row.observation_id} is redacted`,
          409
        );
      }

      if (row.deleted_at !== null) {
        throw new AppError(
          'IMAGE_DELETED',
          `Cannot acquire reader access: image ${row.image_id} is soft-deleted`,
          409
        );
      }

      if (row.storage_status !== CoordinatorStatus.AVAILABLE) {
        throw new AppError(
          'STORAGE_OPERATION_FENCED',
          `Cannot acquire reader access: storage record status is '${row.storage_status}', not 'available'`,
          409
        );
      }

      if (row.claim_id !== null) {
        throw new AppError(
          'STORAGE_OPERATION_FENCED',
          `Cannot acquire reader access: storage record is claimed by writer (claimId=${row.claim_id})`,
          409
        );
      }

      const classSql = `
        SELECT seq, status
        FROM image_classifications
        WHERE image_id = $1
        ORDER BY seq DESC
        LIMIT 1;
      `;
      const classRes = await this._exec(classSql, [row.image_id], txClient);
      let nextSeq = 1;

      if (classRes.rows.length > 0) {
        const latest = classRes.rows[0];
        nextSeq = latest.seq + 1;

        if (latest.status === 'cancel_requested') {
          if (this.classifierRunner && typeof this.classifierRunner.isReaderActive === 'function' && this.classifierRunner.isReaderActive(row.image_id)) {
            throw new AppError(
              'READER_REGISTRATION_REJECTED',
              `Cannot acquire reader access: classification for image ${row.image_id} is actively draining cancellation`,
              409
            );
          }
        }

        if (
          !ActiveReaderStatuses.has(latest.status) &&
          !TerminalReaderStatuses.has(latest.status)
        ) {
          throw new AppError(
            'UNKNOWN_CLASSIFICATION_STATUS',
            `Unknown classification status '${latest.status}' encountered for image ${row.image_id}. Failing closed.`,
            500
          );
        }
      }

      const insertSql = `
        INSERT INTO image_classifications (
          image_id, seq, model_name, model_version, status,
          predicted_class, class_scores, decision, entropy, latency_ms, error_message
        ) VALUES ($1, $2, $3, $4, $5, NULL, '{}'::jsonb, NULL, NULL, NULL, NULL)
        RETURNING *;
      `;
      const insertRes = await this._exec(
        insertSql,
        [row.image_id, nextSeq, modelName, modelVersion, 'processing'],
        txClient
      );

      return {
        authorized: true,
        imageId: row.image_id,
        storageKey: row.storage_key,
        seq: nextSeq,
        classificationId: insertRes.rows[0].id
      };
    };

    if (client) {
      return run(client);
    }
    return this.withTransaction(run);
  }

  /**
   * Releases reader authorization upon classification completion or failure.
   *
   * @param {object} params
   * @param {number|string} params.imageId
   * @param {number} params.seq
   * @param {'completed'|'needs_review'|'failed'} params.outcome
   * @param {object} [params.result]
   * @param {string|null} [params.errorMessage]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Finalized classification record
   */
  async releaseReaderAccess(
    {
      imageId,
      seq,
      outcome,
      result = {},
      errorMessage = null
    },
    client = null
  ) {
    if (!imageId || seq === undefined || !outcome) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'imageId, seq, and outcome are required to release reader', 400);
    }

    if (!TerminalReaderStatuses.has(outcome)) {
      throw new AppError('INVALID_CLASSIFICATION_OUTCOME', `Outcome must be one of: ${Array.from(TerminalReaderStatuses).join(', ')}`, 400);
    }

    const run = async (txClient) => {
      const checkSql = `
        SELECT oi.id, o.redacted_at, sr.status AS storage_status, sr.claim_id
        FROM observation_images oi
        JOIN observations o ON o.id = oi.observation_id
        JOIN storage_records sr ON sr.storage_key = oi.storage_key
        WHERE oi.id = $1
        FOR NO KEY UPDATE;
      `;
      const checkRes = await this._exec(checkSql, [imageId], txClient);
      if (checkRes.rows.length === 0) {
        throw new AppError('IMAGE_NOT_FOUND', `Image ${imageId} not found during reader release`, 404);
      }

      const row = checkRes.rows[0];

      if (row.redacted_at !== null) {
        throw new AppError(
          'STALE_CLASSIFIER_EXECUTION',
          `Cannot commit classification for image ${imageId}: parent observation was redacted during inference`,
          409
        );
      }

      if (row.storage_status !== CoordinatorStatus.AVAILABLE || row.claim_id !== null) {
        throw new AppError(
          'STALE_CLASSIFIER_EXECUTION',
          `Cannot commit classification for image ${imageId}: storage record was fenced (status=${row.storage_status})`,
          409
        );
      }

      const latestSql = `
        SELECT id, seq, status, model_name, model_version
        FROM image_classifications
        WHERE image_id = $1
        ORDER BY seq DESC
        LIMIT 1;
      `;
      const latestRes = await this._exec(latestSql, [imageId], txClient);
      if (latestRes.rows.length === 0) {
        throw new AppError('COORDINATION_RECORD_MISSING', `Classification record (imageId=${imageId}, seq=${seq}) not found`, 404);
      }

      const latest = latestRes.rows[0];
      if (latest.seq !== seq) {
        throw new AppError(
          'STALE_CLASSIFIER_EXECUTION',
          `Cannot commit classification for image ${imageId}: execution seq=${seq} is stale (latest seq=${latest.seq})`,
          409
        );
      }

      if (latest.status === 'cancel_requested') {
        throw new AppError(
          'STALE_CLASSIFIER_EXECUTION',
          `Cannot commit classification for image ${imageId}: execution was cancelled (status=cancel_requested)`,
          409
        );
      }

      if (latest.status !== 'processing') {
        throw new AppError(
          'STALE_CLASSIFIER_EXECUTION',
          `Cannot commit classification for image ${imageId}: record status is '${latest.status}', expected 'processing'`,
          409
        );
      }

      let resolvedPredictedClass = result.predicted_class || null;
      let resolvedDecision = result.decision || null;

      if (outcome === 'completed' || outcome === 'needs_review') {
        if (!resolvedPredictedClass) {
          throw new AppError(
            'INVALID_CLASSIFICATION_RESULT',
            `predicted_class is required for outcome '${outcome}'`,
            400
          );
        }
        if (!resolvedDecision) {
          resolvedDecision = outcome === 'completed' ? 'accepted' : 'needs_review';
        }
      }

      const nextSeq = seq + 1;
      const insertSql = `
        INSERT INTO image_classifications (
          image_id, seq, model_name, model_version, status,
          predicted_class, class_scores, decision, entropy, latency_ms, error_message
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *;
      `;
      const insertRes = await this._exec(
        insertSql,
        [
          imageId,
          nextSeq,
          result.model_name || latest.model_name,
          result.model_version || latest.model_version,
          outcome,
          resolvedPredictedClass,
          JSON.stringify(result.probabilities || result.class_scores || {}),
          resolvedDecision,
          result.entropy !== undefined ? result.entropy : null,
          result.latency_ms !== undefined ? result.latency_ms : null,
          errorMessage
        ],
        txClient
      );

      return insertRes.rows[0];
    };

    if (client) {
      return run(client);
    }
    return this.withTransaction(run);
  }

  // ==========================================================================
  // 2. WRITER EXCLUSIVITY & FENCING
  // ==========================================================================

  /**
   * Acquires durable exclusive writer authorization for a storage record.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {string} [params.operation='delete']
   * @param {string} [params.claimId]
   * @param {string} [params.quarantinePath]
   * @param {number} [params.leaseSeconds=300]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<{ acquired: boolean, storageKey: string, fencingToken: number, claimId: string, quarantinePath: string, leaseExpiresAt: string }>}
   */
  async acquireWriterAccess(
    {
      storageKey,
      operation = 'delete',
      claimId = crypto.randomUUID(),
      quarantinePath = null,
      leaseSeconds = 300
    },
    client = null
  ) {
    if (!storageKey) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'storageKey is required to acquire writer access', 400);
    }

    const run = async (txClient) => {
      // 1. Follow Canonical Lock Order: observations (1) -> storage_records (3)
      // Check if this storage record has an associated observation and lock it first
      const obsLookup = await this._exec(
        `SELECT observation_id FROM storage_records WHERE storage_key = $1;`,
        [storageKey],
        txClient
      );
      if (obsLookup.rows.length > 0 && obsLookup.rows[0].observation_id) {
        await this._exec(
          `SELECT id, redacted_at FROM observations WHERE id = $1 FOR NO KEY UPDATE;`,
          [obsLookup.rows[0].observation_id],
          txClient
        );
      }

      // 2. Lock storage_record FOR UPDATE OF sr
      const lockSql = `
        SELECT sr.*, oi.id AS image_id
        FROM storage_records sr
        LEFT JOIN observation_images oi ON oi.storage_key = sr.storage_key
        WHERE sr.storage_key = $1
        FOR UPDATE OF sr;
      `;
      const lockRes = await this._exec(lockSql, [storageKey], txClient);
      if (lockRes.rows.length === 0) {
        throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record '${storageKey}' not found`, 404);
      }

      const sr = lockRes.rows[0];

      if (sr.status === CoordinatorStatus.DELETED) {
        throw new AppError('STORAGE_ALREADY_DELETED', `Storage record '${storageKey}' has already been deleted`, 410);
      }

      if (sr.status === CoordinatorStatus.DELETION_CLAIMED) {
        const clockRes = await this._exec('SELECT clock_timestamp() AS now;', [], txClient);
        const dbNow = new Date(clockRes.rows[0].now).getTime();
        const leaseExpires = new Date(sr.lease_expires_at).getTime();

        if (leaseExpires > dbNow) {
          throw new AppError(
            'WRITER_LOCK_UNAVAILABLE',
            `Storage record '${storageKey}' is currently claimed by active writer (claimId=${sr.claim_id})`,
            409
          );
        }

        // Audit B: An expired lease alone does not confirm prior worker termination.
        // Automated takeover without prior worker termination confirmation or reconciliation is blocked.
        throw new AppError(
          'WRITER_TAKEOVER_BLOCKED',
          `Storage record '${storageKey}' has an expired deletion claim (claimId=${sr.claim_id}). Automated takeover blocked: prior worker termination must be confirmed or operation reconciled before new writer access.`,
          409
        );
      }

      if (sr.image_id) {
        const classSql = `
          SELECT status
          FROM image_classifications
          WHERE image_id = $1
          ORDER BY seq DESC
          LIMIT 1;
        `;
        const classRes = await this._exec(classSql, [sr.image_id], txClient);
        if (classRes.rows.length > 0) {
          const latestStatus = classRes.rows[0].status;
          if (ActiveReaderStatuses.has(latestStatus)) {
            throw new AppError(
              'ACTIVE_READER_CONFLICT',
              `Storage record '${storageKey}' has active reader (status='${latestStatus}'). Draining required before writer access.`,
              409
            );
          }
        }
      }

      // Ensure quarantinePath is populated so Migration 006 chk_storage_records_claim_consistency is satisfied
      const resolvedQuarantinePath =
        quarantinePath ||
        path.join(this.getTrashDir(), `${storageKey}.quarantined.${Date.now()}`);

      const expectedToken = Number(sr.fencing_token);
      const updateSql = `
        UPDATE storage_records
        SET status = 'deletion_claimed',
            fencing_token = fencing_token + 1,
            claim_id = $1,
            quarantine_path = $2,
            lease_expires_at = clock_timestamp() + make_interval(secs => $3),
            deletion_started_at = clock_timestamp(),
            updated_at = clock_timestamp()
        WHERE storage_key = $4 AND fencing_token = $5
        RETURNING *;
      `;
      const updateRes = await this._exec(
        updateSql,
        [claimId, resolvedQuarantinePath, leaseSeconds, storageKey, expectedToken],
        txClient
      );
      if (updateRes.rows.length === 0) {
        throw new AppError(
          'CONCURRENT_STATE_CONFLICT',
          `Failed to acquire writer lease for '${storageKey}'. Fencing token conflict.`,
          409
        );
      }

      const updated = updateRes.rows[0];
      return {
        acquired: true,
        storageKey,
        fencingToken: Number(updated.fencing_token),
        claimId,
        quarantinePath: resolvedQuarantinePath,
        leaseExpiresAt: updated.lease_expires_at
      };
    };

    if (client) {
      return run(client);
    }
    return this.withTransaction(run);
  }

  // ==========================================================================
  // 3. CANCELLATION PROTOCOL & W08 CGROUP INTEGRATION
  // ==========================================================================

  /**
   * Coordinates cancellation of active readers across database and W08 cgroup runner.
   *
   * @param {object} params
   * @param {string} [params.storageKey]
   * @param {number|string} [params.imageId]
   * @param {string} [params.reason='observation_redacted']
   * @returns {Promise<{ drained: boolean, imageId: number|string, cancelledJobsCount: number }>}
   */
  async cancelAndDrainReaders({
    storageKey = null,
    imageId = null,
    reason = 'observation_redacted'
  }) {
    if (!storageKey && !imageId) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'storageKey or imageId is required to drain readers', 400);
    }

    const dbDrain = await this.withTransaction(async (txClient) => {
      let imgSql;
      let imgParams;
      if (storageKey) {
        imgSql = `
          SELECT sr.storage_key, oi.id AS image_id, sr.status AS storage_status
          FROM storage_records sr
          LEFT JOIN observation_images oi ON oi.storage_key = sr.storage_key
          WHERE sr.storage_key = $1
          FOR UPDATE OF sr;
        `;
        imgParams = [storageKey];
      } else {
        imgSql = `
          SELECT oi.id AS image_id, oi.storage_key, sr.status AS storage_status
          FROM observation_images oi
          JOIN storage_records sr ON sr.storage_key = oi.storage_key
          WHERE oi.id = $1
          FOR UPDATE OF sr;
        `;
        imgParams = [imageId];
      }

      const imgRes = await txClient.query(imgSql, imgParams);
      if (imgRes.rows.length === 0) {
        throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record not found for storageKey=${storageKey} imageId=${imageId}`, 404);
      }

      const resolvedImageId = imgRes.rows[0].image_id;
      const resolvedStorageKey = imgRes.rows[0].storage_key;

      if (!resolvedImageId) {
        return { imageId: null, storageKey: resolvedStorageKey, hadActiveDbReader: false, cancellationAlreadyRequested: false };
      }

      const classSql = `
        SELECT id, seq, status
        FROM image_classifications
        WHERE image_id = $1
        ORDER BY seq DESC
        LIMIT 1;
      `;
      const classRes = await txClient.query(classSql, [resolvedImageId]);
      let hadActiveDbReader = false;
      let cancellationAlreadyRequested = false;

      if (classRes.rows.length > 0) {
        const latest = classRes.rows[0];
        if (latest.status === 'queued' || latest.status === 'processing') {
          hadActiveDbReader = true;
          await txClient.query(
            `UPDATE image_classifications
             SET status = 'cancel_requested'
             WHERE image_id = $1 AND seq = $2;`,
            [resolvedImageId, latest.seq]
          );
        } else if (latest.status === 'cancel_requested') {
          cancellationAlreadyRequested = true;
        }
      }

      await txClient.query(
        `UPDATE storage_records
         SET status = 'delete_pending', updated_at = clock_timestamp()
         WHERE storage_key = $1 AND status = 'available';`,
        [resolvedStorageKey]
      );

      return { imageId: resolvedImageId, storageKey: resolvedStorageKey, hadActiveDbReader, cancellationAlreadyRequested };
    });

    let cancelledJobsCount = 0;
    if (dbDrain.imageId && this.classifierRunner) {
      const runnerActive = typeof this.classifierRunner.isReaderActive === 'function' &&
                           this.classifierRunner.isReaderActive(dbDrain.imageId);

      if (runnerActive) {
        if (typeof this.classifierRunner.requestCancellationForImage !== 'function') {
          await this._markReconciliationRequired(
            dbDrain.storageKey,
            'RUNNER_CANCELLATION_INTERFACE_MISSING: cgroup runner lacks requestCancellationForImage'
          );
          throw new AppError(
            'CANCELLATION_UNCONFIRMED',
            'Classifier runner does not expose required cancellation interface. Storage mutation blocked.',
            500
          );
        }

        try {
          const cancelResults = await this.classifierRunner.requestCancellationForImage(dbDrain.imageId, reason);
          cancelledJobsCount = cancelResults.length;

          for (const res of cancelResults) {
            if (!res.confirmedPopulatedZero || !res.stopped) {
              await this._markReconciliationRequired(
                dbDrain.storageKey,
                `CGROUP_TERMINATION_UNCONFIRMED for job ${res.jobId}`
              );
              throw new AppError(
                'CANCELLATION_UNCONFIRMED',
                `Kernel populated 0 unconfirmed for classifier job '${res.jobId}'. Physical file preserved.`,
                409
              );
            }
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
          await this._markReconciliationRequired(dbDrain.storageKey, `CANCELLATION_FAILED: ${err.message}`);
          throw new AppError(
            'CANCELLATION_UNCONFIRMED',
            `Cgroup runner cancellation failed: ${err.message}. Storage mutation blocked.`,
            409
          );
        }
      } else if (dbDrain.hadActiveDbReader) {
        // FAIL-CLOSED: DB reported active reader (processing/queued), but process-local runner has no job.
        await this._markReconciliationRequired(
          dbDrain.storageKey,
          'READER_STATE_INDETERMINATE: Database indicates active reader, but no runner job was found to confirm populated 0'
        );
        throw new AppError(
          'READER_STATE_INDETERMINATE',
          `Cannot verify process termination for active database reader on image ${dbDrain.imageId}. Storage mutation blocked.`,
          409
        );
      } else if (dbDrain.cancellationAlreadyRequested) {
        // Idempotent: Cancellation was previously requested and runner confirmed inactive
        return {
          drained: true,
          imageId: dbDrain.imageId,
          cancelledJobsCount: 0
        };
      }
    } else if (dbDrain.hadActiveDbReader && !this.classifierRunner) {
      await this._markReconciliationRequired(
        dbDrain.storageKey,
        'RUNNER_UNAVAILABLE: Active reader in DB but no classifier runner configured to confirm termination'
      );
      throw new AppError(
        'CANCELLATION_UNCONFIRMED',
        'Classifier runner is unavailable to confirm process termination. Storage mutation blocked.',
        500
      );
    }

    return {
      drained: true,
      imageId: dbDrain.imageId,
      cancelledJobsCount
    };
  }

  // ==========================================================================
  // 4. SAFE FILESYSTEM OPERATIONS (QUARANTINE & UNLINK)
  // ==========================================================================

  /**
   * Quarantines a storage file safely under single-writer fencing.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {string} params.claimId
   * @param {number} params.expectedFencingToken
   * @param {string} [params.quarantineDir]
   * @returns {Promise<{ quarantined: boolean, storageKey: string, destinationPath: string }>}
   */
  async quarantineImageFile({
    storageKey,
    claimId,
    expectedFencingToken,
    quarantineDir = null,
    operationGeneration = null
  }) {
    if (!storageKey || !claimId || expectedFencingToken === undefined) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'storageKey, claimId, and expectedFencingToken are required', 400);
    }

    const sr = await this.storageRepository.findByStorageKey(storageKey);
    if (!sr) {
      throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record '${storageKey}' not found`, 404);
    }

    if (
      sr.status !== CoordinatorStatus.DELETION_CLAIMED ||
      sr.claimId !== claimId ||
      Number(sr.fencingToken) !== Number(expectedFencingToken)
    ) {
      throw new AppError(
        'STORAGE_OPERATION_FENCED',
        `Quarantine operation fenced: record status=${sr.status}, token=${sr.fencingToken} (expected=${expectedFencingToken})`,
        409
      );
    }

    if (sr.leaseExpiresAt && new Date(sr.leaseExpiresAt).getTime() < Date.now()) {
      throw new AppError('STORAGE_OPERATION_FENCED', `Writer lease expired for '${storageKey}'`, 409);
    }

    const uploadDir = this.getUploadDir();
    const targetTrashDir = quarantineDir || this.getTrashDir();
    const sourcePath = path.join(uploadDir, storageKey);
    const quarantineFilename = `${storageKey}.quarantined.${Date.now()}`;
    const destinationPath = path.join(targetTrashDir, quarantineFilename);

    await this._authorizeFilesystemMutation({
      operation: 'quarantine',
      storageKey,
      claimId,
      expectedFencingToken,
      operationGeneration: operationGeneration || `${claimId}:${expectedFencingToken}`,
      storageRecord: sr,
      uploadDir
    });

    try {
      if (this.storageNative && typeof this.storageNative.quarantineStorageFile === 'function') {
        await this.storageNative.quarantineStorageFile({
          sourceDir: uploadDir,
          sourceName: storageKey,
          quarantineDir: targetTrashDir,
          quarantineName: quarantineFilename,
          fsModule: this.fs.promises
        });
      } else {
        await this.fs.promises.rename(sourcePath, destinationPath);
      }
    } catch (fsErr) {
      await this._markReconciliationRequired(storageKey, `Quarantine filesystem error: ${fsErr.message}`);
      throw new AppError(
        'STORAGE_QUARANTINE_FAILED',
        `Failed to quarantine storage file: ${fsErr.message}`,
        500
      );
    }

    try {
      await this.withTransaction(async (txClient) => {
        const updateSql = `
          UPDATE storage_records
          SET status = 'quarantined',
              quarantine_path = $1,
              updated_at = clock_timestamp()
          WHERE storage_key = $2 AND fencing_token = $3;
        `;
        const res = await txClient.query(updateSql, [destinationPath, storageKey, expectedFencingToken]);
        if (res.rows.length === 0 && res.rowCount === 0) {
          throw new AppError('CONCURRENT_STATE_CONFLICT', 'Fencing token changed during quarantine commit', 409);
        }
      });
    } catch (dbErr) {
      await this._markReconciliationRequired(storageKey, `Database commit failed after file quarantine: ${dbErr.message}`);
      throw new AppError(
        'RECONCILIATION_REQUIRED',
        `File quarantined to disk but database update failed: ${dbErr.message}`,
        500
      );
    }

    return {
      quarantined: true,
      storageKey,
      destinationPath
    };
  }

  /**
   * Safely unlinks a storage file under single-writer fencing after confirmed reader drain.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {string} params.claimId
   * @param {number} params.expectedFencingToken
   * @returns {Promise<{ deleted: boolean, storageKey: string }>}
   */
  async unlinkImageFile({
    storageKey,
    claimId,
    expectedFencingToken,
    operationGeneration = null
  }) {
    if (!storageKey || !claimId || expectedFencingToken === undefined) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'storageKey, claimId, and expectedFencingToken are required', 400);
    }

    const sr = await this.storageRepository.findByStorageKey(storageKey);
    if (!sr) {
      throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record '${storageKey}' not found`, 404);
    }

    if (
      sr.status !== CoordinatorStatus.DELETION_CLAIMED ||
      sr.claimId !== claimId ||
      Number(sr.fencingToken) !== Number(expectedFencingToken)
    ) {
      throw new AppError(
        'STORAGE_OPERATION_FENCED',
        `Unlink operation fenced: record status=${sr.status}, token=${sr.fencingToken} (expected=${expectedFencingToken})`,
        409
      );
    }

    if (sr.leaseExpiresAt && new Date(sr.leaseExpiresAt).getTime() < Date.now()) {
      throw new AppError('STORAGE_OPERATION_FENCED', `Writer lease expired for '${storageKey}'`, 409);
    }

    const uploadDir = this.getUploadDir();
    const filePath = path.join(uploadDir, storageKey);

    await this._authorizeFilesystemMutation({
      operation: 'unlink',
      storageKey,
      claimId,
      expectedFencingToken,
      operationGeneration: operationGeneration || `${claimId}:${expectedFencingToken}`,
      storageRecord: sr,
      uploadDir
    });

    try {
      if (this.storageNative && typeof this.storageNative.unlinkStorageFile === 'function') {
        const unlinkResult = await this.storageNative.unlinkStorageFile({
          dirPath: uploadDir,
          filename: storageKey,
          fsModule: this.fs.promises
        });
        if (unlinkResult !== true) {
          throw new AppError(
            'STORAGE_UNLINK_UNCONFIRMED',
            `Unlink of '${storageKey}' did not provide operation-specific completion evidence`,
            500
          );
        }
      } else {
        await this.fs.promises.unlink(filePath);
      }
    } catch (fsErr) {
      await this._markReconciliationRequired(storageKey, `Unlink filesystem error: ${fsErr.message}`);
      throw new AppError('STORAGE_UNLINK_FAILED', `Failed to unlink storage file: ${fsErr.message}`, 500);
    }

    try {
      await this.withTransaction(async (txClient) => {
        const updateSql = `
          UPDATE storage_records
          SET status = 'deleted',
              deletion_completed_at = clock_timestamp(),
              updated_at = clock_timestamp()
          WHERE storage_key = $1 AND fencing_token = $2;
        `;
        const res = await txClient.query(updateSql, [storageKey, expectedFencingToken]);
        if (res.rows.length === 0 && res.rowCount === 0) {
          throw new AppError('CONCURRENT_STATE_CONFLICT', 'Fencing token changed during unlink commit', 409);
        }
      });
    } catch (dbErr) {
      await this._markReconciliationRequired(storageKey, `Database commit failed after file unlink: ${dbErr.message}`);
      throw new AppError(
        'RECONCILIATION_REQUIRED',
        `File unlinked from disk but database update failed: ${dbErr.message}`,
        500
      );
    }

    return {
      deleted: true,
      storageKey
    };
  }

  // ==========================================================================
  // 5. OBSERVATION REDACTION & QUARANTINE COORDINATION
  // ==========================================================================

  /**
   * Executes observation redaction with full cross-process reader coordination.
   *
   * @param {string|number} observationId
   * @param {string} reporterRef
   * @param {boolean} [isAdmin=false]
   * @returns {Promise<{ found: boolean, authorized: boolean, redacted: boolean, id: string, drainedCount: number }>}
   */
  async redactObservationWithCoordination(observationId, reporterRef, isAdmin = false) {
    const redactResult = await this.observationRepository.redactObservation(observationId, reporterRef, isAdmin);
    if (!redactResult.found || !redactResult.authorized || !redactResult.redacted) {
      return { ...redactResult, drainedCount: 0 };
    }

    const records = await this.query(
      `SELECT sr.storage_key, oi.id AS image_id
       FROM storage_records sr
       LEFT JOIN observation_images oi ON oi.storage_key = sr.storage_key
       WHERE sr.observation_id = $1;`,
      [observationId]
    );

    let drainedCount = 0;
    for (const row of records.rows) {
      try {
        const drainRes = await this.cancelAndDrainReaders({
          storageKey: row.storage_key,
          imageId: row.image_id,
          reason: 'observation_redacted'
        });
        drainedCount += drainRes.cancelledJobsCount || 0;
      } catch (drainErr) {
        console.error(`[StorageCoordinator] Reader drain warning for observation ${observationId}: ${drainErr.message}`);
      }
    }

    return {
      ...redactResult,
      drainedCount
    };
  }

  // ==========================================================================
  // 6. CRASH RECOVERY & AMBIGUOUS COMMIT RECONCILIATION
  // ==========================================================================

  /**
   * Reconciles an indeterminate or interrupted storage operation.
   *
   * @param {string} storageKey
   * @returns {Promise<{ reconciled: boolean, finalStatus: string, actionTaken: string }>}
   */
  async reconcileInterruptedOperation(storageKey) {
    if (!storageKey) {
      throw new AppError('INVALID_COORDINATION_INPUT', 'storageKey is required for reconciliation', 400);
    }

    const uploadDir = this.getUploadDir();
    const trashDir = this.getTrashDir();

    // 1. Verify the expected volume before interpreting paths or file absence.
    try {
      const volumeResult = await this.verifyVolumeIdentity(uploadDir);
      if (!volumeResult || volumeResult.verified !== true) {
        throw new Error('Storage volume identity could not be verified');
      }
    } catch (volumeErr) {
      throw new AppError(
        'VOLUME_UNAVAILABLE',
        `Storage volume identity verification failed for '${uploadDir}': ${volumeErr.message}`,
        503
      );
    }

    const sr = await this.storageRepository.findByStorageKey(storageKey);
    if (!sr) {
      throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record '${storageKey}' not found`, 404);
    }

    const primaryPath = path.join(uploadDir, storageKey);
    const primaryExists = this.fs.existsSync(primaryPath);

    if (sr.status === CoordinatorStatus.DELETED && !primaryExists) {
      return { reconciled: true, finalStatus: CoordinatorStatus.DELETED, actionTaken: 'NO_ACTION_REQUIRED' };
    }

    // Resolve associated image ID for classifier reader checks
    let imageId = null;
    const imgLookup = await this.query(
      `SELECT id FROM observation_images WHERE storage_key = $1;`,
      [storageKey]
    );
    if (imgLookup.rows.length > 0) {
      imageId = imgLookup.rows[0].id;
    }

    let actionTaken = 'NONE';
    let newStatus = sr.status;

    if (!primaryExists) {
      // Physical file is absent.
      // Distinguish confirmed in-flight deletion from unexplained absence.
      const isEligibleDeletionInterruption =
        (sr.status === CoordinatorStatus.DELETION_CLAIMED || sr.status === CoordinatorStatus.DELETE_PENDING) &&
        sr.claimId;

      // An absent file and a claim ID do not prove that the claimed unlink ran.
      // Only durable operation-specific evidence may authorize DELETED.
      newStatus = CoordinatorStatus.RECONCILIATION_REQUIRED;
      actionTaken = isEligibleDeletionInterruption
        ? 'ABSENT_FILE_WITHOUT_COMPLETION_EVIDENCE'
        : 'UNEXPLAINED_FILE_ABSENCE_FLAGGED';
      const errMessage = isEligibleDeletionInterruption
        ? `ABSENT_FILE_WITHOUT_COMPLETION_EVIDENCE: Storage record '${storageKey}' has deletion claim '${sr.claimId}', but no durable evidence proves that claim performed the unlink.`
        : `UNEXPLAINED_FILE_ABSENCE: Physical file absent on verified volume while storage record was in status '${sr.status}'. Data loss or external removal suspected.`;
      await this._markReconciliationRequired(storageKey, errMessage);
      return {
        reconciled: false,
        finalStatus: CoordinatorStatus.RECONCILIATION_REQUIRED,
        actionTaken
      };
    } else {
      // Physical file is present.
      // Check for active readers in BOTH database (image_classifications) and runner (cgroups)
      let activeReaderExists = false;

      if (imageId) {
        const classRes = await this.query(
          `SELECT status FROM image_classifications WHERE image_id = $1 ORDER BY seq DESC LIMIT 1;`,
          [imageId]
        );
        if (classRes.rows.length > 0 && ActiveReaderStatuses.has(classRes.rows[0].status)) {
          activeReaderExists = true;
        }
      }

      if (this.classifierRunner && imageId && typeof this.classifierRunner.isReaderActive === 'function') {
        if (this.classifierRunner.isReaderActive(imageId)) {
          activeReaderExists = true;
        }
      }

      if (activeReaderExists) {
        return {
          reconciled: false,
          finalStatus: CoordinatorStatus.RECONCILIATION_REQUIRED,
          actionTaken: 'RECONCILIATION_BLOCKED_ACTIVE_READER'
        };
      }

      try {
        await this._authorizeFilesystemMutation({
          operation: 'reconcile_quarantine',
          storageKey,
          claimId: sr.claimId || null,
          expectedFencingToken: sr.fencingToken,
          operationGeneration: sr.claimId && sr.fencingToken !== undefined
            ? `${sr.claimId}:${sr.fencingToken}`
            : null,
          storageRecord: sr,
          uploadDir,
          imageId
        });
      } catch (authorizationErr) {
        await this._markReconciliationRequired(
          storageKey,
          `FILESYSTEM_MUTATION_UNAUTHORIZED: ${authorizationErr.message}`
        );
        return {
          reconciled: false,
          finalStatus: CoordinatorStatus.RECONCILIATION_REQUIRED,
          actionTaken: authorizationErr.code === 'STORAGE_VOLUME_EXPECTED_IDENTITY_MISSING'
            ? 'RECONCILIATION_BLOCKED_VOLUME_IDENTITY'
            : 'RECONCILIATION_BLOCKED_UNCONFIRMED_WRITER'
        };
      }

      const quarantineFilename = `${storageKey}.reconciled.${Date.now()}`;
      const quarantinePath = path.join(trashDir, quarantineFilename);
      try {
        await this.fs.promises.rename(primaryPath, quarantinePath);
        newStatus = CoordinatorStatus.QUARANTINED;
        actionTaken = 'QUARANTINED_TO_TRASH';

        await this.withTransaction(async (txClient) => {
          await txClient.query(
            `UPDATE storage_records
             SET status = 'quarantined',
                 quarantine_path = $1,
                 last_error = 'Reconciled from interrupted operation',
                 updated_at = clock_timestamp()
             WHERE storage_key = $2;`,
            [quarantinePath, storageKey]
          );
        });
      } catch (err) {
        await this._markReconciliationRequired(storageKey, `Reconciliation quarantine failed: ${err.message}`);
        return {
          reconciled: false,
          finalStatus: CoordinatorStatus.RECONCILIATION_REQUIRED,
          actionTaken: `FAILED_QUARANTINE: ${err.message}`
        };
      }
    }

    return {
      reconciled: true,
      finalStatus: newStatus,
      actionTaken
    };
  }

  // ==========================================================================
  // 7. DURABLE UPLOAD RECOVERY OWNERSHIP & QUARANTINE
  // ==========================================================================

  /**
   * Validates structural invariants of a durable upload recovery ownership contract.
   *
   * @param {object} contract
   */
  validateDurableRecoveryContract(contract) {
    if (!contract || typeof contract !== 'object') {
      throw new AppError('INVALID_COORDINATION_INPUT', 'Recovery authorization contract must be a non-null object', 400);
    }
    const {
      operationType,
      storageKey,
      claimId,
      fencingToken,
      expectedSourcePath,
      expectedDestinationPath
    } = contract;

    const validOperations = new Set(['UPLOAD_RECOVERY_QUARANTINE', 'UPLOAD_RECOVERY_ROLLBACK']);
    if (!operationType || !validOperations.has(operationType)) {
      throw new AppError('INVALID_OPERATION_TYPE', `Invalid durable recovery operation type: ${operationType}`, 400);
    }
    if (!storageKey || typeof storageKey !== 'string') {
      throw new AppError('INVALID_STORAGE_KEY', 'storageKey must be a valid non-empty string', 400);
    }
    if (!claimId || typeof claimId !== 'string') {
      throw new AppError('INVALID_CLAIM_ID', 'claimId must be a valid non-empty string', 400);
    }
    if (fencingToken === undefined || fencingToken === null || isNaN(Number(fencingToken)) || Number(fencingToken) < 0) {
      throw new AppError('INVALID_FENCING_TOKEN', 'fencingToken must be a valid non-negative number', 400);
    }
    if (expectedSourcePath && typeof expectedSourcePath !== 'string') {
      throw new AppError('INVALID_SOURCE_PATH', 'expectedSourcePath must be a string if provided', 400);
    }
    if (expectedDestinationPath && typeof expectedDestinationPath !== 'string') {
      throw new AppError('INVALID_DESTINATION_PATH', 'expectedDestinationPath must be a string if provided', 400);
    }
    if (expectedSourcePath && expectedDestinationPath && path.resolve(expectedSourcePath) === path.resolve(expectedDestinationPath)) {
      throw new AppError('INVALID_PATHS', 'Source and destination paths must not be identical', 400);
    }
  }

  /**
   * Authorizes a durable recovery mutation under verified ownership, volume identity,
   * active reader exclusion, and trusted writer-termination evidence.
   *
   * @param {object} contract
   * @returns {Promise<object>}
   */
  async authorizeDurableRecoveryMutation(contract) {
    this.validateDurableRecoveryContract(contract);

    const {
      operationType,
      storageKey,
      imageId = null,
      reservationIdentity = null,
      storageRecordIdentity = null,
      claimId,
      fencingToken,
      operationGeneration = null,
      expectedSourcePath = null,
      expectedDestinationPath = null,
      expectedVolumeUuid = null,
      expectedMountPoint = null,
      recoveryMarkerIdentity = null,
      trustedWorkerId = null,
      trustedJobId = null,
      trustedHostId = null,
      trustedCgroupId = null,
      trustedSupervisorId = null,
      terminationEvidence = null,
      uploadDir = null
    } = contract;

    const effectiveUploadDir = uploadDir || this.getUploadDir();

    // 1. Volume Identity Gate: MUST RUN FIRST before any disk inspection or mutation
    const volumeUuid = expectedVolumeUuid || this.expectedVolumeUuid;
    const mountPoint = expectedMountPoint || this.expectedMountPoint;
    if (!volumeUuid || !mountPoint) {
      throw new AppError(
        'STORAGE_VOLUME_EXPECTED_IDENTITY_MISSING',
        'Expected storage volume UUID and mount point must be configured before filesystem mutation',
        500
      );
    }

    let volumeResult;
    try {
      volumeResult = await this.verifyVolumeIdentity(effectiveUploadDir, {
        expectedVolumeUuid: volumeUuid,
        expectedMountPoint: mountPoint
      });
    } catch (volumeErr) {
      throw new AppError(
        'VOLUME_UNAVAILABLE',
        `Storage volume identity verification failed for '${effectiveUploadDir}': ${volumeErr.message}`,
        503
      );
    }
    if (!volumeResult || volumeResult.verified !== true) {
      throw new AppError('VOLUME_UNAVAILABLE', 'Storage volume identity could not be verified', 503);
    }

    // 2. Validate expectedSourcePath against resolved uploadDir
    const expectedSource = path.resolve(effectiveUploadDir, storageKey);
    if (expectedSourcePath && path.resolve(expectedSourcePath) !== expectedSource) {
      throw new AppError('INVALID_SOURCE_PATH', `Expected source path '${expectedSourcePath}' does not match upload dir '${expectedSource}'`, 400);
    }

    // 3. Database record lookup and state validation
    const sr = await this.storageRepository.findByStorageKey(storageKey);
    if (!sr) {
      throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record '${storageKey}' not found`, 404);
    }

    // 3a. Reservation isolation check
    if (reservationIdentity) {
      if (reservationIdentity.observationId !== undefined && reservationIdentity.observationId !== null) {
        const obsId = sr.observationId !== undefined ? sr.observationId : sr.observation_id;
        if (obsId !== null && String(obsId) !== String(reservationIdentity.observationId)) {
          throw new AppError('STORAGE_RESERVATION_MISMATCH', `Reservation observationId mismatch for '${storageKey}'`, 403);
        }
      }
      if (reservationIdentity.reporterRef) {
        const repRef = sr.reporterRef !== undefined ? sr.reporterRef : sr.reporter_ref;
        if (repRef && repRef !== reservationIdentity.reporterRef) {
          throw new AppError('STORAGE_RESERVATION_MISMATCH', `Reservation reporterRef mismatch for '${storageKey}'`, 403);
        }
      }
    }

    // 3b. Storage record identity check
    if (storageRecordIdentity) {
      if (storageRecordIdentity.id && String(sr.id) !== String(storageRecordIdentity.id)) {
        throw new AppError('STORAGE_RECORD_MISMATCH', `Storage record ID mismatch for '${storageKey}'`, 403);
      }
      if (storageRecordIdentity.storageKey && sr.storageKey !== storageRecordIdentity.storageKey) {
        throw new AppError('STORAGE_RECORD_MISMATCH', `Storage record storageKey mismatch`, 403);
      }
    }

    // 3c. Fencing token check
    const currentFencingToken = Number(sr.fencingToken !== undefined ? sr.fencingToken : sr.fencing_token);
    if (currentFencingToken !== Number(fencingToken)) {
      throw new AppError(
        'STORAGE_OPERATION_FENCED',
        `Fencing token mismatch for '${storageKey}': current=${currentFencingToken}, expected=${fencingToken}`,
        409
      );
    }

    // 3d. Lease expiration check
    if (sr.leaseExpiresAt && new Date(sr.leaseExpiresAt).getTime() < Date.now()) {
      throw new AppError('STORAGE_OPERATION_FENCED', `Writer lease expired for '${storageKey}'`, 409);
    }

    // 3e. Claim ID check
    const currentClaimId = sr.claimId !== undefined ? sr.claimId : sr.claim_id;
    if (currentClaimId && currentClaimId !== claimId) {
      throw new AppError('STORAGE_OPERATION_FENCED', `Claim ID mismatch for '${storageKey}': current=${currentClaimId}, expected=${claimId}`, 409);
    }

    // 4. Active Reader Mutual Exclusion
    const resolvedImageId = imageId || await this._findImageId(storageKey);
    if (resolvedImageId) {
      const classRes = await this.query(
        `SELECT status FROM image_classifications WHERE image_id = $1 ORDER BY seq DESC LIMIT 1;`,
        [resolvedImageId]
      );
      if (classRes.rows.length > 0 && ActiveReaderStatuses.has(classRes.rows[0].status)) {
        throw new AppError(
          'ACTIVE_READER_CONFLICT',
          `Cannot ${operationType} '${storageKey}': active reader remains (status='${classRes.rows[0].status}')`,
          409
        );
      }
    }

    // 5. Trusted Writer Termination Verification
    const opGen = operationGeneration || `${claimId}:${fencingToken}`;
    let evidence = terminationEvidence;
    if (!evidence) {
      try {
        evidence = await this.confirmWriterTermination({
          operation: operationType,
          storageKey,
          claimId,
          imageId: resolvedImageId,
          fencingToken: Number(fencingToken),
          operationGeneration: opGen,
          expectedWorkerId: trustedWorkerId || sr.workerId || null,
          expectedJobId: trustedJobId || sr.jobId || null,
          expectedHostId: trustedHostId || sr.hostId || null,
          expectedCgroupId: trustedCgroupId || sr.cgroupId || null,
          trustedSupervisorId
        });
      } catch (termErr) {
        throw new AppError(
          'WRITER_TERMINATION_UNCONFIRMED',
          `Trusted writer termination verification failed: ${termErr.message}`,
          409
        );
      }
    }

    // 5a. Reject generic booleans and unstructured evidence
    if (!evidence || typeof evidence !== 'object' || evidence === true) {
      throw new AppError(
        'WRITER_TERMINATION_UNCONFIRMED',
        'Generic boolean or missing termination evidence rejected',
        409
      );
    }

    // 5b. Replay check
    if (evidence.evidenceId && this.consumedEvidenceIds && this.consumedEvidenceIds.has(evidence.evidenceId)) {
      throw new AppError(
        'WRITER_TERMINATION_UNCONFIRMED',
        `Replayed authorization evidence rejected (evidenceId='${evidence.evidenceId}')`,
        409
      );
    }

    // 5c. Identity checks
    if (trustedSupervisorId && evidence.supervisorId !== trustedSupervisorId) {
      throw new AppError('WRITER_TERMINATION_UNCONFIRMED', 'Supervisor identity mismatch in termination evidence', 409);
    }
    if (trustedHostId && evidence.hostId !== trustedHostId) {
      throw new AppError('WRITER_TERMINATION_UNCONFIRMED', 'Host identity mismatch in termination evidence', 409);
    }
    if (trustedCgroupId && evidence.cgroupId !== trustedCgroupId) {
      throw new AppError('WRITER_TERMINATION_UNCONFIRMED', 'Cgroup identity mismatch in termination evidence', 409);
    }
    if (trustedWorkerId && evidence.workerId !== trustedWorkerId) {
      throw new AppError('WRITER_TERMINATION_UNCONFIRMED', 'Worker identity mismatch in termination evidence', 409);
    }

    // 5d. Rigorous field matching
    const fieldsMatch =
      evidence.verified === true &&
      evidence.operation === operationType &&
      evidence.storageKey === storageKey &&
      evidence.claimId === claimId &&
      Number(evidence.fencingToken) === Number(fencingToken) &&
      evidence.operationGeneration === opGen &&
      evidence.terminationConfirmed === true &&
      evidence.descendantsTerminated === true &&
      evidence.evidenceBound === true &&
      typeof evidence.evidenceId === 'string' &&
      evidence.evidenceId.length > 0;

    if (!fieldsMatch) {
      throw new AppError(
        'WRITER_TERMINATION_UNCONFIRMED',
        'Termination evidence is missing, generic, stale, or not bound to this operation',
        409
      );
    }

    // Record evidence as consumed for replay protection
    if (!this.consumedEvidenceIds) {
      this.consumedEvidenceIds = new Set();
    }
    this.consumedEvidenceIds.add(evidence.evidenceId);

    return {
      authorized: true,
      storageRecord: sr,
      resolvedImageId,
      operationGeneration: opGen,
      volumeResult,
      uploadDir: effectiveUploadDir,
      evidence
    };
  }

  /**
   * Safely executes quarantine of a durable storage file during upload recovery.
   *
   * @param {object} params
   * @returns {Promise<{ quarantined: boolean, storageKey: string, destinationPath: string }>}
   */
  async executeDurableRecoveryQuarantine(params) {
    const auth = await this.authorizeDurableRecoveryMutation({
      ...params,
      operationType: params.operationType || 'UPLOAD_RECOVERY_QUARANTINE'
    });

    const uploadDir = auth.uploadDir;
    const targetTrashDir = params.quarantineDir || this.getTrashDir();
    if (!this.fs.existsSync(targetTrashDir)) {
      try {
        this.fs.mkdirSync(targetTrashDir, { recursive: true, mode: 0o700 });
      } catch {}
    }

    const sourcePath = path.join(uploadDir, params.storageKey);
    const quarantineFilename = `${params.storageKey}.quarantined.${Date.now()}`;
    const destinationPath = params.expectedDestinationPath || path.join(targetTrashDir, quarantineFilename);

    try {
      if (this.storageNative && typeof this.storageNative.quarantineStorageFile === 'function') {
        await this.storageNative.quarantineStorageFile({
          sourceDir: uploadDir,
          sourceName: params.storageKey,
          quarantineDir: path.dirname(destinationPath),
          quarantineName: path.basename(destinationPath),
          fsModule: this.fs.promises
        });
      } else {
        await this.fs.promises.rename(sourcePath, destinationPath);
      }
    } catch (fsErr) {
      await this._markReconciliationRequired(params.storageKey, `Recovery quarantine filesystem error: ${fsErr.message}`);
      throw new AppError('STORAGE_QUARANTINE_FAILED', `Failed to quarantine storage file: ${fsErr.message}`, 500);
    }

    try {
      await this.withTransaction(async (txClient) => {
        const updateSql = `
          UPDATE storage_records
          SET status = 'quarantined',
              quarantine_path = $1,
              updated_at = clock_timestamp()
          WHERE storage_key = $2 AND fencing_token = $3;
        `;
        const res = await txClient.query(updateSql, [destinationPath, params.storageKey, Number(params.fencingToken)]);
        if (res.rows.length === 0 && res.rowCount === 0) {
          throw new AppError('CONCURRENT_STATE_CONFLICT', 'Fencing token changed during recovery quarantine commit', 409);
        }
      });
    } catch (dbErr) {
      await this._markReconciliationRequired(params.storageKey, `Database commit failed after recovery quarantine: ${dbErr.message}`);
      throw new AppError('RECONCILIATION_REQUIRED', `File quarantined to disk but database update failed: ${dbErr.message}`, 500);
    }

    return {
      quarantined: true,
      storageKey: params.storageKey,
      destinationPath
    };
  }

  // ==========================================================================
  // HELPER METHODS
  // ==========================================================================

  /**
   * Central authorization boundary for every coordinator filesystem mutation.
   * The verifier must return structured evidence bound to this exact operation;
   * generic booleans and process-local state are never accepted.
   */
  async _authorizeFilesystemMutation({
    operation,
    storageKey,
    claimId,
    expectedFencingToken,
    operationGeneration,
    storageRecord,
    uploadDir,
    imageId = null
  }) {
    let volumeResult;
    try {
      volumeResult = await this.verifyVolumeIdentity(uploadDir);
    } catch (volumeErr) {
      throw new AppError(
        'VOLUME_UNAVAILABLE',
        `Storage volume identity verification failed for '${uploadDir}': ${volumeErr.message}`,
        503
      );
    }
    if (!volumeResult || volumeResult.verified !== true) {
      throw new AppError('VOLUME_UNAVAILABLE', 'Storage volume identity could not be verified', 503);
    }

    const resolvedImageId = imageId || await this._findImageId(storageKey);
    if (resolvedImageId) {
      const classRes = await this.query(
        `SELECT status FROM image_classifications WHERE image_id = $1 ORDER BY seq DESC LIMIT 1;`,
        [resolvedImageId]
      );
      if (classRes.rows.length > 0 && ActiveReaderStatuses.has(classRes.rows[0].status)) {
        throw new AppError(
          'ACTIVE_READER_CONFLICT',
          `Cannot ${operation} '${storageKey}': active reader remains (status='${classRes.rows[0].status}')`,
          409
        );
      }
    }

    if (!claimId || operationGeneration === null || operationGeneration === undefined) {
      throw new AppError(
        'WRITER_TERMINATION_UNCONFIRMED',
        'Filesystem mutation requires a claim-bound operation generation',
        409
      );
    }

    let evidence;
    try {
      evidence = await this.confirmWriterTermination({
        operation,
        storageKey,
        claimId,
        imageId: resolvedImageId,
        fencingToken: Number(expectedFencingToken),
        operationGeneration,
        expectedWorkerId: storageRecord.workerId || null,
        expectedJobId: storageRecord.jobId || null,
        expectedHostId: storageRecord.hostId || null,
        expectedCgroupId: storageRecord.cgroupId || null
      });
    } catch (terminationErr) {
      throw new AppError(
        'WRITER_TERMINATION_UNCONFIRMED',
        `Trusted writer termination verification failed: ${terminationErr.message}`,
        409
      );
    }

    const expected = {
      operation,
      storageKey,
      claimId,
      imageId: resolvedImageId,
      fencingToken: Number(expectedFencingToken),
      operationGeneration
    };
    const fieldsMatch = evidence && typeof evidence === 'object'
      && evidence.verified === true
      && evidence.operation === expected.operation
      && evidence.storageKey === expected.storageKey
      && evidence.claimId === expected.claimId
      && String(evidence.imageId) === String(expected.imageId)
      && Number(evidence.fencingToken) === expected.fencingToken
      && evidence.operationGeneration === expected.operationGeneration
      && evidence.terminationConfirmed === true
      && evidence.descendantsTerminated === true
      && evidence.evidenceBound === true
      && typeof evidence.evidenceId === 'string'
      && evidence.evidenceId.length > 0;
    if (!fieldsMatch) {
      throw new AppError(
        'WRITER_TERMINATION_UNCONFIRMED',
        'Termination evidence is missing, generic, stale, or not bound to this operation',
        409
      );
    }
  }

  async _findImageId(storageKey) {
    const imgLookup = await this.query(
      `SELECT id FROM observation_images WHERE storage_key = $1;`,
      [storageKey]
    );
    return imgLookup.rows.length > 0 ? imgLookup.rows[0].id : null;
  }

  /**
   * Fail-closed helper to transition a storage record to reconciliation_required.
   *
   * @param {string} storageKey
   * @param {string} errorReason
   */
  async _markReconciliationRequired(storageKey, errorReason) {
    if (!storageKey) return;
    try {
      await this.query(
        `UPDATE storage_records
         SET status = 'reconciliation_required',
             last_error = $1,
             recovery_attempt_count = recovery_attempt_count + 1,
             updated_at = clock_timestamp()
         WHERE storage_key = $2;`,
        [errorReason, storageKey]
      );
    } catch {
      // Best-effort database update
    }
  }
}

export const storageCoordinator = new StorageCoordinator();
export default storageCoordinator;

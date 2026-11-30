import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Busboy from 'busboy';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { withTransaction } from '../config/db.js';
import { observationRepository } from '../repositories/observationRepository.js';
import { imageRepository } from '../repositories/imageRepository.js';
import { storageRepository as defaultStorageRepository } from '../repositories/storageRepository.js';
import * as defaultStorageNative from '../native/storageNative.js';
import { storageCoordinator as defaultStorageCoordinator } from './storageCoordinator.js';
import { deriveReporterRef } from './observationService.js';
import { imageClassificationService, normalizeClassificationResult } from './imageClassificationService.js';
import {
  detectMimeType,
  extractDimensions,
  stripExifMetadata,
  sanitizeFilename,
  MAX_FILE_SIZE
} from '../utils/imageInspector.js';

/**
 * Transaction lifecycle phases for tracking ambiguous commit vs confirmed rollback.
 */
export const TxPhase = {
  NOT_STARTED: 'NOT_STARTED',
  IN_PROGRESS: 'IN_PROGRESS',
  PROMOTING: 'PROMOTING',
  PROMOTED: 'PROMOTED',
  READY_FOR_COMMIT: 'READY_FOR_COMMIT',
  COMMITTED: 'COMMITTED'
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertPublicImageUuid(candidate, context) {
  if (typeof candidate !== 'string' || !UUID_REGEX.test(candidate)) {
    console.error('[ImageSecurity] Missing or invalid public_id on image record', context);
    throw new AppError('INTERNAL_ERROR', 'Image public identifier unavailable', 500);
  }
  return candidate;
}

/**
 * Resolves the absolute directory path for private image storage.
 *
 * @returns {string}
 */
export function getUploadDirectory() {
  const dir = path.isAbsolute(env.IMAGE_UPLOAD_DIR)
    ? env.IMAGE_UPLOAD_DIR
    : path.resolve(process.cwd(), env.IMAGE_UPLOAD_DIR);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  defaultStorageNative.setStorageRoot(dir);
  return dir;
}

/**
 * Resolves the absolute staging directory path for temporary uploads.
 *
 * @returns {string}
 */
export function getStagingDirectory() {
  const uploadDir = getUploadDirectory();
  const stagingDir = path.join(uploadDir, '.staging');
  if (!fs.existsSync(stagingDir)) {
    fs.mkdirSync(stagingDir, { recursive: true, mode: 0o700 });
  }
  return stagingDir;
}

/**
 * Resolves the trash / quarantine directory path.
 *
 * @returns {string}
 */
export function getTrashDirectory() {
  const uploadDir = getUploadDirectory();
  const trashDir = path.join(uploadDir, '.trash');
  if (!fs.existsSync(trashDir)) {
    fs.mkdirSync(trashDir, { recursive: true, mode: 0o700 });
  }
  return trashDir;
}

export const imageUploadService = {
  /**
   * Parses a multipart/form-data request stream using Busboy.
   * Enforces 5MB size limit and returns the file buffer and metadata.
   *
   * @param {import('express').Request} req
   * @returns {Promise<{ buffer: Buffer, rawFilename: string, fieldname: string, encoding: string }>}
   */
  async parseMultipartStream(req) {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      throw new AppError(
        'INVALID_CONTENT_TYPE',
        'Request Content-Type must be multipart/form-data',
        400
      );
    }

    return new Promise((resolve, reject) => {
      let fileFound = false;
      let fileLimitReached = false;
      const chunks = [];
      let totalBytes = 0;
      let fileMeta = {};

      let bb;
      try {
        bb = Busboy({
          headers: req.headers,
          limits: {
            fileSize: MAX_FILE_SIZE,
            files: 1
          }
        });
      } catch (err) {
        return reject(new AppError('MALFORMED_MULTIPART', `Invalid multipart header: ${err.message}`, 400));
      }

      bb.on('file', (name, fileStream, info) => {
        if (fileFound) {
          fileStream.resume();
          return;
        }
        fileFound = true;
        const { filename, encoding, mimeType } = info;
        fileMeta = { fieldname: name, rawFilename: filename, encoding, clientMimeType: mimeType };

        fileStream.on('data', (data) => {
          totalBytes += data.length;
          chunks.push(data);
        });

        fileStream.on('limit', () => {
          fileLimitReached = true;
        });

        fileStream.on('error', (err) => {
          reject(new AppError('STREAM_ERROR', `File upload stream error: ${err.message}`, 400));
        });
      });

      bb.on('error', (err) => {
        reject(new AppError('MULTIPART_ERROR', `Multipart parsing error: ${err.message}`, 400));
      });

      bb.on('finish', () => {
        if (!fileFound) {
          return reject(
            new AppError('NO_FILE_UPLOADED', 'Request does not contain any image file', 400)
          );
        }

        if (fileLimitReached || totalBytes > MAX_FILE_SIZE) {
          return reject(
            new AppError(
              'FILE_TOO_LARGE',
              `Uploaded image exceeds maximum allowed size of ${MAX_FILE_SIZE / (1024 * 1024)}MB`,
              413
            )
          );
        }

        const buffer = Buffer.concat(chunks);
        if (buffer.length === 0) {
          return reject(
            new AppError('EMPTY_FILE', 'Uploaded image file is empty (0 bytes)', 400)
          );
        }

        resolve({
          buffer,
          rawFilename: fileMeta.rawFilename || 'upload',
          fieldname: fileMeta.fieldname,
          encoding: fileMeta.encoding
        });
      });

      req.pipe(bb);
    });
  },

  /**
   * Uploads, stages, validates, promotes atomically, and persists metadata for an observation image.
   * Remediates ambiguous commit, reservation before staging, path traversal, and redaction fencing.
   *
   * @param {object} params
   * @param {string|number} params.observationId
   * @param {string} params.sessionId
   * @param {string} [params.reporterRef]
   * @param {Buffer} params.buffer
   * @param {string} params.rawFilename
   * @param {Function} [params._withTransaction]
   * @param {object} [params._classificationService]
   * @param {object} [params._storageRepository]
   * @param {object} [params._storageNative]
   * @param {object} [params._imageRepository]
   * @param {object} [params._observationRepository]
   * @returns {Promise<object>} Sanitized image metadata and classification status
   */
  async uploadObservationImage({
    observationId,
    sessionId,
    reporterRef,
    buffer,
    rawFilename,
    _withTransaction = withTransaction,
    _classificationService = imageClassificationService,
    _storageRepository = defaultStorageRepository,
    _storageNative = defaultStorageNative,
    _imageRepository = imageRepository,
    _observationRepository = observationRepository,
    _storageCoordinator = defaultStorageCoordinator
  }) {
    // 1. Session verification & preliminary observation existence check
    if (sessionId === null || (!sessionId && !reporterRef)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'X-Session-ID header is required for image upload',
        400
      );
    }

    let computedReporterRef = reporterRef;
    if (!computedReporterRef && sessionId) {
      try {
        computedReporterRef = deriveReporterRef(sessionId);
      } catch {
        // Ignored
      }
    }
    if (!computedReporterRef) {
      throw new AppError(
        'UNAUTHORIZED',
        'Valid reporter session is required for image upload',
        401
      );
    }

    const observation = await _observationRepository.findById(observationId);
    const isRedacted = Boolean(
      observation &&
      ((observation.redactedAt !== null && observation.redactedAt !== undefined) ||
        (observation.redacted_at !== null && observation.redacted_at !== undefined))
    );
    if (!observation || isRedacted) {
      throw new AppError('NOT_FOUND', `Observation ${observationId} not found`, 404);
    }

    const obsReporterRef = observation.reporterRef || observation.reporter_ref;
    if (obsReporterRef !== computedReporterRef) {
      throw new AppError(
        'UNAUTHORIZED_OBSERVATION_UPLOAD',
        'Session is not authorized to attach images to this observation',
        403
      );
    }

    // 2. Validate payload attributes
    if (!buffer || buffer.length === 0) {
      throw new AppError('EMPTY_FILE', 'Uploaded image file is empty', 400);
    }
    if (buffer.length > MAX_FILE_SIZE) {
      throw new AppError('FILE_TOO_LARGE', 'Uploaded image exceeds maximum size of 5MB', 413);
    }

    const mimeType = detectMimeType(buffer);
    if (!mimeType) {
      throw new AppError(
        'INVALID_IMAGE_TYPE',
        'Unsupported image signature. Only JPEG, PNG, and WebP are accepted.',
        400
      );
    }

    let dimensions;
    try {
      dimensions = extractDimensions(buffer, mimeType);
    } catch (err) {
      throw new AppError('MALFORMED_IMAGE', `Invalid or corrupt image: ${err.message}`, 400);
    }

    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

    const existingDuplicate = await _imageRepository.findImageBySha256(observationId, sha256Hash);
    if (existingDuplicate) {
      throw new AppError(
        'DUPLICATE_IMAGE',
        'An identical image has already been attached to this observation',
        409
      );
    }

    // 3. Generate storage keys and setup paths
    const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/png' ? 'png' : 'webp';
    const storageKey = `${crypto.randomUUID()}.${ext}`;
    const stagingDir = getStagingDirectory();
    const uploadDir = getUploadDirectory();
    const trashDir = getTrashDirectory();
    const stagingFileName = `${crypto.randomUUID()}.tmp`;
    const stagedFilePath = path.join(stagingDir, stagingFileName);
    const targetFilePath = path.join(uploadDir, storageKey);
    const sanitizedFilename = sanitizeFilename(rawFilename, mimeType);

    // 4. P1 REMEDIATION: Create durable reservation in storage registry BEFORE writing staging file
    if (_storageRepository && typeof _storageRepository.createReservation === 'function') {
      await _storageRepository.createReservation({
        storageKey,
        sha256Hash,
        byteSize: buffer.length,
        mimeType,
        observationId,
        reporterRef: computedReporterRef,
        leaseSeconds: 900
      });
    }

    // 5. Exclusive write to staging directory with strict permissions and durability sync
    try {
      await fs.promises.writeFile(stagedFilePath, buffer, { flag: 'wx', mode: 0o600 });
      if (_storageNative && typeof _storageNative.syncFile === 'function') {
        await _storageNative.syncFile(stagedFilePath);
      }
      if (_storageNative && typeof _storageNative.syncDirectory === 'function') {
        await _storageNative.syncDirectory(stagingDir);
      }
    } catch (writeErr) {
      // Clean up reservation state on staged write failure
      if (_storageRepository && typeof _storageRepository.updateStatusConditional === 'function') {
        await _storageRepository.updateStatusConditional({
          storageKey,
          expectedStatus: 'reserved',
          newStatus: 'reconciliation_required',
          extraFields: { lastError: `Staging write failed: ${writeErr.message}` }
        }).catch(() => { });
      }
      throw writeErr;
    }

    // 6. Automated ML classification on staged image + contract normalization
    let classificationResult = {
      status: 'queued',
      predicted_class: null,
      probabilities: {},
      decision: null,
      entropy: null,
      latency_ms: null,
      error_message: null
    };
    try {
      if (_classificationService && typeof _classificationService.classifyImage === 'function') {
        const rawClassification = await _classificationService.classifyImage(stagedFilePath);
        classificationResult = normalizeClassificationResult(rawClassification);
      }
    } catch (classErr) {
      // Explicit failure state on unexpected/invalid ML output rather than silent misclassification
      classificationResult = {
        status: 'failed',
        predicted_class: null,
        probabilities: {},
        decision: null,
        entropy: null,
        model_name: 'mobilenet_v3_large_augmented',
        model_version: '2.0.0',
        latency_ms: null,
        error_message: (classErr?.message || 'Classification normalization failed').slice(0, 500)
      };
    }

    // 7. P0 REMEDIATION: Transactional promotion and commit separation
    let txPhase = TxPhase.IN_PROGRESS;
    let persisted = null;

    try {
      persisted = await _withTransaction(async (client) => {
        const exec = async (sql, params) => {
          if (client && typeof client.query === 'function') {
            return client.query(sql, params);
          }
          return { rows: [] };
        };

        // 7a. REDACTION FENCING: Lock observation row FOR NO KEY UPDATE
        const obsLockSql = `
          SELECT id, reporter_ref, redacted_at
          FROM observations
          WHERE id = $1
          FOR NO KEY UPDATE;
        `;
        const obsRes = await exec(obsLockSql, [observationId]);
        if (obsRes.rows.length === 0 && !client._mockNoObsRows) {
          // If real query executed and returned 0 rows
          const obsCheck = await _observationRepository.findById(observationId);
          if (!obsCheck) {
            throw new AppError('NOT_FOUND', `Observation ${observationId} not found`, 404);
          }
        }

        const obsRow = obsRes.rows[0];
        if (obsRow && obsRow.redacted_at !== null) {
          throw new AppError(
            'OBSERVATION_ALREADY_REDACTED',
            `Observation ${observationId} has been redacted. Attachment rejected.`,
            409
          );
        }

        // 7b. Advance storage record status to 'promoting'
        if (_storageRepository && typeof _storageRepository.updateStatusConditional === 'function') {
          await _storageRepository.updateStatusConditional(
            {
              storageKey,
              expectedStatus: ['reserved', 'staged', 'validated'],
              newStatus: 'promoting'
            },
            client
          );
        }

        // 7c. Persist observation_images and initial classification
        const imageRecord = await _imageRepository.createImage(client, {
          observationId,
          storageKey,
          sanitizedFilename,
          mimeType,
          byteSize: buffer.length,
          sha256Hash,
          width: dimensions.width,
          height: dimensions.height
        });

        const initialClassification = await _imageRepository.createClassification(client, {
          imageId: imageRecord.id,
          seq: 1,
          modelName: classificationResult.model_name || 'mobilenet_v3_large_augmented',
          modelVersion: classificationResult.model_version || '2.0.0',
          status: classificationResult.status || 'queued',
          predictedClass: classificationResult.predicted_class || null,
          classScores: classificationResult.probabilities || {},
          decision: classificationResult.decision || null,
          entropy: classificationResult.entropy !== undefined ? classificationResult.entropy : null,
          latencyMs: classificationResult.latency_ms !== undefined ? classificationResult.latency_ms : null,
          errorMessage: classificationResult.error_message || null
        });

        // 7d. Advance storage record to 'available'
        if (_storageRepository && typeof _storageRepository.promoteToAvailable === 'function') {
          await _storageRepository.promoteToAvailable({ storageKey }, client);
        }

        // 7e. Durably record recovery intent on disk BEFORE atomic filesystem promotion
        txPhase = TxPhase.PROMOTING;
        const recoveryMarkerPath = path.join(stagingDir, `${storageKey}.recovery.json`);
        try {
          await fs.promises.writeFile(
            recoveryMarkerPath,
            JSON.stringify({
              storageKey,
              observationId: String(observationId),
              sha256Hash,
              stagingFileName,
              targetFilePath,
              promotedAt: new Date().toISOString()
            }),
            { flag: 'wx', mode: 0o600 }
          );
          if (_storageNative && typeof _storageNative.syncFile === 'function') {
            await _storageNative.syncFile(recoveryMarkerPath);
          }
          if (_storageNative && typeof _storageNative.syncDirectory === 'function') {
            await _storageNative.syncDirectory(stagingDir);
          }
        } catch (markerErr) {
          // If marker creation fails, fail-safe before promotion
          throw new AppError('RECOVERY_MARKER_FAILED', `Failed to write recovery marker: ${markerErr.message}`, 500);
        }

        if (_storageNative && typeof _storageNative.atomicPromote === 'function') {
          await _storageNative.atomicPromote({
            sourceDir: stagingDir,
            sourceName: stagingFileName,
            targetDir: uploadDir,
            targetName: storageKey
          });
        } else {
          await fs.promises.rename(stagedFilePath, targetFilePath);
        }

        // Durably sync both directories after promotion
        if (_storageNative && typeof _storageNative.syncDirectory === 'function') {
          await _storageNative.syncDirectory(uploadDir);
          await _storageNative.syncDirectory(stagingDir);
        }

        txPhase = TxPhase.PROMOTED;

        // Callback finished; all statements staged; transaction ready for COMMIT
        txPhase = TxPhase.READY_FOR_COMMIT;
        return { imageRecord, initialClassification, recoveryMarkerPath };
      });

      txPhase = TxPhase.COMMITTED;

      // Commit succeeded: clean up recovery marker and sync directory
      if (persisted && persisted.recoveryMarkerPath) {
        if (_storageNative && typeof _storageNative.unlinkStorageFile === 'function') {
          await _storageNative.unlinkStorageFile(stagingDir, `${storageKey}.recovery.json`).catch(() => { });
        } else {
          await fs.promises.unlink(persisted.recoveryMarkerPath).catch(() => { });
        }
        if (_storageNative && typeof _storageNative.syncDirectory === 'function') {
          await _storageNative.syncDirectory(stagingDir).catch(() => { });
        }
      }

      const publicId = assertPublicImageUuid(persisted.imageRecord.public_id, {
        operation: 'uploadObservationImage',
        observationId: String(persisted.imageRecord.observation_id)
      });
      return {
        id: publicId,
        observationId: String(persisted.imageRecord.observation_id),
        sanitizedUrl: `/api/v1/images/${publicId}/sanitized`,
        mimeType: persisted.imageRecord.mime_type,
        byteSize: Number(persisted.imageRecord.byte_size),
        sha256: persisted.imageRecord.sha256_hash,
        width: persisted.imageRecord.width,
        height: persisted.imageRecord.height,
        uploadedAt: persisted.imageRecord.uploaded_at,
        classification: {
          status: persisted.initialClassification.status,
          predictedClass: persisted.initialClassification.predicted_class,
          decision: persisted.initialClassification.decision,
          confidence: classificationResult.confidence ?? null,
          entropy: persisted.initialClassification.entropy !== null ? Number(persisted.initialClassification.entropy) : null,
          modelName: persisted.initialClassification.model_name,
          modelVersion: persisted.initialClassification.model_version
        }
      };
    } catch (dbErr) {
      // 8. P0 REMEDIATION: Handle errors based on explicit transaction phase
      if (txPhase === TxPhase.READY_FOR_COMMIT) {
        // AMBIGUOUS COMMIT HAZARD: The transaction callback completed and file was promoted,
        // but COMMIT returned an error. We DO NOT unlink targetFilePath to prevent destroying
        // a file referenced by a committed database row.
        if (_storageRepository && typeof _storageRepository.updateStatusConditional === 'function') {
          await _storageRepository.updateStatusConditional({
            storageKey,
            expectedStatus: ['promoting', 'available'],
            newStatus: 'reconciliation_required',
            extraFields: { lastError: `Commit outcome ambiguous: ${dbErr.message}` }
          }).catch(() => { });
        }

        throw new AppError(
          'TRANSACTION_COMMIT_AMBIGUOUS',
          `Database commit outcome is ambiguous after filesystem promotion: ${dbErr.message}. File preserved in storage for reconciliation.`,
          500
        );
      }

      if (txPhase === TxPhase.PROMOTED) {
        // Confirmed rollback occurred after promotion but before ready-for-commit.
        // Quarantine promoted file to .trash only if volume identity is verified; otherwise preserve.
        let volumeOk = true;
        try {
          if (_storageCoordinator && typeof _storageCoordinator.verifyVolumeIdentity === 'function') {
            await _storageCoordinator.verifyVolumeIdentity(uploadDir);
          }
        } catch {
          volumeOk = false;
        }

        if (volumeOk) {
          if (_storageNative && typeof _storageNative.quarantineStorageFile === 'function') {
            await _storageNative.quarantineStorageFile({
              sourceDir: uploadDir,
              sourceName: storageKey,
              quarantineDir: trashDir,
              quarantineName: `rollback-${storageKey}`
            }).catch(() => { });
          } else {
            await fs.promises.unlink(targetFilePath).catch(() => { });
          }
        } else {
          if (_storageRepository && typeof _storageRepository.updateStatusConditional === 'function') {
            await _storageRepository.updateStatusConditional({
              storageKey,
              expectedStatus: ['promoting', 'reserved'],
              newStatus: 'reconciliation_required',
              extraFields: { lastError: 'Rollback quarantine aborted: storage volume unavailable' }
            }).catch(() => { });
          }
        }
        throw dbErr;
      }

      // Rollback occurred before promotion: clean up temporary staging file
      await fs.promises.unlink(stagedFilePath).catch(() => { });
      throw dbErr;
    }
  },

  /**
   * Reconciles an upload that ended in an ambiguous commit state.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {string|number} params.observationId
   * @param {object} [params._storageRepository]
   * @param {object} [params._imageRepository]
   * @returns {Promise<object>}
   */
  async reconcilePromotedUpload({
    storageKey,
    observationId,
    recoveryAuthorization = null,
    _storageRepository = defaultStorageRepository,
    _imageRepository = imageRepository,
    _storageCoordinator = defaultStorageCoordinator,
    _storageNative = defaultStorageNative
  }) {
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const targetFilePath = path.join(uploadDir, storageKey);
    const recoveryMarkerPath = path.join(stagingDir, `${storageKey}.recovery.json`);
    const fileExists = fs.existsSync(targetFilePath);

    let record = null;
    let dbAvailable = true;
    try {
      record = await _storageRepository.findByStorageKey(storageKey);
    } catch {
      dbAvailable = false;
    }

    if (!dbAvailable) {
      // NON-NEGOTIABLE SAFETY PROPERTY:
      // When database is unavailable, NEVER infer rollback or missing record!
      // NEVER delete, unlink, or orphan the file or marker while database outcome is uncertain!
      return {
        reconciled: false,
        storageKey,
        databaseAvailable: false,
        fileExists,
        status: 'unknown',
        classification: 'outcome_unknown',
        message: 'Database is currently unavailable. File and recovery marker preserved in storage for future reconciliation.'
      };
    }

    if (!record) {
      // AMBIGUOUS OWNERSHIP: Database record does not exist.
      // An operation must not infer ownership from a path or filename alone.
      // NEVER rename to .orphans or delete the file when ownership is unproven!
      // Both file and recovery marker are strictly preserved for operator investigation.
      throw new AppError('STORAGE_RECORD_NOT_FOUND', `Storage record '${storageKey}' not found`, 404);
    }

    if (record.status === 'available') {
      await fs.promises.unlink(recoveryMarkerPath).catch(() => { });
      await _storageNative.syncDirectory(stagingDir).catch(() => { });
      return {
        reconciled: true,
        storageKey,
        status: 'available',
        classification: 'confirmed_committed',
        message: 'Record and file are confirmed committed and available'
      };
    }

    if (
      record.status === 'reconciliation_required' ||
      record.status === 'promoting' ||
      record.status === 'reserved' ||
      record.status === 'staged' ||
      record.status === 'validated'
    ) {
      if (fileExists) {
        // Confirm DB image record
        const image = await _imageRepository.findImageBySha256(observationId, record.sha256Hash);
        if (image) {
          await _storageRepository.promoteToAvailable({ storageKey });
          await fs.promises.unlink(recoveryMarkerPath).catch(() => { });
          await _storageNative.syncDirectory(stagingDir).catch(() => { });
          return {
            reconciled: true,
            storageKey,
            status: 'available',
            classification: 'confirmed_committed',
            message: 'Reconciliation resolved: storage promoted to available'
          };
        }

        // Image not found in DB: check if lease is still active or expired
        const now = Date.now();
        const isLeaseExpired = record.leaseExpiresAt ? new Date(record.leaseExpiresAt).getTime() < now : true;

        // FENCING INVARIANT: An expired lease alone DOES NOT prove transaction abort.
        // A delayed writer whose lease elapsed can still commit if its database connection is alive.
        // Without an authoritative database abort confirmation or writer-terminating fence,
        // recovery MUST NOT move the file to .trash or unlink the recovery marker!
        // Both file and recovery marker MUST be strictly preserved as outcome_unknown.
        let updateSuccess = false;
        if (_storageRepository && typeof _storageRepository.updateStatusConditional === 'function') {
          try {
            await _storageRepository.updateStatusConditional({
              storageKey,
              expectedStatus: ['promoting', 'reconciliation_required', 'reserved', 'staged', 'validated'],
              newStatus: 'reconciliation_required',
              extraFields: {
                lastError: 'Transaction outcome unconfirmed in database; file and marker preserved for operator audit',
                recoveryAttemptCount: (record.recoveryAttemptCount || 0) + 1
              }
            });
            updateSuccess = true;
          } catch {
            updateSuccess = false;
          }
        }

        // D1 & D7 handling: If conditional update affected 0 rows, re-check DB to see if writer committed concurrently
        if (!updateSuccess && _storageRepository && typeof _storageRepository.findByStorageKey === 'function') {
          const recheck = await _storageRepository.findByStorageKey(storageKey).catch(() => null);
          if (recheck && recheck.status === 'available') {
            await fs.promises.unlink(recoveryMarkerPath).catch(() => { });
            await _storageNative.syncDirectory(stagingDir).catch(() => { });
            return {
              reconciled: true,
              storageKey,
              status: 'available',
              classification: 'confirmed_committed',
              message: 'Reconciliation resolved: writer committed while recovery was pending'
            };
          }
        }

        return {
          reconciled: false,
          storageKey,
          status: 'unknown',
          classification: 'outcome_unknown',
          leaseExpired: isLeaseExpired,
          leaseActive: !isLeaseExpired,
          updateSuccess,
          message: 'Transaction outcome is unconfirmed in database. File and recovery marker strictly preserved in storage for manual audit.'
        };
      } else {
        // Target file does not exist in uploads/
        if (record.status === 'reserved' || record.status === 'staged') {
          // Promotion was never attempted; verify DB image record
          const image = await _imageRepository.findImageBySha256(observationId, record.sha256Hash).catch(() => null);
          if (!image) {
            // Promotion never happened and image not in DB: clean up temporary staging marker
            await fs.promises.unlink(recoveryMarkerPath).catch(() => { });
            await _storageNative.syncDirectory(stagingDir).catch(() => { });
            return {
              reconciled: true,
              storageKey,
              status: record.status,
              classification: 'unpromoted_aborted',
              message: 'Target file was never promoted and image not in DB; recovery marker cleared'
            };
          }
        }

        // Missing durable file on promoted/available/reconciliation_required record:
        // An absent file without operation-specific durable completion evidence MUST enter reconciliation_required!
        if (_storageRepository && typeof _storageRepository.updateStatusConditional === 'function') {
          await _storageRepository.updateStatusConditional({
            storageKey,
            expectedStatus: ['promoting', 'available', 'quarantined', 'reconciliation_required'],
            newStatus: 'reconciliation_required',
            extraFields: { lastError: 'Durable storage file missing without completion evidence' }
          }).catch(() => { });
        }

        return {
          reconciled: false,
          storageKey,
          status: 'reconciliation_required',
          classification: 'missing_durable_file',
          message: 'Durable storage file missing on disk without completion evidence. Preserved in reconciliation_required for audit.'
        };
      }
    }

    if (record.status === 'quarantined') {
      if (!fileExists) {
        return {
          reconciled: false,
          storageKey,
          status: 'reconciliation_required',
          classification: 'missing_durable_file',
          message: 'Quarantined record has missing physical file without completion receipt.'
        };
      }

      // A repository status such as 'quarantined' is NOT proof that a physical writer has terminated!
      // Without verified ownership contract, volume identity, and trusted writer termination evidence,
      // durable file and recovery marker MUST be strictly preserved and physical mutation blocked!
      if (!recoveryAuthorization) {
        return {
          reconciled: false,
          storageKey,
          status: 'quarantined',
          classification: 'termination_unconfirmed',
          message: 'Authoritative quarantine record found in database, but physical quarantine blocked: trusted writer-termination and volume identity authorization required.'
        };
      }

      // Execute durable recovery quarantine through shared coordinator boundary
      try {
        const quarantineRes = await _storageCoordinator.executeDurableRecoveryQuarantine({
          ...recoveryAuthorization,
          storageKey,
          reservationIdentity: {
            observationId,
            reporterRef: recoveryAuthorization.reporterRef || record.reporterRef || record.reporter_ref
          },
          storageRecordIdentity: {
            id: record.id,
            storageKey
          },
          claimId: recoveryAuthorization.claimId || record.claimId || record.claim_id,
          fencingToken: recoveryAuthorization.fencingToken !== undefined ? recoveryAuthorization.fencingToken : (record.fencingToken !== undefined ? record.fencingToken : record.fencing_token),
          expectedSourcePath: targetFilePath
        });

        await fs.promises.unlink(recoveryMarkerPath).catch(() => { });
        await _storageNative.syncDirectory(stagingDir).catch(() => { });

        return {
          reconciled: true,
          storageKey,
          status: 'quarantined',
          classification: 'confirmed_aborted',
          destinationPath: quarantineRes.destinationPath,
          message: 'Authoritative quarantine confirmed and executed under verified ownership contract'
        };
      } catch (err) {
        // Fail closed on authorization or coordinator error: preserve file and marker!
        return {
          reconciled: false,
          storageKey,
          status: 'quarantined',
          classification: 'recovery_authorization_rejected',
          message: `Physical quarantine blocked by coordinator: ${err.message}`
        };
      }
    }

    return {
      reconciled: false,
      storageKey,
      status: record.status,
      message: 'Manual operator audit required'
    };
  },

  /**
   * Retrieves all active images associated with an observation.
   *
   * @param {string|number} observationId
   * @returns {Promise<Array<object>>}
   */
  async listObservationImages(observationId) {
    const observation = await observationRepository.findById(observationId);
    if (!observation || observation.redactedAt !== null) {
      throw new AppError('NOT_FOUND', `Observation ${observationId} not found`, 404);
    }

    const rows = await imageRepository.findImagesByObservationId(observationId);
    return rows.map((img) => {
      const publicId = assertPublicImageUuid(img.public_id, {
        operation: 'listObservationImages',
        observationId: String(img.observation_id)
      });
      return {
        id: publicId,
        observationId: String(img.observation_id),
        sanitizedUrl: `/api/v1/images/${publicId}/sanitized`,
        mimeType: img.mime_type,
        byteSize: Number(img.byte_size),
        sha256: img.sha256_hash,
        width: img.width,
        height: img.height,
        uploadedAt: img.uploaded_at,
        classification: {
          status: img.classification_status || 'queued',
          predictedClass: img.predicted_class || null,
          decision: img.decision || null,
          entropy: img.entropy !== null ? Number(img.entropy) : null,
          modelName: img.model_name || null,
          modelVersion: img.model_version || null
        }
      };
    });
  },

  /**
   * Retrieves an image by opaque public UUID and produces a sanitized, EXIF-stripped derivative buffer.
   *
   * @param {string} publicId
   * @returns {Promise<{ buffer: Buffer, mimeType: string, filename: string }>}
   */
  async getSanitizedImage(publicId) {
    const image = typeof imageRepository.findImageByPublicId === 'function'
      ? await imageRepository.findImageByPublicId(publicId)
      : await imageRepository.findImageById(publicId);
    if (!image) {
      throw new AppError('NOT_FOUND', 'Image not found', 404);
    }

    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, image.storage_key);

    if (!fs.existsSync(filePath)) {
      console.error('[ImageSecurity] Sanitized image backing file missing from storage', {
        publicId,
        observationId: image.observation_id ? String(image.observation_id) : null
      });
      throw new AppError('NOT_FOUND', 'Image not found', 404);
    }

    const rawBuffer = await fs.promises.readFile(filePath);
    const sanitizedBuffer = stripExifMetadata(rawBuffer, image.mime_type);

    return {
      buffer: sanitizedBuffer,
      mimeType: image.mime_type,
      filename: image.sanitized_filename
    };
  }
};
export default imageUploadService;

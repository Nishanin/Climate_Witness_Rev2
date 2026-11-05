import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Busboy from 'busboy';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { withTransaction } from '../config/db.js';
import { observationRepository } from '../repositories/observationRepository.js';
import { imageRepository } from '../repositories/imageRepository.js';
import { deriveReporterRef } from './observationService.js';
import { imageClassificationService } from './imageClassificationService.js';
import {
  detectMimeType,
  extractDimensions,
  stripExifMetadata,
  sanitizeFilename,
  MAX_FILE_SIZE
} from '../utils/imageInspector.js';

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
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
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
          // Drain extra files without processing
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
   * Uploads, validates, stores privately, and persists metadata for an observation image.
   *
   * @param {object} params
   * @param {string|number} params.observationId
   * @param {string} params.sessionId
   * @param {Buffer} params.buffer
   * @param {string} params.rawFilename
   * @param {Function} [params._withTransaction]
   * @param {object} [params._classificationService]
   * @returns {Promise<object>} Sanitized image metadata and classification status
   */
  async uploadObservationImage({
    observationId,
    sessionId,
    buffer,
    rawFilename,
    _withTransaction = withTransaction,
    _classificationService = imageClassificationService
  }) {
    // 1. Session verification & observation ownership check
    if (!sessionId) {
      throw new AppError(
        'VALIDATION_ERROR',
        'X-Session-ID header is required for image upload',
        400
      );
    }

    const computedReporterRef = deriveReporterRef(sessionId);

    // Look up observation
    const observation = await observationRepository.findById(observationId);
    if (!observation) {
      throw new AppError('NOT_FOUND', `Observation ${observationId} not found`, 404);
    }

    // Verify ownership: session HMAC must match observation reporter_ref
    const obsReporterRef = observation.reporterRef || observation.reporter_ref;
    if (obsReporterRef !== computedReporterRef) {
      throw new AppError(
        'UNAUTHORIZED_OBSERVATION_UPLOAD',
        'Session is not authorized to attach images to this observation',
        403
      );
    }

    // 2. Validate file size
    if (!buffer || buffer.length === 0) {
      throw new AppError('EMPTY_FILE', 'Uploaded image file is empty', 400);
    }
    if (buffer.length > MAX_FILE_SIZE) {
      throw new AppError('FILE_TOO_LARGE', 'Uploaded image exceeds maximum size of 5MB', 413);
    }

    // 3. Inspect magic bytes (detect real MIME type)
    const mimeType = detectMimeType(buffer);
    if (!mimeType) {
      throw new AppError(
        'INVALID_IMAGE_TYPE',
        'Unsupported image signature. Only JPEG, PNG, and WebP are accepted.',
        400
      );
    }

    // 4. Decode dimensions and verify integrity
    let dimensions;
    try {
      dimensions = extractDimensions(buffer, mimeType);
    } catch (err) {
      throw new AppError('MALFORMED_IMAGE', `Invalid or corrupt image: ${err.message}`, 400);
    }

    // 5. Compute SHA-256 hash
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

    // 6. Check for duplicate image attached to this observation
    const existingDuplicate = await imageRepository.findImageBySha256(observationId, sha256Hash);
    if (existingDuplicate) {
      throw new AppError(
        'DUPLICATE_IMAGE',
        'An identical image has already been attached to this observation',
        409
      );
    }

    // 7. Generate UUID storage key and determine filesystem target
    const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/png' ? 'png' : 'webp';
    const storageKey = `${crypto.randomUUID()}.${ext}`;
    const uploadDir = getUploadDirectory();
    const targetFilePath = path.join(uploadDir, storageKey);

    // 8. Sanitize client filename
    const sanitizedFilename = sanitizeFilename(rawFilename, mimeType);

    // 9. Write original file to private storage
    await fs.promises.writeFile(targetFilePath, buffer);

    // 9b. Trigger automated ML classification on stored image
    let classificationResult = { status: 'queued', predicted_class: null, probabilities: {}, decision: null, entropy: null, latency_ms: null };
    try {
      if (_classificationService && typeof _classificationService.classifyImage === 'function') {
        classificationResult = await _classificationService.classifyImage(targetFilePath);
      }
    } catch {
      // Fallback preserves queued state on any unexpected error
    }

    // 10. Persist metadata in database transactionally
    try {
      const persisted = await _withTransaction(async (client) => {
        const imageRecord = await imageRepository.createImage(client, {
          observationId,
          storageKey,
          sanitizedFilename,
          mimeType,
          byteSize: buffer.length,
          sha256Hash,
          width: dimensions.width,
          height: dimensions.height
        });

        const initialClassification = await imageRepository.createClassification(client, {
          imageId: imageRecord.id,
          seq: 1,
          modelName: classificationResult.model_name || 'mobilenet_v3_large_augmented',
          modelVersion: classificationResult.model_version || '2.0.0',
          status: classificationResult.status || 'queued',
          predictedClass: classificationResult.predicted_class || null,
          classScores: classificationResult.probabilities || {},
          decision: classificationResult.decision || null,
          entropy: classificationResult.entropy !== undefined ? classificationResult.entropy : null,
          latencyMs: classificationResult.latency_ms !== undefined ? classificationResult.latency_ms : null
        });

        return { imageRecord, initialClassification };
      });

      return {
        id: String(persisted.imageRecord.id),
        observationId: String(persisted.imageRecord.observation_id),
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
      // Clean up orphaned file on filesystem if DB fails
      await fs.promises.unlink(targetFilePath).catch(() => {});
      throw dbErr;
    }
  },

  /**
   * Retrieves all active images associated with an observation.
   *
   * @param {string|number} observationId
   * @returns {Promise<Array<object>>}
   */
  async listObservationImages(observationId) {
    const observation = await observationRepository.findById(observationId);
    if (!observation) {
      throw new AppError('NOT_FOUND', `Observation ${observationId} not found`, 404);
    }

    const rows = await imageRepository.findImagesByObservationId(observationId);
    return rows.map((img) => ({
      id: String(img.id),
      observationId: String(img.observation_id),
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
    }));
  },

  /**
   * Retrieves an image and produces a sanitized, EXIF-stripped derivative buffer.
   *
   * @param {string|number} imageId
   * @returns {Promise<{ buffer: Buffer, mimeType: string, filename: string }>}
   */
  async getSanitizedImage(imageId) {
    const image = await imageRepository.findImageById(imageId);
    if (!image) {
      throw new AppError('NOT_FOUND', `Image ${imageId} not found`, 404);
    }

    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, image.storage_key);

    if (!fs.existsSync(filePath)) {
      throw new AppError('STORAGE_ERROR', 'Underlying image file not found in storage', 500);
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

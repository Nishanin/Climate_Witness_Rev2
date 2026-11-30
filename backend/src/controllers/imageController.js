import crypto from 'node:crypto';
import { imageUploadService } from '../services/imageUploadService.js';
import { capabilityService } from '../services/capabilityService.js';
import { storageRepository } from '../repositories/storageRepository.js';
import { AppError } from '../middleware/errorHandler.js';
import { deriveReporterRef } from '../services/observationService.js';

export const imageController = {
  /**
   * POST /api/v1/observations/:id/images
   * Uploads and attaches an image to an existing observation.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async uploadImage(req, res, next) {
    try {
      const observationId = req.params.id;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'Observation ID is required in URL path', 400);
      }

      const reporterRef = req.reporterRef || (req.headers['x-session-id'] ? deriveReporterRef(req.headers['x-session-id']) : null);
      if (!reporterRef) {
        throw new AppError(
          'UNAUTHORIZED',
          'Valid reporter session is required for observation image upload',
          401
        );
      }

      // 1. Stream parse the multipart payload
      const { buffer, rawFilename } = await imageUploadService.parseMultipartStream(req);

      // 2. Validate, store privately, and register metadata
      const result = await imageUploadService.uploadObservationImage({
        observationId,
        sessionId: req.headers['x-session-id'],
        reporterRef,
        buffer,
        rawFilename
      });

      return res
        .status(201)
        .set('Location', `/api/v1/observations/${observationId}/images`)
        .json({ data: result });
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /api/v1/observations/:id/capabilities
   * Issues an asynchronous/offline attachment capability token.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async issueCapability(req, res, next) {
    try {
      const observationId = req.params.id;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'Observation ID is required in URL path', 400);
      }

      const reporterRef = req.reporterRef || (req.headers['x-session-id'] ? deriveReporterRef(req.headers['x-session-id']) : null);
      if (!reporterRef) {
        throw new AppError(
          'UNAUTHORIZED',
          'Valid reporter session is required to issue attachment capability',
          401
        );
      }

      const leaseSeconds = req.body?.leaseSeconds ? Number(req.body.leaseSeconds) : 900;
      const idempotencyKey = req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || null;
      const storageKey = req.body?.storageKey || `${crypto.randomUUID()}.jpg`;
      const sha256Hash = req.body?.sha256Hash || crypto.createHash('sha256').update(storageKey).digest('hex');
      const byteSize = req.body?.byteSize ? Number(req.body.byteSize) : 1024;
      const mimeType = req.body?.mimeType || 'image/jpeg';

      // Ensure storage reservation exists in storage_records to satisfy FK constraint
      try {
        await storageRepository.createReservation({
          storageKey,
          sha256Hash,
          byteSize,
          mimeType,
          observationId,
          reporterRef,
          leaseSeconds
        });
      } catch (resErr) {
        if (resErr.code !== '23505') throw resErr;
      }

      const result = await capabilityService.issueCapability({
        observationId,
        reporterRef,
        storageKey,
        leaseSeconds,
        idempotencyKey
      });

      return res.status(201).json({
        data: result
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /api/v1/observations/:id/reconcile-image
   * Reconciles an asynchronous/offline image attachment via OAC capability token.
   * Enforces header-based transport (X-Attachment-Capability) and prevents token logging.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async reconcileImage(req, res, next) {
    try {
      const observationId = req.params.id;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'Observation ID is required in URL path', 400);
      }

      // Prefer header-based transport; reject raw token in request body
      const rawCapabilityHeader = req.headers['x-attachment-capability'] ||
        (req.headers['authorization']?.startsWith('Bearer ') ? req.headers['authorization'].slice(7) : null);

      if (!rawCapabilityHeader) {
        if (req.body?.capabilityToken || req.body?.token) {
          throw new AppError(
            'INSECURE_CAPABILITY_TRANSPORT',
            'Capability token must be supplied in X-Attachment-Capability header, not in request body',
            400
          );
        }
        throw new AppError(
          'MISSING_CAPABILITY_TOKEN',
          'X-Attachment-Capability header is required for attachment reconciliation',
          400
        );
      }

      const capabilityId = req.headers['x-capability-id'] || null;
      const idempotencyKey = req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || null;
      const reporterRef = req.reporterRef || (req.headers['x-session-id'] ? deriveReporterRef(req.headers['x-session-id']) : null);
      const storageKey = req.body?.storageKey || null;
      if (req.body?.storageKey !== undefined && req.body?.storageKey !== null && (typeof req.body.storageKey !== 'string' || req.body.storageKey.trim() === '')) {
        throw new AppError('VALIDATION_ERROR', 'storageKey if provided must be a non-empty string', 400);
      }

      const result = await capabilityService.reconcileAttachment({
        observationId,
        capabilityId,
        rawToken: String(rawCapabilityHeader),
        reporterRef,
        storageKey,
        idempotencyKey,
        attachmentMetadata: req.body?.metadata || {}
      });

      return res.status(200).json({
        data: result
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/observations/:id/images
   * Lists all sanitized image metadata attached to an observation.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async listImages(req, res, next) {
    try {
      const observationId = req.params.id;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'Observation ID is required in URL path', 400);
      }

      const images = await imageUploadService.listObservationImages(observationId);

      return res.status(200).json({
        data: images,
        meta: {
          count: images.length
        }
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/images/:imageId/sanitized
   * Serves an EXIF-stripped sanitized derivative of the image for secure viewing.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async getSanitizedImage(req, res, next) {
    try {
      const imageId = req.params.imageId;
      if (!imageId) {
        throw new AppError('NOT_FOUND', 'Image not found', 404);
      }

      const { buffer, mimeType, filename } = await imageUploadService.getSanitizedImage(imageId);

      res.set({
        'Content-Type': mimeType,
        'Content-Length': buffer.length,
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-transform, max-age=3600'
      });

      return res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  }
};
export default imageController;

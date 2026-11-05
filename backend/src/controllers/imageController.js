import { imageUploadService } from '../services/imageUploadService.js';
import { AppError } from '../middleware/errorHandler.js';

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

      const sessionId = req.headers['x-session-id'];
      if (!sessionId) {
        throw new AppError(
          'VALIDATION_ERROR',
          'X-Session-ID header is required for observation image upload',
          400
        );
      }

      // 1. Stream parse the multipart payload
      const { buffer, rawFilename } = await imageUploadService.parseMultipartStream(req);

      // 2. Validate, store privately, and register metadata
      const result = await imageUploadService.uploadObservationImage({
        observationId,
        sessionId,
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
        throw new AppError('VALIDATION_ERROR', 'Image ID is required in URL path', 400);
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


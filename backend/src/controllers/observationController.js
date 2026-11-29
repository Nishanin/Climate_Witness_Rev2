import { observationService, deriveReporterRef } from '../services/observationService.js';
import {
  observationHeadersSchema,
  createObservationSchema,
  buildCreateObservationSchema,
  getObservationsQuerySchema
} from '../validators/observationValidator.js';
import { AppError } from '../middleware/errorHandler.js';

export const observationController = {
  /**
   * POST /api/v1/observations
   * Submits a citizen ground observation with idempotency, structural assessment,
   * unified authoritative reference time, and single-transaction persistence.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async createObservation(req, res, next) {
    try {
      // 0. Capture authoritative request reference time at the very start
      const receivedAt = new Date();

      // 1. Strict Content-Type check
      if (!req.is('application/json')) {
        throw new AppError(
          'INVALID_CONTENT_TYPE',
          'Request Content-Type must be application/json',
          400
        );
      }

      // 2. Validate mandatory UUID headers
      const headers = observationHeadersSchema.parse(req.headers);

      // Resolve reporter identity from server session or fallback
      const reporterRef = req.reporterRef || (headers['x-session-id'] ? deriveReporterRef(headers['x-session-id']) : null);
      if (!reporterRef) {
        throw new AppError('UNAUTHORIZED', 'Valid reporter session is required', 401);
      }

      // Validate request payload against the authoritative reference time
      const payload = buildCreateObservationSchema(receivedAt).parse(req.body);

      // Delegate to observation service with unified receivedAt and reporterRef
      const { isReplay, observation } = await observationService.createObservation(
        payload,
        headers,
        receivedAt,
        reporterRef
      );

      // 5. Response headers and status mapping
      if (isReplay) {
        return res
          .status(200)
          .set('Idempotent-Replay', 'true')
          .json({ data: observation });
      }

      return res
        .status(201)
        .set('Location', `/api/v1/observations/${observation.id}`)
        .json({ data: observation });
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/observations
   * Lists observations supporting historical replay cutoff (asOf), spatial bbox filtering,
   * and cursor-based pagination.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async listObservations(req, res, next) {
    try {
      const query = getObservationsQuerySchema.parse(req.query);
      const result = await observationService.listObservations(query, {
        callerReporterRef: req.reporterRef || null,
        isAdmin: Boolean(req.user && req.user.role === 'admin')
      });

      return res.status(200).json({
        data: result.items,
        meta: result.meta
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/observations/:observationId
   * Retrieves a single observation by string ID.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async getObservation(req, res, next) {
    try {
      const { observationId } = req.params;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'observationId is required', 400);
      }

      const accessContext = {
        callerReporterRef: req.reporterRef || null,
        isAdmin: Boolean(req.user && req.user.role === 'admin')
      };
      const observation = await observationService.getObservation(observationId, accessContext);
      return res.status(200).json({
        data: observation
      });
    } catch (err) {
      next(err);
    }
  },
  /**
   * PATCH /api/v1/observations/:observationId
   * Updates an observation description with authorization check.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async updateObservation(req, res, next) {
    try {
      const { observationId } = req.params;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'observationId is required', 400);
      }

      const { description } = req.body || {};
      if (description !== undefined && typeof description === 'string' && description.length > 2000) {
        throw new AppError('VALIDATION_ERROR', 'Description cannot exceed 2000 characters', 400);
      }

      const isAdmin = Boolean(req.user && req.user.role === 'admin');
      const callerRef = req.reporterRef || req.headers['x-session-id'] || null;

      const updated = await observationService.updateObservation(observationId, { description }, callerRef, isAdmin);

      return res.status(200).json({
        data: updated
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * DELETE /api/v1/observations/:observationId
   * Soft-deletes (redacts) an observation with authorization check.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async deleteObservation(req, res, next) {
    try {
      const { observationId } = req.params;
      if (!observationId) {
        throw new AppError('VALIDATION_ERROR', 'observationId is required', 400);
      }

      const isAdmin = Boolean(req.user && req.user.role === 'admin');
      const callerRef = req.reporterRef || req.headers['x-session-id'] || null;

      const result = await observationService.deleteObservation(observationId, callerRef, isAdmin);

      return res.status(200).json({
        data: result
      });
    } catch (err) {
      next(err);
    }
  }
};

export default observationController;


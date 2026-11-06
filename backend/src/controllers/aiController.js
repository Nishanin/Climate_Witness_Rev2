/**
 * CLIMORA — AI Controller (Nugen Inference)
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 */

import { nugenInferenceService } from '../services/nugen/nugenInferenceService.js';
import { interpretReportSchema } from '../validators/aiValidator.js';
import { observationRepository } from '../repositories/observationRepository.js';

export const aiController = {
  /**
   * POST /api/v1/ai/interpret-report
   * Interprets citizen observation text into structured environmental facts.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async interpretReport(req, res, next) {
    try {
      const payload = interpretReportSchema.parse(req.body);

      // If observationId is provided, verify existence
      if (payload.observationId && observationRepository) {
        try {
          const obs = await observationRepository.findObservationById(payload.observationId);
          // If description was empty or omitted from body, adopt observation's stored description
          if (!payload.description && obs?.description) {
            payload.description = obs.description;
          }
        } catch {
          // Non-blocking: proceed with caller's explicit description
        }
      }

      const result = await nugenInferenceService.interpretObservationText(payload.description, {
        observationId: payload.observationId
      });

      return res.status(200).json({
        data: result
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/ai/status
   * Reports Nugen service availability and aligned model status.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async getStatus(req, res, next) {
    try {
      const status = nugenInferenceService.getStatus();
      return res.status(200).json({
        data: status
      });
    } catch (err) {
      next(err);
    }
  }
};

export default aiController;

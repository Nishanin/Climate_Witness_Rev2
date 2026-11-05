/**
 * CLIMORA — Milestone 4: Hazard Assessment Controller
 */

import { hazardAssessmentService } from '../services/hazard/hazardAssessmentService.js';
import { hazardRepository } from '../repositories/hazardRepository.js';
import { listHazardAssessmentsQuerySchema, getUnitHazardQuerySchema } from '../validators/hazardValidator.js';
import { AppError } from '../middleware/errorHandler.js';

export const hazardController = {
  /**
   * GET /api/v1/hazards/assessments
   * Returns unsafe-area assessments for a study area in JSON or GeoJSON format.
   */
  async listAssessments(req, res, next) {
    try {
      const query = listHazardAssessmentsQuerySchema.parse(req.query);

      const result = await hazardAssessmentService.getStudyAreaAssessments(query.studyAreaId, {
        limit: query.limit,
        offset: query.offset,
        bbox: query.bbox,
        asOf: query.asOf,
        format: query.format,
        activeOnly: query.activeOnly
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/hazards/areas/:areaId/assessment
   * Alias returning study-area assessments (convenient for area-scoped frontend clients).
   */
  async getStudyAreaAssessment(req, res, next) {
    try {
      const areaId = req.params.areaId;
      const query = listHazardAssessmentsQuerySchema.parse({
        ...req.query,
        studyAreaId: areaId
      });

      const result = await hazardAssessmentService.getStudyAreaAssessments(areaId, {
        limit: query.limit,
        offset: query.offset,
        bbox: query.bbox,
        asOf: query.asOf,
        format: query.format,
        activeOnly: query.activeOnly
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/hazards/areas/:areaId/spatial-units/:unitId
   * Returns single spatial unit hazard assessment with full evidence links.
   */
  async getSpatialUnitAssessment(req, res, next) {
    try {
      const { areaId, unitId } = req.params;
      const query = getUnitHazardQuerySchema.parse(req.query);

      const result = await hazardAssessmentService.getSpatialUnitAssessment(areaId, unitId, {
        asOf: query.asOf
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/hazards/assessments/:id
   * Retrieves single historical assessment record from hazard_assessments table by ID.
   */
  async getAssessmentById(req, res, next) {
    try {
      const id = req.params.id;
      const assessment = await hazardRepository.findAssessmentById(id);

      if (!assessment) {
        throw new AppError('NOT_FOUND', `Hazard assessment ${id} was not found`, 404);
      }

      return res.status(200).json({ data: assessment });
    } catch (err) {
      next(err);
    }
  }
};

export default hazardController;

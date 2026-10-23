import { studyAreaService } from '../services/studyAreaService.js';
import {
  getStudyAreasQuerySchema,
  getStudyAreaParamsSchema,
  getSpatialUnitsParamsSchema,
  getSpatialUnitsQuerySchema
} from '../validators/studyAreaValidator.js';

export const studyAreaController = {
  /**
   * GET /api/v1/study-areas
   */
  async listStudyAreas(req, res, next) {
    try {
      const query = getStudyAreasQuerySchema.parse(req.query);
      const activeOnly = query.active === 'true';
      const result = await studyAreaService.listStudyAreas({
        activeOnly,
        format: query.format
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/study-areas/:studyAreaId
   */
  async getStudyArea(req, res, next) {
    try {
      const { studyAreaId } = getStudyAreaParamsSchema.parse(req.params);
      const result = await studyAreaService.getStudyArea(studyAreaId);
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/study-areas/:studyAreaId/spatial-units
   */
  async listSpatialUnits(req, res, next) {
    try {
      const { studyAreaId } = getSpatialUnitsParamsSchema.parse(req.params);
      const query = getSpatialUnitsQuerySchema.parse(req.query);

      const result = await studyAreaService.listSpatialUnits(studyAreaId, {
        limit: query.limit,
        offset: query.offset,
        format: query.format,
        bbox: query.bbox
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
};

export default studyAreaController;

import { environmentalService } from '../services/environmentalService.js';
import { getRainfallQuerySchema } from '../validators/environmentalValidator.js';

export const environmentalController = {
  /**
   * GET /api/v1/rainfall & GET /api/v1/environmental/measurements
   */
  async getRainfall(req, res, next) {
    try {
      const query = getRainfallQuerySchema.parse(req.query);
      const result = await environmentalService.getRainfall({
        variable: query.variable,
        origin: query.origin,
        from: query.from,
        to: query.to,
        asOf: query.asOf,
        bbox: query.bbox,
        limit: query.limit,
        offset: query.offset,
        format: query.format
      });

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
};

export default environmentalController;

import { weatherService } from '../services/weatherService.js';
import { weatherQuerySchema } from '../validators/weatherValidator.js';

export const weatherController = {
  /**
   * GET /api/v1/weather/current?lat={lat}&lon={lon}
   */
  async getCurrentWeather(req, res, next) {
    try {
      const query = weatherQuerySchema.parse(req.query);
      const result = await weatherService.getCurrentWeather({
        lat: query.lat,
        lon: query.lon
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /api/v1/weather/forecast?lat={lat}&lon={lon}&hourly={true|false}
   */
  async getWeatherForecast(req, res, next) {
    try {
      const query = weatherQuerySchema.parse(req.query);
      const result = await weatherService.getWeatherForecast({
        lat: query.lat,
        lon: query.lon,
        hourly: query.hourly
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
};

export default weatherController;


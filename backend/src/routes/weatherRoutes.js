import { Router } from 'express';
import { weatherController } from '../controllers/weatherController.js';

export const weatherRoutes = Router();

// Live Open-Meteo atmospheric current weather endpoint
weatherRoutes.get('/weather/current', weatherController.getCurrentWeather);

// Live Open-Meteo atmospheric forecast endpoint
weatherRoutes.get('/weather/forecast', weatherController.getWeatherForecast);

export default weatherRoutes;


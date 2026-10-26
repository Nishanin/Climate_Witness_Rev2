import { Router } from 'express';
import { environmentalController } from '../controllers/environmentalController.js';

export const environmentalRoutes = Router();

// Expose on both candidate routes for map clients and architecture compliance
environmentalRoutes.get('/rainfall', environmentalController.getRainfall);
environmentalRoutes.get('/environmental/measurements', environmentalController.getRainfall);

export default environmentalRoutes;

import { Router } from 'express';
import { healthController } from '../controllers/healthController.js';

export const healthRoutes = Router();

// Liveness probe (process up)
healthRoutes.get('/health', healthController.getLiveness);

// Readiness probe (dependencies accessible)
healthRoutes.get('/ready', healthController.getReadiness);

export default healthRoutes;

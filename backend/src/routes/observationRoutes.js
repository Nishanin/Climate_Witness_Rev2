import { Router } from 'express';
import { observationController } from '../controllers/observationController.js';

export const observationRoutes = Router();

// 1. Citizen Observation Intake
observationRoutes.post('/observations', observationController.createObservation);

// 2. Observations Collection (with asOf, bbox, cursor pagination)
observationRoutes.get('/observations', observationController.listObservations);

// 3. Single Observation Detail
observationRoutes.get('/observations/:observationId', observationController.getObservation);

export default observationRoutes;


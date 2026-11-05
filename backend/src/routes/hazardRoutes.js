/**
 * CLIMORA — Milestone 4: Hazard Assessment Routes
 */

import { Router } from 'express';
import { hazardController } from '../controllers/hazardController.js';

export const hazardRoutes = Router();

// Collections & Area-Scoped Endpoints
hazardRoutes.get('/hazards/assessments', hazardController.listAssessments);
hazardRoutes.get('/hazards/assessments/:id', hazardController.getAssessmentById);
hazardRoutes.get('/hazards/areas/:areaId/assessment', hazardController.getStudyAreaAssessment);
hazardRoutes.get('/hazards/areas/:areaId/spatial-units/:unitId', hazardController.getSpatialUnitAssessment);

export default hazardRoutes;

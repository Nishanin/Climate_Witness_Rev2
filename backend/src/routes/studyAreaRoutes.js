import { Router } from 'express';
import { studyAreaController } from '../controllers/studyAreaController.js';

export const studyAreaRoutes = Router();

studyAreaRoutes.get('/study-areas', studyAreaController.listStudyAreas);
studyAreaRoutes.get('/study-areas/:studyAreaId', studyAreaController.getStudyArea);
studyAreaRoutes.get('/study-areas/:studyAreaId/spatial-units', studyAreaController.listSpatialUnits);

export default studyAreaRoutes;

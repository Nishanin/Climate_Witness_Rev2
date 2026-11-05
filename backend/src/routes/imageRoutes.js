import { Router } from 'express';
import { imageController } from '../controllers/imageController.js';

export const imageRoutes = Router();

// Observation-linked image routes
imageRoutes.post('/observations/:id/images', imageController.uploadImage);
imageRoutes.get('/observations/:id/images', imageController.listImages);

// Sanitized image serving route
imageRoutes.get('/images/:imageId/sanitized', imageController.getSanitizedImage);

export default imageRoutes;


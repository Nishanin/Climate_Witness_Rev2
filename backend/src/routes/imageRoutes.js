import { Router } from 'express';
import { imageController } from '../controllers/imageController.js';
import { requireAnonymousSession } from '../middleware/sessionAuth.js';
import { requireCsrfToken } from '../middleware/csrf.js';

export const imageRoutes = Router();

// Observation-linked image routes
imageRoutes.post(
  '/observations/:id/images',
  requireAnonymousSession,
  requireCsrfToken,
  imageController.uploadImage
);

// Workstream W05: OAC Image Attachment Capability Issuance endpoint
imageRoutes.post(
  '/observations/:id/capabilities',
  requireAnonymousSession,
  requireCsrfToken,
  imageController.issueCapability
);

// Workstream W05: OAC Image Attachment Reconciliation endpoint
imageRoutes.post(
  '/observations/:id/reconcile-image',
  requireAnonymousSession,
  requireCsrfToken,
  imageController.reconcileImage
);

imageRoutes.get('/observations/:id/images', imageController.listImages);

// Sanitized image serving route
imageRoutes.get('/images/:imageId/sanitized', imageController.getSanitizedImage);

export default imageRoutes;

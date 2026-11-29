import { Router } from 'express';
import { observationController } from '../controllers/observationController.js';
import { requireAnonymousSession, authenticateAnonymousSession } from '../middleware/sessionAuth.js';
import { requireCsrfToken } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';

export const observationRoutes = Router();

// Rate limiter: 30 observation submissions per minute per client
const observationSubmissionLimiter = createRateLimiter({
  prefix: 'obs_submit',
  maxPoints: 30,
  windowSeconds: 60
});

// 1. Citizen Observation Intake (requires active session + CSRF + rate limiting)
observationRoutes.post(
  '/observations',
  requireAnonymousSession,
  requireCsrfToken,
  observationSubmissionLimiter,
  observationController.createObservation
);

// 2. Observations Collection (with asOf, bbox, cursor pagination)
observationRoutes.get('/observations', authenticateAnonymousSession, observationController.listObservations);

// 3. Single Observation Detail
observationRoutes.get('/observations/:observationId', authenticateAnonymousSession, observationController.getObservation);

// 4. Update observation description (requires active session + CSRF)
observationRoutes.patch(
  '/observations/:observationId',
  requireAnonymousSession,
  requireCsrfToken,
  observationController.updateObservation
);

// 5. Soft-delete (redact) an observation (requires active session + CSRF)
observationRoutes.delete(
  '/observations/:observationId',
  requireAnonymousSession,
  requireCsrfToken,
  observationController.deleteObservation
);

export default observationRoutes;

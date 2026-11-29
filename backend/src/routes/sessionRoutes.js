import { Router } from 'express';
import { sessionController } from '../controllers/sessionController.js';
import { requireAnonymousSession } from '../middleware/sessionAuth.js';
import { requireCsrfToken } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';

export const sessionRoutes = Router();

// Rate limit: 10 anonymous sessions created per minute per client IP
const sessionCreationRateLimiter = createRateLimiter({
  prefix: 'anon_session_init',
  maxPoints: 10,
  windowSeconds: 60
});

sessionRoutes.post(
  '/sessions/anonymous',
  sessionCreationRateLimiter,
  sessionController.createAnonymousSession
);

sessionRoutes.post(
  '/sessions/revoke',
  requireAnonymousSession,
  requireCsrfToken,
  sessionController.revokeSession
);

sessionRoutes.get(
  '/sessions/me',
  requireAnonymousSession,
  sessionController.getSessionStatus
);

export default sessionRoutes;

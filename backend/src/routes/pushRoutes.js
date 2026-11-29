import { Router } from 'express';
import { pushController } from '../controllers/pushController.js';
import { requireAnonymousSession } from '../middleware/sessionAuth.js';
import { requireCsrfToken } from '../middleware/csrf.js';

export const pushRoutes = Router();

pushRoutes.get('/push/vapid-public-key', pushController.getVapidPublicKey);

pushRoutes.post(
  '/push/subscriptions',
  requireAnonymousSession,
  requireCsrfToken,
  pushController.subscribe
);

pushRoutes.delete(
  '/push/subscriptions',
  requireAnonymousSession,
  requireCsrfToken,
  pushController.unsubscribe
);

export default pushRoutes;

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { requestId } from './middleware/requestId.js';
import { requestLogger } from './middleware/logger.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRoutes } from './routes/healthRoutes.js';
import { studyAreaRoutes } from './routes/studyAreaRoutes.js';
import { environmentalRoutes } from './routes/environmentalRoutes.js';
import { observationRoutes } from './routes/observationRoutes.js';
import { weatherRoutes } from './routes/weatherRoutes.js';
import { hazardRoutes } from './routes/hazardRoutes.js';
import { aiRoutes } from './routes/aiRoutes.js';
import { sessionRoutes } from './routes/sessionRoutes.js';
import { pushRoutes } from './routes/pushRoutes.js';
import { getTrustedOrigins } from './middleware/csrf.js';

const loadedImageRoutes = env.IMAGE_UPLOADS_ENABLED
  ? (await import('./routes/imageRoutes.js')).imageRoutes
  : null;

function createDisabledImageRoutes() {
  const router = express.Router();
  const disabledHandler = (_req, res) => {
    res.status(503).json({
      status: 'error',
      code: 'IMAGE_UPLOADS_DISABLED',
      message: 'Image uploads are disabled in this deployment.'
    });
  };
  router.post('/observations/:id/images', disabledHandler);
  router.post('/observations/:id/capabilities', disabledHandler);
  router.post('/observations/:id/reconcile-image', disabledHandler);
  router.get('/observations/:id/images', disabledHandler);
  router.get('/images/:imageId/sanitized', disabledHandler);
  return router;
}

/**
 * Climate Witness Express Application
 */
export function resolveTrustProxy(raw) {
  const val = String(raw ?? 'loopback').trim();
  if (!val || val === 'false' || val === '0') return false;
  if (val === 'true') {
    throw new Error('[Configuration Error] TRUST_PROXY=true is prohibited; specify "loopback", a hop count (e.g. "1"), or explicit proxy IPs/CIDRs.');
  }
  if (/^\d+$/.test(val)) return Number(val);
  if (val.includes(',')) {
    return val.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return val;
}

export function createApp({ imageUploadsEnabled = env.IMAGE_UPLOADS_ENABLED } = {}) {
  const app = express();

  // 1. Security & Core Middleware
  app.set('trust proxy', resolveTrustProxy(env.TRUST_PROXY));
  const trustedOrigins = getTrustedOrigins();
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const clean = origin.trim().replace(/\/$/, '');
        if (trustedOrigins.has(clean)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Signature',
        'X-Source-Id',
        'X-Request-Id',
        'Idempotency-Key',
        'X-Session-ID',
        'X-CSRF-Token'
      ],
      exposedHeaders: ['X-Request-Id', 'Idempotent-Replay', 'Location']
    })
  );

  // 2. Request parsing with strict payload size limit (1MB max)
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // 3. Observability & Tracing Middleware
  app.use(requestId);
  app.use(requestLogger);

  // 4. API Routes
  app.use('/api/v1', sessionRoutes);
  app.use('/api/v1', pushRoutes);
  app.use('/api/v1', healthRoutes);
  app.use('/api/v1', studyAreaRoutes);
  app.use('/api/v1', environmentalRoutes);
  app.use('/api/v1', observationRoutes);
  app.use('/api/v1', imageUploadsEnabled && loadedImageRoutes ? loadedImageRoutes : createDisabledImageRoutes());
  app.use('/api/v1', weatherRoutes);
  app.use('/api/v1', hazardRoutes);
  app.use('/api/v1', aiRoutes);

  // 5. 404 & Centralized Error Handling
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;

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
import { imageRoutes } from './routes/imageRoutes.js';
import { weatherRoutes } from './routes/weatherRoutes.js';
import { hazardRoutes } from './routes/hazardRoutes.js';
import { aiRoutes } from './routes/aiRoutes.js';

/**
 * Climate Witness Express Application
 */
export function createApp() {
  const app = express();

  // 1. Security & Core Middleware
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Signature',
        'X-Source-Id',
        'X-Request-Id',
        'Idempotency-Key',
        'X-Session-ID'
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
  app.use('/api/v1', healthRoutes);
  app.use('/api/v1', studyAreaRoutes);
  app.use('/api/v1', environmentalRoutes);
  app.use('/api/v1', observationRoutes);
  app.use('/api/v1', imageRoutes);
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

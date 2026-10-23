import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

/**
 * Climate Witness Backend Application Skeleton
 * 
 * Sets up core Express middleware and baseline system routes.
 * Domain-specific routes (grid, hazard, evidence, ingestion, evaluation)
 * are to be mounted under /api/v1/ by contributors.
 */
const app = express();

// Security and utility middleware
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Signature', 'X-Source-Id']
}));
app.use(express.json());

// Healthcheck endpoint
app.get('/api/v1/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'climate-witness-backend',
    version: '0.1.0',
    timestamp: new Date().toISOString()
  });
});

// Fallback 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl}`
    }
  });
});

// Centralized error handler
app.use((err, req, res, next) => {
  const statusCode = err.status || 500;
  res.status(statusCode).json({
    error: {
      code: err.code || 'INTERNAL_SERVER_ERROR',
      message: err.message || 'An unexpected error occurred.'
    }
  });
});

export default app;

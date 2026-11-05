import { checkDatabaseReadiness } from '../config/db.js';

const START_TIME = Date.now();

/**
 * Checks connectivity to the Python ML inference HTTP server.
 * Returns safe status descriptor without crashing or throwing.
 */
export async function checkMLServiceReadiness() {
  const mlUrl = process.env.ML_INFERENCE_URL || 'http://127.0.0.1:5001/classify';
  const healthUrl = mlUrl.replace(/\/classify\/?$/, '/health');
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(healthUrl, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (res.ok) {
      const data = await res.json();
      return {
        status: 'available',
        endpoint: healthUrl,
        model: data.model || 'mobilenet_v3_large_augmented',
        device: data.device || 'unknown',
        version: data.version || '2.0.0'
      };
    }
    return {
      status: 'unavailable',
      endpoint: healthUrl,
      message: `ML service returned HTTP ${res.status}`
    };
  } catch {
    return {
      status: 'unavailable',
      endpoint: healthUrl,
      message: 'ML HTTP inference server is offline on port 5001 (CLI fallback active)'
    };
  }
}

/**
 * Health & Readiness Controller
 */
export const healthController = {
  /**
   * Process Liveness Probe: GET /api/v1/health
   * Confirms that the Node.js process is active and accepting requests.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  async getLiveness(req, res) {
    // If client explicitly requests full dependency check on /health (per Architecture doc)
    if (req.query.full === 'true') {
      return healthController.getReadiness(req, res);
    }

    return res.status(200).json({
      status: 'ok',
      service: 'climate-witness-backend',
      version: '0.1.0',
      uptimeSeconds: Math.floor((Date.now() - START_TIME) / 1000),
      timestamp: new Date().toISOString()
    });
  },

  /**
   * Dependency Readiness Probe: GET /api/v1/ready
   * Confirms that PostgreSQL and PostGIS dependencies are accessible and functional.
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  async getReadiness(req, res) {
    const [dbStatus, mlStatus] = await Promise.all([
      checkDatabaseReadiness(),
      checkMLServiceReadiness()
    ]);

    const commonDependencies = {
      mlService: mlStatus
    };

    if (!dbStatus.ready) {
      const dbConnected = dbStatus.database !== 'disconnected';
      return res.status(503).json({
        status: 'unhealthy',
        service: 'climate-witness-backend',
        dependencies: {
          database: {
            status: dbConnected ? 'connected' : 'disconnected',
            ...(dbConnected
              ? { database: dbStatus.database, user: dbStatus.user }
              : { message: dbStatus.message || dbStatus.error || 'Database connection unavailable' })
          },
          postgis: {
            status: dbStatus.postgisVersion ? 'available' : 'unavailable',
            ...(dbStatus.postgisVersion ? { version: dbStatus.postgisVersion } : { message: dbConnected ? 'PostGIS extension not found in database' : 'Unavailable (database offline)' })
          },
          ...commonDependencies
        },
        timestamp: new Date().toISOString()
      });
    }

    return res.status(200).json({
      status: 'ready',
      service: 'climate-witness-backend',
      dependencies: {
        database: {
          status: 'connected',
          database: dbStatus.database,
          user: dbStatus.user
        },
        postgis: {
          status: 'available',
          version: dbStatus.postgisVersion
        },
        studyArea: {
          configured: dbStatus.studyAreaCount > 0,
          activeName: dbStatus.activeStudyArea,
          note: dbStatus.studyAreaCount > 0
            ? 'PMC study area active'
            : 'Initial study area pending fixture loading'
        },
        ...commonDependencies
      },
      timestamp: new Date().toISOString()
    });
  }
};

export default healthController;

import { app } from './app.js';
import { env } from './config/env.js';
import { getPool, closePool } from './config/db.js';
import { alertEvaluationService } from './services/alertEvaluationService.js';

const PORT = env.PORT;

// Initialize database pool early to catch startup issues
try {
  getPool();
} catch (err) {
  console.error('[Startup Error] Failed to initialize database pool:', err.message);
}

const server = app.listen(PORT, () => {
  console.log(
    `[Climate Witness] Backend service listening on port ${PORT} (Environment: ${env.NODE_ENV})`
  );
  alertEvaluationService.startScheduler();
});

let isShuttingDown = false;

/**
 * Performs graceful shutdown of HTTP server and database connection pool.
 *
 * @param {string} signal
 */
async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\n[Climate Witness] ${signal} signal received: initiating graceful shutdown...`);

  // Force exit if graceful shutdown takes longer than 10 seconds
  const forceTimer = setTimeout(() => {
    console.error('[Climate Witness] Graceful shutdown timed out, force exiting.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    alertEvaluationService.stopScheduler();
    await new Promise((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    console.log('[Climate Witness] HTTP server closed.');

    await closePool();
    console.log('[Climate Witness] Database connection pool closed.');

    process.exit(0);
  } catch (err) {
    console.error('[Climate Witness] Error during graceful shutdown:', err.message);
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default server;

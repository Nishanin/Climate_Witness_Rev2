import 'dotenv/config';
import app from './app.js';

/**
 * Climate Witness Backend Server Entrypoint
 */
const PORT = process.env.PORT || 3001;

const server = app.listen(PORT, () => {
  console.log(`[Climate Witness] Backend service running on port ${PORT} (Environment: ${process.env.NODE_ENV || 'development'})`);
});

// Graceful shutdown handling
process.on('SIGTERM', () => {
  console.log('[Climate Witness] SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('[Climate Witness] HTTP server closed');
  });
});

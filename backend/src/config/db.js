import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

let poolInstance = null;

/**
 * Creates or retrieves the singleton PostgreSQL connection pool.
 *
 * @param {object} [customConfig] Optional custom config for testing
 * @returns {import('pg').Pool}
 */
export function getPool(customConfig = {}) {
  if (!poolInstance || Object.keys(customConfig).length > 0) {
    const config = {
      host: customConfig.host ?? env.PGHOST,
      port: customConfig.port ?? env.PGPORT,
      database: customConfig.database ?? env.PGDATABASE,
      user: customConfig.user ?? env.PGUSER,
      password: customConfig.password ?? env.PGPASSWORD,
      max: customConfig.max ?? env.PGMAX_CONNECTIONS,
      idleTimeoutMillis: customConfig.idleTimeoutMillis ?? env.PGIDLE_TIMEOUT_MS,
      connectionTimeoutMillis: customConfig.connectionTimeoutMillis ?? env.PGCONNECTION_TIMEOUT_MS
    };

    const newPool = new Pool(config);

    newPool.on('error', (err) => {
      // Log unexpected idle client errors without crashing immediately
      console.error('[Database Pool Error] Unexpected error on idle client:', err.message);
    });

    if (Object.keys(customConfig).length === 0) {
      poolInstance = newPool;
    } else {
      return newPool;
    }
  }

  return poolInstance;
}

/**
 * Executes a parameterized SQL query using the pool.
 * Guarantees that query parameters are passed separately to prevent SQL injection.
 *
 * @param {string} text SQL query string with $1, $2 parameter placeholders
 * @param {any[]} [params] Parameter array
 * @returns {Promise<import('pg').QueryResult>}
 */
export async function query(text, params = []) {
  const pool = getPool();
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    return res;
  } catch (err) {
    const duration = Date.now() - start;
    // Log sanitized error without raw parameter values that might contain sensitive data
    console.error(`[Database Query Error] duration=${duration}ms message=${err.message}`);
    throw err;
  }
}

/**
 * Executes a callback within a managed transaction (BEGIN ... COMMIT / ROLLBACK).
 *
 * @template T
 * @param {(client: import('pg').PoolClient) => Promise<T>} callback
 * @returns {Promise<T>}
 */
export async function withTransaction(callback) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[Database Transaction Error] Rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Checks database connectivity and PostGIS status without leaking credentials.
 * Used by readiness probe.
 *
 * @param {import('pg').Pool} [targetPool]
 * @returns {Promise<{
 *   ready: boolean;
 *   database: string;
 *   user: string;
 *   postgisVersion: string | null;
 *   studyAreaCount: number;
 *   activeStudyArea: string | null;
 *   error?: string;
 * }>}
 */
export async function checkDatabaseReadiness(targetPool = getPool()) {
  try {
    const client = await targetPool.connect();
    try {
      // 1. Check basic connection, database name, and user
      const infoRes = await client.query('SELECT current_database(), current_user');
      const dbName = infoRes.rows[0]?.current_database || 'unknown';
      const dbUser = infoRes.rows[0]?.current_user || 'unknown';

      // 2. Check PostGIS extension version
      let postgisVersion = null;
      try {
        const postgisRes = await client.query('SELECT postgis_version()');
        postgisVersion = postgisRes.rows[0]?.postgis_version || null;
      } catch {
        postgisVersion = null;
      }

      // 3. Check study area configuration status
      let studyAreaCount = 0;
      let activeStudyArea = null;
      try {
        const saRes = await client.query(
          'SELECT name, active FROM study_areas ORDER BY id ASC LIMIT 1'
        );
        if (saRes.rows.length > 0) {
          studyAreaCount = saRes.rowCount;
          activeStudyArea = saRes.rows[0].name;
        }
      } catch {
        studyAreaCount = 0;
      }

      return {
        ready: Boolean(postgisVersion),
        database: dbName,
        user: dbUser,
        postgisVersion,
        studyAreaCount,
        activeStudyArea
      };
    } finally {
      client.release();
    }
  } catch (err) {
    let failureReason = 'Database connection failed';
    if (err.code === 'ECONNREFUSED') {
      failureReason = 'PostgreSQL service is not running on port 5433 (Connection refused)';
    } else if (err.code === '28P01') {
      failureReason = 'Database authentication failed for application user';
    } else if (err.code === '3D000') {
      failureReason = 'Database climate_witness_dev does not exist';
    } else if (err.code === 'ETIMEDOUT') {
      failureReason = 'Database connection timed out';
    }

    return {
      ready: false,
      database: 'disconnected',
      user: 'unknown',
      postgisVersion: null,
      studyAreaCount: 0,
      activeStudyArea: null,
      error: 'Database connection failed',
      message: failureReason
    };
  }
}

/**
 * Gracefully shuts down the connection pool.
 *
 * @returns {Promise<void>}
 */
export async function closePool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

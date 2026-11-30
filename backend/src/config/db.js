import pg from 'pg';
import { env, isLocalOrLoopbackHost, parseDatabaseUrl, resolveSslCa } from './env.js';

const { Pool } = pg;

let poolInstance = null;

/**
 * Builds deterministic PostgreSQL Pool configuration.
 * Precedence: customConfig overrides > customConfig.connectionString / envConfig.DATABASE_URL > envConfig.PG* variables.
 * Enforces verified TLS (rejectUnauthorized: true) for remote/production connections.
 *
 * @param {object} [envConfig]
 * @param {object} [customConfig]
 * @returns {import('pg').PoolConfig}
 */
export function buildPoolConfig(envConfig = env, customConfig = {}) {
  const isProduction = envConfig.NODE_ENV === 'production';
  const rawConnectionUrl = String(customConfig.connectionString || envConfig.DATABASE_URL || '').trim();
  let urlBase = null;

  if (rawConnectionUrl) {
    urlBase = parseDatabaseUrl(rawConnectionUrl);
    if (isProduction) {
      if (!urlBase.user || !urlBase.password) {
        throw new Error('[Database Configuration Error] Production DATABASE_URL must include a non-empty username and password.');
      }
      if (isLocalOrLoopbackHost(urlBase.host)) {
        throw new Error('[Database Configuration Error] Production DATABASE_URL must point to a remote database host.');
      }
      if (urlBase.sslMode && urlBase.sslMode !== 'require' && urlBase.sslMode !== 'verify-ca' && urlBase.sslMode !== 'verify-full') {
        throw new Error('[Database Configuration Error] Production DATABASE_URL must enforce verified TLS.');
      }
    }
  }

  const base = {
    host: customConfig.host ?? urlBase?.host ?? envConfig.PGHOST,
    port: customConfig.port ?? urlBase?.port ?? envConfig.PGPORT,
    database: customConfig.database ?? urlBase?.database ?? envConfig.PGDATABASE,
    user: customConfig.user ?? urlBase?.user ?? envConfig.PGUSER,
    password: customConfig.password ?? urlBase?.password ?? envConfig.PGPASSWORD
  };

  if (isProduction) {
    if (!base.host || !base.database || !base.user || !base.password) {
      throw new Error(
        '[Database Configuration Error] Production database configuration requires DATABASE_URL or explicit remote host, database, user, and password.'
      );
    }
    if (isLocalOrLoopbackHost(base.host) || base.database === 'climate_witness_dev') {
      throw new Error(
        '[Database Configuration Error] Production database configuration must not use local development hosts or databases.'
      );
    }
  }

  if (isProduction && envConfig.PGSSLMODE === 'disable') {
    throw new Error('[Database Configuration Error] PGSSLMODE=disable is prohibited in production.');
  }

  const ca = resolveSslCa(envConfig.PG_SSL_CA);
  let ssl = customConfig.ssl;

  if (ssl !== undefined) {
    if (ssl && typeof ssl === 'object' && ssl.rejectUnauthorized === false) {
      throw new Error('[Database Configuration Error] rejectUnauthorized=false is prohibited.');
    }
    if (isProduction) {
      if (!ssl || typeof ssl !== 'object') {
        throw new Error('[Database Configuration Error] Disabling TLS in production is prohibited.');
      }
      if (typeof ssl.checkServerIdentity === 'function') {
        throw new Error('[Database Configuration Error] Overriding TLS hostname verification in production is prohibited.');
      }
      ssl = {
        ...ssl,
        rejectUnauthorized: true,
        ...(ca && !ssl.ca ? { ca } : {})
      };
    }
  } else {
    const isLocalHost = isLocalOrLoopbackHost(base.host);
    const requiresTls =
      isProduction ||
      !isLocalHost ||
      Boolean(ca) ||
      envConfig.PGSSLMODE === 'require' ||
      envConfig.PGSSLMODE === 'verify-ca' ||
      envConfig.PGSSLMODE === 'verify-full';

    if (requiresTls && envConfig.PGSSLMODE !== 'disable') {
      ssl = ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
    } else {
      ssl = false;
    }
  }

  return {
    ...base,
    ssl,
    max: customConfig.max ?? envConfig.PGMAX_CONNECTIONS,
    idleTimeoutMillis: customConfig.idleTimeoutMillis ?? envConfig.PGIDLE_TIMEOUT_MS,
    connectionTimeoutMillis: customConfig.connectionTimeoutMillis ?? envConfig.PGCONNECTION_TIMEOUT_MS
  };
}

/**
 * Creates or retrieves the singleton PostgreSQL connection pool.
 *
 * @param {object} [customConfig] Optional custom config for testing
 * @returns {import('pg').Pool}
 */
export function getPool(customConfig = {}) {
  if (!poolInstance || Object.keys(customConfig).length > 0) {
    const config = buildPoolConfig(env, customConfig);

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
      // 1. Lightweight connectivity probe and runtime identity check
      await client.query('SELECT 1');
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
      failureReason = 'Database connection refused';
    } else if (err.code === '28P01') {
      failureReason = 'Database authentication failed for application user';
    } else if (err.code === '3D000') {
      failureReason = 'Target database does not exist';
    } else if (err.code === 'ETIMEDOUT') {
      failureReason = 'Database connection timed out';
    } else if (
      err.code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      err.code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
      err.code === 'ERR_TLS_CERT_ALTNAME_INVALID' ||
      err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
      err.code === 'CERT_HAS_EXPIRED'
    ) {
      failureReason = 'Database TLS certificate verification failed';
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

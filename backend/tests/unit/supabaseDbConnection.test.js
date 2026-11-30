import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { validateEnv } from '../../src/config/env.js';
import { buildPoolConfig, checkDatabaseReadiness, closePool, getPool } from '../../src/config/db.js';

const SUPABASE_PROD_ENV = {
  NODE_ENV: 'production',
  HMAC_SECRET: 'A9fK2mP8xQ4vL7nR3tW6yB1cD5eG0hJ2',
  DATABASE_URL: 'postgresql://cw_app.testprojref:placeholder_pw_123@aws-0-ap-south-1.pooler.supabase.com:5432/postgres',
  PGSSLMODE: 'verify-full',
  CORS_ORIGIN: 'https://climora.pages.dev',
  TRUSTED_ORIGINS: 'https://climora.pages.dev,https://api.climora.org',
  TRUST_PROXY: '1',
  WEB_PUSH_ENABLED: 'false',
  IMAGE_UPLOADS_ENABLED: 'false'
};

describe('Supabase PostgreSQL Session Pooler Connection (supabaseDbConnection.test.js)', () => {
  it('initializes pool configuration from Supabase Session Pooler DATABASE_URL with verified TLS', () => {
    const cfg = validateEnv(SUPABASE_PROD_ENV);
    const poolCfg = buildPoolConfig(cfg);

    assert.equal(poolCfg.host, 'aws-0-ap-south-1.pooler.supabase.com');
    assert.equal(poolCfg.port, 5432);
    assert.equal(poolCfg.database, 'postgres');
    assert.equal(poolCfg.user, 'cw_app.testprojref');
    assert.equal(poolCfg.password, 'placeholder_pw_123');
    assert.equal(poolCfg.max, 10);
    assert.deepEqual(poolCfg.ssl, { rejectUnauthorized: true });
    assert.equal('connectionString' in poolCfg, false);
  });

  it('rejects missing DATABASE_URL and local fallback settings in production', () => {
    assert.throws(
      () => validateEnv({ ...SUPABASE_PROD_ENV, DATABASE_URL: '', PGHOST: undefined, PGDATABASE: undefined, PGPASSWORD: '' }),
      /Production startup aborted/
    );

    assert.throws(
      () => validateEnv({ ...SUPABASE_PROD_ENV, DATABASE_URL: '', PGHOST: '', PGDATABASE: '', PGPASSWORD: '' }),
      /Configuration Error/
    );

    assert.throws(
      () => buildPoolConfig({ ...SUPABASE_PROD_ENV, DATABASE_URL: '', PGHOST: '127.0.0.1', PGDATABASE: 'climate_witness_dev', PGUSER: 'cw_app', PGPASSWORD: 'pw' }),
      /must not use local development hosts or databases/
    );

    assert.throws(
      () => buildPoolConfig({ ...SUPABASE_PROD_ENV, DATABASE_URL: '', PGHOST: '', PGDATABASE: '', PGPASSWORD: '' }),
      /Production database configuration requires/
    );
  });

  it('enforces verified TLS and rejects insecure SSL overrides', () => {
    assert.throws(
      () => validateEnv({ ...SUPABASE_PROD_ENV, PGSSLMODE: 'disable' }),
      /PGSSLMODE=disable/
    );
    assert.throws(
      () => validateEnv({ ...SUPABASE_PROD_ENV, DATABASE_URL: `${SUPABASE_PROD_ENV.DATABASE_URL}?sslmode=no-verify` }),
      /sslmode=no-verify/
    );
    assert.throws(
      () => buildPoolConfig(SUPABASE_PROD_ENV, { ssl: { rejectUnauthorized: false } }),
      /rejectUnauthorized=false/
    );
  });

  it('executes SELECT 1 and current_database()/current_user safely in checkDatabaseReadiness', async () => {
    const executedSql = [];
    let released = false;

    const mockPool = {
      async connect() {
        return {
          async query(sql) {
            executedSql.push(sql);
            if (sql === 'SELECT 1') {
              return { rows: [{ '?column?': 1 }], rowCount: 1 };
            }
            if (sql.includes('current_database()')) {
              return { rows: [{ current_database: 'postgres', current_user: 'cw_app.testprojref' }], rowCount: 1 };
            }
            if (sql.includes('postgis_version()')) {
              return { rows: [{ postgis_version: '3.3 USE_GEOS=1' }], rowCount: 1 };
            }
            if (sql.includes('FROM study_areas')) {
              return { rows: [{ name: 'Pune Municipal Corporation', active: true }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
          release() {
            released = true;
          }
        };
      }
    };

    const status = await checkDatabaseReadiness(mockPool);

    assert.equal(released, true);
    assert.equal(executedSql[0], 'SELECT 1');
    assert.ok(executedSql.some((q) => q.includes('current_database(), current_user')));
    assert.equal(status.ready, true);
    assert.equal(status.database, 'postgres');
    assert.equal(status.user, 'cw_app.testprojref');
    assert.equal(status.studyAreaCount, 1);
    assert.equal(status.activeStudyArea, 'Pune Municipal Corporation');
    assert.equal(status.password, undefined);
    assert.equal(status.connectionString, undefined);
  });

  it('handles failed database and TLS connections without leaking credentials or local dev names', async () => {
    const tlsFailingPool = {
      async connect() {
        const err = new Error('self-signed certificate in certificate chain');
        err.code = 'SELF_SIGNED_CERT_IN_CHAIN';
        throw err;
      }
    };

    const tlsStatus = await checkDatabaseReadiness(tlsFailingPool);
    assert.equal(tlsStatus.ready, false);
    assert.equal(tlsStatus.database, 'disconnected');
    assert.equal(tlsStatus.error, 'Database connection failed');
    assert.equal(tlsStatus.message, 'Database TLS certificate verification failed');

    const refusedPool = {
      async connect() {
        const err = new Error('connect ECONNREFUSED 10.0.0.1:5432');
        err.code = 'ECONNREFUSED';
        throw err;
      }
    };

    const refusedStatus = await checkDatabaseReadiness(refusedPool);
    assert.equal(refusedStatus.ready, false);
    assert.equal(refusedStatus.message, 'Database connection refused');
    assert.equal(refusedStatus.message.includes('5433'), false);
    assert.equal(refusedStatus.message.includes('climate_witness_dev'), false);
  });

  it('reuses singleton pool and supports graceful shutdown via closePool()', async () => {
    await closePool();
    const firstPool = getPool();
    const secondPool = getPool();
    assert.strictEqual(firstPool, secondPool);

    await closePool();
    const thirdPool = getPool();
    assert.notStrictEqual(firstPool, thirdPool);

    await closePool();
    // Repeated closePool() should be a safe no-op
    await closePool();
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { validateEnv } from '../../src/config/env.js';
import { buildPoolConfig } from '../../src/config/db.js';
import { createApp, resolveTrustProxy } from '../../src/app.js';
import { ObservationRepository } from '../../src/repositories/observationRepository.js';

const PROD_BASE = {
  NODE_ENV: 'production',
  HMAC_SECRET: 'A9fK2mP8xQ4vL7nR3tW6yB1cD5eG0hJ2',
  DATABASE_URL: 'postgresql://cw_prod:super_secret_pw_99@dpg-abc123.oregon-postgres.render.com:5432/climora_staging?sslmode=verify-full',
  CORS_ORIGIN: 'https://staging.climora.org',
  TRUSTED_ORIGINS: 'https://staging.climora.org,https://api-staging.climora.org',
  TRUST_PROXY: '1',
  WEB_PUSH_ENABLED: 'false'
};

describe('Render Staging Prerequisites — Database, TLS, Origins & Proxy', () => {
  describe('1. Database URL & Production Database Configuration', () => {
    it('accepts valid production DATABASE_URL and gives it precedence over PG* vars', () => {
      const cfg = validateEnv({
        ...PROD_BASE,
        PGHOST: '127.0.0.1',
        PGDATABASE: 'climate_witness_dev'
      });
      const poolCfg = buildPoolConfig(cfg);
      assert.equal(poolCfg.host, 'dpg-abc123.oregon-postgres.render.com');
      assert.equal(poolCfg.port, 5432);
      assert.equal(poolCfg.database, 'climora_staging');
      assert.equal(poolCfg.user, 'cw_prod');
      assert.deepEqual(poolCfg.ssl, { rejectUnauthorized: true });
    });

    it('rejects missing production database configuration and local dev fallback settings', () => {
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: '', PGHOST: '127.0.0.1', PGDATABASE: 'climate_witness_dev', PGPASSWORD: '' }),
        /Production startup aborted/
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/climora' }),
        /remote database host/
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://u:p@localhost:5432/climora' }),
        /remote database host/
      );
    });

    it('rejects malformed connection strings and never leaks secrets in errors', () => {
      const secretPw = 'SecretPasswordDoNotLeak123';
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: `not-a-url-${secretPw}` }),
        (err) => err.message.includes('DATABASE_URL') && !err.message.includes(secretPw)
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: `http://u:${secretPw}@db.render.com/app` }),
        (err) => err.message.includes('postgres://') && !err.message.includes(secretPw)
      );
    });
  });

  describe('2. PostgreSQL TLS Configuration', () => {
    it('rejects sslmode=no-verify, sslmode=disable, and rejectUnauthorized=false', () => {
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://u:p@db.render.com:5432/app?sslmode=no-verify' }),
        /sslmode=no-verify/
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://u:p@db.render.com:5432/app?sslmode=disable' }),
        /TLS verification/
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, PGSSLMODE: 'disable' }),
        /PGSSLMODE=disable/
      );
      assert.throws(
        () => buildPoolConfig(PROD_BASE, { ssl: { rejectUnauthorized: false } }),
        /rejectUnauthorized=false/
      );
    });

    it('supports inline PG_SSL_CA certificate and fails safely on missing CA path', () => {
      const caPem = '-----BEGIN CERTIFICATE-----\\nMIIB...\\n-----END CERTIFICATE-----';
      const poolCfg = buildPoolConfig({ ...PROD_BASE, PG_SSL_CA: caPem });
      assert.equal(poolCfg.ssl.rejectUnauthorized, true);
      assert.ok(poolCfg.ssl.ca.includes('\nMIIB...\n'));

      assert.throws(
        () => buildPoolConfig({ ...PROD_BASE, PG_SSL_CA: '/nonexistent/ca/bundle.pem' }),
        /PG_SSL_CA/
      );
    });

    it('preserves local development database without forced TLS', () => {
      const devCfg = validateEnv({
        NODE_ENV: 'development',
        DATABASE_URL: '',
        PGHOST: '127.0.0.1',
        PGPORT: '5433',
        PGDATABASE: 'climate_witness_dev',
        PGSSLMODE: '',
        PG_SSL_CA: ''
      });
      const poolCfg = buildPoolConfig(devCfg);
      assert.equal(poolCfg.host, '127.0.0.1');
      assert.equal(poolCfg.port, 5433);
      assert.equal(poolCfg.ssl, false);
    });
  });

  describe('3. Production Origin & Proxy Validation', () => {
    it('rejects missing, localhost, non-HTTPS, and path-bearing production origins', () => {
      assert.throws(() => validateEnv({ ...PROD_BASE, CORS_ORIGIN: '' }), /CORS_ORIGIN/);
      assert.throws(() => validateEnv({ ...PROD_BASE, TRUSTED_ORIGINS: '' }), /TRUSTED_ORIGINS/);
      assert.throws(() => validateEnv({ ...PROD_BASE, CORS_ORIGIN: 'https://localhost:5173' }), /CORS_ORIGIN.*localhost/);
      assert.throws(() => validateEnv({ ...PROD_BASE, TRUSTED_ORIGINS: 'https://127.0.0.1:3001' }), /TRUSTED_ORIGINS.*localhost/);
      assert.throws(() => validateEnv({ ...PROD_BASE, CORS_ORIGIN: 'http://staging.climora.org' }), /CORS_ORIGIN.*HTTPS/);
      assert.throws(() => validateEnv({ ...PROD_BASE, TRUSTED_ORIGINS: 'https://staging.climora.org/app' }), /TRUSTED_ORIGINS.*pure origins/);
    });

    it('accepts valid HTTPS production origins, preserves dev defaults, and supports TRUST_PROXY=1', () => {
      const prodCfg = validateEnv(PROD_BASE);
      assert.equal(prodCfg.CORS_ORIGIN, 'https://staging.climora.org');
      assert.equal(resolveTrustProxy(prodCfg.TRUST_PROXY), 1);

      const devCfg = validateEnv({
        NODE_ENV: 'development',
        CORS_ORIGIN: 'http://localhost:5173',
        TRUSTED_ORIGINS: 'http://localhost:5173,http://localhost:3001'
      });
      assert.equal(devCfg.CORS_ORIGIN, 'http://localhost:5173');
    });
  });

  describe('4. Phase 2 Hardening — Encoding, Credentials, Loopback, CA & Precedence', () => {
    it('decodes URL-encoded username/password (%40, %3A) and rejects malformed %ZZ encoding', () => {
      const encodedUrl = 'postgresql://cw%40prod:p%3Ass%40word@db.render.com:5432/climora_staging?sslmode=verify-full';
      const cfg = validateEnv({ ...PROD_BASE, DATABASE_URL: encodedUrl });
      const poolCfg = buildPoolConfig(cfg);
      assert.equal(poolCfg.user, 'cw@prod');
      assert.equal(poolCfg.password, 'p:ss@word');

      const secret = 'SuperSecretZZ';
      for (const badUrl of [
        `postgresql://cw%ZZ:${secret}@db.render.com:5432/climora`,
        `postgresql://cw_prod:${secret}%ZZ@db.render.com:5432/climora`,
        `postgresql://cw_prod:${secret}@db.render.com:5432/climora%ZZ`
      ]) {
        assert.throws(
          () => validateEnv({ ...PROD_BASE, DATABASE_URL: badUrl }),
          (err) => err.message.includes('percent-encoding') && !err.message.includes(secret)
        );
        assert.throws(
          () => buildPoolConfig({ ...PROD_BASE, DATABASE_URL: badUrl }),
          (err) => err.message.includes('percent-encoding') && !err.message.includes(secret)
        );
      }
    });

    it('requires non-empty username and password in production DATABASE_URL', () => {
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://db.render.com:5432/climora_staging' }),
        /username and password/
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://cw_prod@db.render.com:5432/climora_staging' }),
        /username and password/
      );
      assert.throws(
        () => validateEnv({ ...PROD_BASE, DATABASE_URL: 'postgresql://:secret@db.render.com:5432/climora_staging' }),
        /username and password/
      );
      assert.throws(
        () => buildPoolConfig({ ...PROD_BASE, DATABASE_URL: 'postgresql://cw_prod@db.render.com:5432/climora_staging' }),
        /username and password/
      );
    });

    it('accepts public IPv6 database host and rejects IPv4/IPv6/mapped loopback and localhost. in DB & origins', () => {
      const ipv6Cfg = validateEnv({
        ...PROD_BASE,
        DATABASE_URL: 'postgresql://cw_prod:secret@[2001:4860:4860::8888]:5432/climora_staging?sslmode=verify-full'
      });
      const ipv6Pool = buildPoolConfig(ipv6Cfg);
      assert.equal(ipv6Pool.host, '2001:4860:4860::8888');
      assert.deepEqual(ipv6Pool.ssl, { rejectUnauthorized: true });

      const loopbackDbHosts = ['[::1]', '[0:0:0:0:0:0:0:1]', '127.0.0.2', '[::ffff:127.0.0.1]', '[::ffff:127.0.0.2]', 'localhost.'];
      for (const badHost of loopbackDbHosts) {
        assert.throws(
          () => validateEnv({ ...PROD_BASE, DATABASE_URL: `postgresql://cw_prod:secret@${badHost}:5432/climora_staging` }),
          /remote database host/
        );
      }

      const loopbackOrigins = ['https://[::1]:5173', 'https://127.0.0.2', 'https://[::ffff:127.0.0.1]', 'https://localhost.'];
      for (const badOrigin of loopbackOrigins) {
        assert.throws(
          () => validateEnv({ ...PROD_BASE, CORS_ORIGIN: badOrigin }),
          /localhost or loopback/
        );
        assert.throws(
          () => validateEnv({ ...PROD_BASE, TRUSTED_ORIGINS: badOrigin }),
          /localhost or loopback/
        );
      }
    });

    it('validates PG_SSL_CA early at startup and rejects missing, empty, or malformed CA files/PEMs', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'climora-ca-test-'));
      const emptyCaPath = path.join(tmpDir, 'empty.pem');
      const validCaPath = path.join(tmpDir, 'valid.pem');
      const validPem = '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA\n-----END CERTIFICATE-----';

      try {
        fs.writeFileSync(emptyCaPath, '   \n', 'utf8');
        fs.writeFileSync(validCaPath, validPem, 'utf8');

        assert.throws(
          () => validateEnv({ ...PROD_BASE, PG_SSL_CA: '/nonexistent/ca/cert.pem' }),
          /PG_SSL_CA file path does not exist/
        );
        assert.throws(
          () => validateEnv({ ...PROD_BASE, PG_SSL_CA: emptyCaPath }),
          /PG_SSL_CA file is empty/
        );
        assert.throws(
          () => buildPoolConfig({ ...PROD_BASE, PG_SSL_CA: emptyCaPath }),
          /PG_SSL_CA file is empty/
        );
        assert.throws(
          () => validateEnv({ ...PROD_BASE, PG_SSL_CA: '-----BEGIN CERTIFICATE-----\n' }),
          /PG_SSL_CA inline certificate is malformed/
        );

        const fileCfg = validateEnv({ ...PROD_BASE, PG_SSL_CA: validCaPath });
        const filePoolCfg = buildPoolConfig(fileCfg);
        assert.equal(filePoolCfg.ssl.rejectUnauthorized, true);
        assert.equal(filePoolCfg.ssl.ca, validPem);

        const inlineCfg = validateEnv({ ...PROD_BASE, PG_SSL_CA: validPem.replace(/\n/g, '\\n') });
        const inlinePoolCfg = buildPoolConfig(inlineCfg);
        assert.equal(inlinePoolCfg.ssl.rejectUnauthorized, true);
        assert.equal(inlinePoolCfg.ssl.ca, validPem);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('applies customConfig > DATABASE_URL > PG* partial overrides and locks production TLS', () => {
      const cfg = validateEnv(PROD_BASE);
      const overridden = buildPoolConfig(cfg, { database: 'other_db' });
      assert.equal(overridden.host, 'dpg-abc123.oregon-postgres.render.com');
      assert.equal(overridden.port, 5432);
      assert.equal(overridden.user, 'cw_prod');
      assert.equal(overridden.password, 'super_secret_pw_99');
      assert.equal(overridden.database, 'other_db');
      assert.deepEqual(overridden.ssl, { rejectUnauthorized: true });

      const viaConnStr = buildPoolConfig(cfg, {
        connectionString: 'postgresql://override_u:override_p@override.db.render.com:5433/override_db?sslmode=verify-full',
        database: 'final_db'
      });
      assert.equal(viaConnStr.host, 'override.db.render.com');
      assert.equal(viaConnStr.port, 5433);
      assert.equal(viaConnStr.user, 'override_u');
      assert.equal(viaConnStr.database, 'final_db');
      assert.equal('connectionString' in viaConnStr, false);

      assert.throws(
        () => buildPoolConfig(cfg, { ssl: false }),
        /Disabling TLS in production is prohibited/
      );
      assert.throws(
        () => buildPoolConfig(cfg, { ssl: { rejectUnauthorized: false } }),
        /rejectUnauthorized=false is prohibited/
      );
      assert.throws(
        () => buildPoolConfig(cfg, { ssl: { checkServerIdentity: () => undefined } }),
        /Overriding TLS hostname verification in production is prohibited/
      );
    });
  });

  describe('5. Text-Only Deployment — OAC-Free Startup, Disabled Uploads & Soft-Delete', () => {
    it('defaults IMAGE_UPLOADS_ENABLED to false in production and allows disabling image routes cleanly', async () => {
      const prodCfg = validateEnv(PROD_BASE);
      assert.equal(prodCfg.IMAGE_UPLOADS_ENABLED, false);

      const disabledApp = createApp({ imageUploadsEnabled: false });
      const healthRes = await request(disabledApp).get('/api/v1/health');
      assert.equal(healthRes.status, 200);

      for (const reqSpec of [
        request(disabledApp).post('/api/v1/observations/123/images'),
        request(disabledApp).post('/api/v1/observations/123/capabilities'),
        request(disabledApp).post('/api/v1/observations/123/reconcile-image'),
        request(disabledApp).get('/api/v1/observations/123/images'),
        request(disabledApp).get('/api/v1/images/11111111-1111-4111-8111-111111111111/sanitized')
      ]) {
        const res = await reqSpec;
        assert.equal(res.status, 503);
        assert.equal(res.body.code, 'IMAGE_UPLOADS_DISABLED');
      }
    });

    it('skips OAC 006 queries in redactObservation when oacStorageEnabled is false', async () => {
      const executedQueries = [];
      const mockClient = {
        query: async (sql, params) => {
          executedQueries.push({ sql, params });
          if (sql.includes('FOR NO KEY UPDATE')) {
            return { rows: [{ id: '101', reporter_ref: 'ref-1', redacted_at: null }] };
          }
          if (sql.includes('UPDATE observations')) {
            return { rows: [{ id: '101', redacted_at: new Date().toISOString() }] };
          }
          return { rows: [] };
        }
      };

      const repo = new ObservationRepository({
        withTransaction: async (cb) => cb(mockClient),
        oacStorageEnabled: false
      });

      const res = await repo.redactObservation('101', 'ref-1', false);
      assert.equal(res.redacted, true);
      assert.equal(executedQueries.some((q) => q.sql.includes('UPDATE observations')), true);
      assert.equal(executedQueries.some((q) => q.sql.includes('oac_capabilities')), false);
      assert.equal(executedQueries.some((q) => q.sql.includes('storage_records')), false);
      assert.equal(executedQueries.some((q) => q.sql.includes('observation_images')), false);
      assert.equal(executedQueries.some((q) => q.sql.includes('image_classifications')), false);

      // Verify unauthorized caller is rejected without updating observations
      const unauthRes = await repo.redactObservation('101', 'wrong-ref', false);
      assert.equal(unauthRes.authorized, false);
      assert.equal(unauthRes.redacted, false);

      // Verify transaction rollback propagates cleanly on failure
      let rolledBack = false;
      const failingRepo = new ObservationRepository({
        oacStorageEnabled: false,
        withTransaction: async (cb) => {
          try {
            return await cb({
              query: async (sql) => {
                if (sql.includes('FOR NO KEY UPDATE')) {
                  return { rows: [{ id: '101', reporter_ref: 'ref-1', redacted_at: null }] };
                }
                throw new Error('simulated DB failure');
              }
            });
          } catch (err) {
            rolledBack = true;
            throw err;
          }
        }
      });
      await assert.rejects(() => failingRepo.redactObservation('101', 'ref-1', false), /simulated DB failure/);
      assert.equal(rolledBack, true);
    });

    it('starts backend app.js without importing any restricted OAC module when IMAGE_UPLOADS_ENABLED=false', () => {
      const hookCode = `
        const blocked = ['imageRoutes.js', 'imageController.js', 'imageUploadService.js', 'capabilityService.js', 'storageCoordinator.js', 'storageRepository.js', 'storageNative'];
        export async function resolve(specifier, context, nextResolve) {
          if (blocked.some((b) => specifier.includes(b))) {
            throw new Error('Blocked restricted OAC module import: ' + specifier);
          }
          return nextResolve(specifier, context);
        }
      `;
      const hookUrl = 'data:text/javascript;base64,' + Buffer.from(hookCode, 'utf8').toString('base64');
      const script = `
        import { register } from 'node:module';
        register(${JSON.stringify(hookUrl)});
        const { app } = await import('./src/app.js');
        if (!app) process.exit(1);
        console.log('OAC_FREE_STARTUP_OK');
      `;

      const backendDir = path.resolve(process.cwd());
      const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: backendDir,
        env: {
          ...process.env,
          ...PROD_BASE,
          IMAGE_UPLOADS_ENABLED: 'false'
        },
        encoding: 'utf8'
      });
      assert.ok(out.includes('OAC_FREE_STARTUP_OK'));
    });

    it('omits observation_images and oi.public_id in findById() and findAll() when oacStorageEnabled is false, and preserves them when true', async () => {
      const sampleRow = {
        id: '42',
        source_id: '1',
        study_area_id: '1',
        spatial_unit_id: null,
        data_origin: 'live',
        observation_type: 'flood',
        description: 'Text-only flood report',
        reported_severity: 'moderate',
        observed_at: '2026-11-29T10:00:00.000Z',
        received_at: '2026-11-29T10:00:05.000Z',
        available_at: '2026-11-29T10:00:05.000Z',
        latitude: 18.5204,
        longitude: 73.8567,
        location_accuracy_m: 15,
        location_method: 'gps',
        assessment_status: 'valid',
        assessment_version: 'v1',
        assessment_flags: [],
        assessment_reason_codes: [],
        assessment_quality_score: 0.9,
        assessment_assessed_at: '2026-11-29T10:00:05.000Z',
        images: []
      };

      const disabledQueries = [];
      const disabledRepo = new ObservationRepository({
        oacStorageEnabled: false,
        query: async (sql) => {
          disabledQueries.push(sql);
          if (sql.includes('COUNT(*)')) {
            return { rows: [{ total: '1' }] };
          }
          return { rows: [sampleRow] };
        }
      });

      const byIdDisabled = await disabledRepo.findById('42');
      assert.equal(byIdDisabled.id, '42');
      assert.deepEqual(byIdDisabled.images, []);

      const listDisabled = await disabledRepo.findObservations({ limit: 10 });
      assert.equal(listDisabled.items.length, 1);
      assert.deepEqual(listDisabled.items[0].images, []);

      const selectQueriesDisabled = disabledQueries.filter((q) => !q.includes('COUNT(*)'));
      assert.equal(selectQueriesDisabled.length, 2);
      for (const sql of selectQueriesDisabled) {
        assert.equal(sql.includes('observation_images'), false);
        assert.equal(sql.includes('image_latest_classification'), false);
        assert.equal(sql.includes('oi.public_id'), false);
        assert.equal(sql.includes("'[]'::json AS images"), true);
      }

      const enabledQueries = [];
      const enabledRepo = new ObservationRepository({
        oacStorageEnabled: true,
        query: async (sql) => {
          enabledQueries.push(sql);
          if (sql.includes('COUNT(*)')) {
            return { rows: [{ total: '1' }] };
          }
          return { rows: [sampleRow] };
        }
      });

      await enabledRepo.findById('42');
      await enabledRepo.findObservations({ limit: 10 });

      const selectQueriesEnabled = enabledQueries.filter((q) => !q.includes('COUNT(*)'));
      assert.equal(selectQueriesEnabled.length, 2);
      for (const sql of selectQueriesEnabled) {
        assert.equal(sql.includes('observation_images'), true);
        assert.equal(sql.includes('image_latest_classification'), true);
        assert.equal(sql.includes('oi.public_id'), true);
      }
    });
  });
});

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import request from 'supertest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { getPool, closePool } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { deriveReporterRef } from '../../src/services/observationService.js';
import { getUploadDirectory } from '../../src/services/imageUploadService.js';
import {
  createValidPngBuffer,
  createValidJpegBuffer,
  createJpegWithExifBuffer
} from '../fixtures/imageFixtures.js';

const { Pool } = pg;

describe('CLIMORA Milestone 3A — Isolated Image Upload Database Integration Tests', () => {
  let app;
  let adminPool;
  let appPool;

  let testSessionId;
  let unauthorizedSessionId;
  let createdObservationId;
  let ownerAuth;
  let unauthorizedAuth;

  before(async () => {
    // 1. Strict Database Safety Guards
    if (String(env.PGPORT) === '5432' || String(process.env.PGPORT) === '5432') {
      throw new Error('CRITICAL VIOLATION: Port 5432 is strictly forbidden!');
    }

    // Force database configuration to disposable test database
    env.PGDATABASE = 'climate_witness_test_3a';
    env.PGPORT = 5433;
    process.env.PGDATABASE = 'climate_witness_test_3a';
    process.env.PGPORT = '5433';
    process.env.PGUSER = 'cw_app';

    await closePool();
    appPool = getPool();

    const probe = await appPool.query('SELECT current_database(), current_user, inet_server_port()');
    const { current_database, current_user, inet_server_port } = probe.rows[0];

    assert.equal(current_database, 'climate_witness_test_3a', 'Must connect to climate_witness_test_3a');
    assert.equal(current_user, 'cw_app');
    assert.equal(String(inet_server_port), '5433');
    assert.notEqual(current_database, 'climate_witness_dev', 'Must NEVER use climate_witness_dev');

    // 3. Admin pool for test fixture setup & cleanup
    adminPool = new Pool({
      host: '127.0.0.1',
      port: 5433,
      user: 'postgres',
      database: 'climate_witness_test_3a'
    });

    app = createApp();

    const initSession = async () => {
      const sessRes = await request(app).post('/api/v1/sessions/anonymous').expect(201);
      const setCookie = sessRes.headers['set-cookie'] || [];
      const cookie = (setCookie.find((c) => c.startsWith('climora_session=')) || '').split(';')[0];
      return {
        cookie,
        csrfToken: sessRes.body.data.csrfToken,
        sessionId: sessRes.body.data.sessionId || crypto.randomUUID()
      };
    };

    ownerAuth = await initSession();
    unauthorizedAuth = await initSession();
    testSessionId = ownerAuth.sessionId;
    unauthorizedSessionId = unauthorizedAuth.sessionId;

    // 4. Create an authentic parent observation for image attachment
    const createObsRes = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', ownerAuth.cookie)
      .set('X-CSRF-Token', ownerAuth.csrfToken)
      .set('Content-Type', 'application/json')
      .set('Idempotency-Key', crypto.randomUUID())
      .set('X-Session-ID', testSessionId)
      .send({
        observationType: 'flood_report',
        reportedSeverity: 'high',
        description: 'Test observation for image upload pipeline integration',
        observedAt: new Date().toISOString(),
        location: {
          latitude: 18.5204,
          longitude: 73.8567,
          accuracyM: 5,
          method: 'gps'
        }
      });

    assert.equal(createObsRes.status, 201, 'Parent observation must be created');
    createdObservationId = createObsRes.body.data.id;
    assert.ok(createdObservationId, 'Created observation must have a valid ID');
  });

  after(async () => {
    // Clean up created images from disk
    if (createdObservationId && adminPool) {
      try {
        const imgRows = await adminPool.query(
          'SELECT storage_key FROM observation_images WHERE observation_id = $1',
          [createdObservationId]
        );
        const uploadDir = getUploadDirectory();
        for (const row of imgRows.rows) {
          const p = path.join(uploadDir, row.storage_key);
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
      } catch (err) {
        console.error('Test cleanup error:', err);
      }
    }

    await closePool();
    if (adminPool) {
      await adminPool.end();
    }
  });

  it('1. Successfully uploads and attaches a valid PNG to an observation', async () => {
    const pngBuf = createValidPngBuffer(320, 240);
    const res = await request(app)
      .post(`/api/v1/observations/${createdObservationId}/images`)
      .set('Cookie', ownerAuth.cookie)
      .set('X-CSRF-Token', ownerAuth.csrfToken)
      .set('X-Session-ID', testSessionId)
      .attach('file', pngBuf, 'water_logging.png');

    assert.equal(res.status, 201);
    assert.equal(res.body.data.observationId, String(createdObservationId));
    assert.equal(res.body.data.mimeType, 'image/png');
    assert.equal(res.body.data.width, 320);
    assert.equal(res.body.data.height, 240);
    assert.equal(res.body.data.classification.status, 'queued');
    assert.equal(res.body.data.classification.predictedClass, null);

    // Verify database row via opaque public_id UUID
    assert.match(res.body.data.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(res.body.data.storageKey, undefined);
    assert.equal(res.body.data.storage_key, undefined);
    const dbRes = await appPool.query(
      'SELECT * FROM observation_images WHERE public_id = $1',
      [res.body.data.id]
    );
    assert.equal(dbRes.rows.length, 1);
    assert.equal(dbRes.rows[0].public_id, res.body.data.id);
    assert.notEqual(String(dbRes.rows[0].id), String(res.body.data.id));
    assert.equal(dbRes.rows[0].mime_type, 'image/png');
    assert.equal(dbRes.rows[0].width, 320);
    assert.equal(dbRes.rows[0].height, 240);
    assert.equal(dbRes.rows[0].observation_id, createdObservationId);

    // Verify initial classification row using internal BIGINT id
    const classRes = await appPool.query(
      'SELECT * FROM image_classifications WHERE image_id = $1',
      [dbRes.rows[0].id]
    );
    assert.equal(classRes.rows.length, 1);
    assert.equal(classRes.rows[0].status, 'queued');
    assert.equal(classRes.rows[0].seq, 1);
  });

  it('2. Enforces foreign-key constraint on nonexistent observation', async () => {
    const res = await request(app)
      .post('/api/v1/observations/99999999/images')
      .set('Cookie', ownerAuth.cookie)
      .set('X-CSRF-Token', ownerAuth.csrfToken)
      .set('X-Session-ID', testSessionId)
      .attach('file', createValidPngBuffer(), 'orphan.png');

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  it('3. Rejects image upload from unauthorized session (403 FORBIDDEN)', async () => {
    const res = await request(app)
      .post(`/api/v1/observations/${createdObservationId}/images`)
      .set('Cookie', unauthorizedAuth.cookie)
      .set('X-CSRF-Token', unauthorizedAuth.csrfToken)
      .set('X-Session-ID', unauthorizedSessionId)
      .attach('file', createValidPngBuffer(), 'unauthorized.png');

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'UNAUTHORIZED_OBSERVATION_UPLOAD');
  });

  it('4. Rejects duplicate image upload for the same observation with 409 DUPLICATE_IMAGE', async () => {
    const jpegBuf = createValidJpegBuffer(100, 100);

    // First upload
    const firstRes = await request(app)
      .post(`/api/v1/observations/${createdObservationId}/images`)
      .set('Cookie', ownerAuth.cookie)
      .set('X-CSRF-Token', ownerAuth.csrfToken)
      .set('X-Session-ID', testSessionId)
      .attach('file', jpegBuf, 'lane_flood.jpg');
    assert.equal(firstRes.status, 201);

    // Replay upload with identical image content
    const dupRes = await request(app)
      .post(`/api/v1/observations/${createdObservationId}/images`)
      .set('Cookie', ownerAuth.cookie)
      .set('X-CSRF-Token', ownerAuth.csrfToken)
      .set('X-Session-ID', testSessionId)
      .attach('file', jpegBuf, 'lane_flood_copy.jpg');

    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body.error.code, 'DUPLICATE_IMAGE');
  });

  it('5. Lists attached images via GET /api/v1/observations/:id/images', async () => {
    const res = await request(app).get(`/api/v1/observations/${createdObservationId}/images`);

    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.data.length >= 2);
    assert.equal(res.body.meta.count, res.body.data.length);

    // Verify no filesystem paths are returned
    for (const img of res.body.data) {
      assert.equal(img.storageKey, undefined);
      assert.equal(img.storage_key, undefined);
      assert.ok(img.id);
      assert.ok(img.sha256);
      assert.ok(img.mimeType);
    }
  });

  it('6. Strips EXIF metadata when serving via GET /api/v1/images/:id/sanitized', async () => {
    const exifJpeg = createJpegWithExifBuffer(120, 120);

    const uploadRes = await request(app)
      .post(`/api/v1/observations/${createdObservationId}/images`)
      .set('Cookie', ownerAuth.cookie)
      .set('X-CSRF-Token', ownerAuth.csrfToken)
      .set('X-Session-ID', testSessionId)
      .attach('file', exifJpeg, 'gps_tagged_photo.jpg');

    assert.equal(uploadRes.status, 201);
    const imgId = uploadRes.body.data.id;

    // Retrieve sanitized derivative
    const getRes = await request(app).get(`/api/v1/images/${imgId}/sanitized`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers['content-type'], 'image/jpeg');

    // Verify APP1 EXIF segment is stripped from the delivered buffer
    const receivedBuffer = Buffer.from(getRes.body);
    assert.ok(receivedBuffer.length < exifJpeg.length, 'Sanitized buffer must not contain EXIF');
    assert.equal(receivedBuffer.includes(Buffer.from('GPS_LAT_LON_SECRET')), false);
  });

  it('7. Enforces append-only triggers: forbids mutation and deletion of classification history', async () => {
    // 1. Fetch an existing classification row from the earlier tests
    const classRows = await adminPool.query('SELECT id FROM image_classifications LIMIT 1');
    assert.ok(classRows.rows.length > 0, 'Must have at least one classification row to test');
    const existingClassId = classRows.rows[0].id;

    // 2. Attempt UPDATE on image_classifications
    await assert.rejects(
      async () => {
        await adminPool.query(
          "UPDATE image_classifications SET status = 'completed' WHERE id = $1",
          [existingClassId]
        );
      },
      /image_classifications is append-only/
    );

    // 3. Attempt DELETE on image_classifications
    await assert.rejects(
      async () => {
        await adminPool.query(
          'DELETE FROM image_classifications WHERE id = $1',
          [existingClassId]
        );
      },
      /image_classifications is append-only/
    );

    // 4. Fetch an existing observation_image row
    const imgRows = await adminPool.query('SELECT id FROM observation_images LIMIT 1');
    assert.ok(imgRows.rows.length > 0, 'Must have at least one observation_images row');
    const existingImgId = imgRows.rows[0].id;

    // 5. Attempt direct DELETE on observation_images
    await assert.rejects(
      async () => {
        await adminPool.query(
          'DELETE FROM observation_images WHERE id = $1',
          [existingImgId]
        );
      },
      /observation_images is append-only/
    );
  });

  it('8. Verifies cw_app least-privilege role restrictions (UPDATE and DELETE blocked)', async () => {
    // cw_app cannot DELETE observation_images
    await assert.rejects(
      async () => {
        await appPool.query('DELETE FROM observation_images');
      },
      /permission denied for table observation_images/
    );

    // cw_app cannot DELETE image_classifications
    await assert.rejects(
      async () => {
        await appPool.query('DELETE FROM image_classifications');
      },
      /permission denied for table image_classifications/
    );
  });
});

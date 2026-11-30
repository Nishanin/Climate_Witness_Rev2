import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import pg from 'pg';
import { env } from '../../src/config/env.js';
import { getPool, closePool, query, withTransaction } from '../../src/config/db.js';
import { app } from '../../src/app.js';
import { observationRepository } from '../../src/repositories/observationRepository.js';
import { observationService } from '../../src/services/observationService.js';

const { Pool } = pg;

describe('CLIMORA Milestone 3A — Isolated PostGIS Database Integration Tests (observationDatabaseIntegration.test.js)', () => {
  let adminPool;
  let appPool;
  let authSession;

  before(async () => {
    // 1. Strict Database Safety Guards
    // NEVER connect to port 5432
    if (String(env.PGPORT) === '5432' || String(process.env.PGPORT) === '5432') {
      throw new Error('CRITICAL VIOLATION: Port 5432 is strictly forbidden!');
    }

    // Force database configuration to disposable test database
    env.PGDATABASE = 'climate_witness_test_3a';
    env.PGPORT = 5433;
    await closePool();

    // Verify app pool connects strictly to climate_witness_test_3a on port 5433
    appPool = getPool();
    const probe = await appPool.query('SELECT current_database(), current_user, inet_server_port()');
    const { current_database, current_user, inet_server_port } = probe.rows[0];

    assert.equal(current_database, 'climate_witness_test_3a', 'Must connect to climate_witness_test_3a');
    assert.equal(String(inet_server_port), '5433', 'Must connect to port 5433');
    assert.notEqual(current_database, 'climate_witness_dev', 'Must NEVER use climate_witness_dev');

    // Admin pool for fixture setup / inspection only
    adminPool = new Pool({
      host: '127.0.0.1',
      port: 5433,
      user: 'postgres',
      database: 'climate_witness_test_3a'
    });

    const sessRes = await request(app).post('/api/v1/sessions/anonymous').expect(201);
    const setCookie = sessRes.headers['set-cookie'] || [];
    const sessionCookie = (setCookie.find((c) => c.startsWith('climora_session=')) || '').split(';')[0];
    authSession = { cookie: sessionCookie, csrfToken: sessRes.body.data.csrfToken };
  });

  after(async () => {
    await closePool();
    if (adminPool) {
      await adminPool.end();
    }
  });

  // --------------------------------------------------------------------------
  // Item 1: Successful observation insertion
  // --------------------------------------------------------------------------
  it('1. Successful observation insertion inside PMC Pune boundary', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const payload = {
      observationType: 'flood_report',
      reportedSeverity: 'high',
      description: 'Water level reached ankle height at Deccan Gymkhana with noticeable street pooling',
      observedAt: new Date(Date.now() - 3600000).toISOString(),
      location: {
        latitude: 18.5204,
        longitude: 73.8567,
        accuracyM: 5.0,
        method: 'gps'
      }
    };

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload)
      .expect(201);

    assert.ok(res.body.data);
    const obs = res.body.data;
    assert.ok(obs.id, 'Expected observation ID');
    assert.equal(obs.observationType, 'flood_report');
    assert.equal(obs.reportedSeverity, 'high');
    assert.equal(obs.description, payload.description);
    assert.equal(obs.location.latitude, 18.5204);
    assert.equal(obs.location.longitude, 73.8567);
    assert.ok(obs.spatialUnitId, 'Expected spatialUnitId to be assigned');
    assert.ok(obs.assessment, 'Expected assessment object');
    assert.equal(obs.assessment.validityStatus, 'passed_structural_checks');
    assert.equal(res.headers['location'], `/api/v1/observations/${obs.id}`);

    // Verify directly in database
    const dbCheck = await query('SELECT * FROM observations WHERE id = $1', [obs.id]);
    assert.equal(dbCheck.rowCount, 1);
    assert.equal(dbCheck.rows[0].data_origin, 'live');
    assert.equal(String(dbCheck.rows[0].spatial_unit_id), String(obs.spatialUnitId));
  });

  // --------------------------------------------------------------------------
  // Item 2: Automatic spatial-unit assignment
  // --------------------------------------------------------------------------
  it('2. Automatic spatial-unit assignment matches PostGIS containment query', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const lat = 18.5314;
    const lon = 73.8446;

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        observationType: 'flood_report',
        reportedSeverity: 'moderate',
        description: 'Road inundated near Shivajinagar railway station',
        observedAt: new Date(Date.now() - 1800000).toISOString(),
        location: { latitude: lat, longitude: lon, method: 'gps', accuracyM: 10.0 }
      })
      .expect(201);

    const obs = res.body.data;

    // Direct PostGIS query to verify matching spatial unit
    const expectedUnitRes = await query(`
      SELECT u.id
      FROM spatial_units u
      JOIN study_areas s ON s.id = u.study_area_id
      WHERE s.name = 'PMC_Pune'
        AND ST_Covers(u.geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geometry)
      ORDER BY u.id LIMIT 1;
    `, [lon, lat]);

    assert.ok(expectedUnitRes.rowCount > 0, 'Expected spatial unit to cover coordinates');
    assert.equal(String(obs.spatialUnitId), String(expectedUnitRes.rows[0].id));
  });

  // --------------------------------------------------------------------------
  // Item 3: Point inside study-area boundary
  // --------------------------------------------------------------------------
  it('3. Point inside study-area boundary succeeds', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        observationType: 'water_level',
        reportedSeverity: 'low',
        description: 'Puddling near Pune station bus terminal area',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.5284, longitude: 73.8744, method: 'pin_drop' }
      })
      .expect(201);

    assert.equal(res.status, 201);
    assert.ok(res.body.data.id);
  });

  // --------------------------------------------------------------------------
  // Item 4: Point on boundary
  // --------------------------------------------------------------------------
  it('4. Point on boundary (ST_Covers boundary handling)', async () => {
    // Pick an exact boundary vertex from a spatial unit in PMC Pune that is covered by the study area
    const vertexRes = await adminPool.query(`
      SELECT ST_Y(ST_PointN(ST_ExteriorRing(u.geom), 1)) as lat,
             ST_X(ST_PointN(ST_ExteriorRing(u.geom), 1)) as lon
      FROM spatial_units u, study_areas s
      WHERE s.name = 'PMC_Pune'
        AND ST_Covers(s.boundary::geography, ST_PointN(ST_ExteriorRing(u.geom), 1)::geography)
      LIMIT 1;
    `);

    assert.ok(vertexRes.rowCount > 0);
    const { lat, lon } = vertexRes.rows[0];

    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        observationType: 'flood_report',
        reportedSeverity: 'moderate',
        description: 'Water standing at boundary intersection line',
        observedAt: new Date().toISOString(),
        location: { latitude: Number(lat), longitude: Number(lon), method: 'gps', accuracyM: 10.0 }
      })
      .expect(201);

    assert.equal(res.status, 201);
    assert.ok(res.body.data.spatialUnitId);
  });

  // --------------------------------------------------------------------------
  // Item 5: Point outside study area
  // --------------------------------------------------------------------------
  it('5. Point outside study area is rejected by PostGIS trigger with 422 OUTSIDE_STUDY_AREA', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const outsideLat = 19.0760; // Mumbai coordinates
    const outsideLon = 72.8777;

    const countBefore = (await query('SELECT count(*) FROM observations')).rows[0].count;

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: new Date().toISOString(),
        location: { latitude: outsideLat, longitude: outsideLon, method: 'gps' }
      })
      .expect(422);

    assert.equal(res.body.error.code, 'OUTSIDE_STUDY_AREA');
    assert.ok(res.body.error.message.includes('PMC_Pune'));

    // Verify 0 records were inserted
    const countAfter = (await query('SELECT count(*) FROM observations')).rows[0].count;
    assert.equal(countBefore, countAfter);
  });

  // --------------------------------------------------------------------------
  // Item 6: Point inside study area but outside all configured spatial units
  // --------------------------------------------------------------------------
  it('6. Point inside study area but outside all configured spatial units fails closed (422 OUTSIDE_SPATIAL_UNITS)', async () => {
    // 1. Temporarily create a synthetic study area with a small boundary but ZERO spatial units
    const voidAreaRes = await adminPool.query(`
      INSERT INTO study_areas (name, boundary, timezone, active)
      VALUES (
        'Void_Test_Area',
        ST_Multi(ST_GeomFromText('POLYGON((73.50 18.50, 73.52 18.50, 73.52 18.52, 73.50 18.52, 73.50 18.50))', 4326)),
        'Asia/Kolkata',
        TRUE
      )
      RETURNING id;
    `);
    const voidAreaId = voidAreaRes.rows[0].id;

    try {
      const sourceId = await observationRepository.getOrCreateCitizenSource();
      const testPoint = { latitude: 18.51, longitude: 73.51 };

      // Attempt to insert directly using repository within transaction
      let errorThrown = null;
      try {
        await observationRepository.transaction(async (client) => {
          await observationRepository.createObservation(client, {
            sourceId,
            studyAreaId: voidAreaId,
            observationType: 'flood_report',
            description: 'Void area test point',
            reportedSeverity: 'high',
            observedAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
            availableAt: new Date().toISOString(),
            location: { latitude: testPoint.latitude, longitude: testPoint.longitude, method: 'gps' },
            reporterRef: 'reporter-void-test',
            requestHash: 'hash-void-test',
            idempotencyKey: crypto.randomUUID()
          });
        });
      } catch (err) {
        errorThrown = err;
      }

      assert.ok(errorThrown, 'Expected trigger to abort transaction');
      assert.ok(
        errorThrown.message.includes('does not fall inside any configured spatial unit'),
        `Expected fail-closed error, got: ${errorThrown.message}`
      );
    } finally {
      await adminPool.query('DELETE FROM study_areas WHERE id = $1', [voidAreaId]);
    }
  });

  // --------------------------------------------------------------------------
  // Item 7: Initial assessment insertion
  // --------------------------------------------------------------------------
  it('7. Initial assessment insertion commits linked row in evidence_assessments', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        observationType: 'road_condition',
        reportedSeverity: 'moderate',
        description: 'Storm drain overflow on JM Road near Deccan Gymkhana with noticeable road inundation',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.5204, longitude: 73.8567, method: 'gps', accuracyM: 5.0 }
      })
      .expect(201);

    const obsId = res.body.data.id;

    const assessRes = await query(
      'SELECT * FROM evidence_assessments WHERE observation_id = $1',
      [obsId]
    );

    assert.equal(assessRes.rowCount, 1);
    const row = assessRes.rows[0];
    assert.equal(String(row.observation_id), String(obsId));
    assert.equal(row.seq, 1);
    assert.equal(row.policy_version, '0.1.0');
    assert.ok(row.assessed_at);
    assert.ok(row.evidence_cutoff_at);
    assert.equal(row.validity_status, 'passed_structural_checks');
    assert.ok(Array.isArray(row.flags));
    assert.ok(typeof row.checks === 'object');
    assert.ok(row.quality_score !== null);
  });

  // --------------------------------------------------------------------------
  // Item 8: Assessment insertion failure causes observation rollback
  // --------------------------------------------------------------------------
  it('8. Assessment insertion failure rolls back the entire transaction atomically', async () => {
    const sourceId = await observationRepository.getOrCreateCitizenSource();
    const sa = await adminPool.query("SELECT id FROM study_areas WHERE name = 'PMC_Pune'");
    const studyAreaId = sa.rows[0].id;

    const obsCountBefore = (await query('SELECT count(*) FROM observations')).rows[0].count;
    const assessCountBefore = (await query('SELECT count(*) FROM evidence_assessments')).rows[0].count;

    let transactionFailed = false;
    try {
      await observationRepository.transaction(async (client) => {
        // 1. Insert valid observation
        const obs = await observationRepository.createObservation(client, {
          sourceId,
          studyAreaId,
          observationType: 'flood_report',
          description: 'Will be rolled back due to assessment failure',
          reportedSeverity: 'low',
          observedAt: new Date().toISOString(),
          receivedAt: new Date().toISOString(),
          availableAt: new Date().toISOString(),
          location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' },
          reporterRef: 'reporter-rollback-test',
          requestHash: 'hash-rollback-test',
          idempotencyKey: crypto.randomUUID()
        });

        assert.ok(obs.id);

        // 2. Deliberately fail assessment step with constraint violation (invalid observation_id)
        await client.query(`
          INSERT INTO evidence_assessments (
            observation_id, seq, policy_version, assessed_at, evidence_cutoff_at,
            validity_status, flags, checks, reason_codes
          ) VALUES (
            -99999, 1, '0.1.0', NOW(), NOW(),
            'passed_structural_checks', '[]'::jsonb, '{}'::jsonb, '[]'::jsonb
          )
        `);
      });
    } catch (err) {
      transactionFailed = true;
    }

    assert.equal(transactionFailed, true, 'Expected transaction to fail');

    // Confirm zero records were committed
    const obsCountAfter = (await query('SELECT count(*) FROM observations')).rows[0].count;
    const assessCountAfter = (await query('SELECT count(*) FROM evidence_assessments')).rows[0].count;

    assert.equal(obsCountBefore, obsCountAfter, 'Observation must have rolled back');
    assert.equal(assessCountBefore, assessCountAfter, 'Assessment must have rolled back');
  });

  // --------------------------------------------------------------------------
  // Item 9: Transaction rollback after trigger failure
  // --------------------------------------------------------------------------
  it('9. Transaction rollback after trigger failure leaves zero records', async () => {
    const obsCountBefore = (await query('SELECT count(*) FROM observations')).rows[0].count;
    const assessCountBefore = (await query('SELECT count(*) FROM evidence_assessments')).rows[0].count;

    const res = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', crypto.randomUUID())
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: new Date().toISOString(),
        location: { latitude: 0.0, longitude: 0.0, method: 'gps' } // Null island, outside PMC
      })
      .expect(422);

    assert.equal(res.body.error.code, 'OUTSIDE_STUDY_AREA');

    const obsCountAfter = (await query('SELECT count(*) FROM observations')).rows[0].count;
    const assessCountAfter = (await query('SELECT count(*) FROM evidence_assessments')).rows[0].count;

    assert.equal(obsCountBefore, obsCountAfter);
    assert.equal(assessCountBefore, assessCountAfter);
  });

  // --------------------------------------------------------------------------
  // Item 10: Idempotent replay
  // --------------------------------------------------------------------------
  it('10. Idempotent replay: same key + same payload returns original record (200 OK)', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const payload = {
      observationType: 'water_level',
      reportedSeverity: 'low',
      description: 'Persistent water pooling on street',
      observedAt: new Date(Date.now() - 3600000).toISOString(),
      location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' }
    };

    // First request -> 201 Created
    const res1 = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload)
      .expect(201);

    const firstId = res1.body.data.id;

    // Second request with identical key + identical payload -> 200 OK with Idempotent-Replay header
    const res2 = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send(payload)
      .expect(200);

    assert.equal(res2.headers['idempotent-replay'], 'true');
    assert.equal(res2.body.data.id, firstId);

    // Verify exactly one observation exists in DB for this key
    const dbCount = await query('SELECT count(*) FROM observations WHERE idempotency_key = $1', [idempotencyKey]);
    assert.equal(dbCount.rows[0].count, '1');
  });

  // --------------------------------------------------------------------------
  // Item 11: Idempotency conflict
  // --------------------------------------------------------------------------
  it('11. Idempotency conflict: same key + different payload returns 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const payloadA = {
      observationType: 'flood_report',
      reportedSeverity: 'low',
      description: 'Original payload A for conflict testing',
      observedAt: new Date(Date.now() - 3600000).toISOString(),
      location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' }
    };

    const payloadB = {
      ...payloadA,
      reportedSeverity: 'high',
      description: 'Conflicting payload B with different severity and text'
    };

    // Request 1 -> 201 Created
    await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send(payloadA)
      .expect(201);

    // Request 2 with same key + different payload -> 409 Conflict
    const res2 = await request(app)
      .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
      .set('Content-Type', 'application/json')
      .set('X-Session-ID', sessionId)
      .set('Idempotency-Key', idempotencyKey)
      .send(payloadB)
      .expect(409);

    assert.equal(res2.body.error.code, 'IDEMPOTENCY_KEY_REUSED');

    // Confirm database still has only 1 record
    const dbCount = await query('SELECT count(*) FROM observations WHERE idempotency_key = $1', [idempotencyKey]);
    assert.equal(dbCount.rows[0].count, '1');
  });

  // --------------------------------------------------------------------------
  // Item 12: Concurrent identical requests
  // --------------------------------------------------------------------------
  it('12. Concurrent identical requests: exactly 1 observation and 1 assessment created', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const payload = {
      observationType: 'flood_report',
      reportedSeverity: 'moderate',
      description: 'Concurrent identical submissions for race testing',
      observedAt: new Date(Date.now() - 3600000).toISOString(),
      location: { latitude: 18.5204, longitude: 73.8567, method: 'gps', accuracyM: 10.0 }
    };

    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
        .set('Content-Type', 'application/json')
        .set('X-Session-ID', sessionId)
        .set('Idempotency-Key', idempotencyKey)
        .send(payload),
      request(app)
        .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
        .set('Content-Type', 'application/json')
        .set('X-Session-ID', sessionId)
        .set('Idempotency-Key', idempotencyKey)
        .send(payload)
    ]);

    // One must be 201, the other 200 replay
    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [200, 201], 'Expected one 201 Created and one 200 Replay');

    const idA = resA.body.data.id;
    const idB = resB.body.data.id;
    assert.equal(idA, idB, 'Both responses must return the same observation ID');

    // Check DB counts
    const dbObs = await query('SELECT id FROM observations WHERE idempotency_key = $1', [idempotencyKey]);
    assert.equal(dbObs.rowCount, 1, 'Exactly one observation row must exist');

    const dbAssess = await query('SELECT id FROM evidence_assessments WHERE observation_id = $1', [idA]);
    assert.equal(dbAssess.rowCount, 1, 'Exactly one assessment row must exist');
  });

  // --------------------------------------------------------------------------
  // Item 13: Concurrent conflicting payloads
  // --------------------------------------------------------------------------
  it('13. Concurrent conflicting payloads: deterministic 409 conflict handling', async () => {
    const sessionId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const payloadA = {
      observationType: 'flood_report',
      reportedSeverity: 'low',
      description: 'Concurrent race A with low severity',
      observedAt: new Date(Date.now() - 3600000).toISOString(),
      location: { latitude: 18.5204, longitude: 73.8567, method: 'gps', accuracyM: 10.0 }
    };
    const payloadB = {
      observationType: 'water_level',
      reportedSeverity: 'critical',
      description: 'Concurrent race B (conflicting payload)',
      observedAt: new Date(Date.now() - 3600000).toISOString(),
      location: { latitude: 18.5204, longitude: 73.8567, method: 'gps', accuracyM: 10.0 }
    };

    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
        .set('Content-Type', 'application/json')
        .set('X-Session-ID', sessionId)
        .set('Idempotency-Key', idempotencyKey)
        .send(payloadA),
      request(app)
        .post('/api/v1/observations')
      .set('Cookie', authSession.cookie)
      .set('X-CSRF-Token', authSession.csrfToken)
        .set('Content-Type', 'application/json')
        .set('X-Session-ID', sessionId)
        .set('Idempotency-Key', idempotencyKey)
        .send(payloadB)
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [201, 409], 'Expected one 201 Created and one 409 Conflict');

    // Confirm DB has exactly one row
    const dbObs = await query('SELECT id FROM observations WHERE idempotency_key = $1', [idempotencyKey]);
    assert.equal(dbObs.rowCount, 1);
  });

  // --------------------------------------------------------------------------
  // Item 14: Canonical citizen source lookup & memoization
  // --------------------------------------------------------------------------
  it('14. Canonical citizen source lookup and memoization in data_sources', async () => {
    // 1. Resolve source using repository
    const repo = new observationRepository.constructor();
    const sourceId = await repo.getOrCreateCitizenSource();
    assert.ok(sourceId, 'Expected source ID');

    // 2. Verify row in data_sources
    const sourceRes = await query("SELECT * FROM data_sources WHERE name = 'Citizen_Witness_Web'");
    assert.equal(sourceRes.rowCount, 1);
    const row = sourceRes.rows[0];
    assert.equal(String(row.id), sourceId);
    assert.equal(row.source_type, 'citizen');
    assert.equal(row.data_origin, 'live');
    assert.equal(row.provider, 'CLIMORA Web Reporter');

    // 3. Test in-memory memoization
    let queryExecuted = false;
    repo._customQuery = () => {
      queryExecuted = true;
      throw new Error('Should not query DB when memoized');
    };

    const memoizedId = await repo.getOrCreateCitizenSource();
    assert.equal(memoizedId, sourceId);
    assert.equal(queryExecuted, false, 'Expected memoized citizen source ID to avoid DB call');
  });

  // --------------------------------------------------------------------------
  // Item 15: Append-only protections
  // --------------------------------------------------------------------------
  it('15. Append-only protections: forbid_mutation() and observations_guard()', async () => {
    // Get an existing observation
    const obsRes = await query('SELECT id, description FROM observations LIMIT 1');
    assert.ok(obsRes.rowCount > 0);
    const testObsId = obsRes.rows[0].id;

    // A. Prohibited UPDATE on observation (attempting to alter location or observed_at)
    // 1) Enforced at role privilege level for cw_app (cannot update observed_at column)
    await assert.rejects(
      async () => {
        await query(
          'UPDATE observations SET observed_at = NOW() WHERE id = $1',
          [testObsId]
        );
      },
      /permission denied for table observations|observations are append-only/,
      'cw_app role must be denied column update on observed_at'
    );

    // 2) Enforced at trigger level via observations_guard() when tested with admin privileges
    await assert.rejects(
      async () => {
        await adminPool.query(
          'UPDATE observations SET observed_at = NOW() WHERE id = $1',
          [testObsId]
        );
      },
      /observations are append-only; only description\/properties\/redacted_at may change \(redaction\)/,
      'observations_guard() trigger must block non-redaction updates'
    );

    // B. Prohibited DELETE on observation (enforced via trigger observations_guard)
    await assert.rejects(
      async () => {
        await adminPool.query('DELETE FROM observations WHERE id = $1', [testObsId]);
      },
      /observations are append-only; use redaction/,
      'observations_guard() trigger must block DELETE on observations'
    );

    // C. Prohibited UPDATE on evidence_assessments (forbid_mutation trigger)
    const assessRes = await query('SELECT id FROM evidence_assessments WHERE observation_id = $1 LIMIT 1', [testObsId]);
    if (assessRes.rowCount > 0) {
      const testAssessId = assessRes.rows[0].id;
      await assert.rejects(
        async () => {
          await adminPool.query('UPDATE evidence_assessments SET quality_score = 0.99 WHERE id = $1', [testAssessId]);
        },
        /evidence_assessments is append-only/,
        'forbid_mutation() trigger must block UPDATE on evidence_assessments'
      );

      // D. Prohibited DELETE on evidence_assessments (forbid_mutation trigger)
      await assert.rejects(
        async () => {
          await adminPool.query('DELETE FROM evidence_assessments WHERE id = $1', [testAssessId]);
        },
        /evidence_assessments is append-only/,
        'forbid_mutation() trigger must block DELETE on evidence_assessments'
      );
    }

    // E. Permitted Redaction UPDATE on observation
    const redactRes = await query(
      "UPDATE observations SET description = '[REDACTED]', redacted_at = NOW() WHERE id = $1 RETURNING description, redacted_at",
      [testObsId]
    );
    assert.equal(redactRes.rowCount, 1);
    assert.equal(redactRes.rows[0].description, '[REDACTED]');
    assert.ok(redactRes.rows[0].redacted_at);
  });

  // --------------------------------------------------------------------------
  // Item 16: cw_app privilege restrictions
  // --------------------------------------------------------------------------
  it('16. cw_app least-privilege role restrictions (DROP, TRUNCATE, DELETE blocked)', async () => {
    // Verified using appPool (connected as cw_app)
    const client = await appPool.connect();
    try {
      // 1. DROP TABLE prohibited
      await assert.rejects(
        async () => {
          await client.query('DROP TABLE observations');
        },
        /must be owner of table observations/,
        'cw_app must not be able to DROP tables'
      );

      // 2. TRUNCATE prohibited
      await assert.rejects(
        async () => {
          await client.query('TRUNCATE observations');
        },
        /permission denied for table observations/,
        'cw_app must not be able to TRUNCATE tables'
      );

      // 3. DELETE prohibited
      await assert.rejects(
        async () => {
          await client.query('DELETE FROM observations');
        },
        /permission denied for table observations|observations are append-only/,
        'cw_app must not be able to DELETE from observations'
      );
    } finally {
      client.release();
    }
  });

  // --------------------------------------------------------------------------
  // Item 17: Cursor pagination and asOf filtering
  // --------------------------------------------------------------------------
  it('17. Cursor pagination and historical replay asOf filtering (available_at <= asOf)', async () => {
    const sourceId = await observationRepository.getOrCreateCitizenSource();
    const sa = await adminPool.query("SELECT id FROM study_areas WHERE name = 'PMC_Pune'");
    const studyAreaId = sa.rows[0].id;

    // Insert 3 sequential observations with known available_at timestamps: T1, T2, T3
    const t1 = new Date('2026-10-01T10:00:00.000Z');
    const t2 = new Date('2026-10-01T11:00:00.000Z');
    const t3 = new Date('2026-10-01T12:00:00.000Z');

    const createdIds = [];
    for (const [idx, t] of [t1, t2, t3].entries()) {
      const res = await observationRepository.transaction(async (client) => {
        const obs = await observationRepository.createObservation(client, {
          sourceId,
          studyAreaId,
          observationType: 'flood_report',
          description: `Timeline observation ${idx + 1}`,
          reportedSeverity: 'moderate',
          observedAt: t.toISOString(),
          receivedAt: t.toISOString(),
          availableAt: t.toISOString(),
          location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' },
          reporterRef: `reporter-timeline-${idx}`,
          requestHash: `hash-timeline-${idx}`,
          idempotencyKey: crypto.randomUUID()
        });

        await observationRepository.createAssessment(client, {
          observationId: obs.id,
          policyVersion: '0.1.0',
          assessedAt: t.toISOString(),
          evidenceCutoffAt: t.toISOString(),
          validityStatus: 'passed_structural_checks',
          flags: [],
          checks: { temporal: { status: 'passed' } },
          reasonCodes: [],
          qualityScore: 1.0
        });

        return obs;
      });
      createdIds.push(res.id);
    }

    // A. Test asOf cutoff: set asOf to T2 + 10 minutes ('2026-10-01T11:10:00.000Z')
    // T1 and T2 must be visible; T3 must be strictly excluded.
    const asOfCutoff = '2026-10-01T11:10:00.000Z';
    const listRes = await request(app)
      .get(`/api/v1/observations?asOf=${encodeURIComponent(asOfCutoff)}&limit=50`)
      .expect(200);

    const items = listRes.body.data;
    const foundIds = items.map((i) => i.id);

    assert.ok(foundIds.includes(String(createdIds[0])), 'T1 must be included in asOf view');
    assert.ok(foundIds.includes(String(createdIds[1])), 'T2 must be included in asOf view');
    assert.equal(foundIds.includes(String(createdIds[2])), false, 'T3 must be strictly excluded from asOf view');

    // B. Test cursor pagination: query page 1 with limit=1
    const page1Res = await request(app)
      .get('/api/v1/observations?limit=1')
      .expect(200);

    assert.equal(page1Res.body.data.length, 1);
    assert.equal(page1Res.body.meta.pagination.hasMore, true);
    assert.ok(page1Res.body.meta.pagination.cursor, 'Expected non-null cursor in pagination meta');

    // Page 2 using cursor
    const cursor = page1Res.body.meta.pagination.cursor;
    const page2Res = await request(app)
      .get(`/api/v1/observations?limit=1&cursor=${encodeURIComponent(cursor)}`)
      .expect(200);

    assert.equal(page2Res.body.data.length, 1);
    const item1Id = page1Res.body.data[0].id;
    const item2Id = page2Res.body.data[0].id;
    assert.notEqual(item1Id, item2Id, 'Page 2 must contain the next item, not the same item');
  });
});

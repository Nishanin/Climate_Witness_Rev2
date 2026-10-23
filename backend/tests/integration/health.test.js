import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';

describe('Health and Liveness API Routes (health.test.js)', () => {
  const app = createApp();

  it('GET /api/v1/health should return 200 with process liveness status', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.service, 'climate-witness-backend');
    assert.equal(res.body.version, '0.1.0');
    assert.ok(typeof res.body.timestamp === 'string');
    assert.ok(typeof res.body.uptimeSeconds === 'number');

    // Confirm request ID header is generated and returned
    assert.ok(res.headers['x-request-id']);
  });

  it('GET /api/v1/health liveness probe should be independent of database connectivity', async () => {
    // Process liveness should immediately report 200 without connecting to DB
    const res = await request(app)
      .get('/api/v1/health')
      .expect(200);

    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.dependencies, undefined, 'Liveness probe must not return database dependencies');
  });

  it('GET /api/v1/ready should return 200 with database and PostGIS status', async () => {
    const res = await request(app)
      .get('/api/v1/ready')
      .expect('Content-Type', /json/)
      .expect(200);

    assert.equal(res.body.status, 'ready');
    assert.equal(res.body.service, 'climate-witness-backend');
    assert.ok(res.body.dependencies);
    assert.equal(res.body.dependencies.database.status, 'connected');
    assert.equal(res.body.dependencies.database.user, 'cw_app');
    assert.equal(res.body.dependencies.postgis.status, 'available');
    assert.ok(res.body.dependencies.postgis.version.includes('3.3'));
    assert.ok(typeof res.body.timestamp === 'string');
  });

  it('GET /api/v1/unknown should return 404 with structured error JSON', async () => {
    const res = await request(app)
      .get('/api/v1/unknown-endpoint-for-testing')
      .expect('Content-Type', /json/)
      .expect(404);

    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.ok(res.body.error.message.includes('/api/v1/unknown-endpoint-for-testing'));
    assert.ok(res.body.error.requestId);
  });
});

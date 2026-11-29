import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { interpretReportSchema } from '../../src/validators/aiValidator.js';
import { getRainfallQuerySchema } from '../../src/validators/environmentalValidator.js';
import {
  getStudyAreasQuerySchema,
  getStudyAreaParamsSchema,
  getSpatialUnitsQuerySchema
} from '../../src/validators/studyAreaValidator.js';
import { observationHeadersSchema } from '../../src/validators/observationValidator.js';
import { weatherQuerySchema } from '../../src/validators/weatherValidator.js';
import { structuralAssessmentOutputSchema } from '../../src/services/structuralAssessment.js';
import { validateEnv } from '../../src/config/env.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('Zod 4 Migration Regression Tests (zod4Migration.test.js)', () => {
  describe('1. aiValidator.js', () => {
    it('accepts valid report payload with optional nullish observationId', () => {
      const parsed = interpretReportSchema.parse({
        description: '  Knee-deep water near Shivajinagar  ',
        observationId: null,
        observation_id: 42
      });
      assert.equal(parsed.description, 'Knee-deep water near Shivajinagar');
      assert.equal(parsed.observationId, null);
      assert.equal(parsed.observation_id, 42);
    });

    it('preserves custom required and invalid-type error messages', () => {
      const missingRes = interpretReportSchema.safeParse({});
      assert.equal(missingRes.success, false);
      assert.equal(missingRes.error.issues[0].message, 'description is required');

      const wrongTypeRes = interpretReportSchema.safeParse({ description: 12345 });
      assert.equal(wrongTypeRes.success, false);
      assert.equal(wrongTypeRes.error.issues[0].message, 'description must be a string');
    });
  });

  describe('2. environmentalValidator.js', () => {
    it('transforms valid bbox and applies defaults', () => {
      const parsed = getRainfallQuerySchema.parse({
        bbox: '73.7,18.4,73.9,18.6',
        limit: '25'
      });
      assert.deepEqual(parsed.bbox, [73.7, 18.4, 73.9, 18.6]);
      assert.equal(parsed.limit, 25);
      assert.equal(parsed.offset, 0);
      assert.equal(parsed.variable, 'rain_rate');
    });

    it('rejects inverted bbox bounds and unknown strict keys', () => {
      const badBbox = getRainfallQuerySchema.safeParse({ bbox: '73.9,18.4,73.7,18.6' });
      assert.equal(badBbox.success, false);
      assert.match(badBbox.error.issues[0].message, /min values must be strictly less than max/);

      const extraKey = getRainfallQuerySchema.safeParse({ unknownParam: 'x' });
      assert.equal(extraKey.success, false);
    });
  });

  describe('3. studyAreaValidator.js', () => {
    it('coerces spatial unit query limits and rejects out-of-bounds or unknown keys', () => {
      const valid = getSpatialUnitsQuerySchema.parse({
        limit: '150',
        offset: '10',
        bbox: '73.75,18.45,73.95,18.60'
      });
      assert.equal(valid.limit, 150);
      assert.equal(valid.offset, 10);
      assert.deepEqual(valid.bbox, [73.75, 18.45, 73.95, 18.6]);

      assert.equal(getStudyAreasQuerySchema.safeParse({ active: 'true', hack: 1 }).success, false);
      assert.equal(getStudyAreaParamsSchema.safeParse({ studyAreaId: '' }).success, false);
      assert.equal(getSpatialUnitsQuerySchema.safeParse({ limit: '5000' }).success, false);
    });
  });

  describe('4. structuralAssessment.js', () => {
    it('validates record checks, transforms Date, and rejects missing required fields', () => {
      const now = new Date('2026-11-29T10:00:00.000Z');
      const parsed = structuralAssessmentOutputSchema.parse({
        validityStatus: 'passed_structural_checks',
        qualityScore: 0.92,
        flags: [],
        reasonCodes: ['OK'],
        checks: { spatialCheck: true, temporalCheck: { deltaMs: 100 } },
        assessedAt: now
      });
      assert.equal(parsed.assessedAt, '2026-11-29T10:00:00.000Z');
      assert.equal(parsed.checks.spatialCheck, true);

      const missing = structuralAssessmentOutputSchema.safeParse({
        validityStatus: 'passed_structural_checks',
        qualityScore: 0.5
      });
      assert.equal(missing.success, false);
    });
  });

  describe('5. UUID and weather validation contracts', () => {
    it('validates RFC 4122 UUIDs, rejects invalid UUIDs, and preserves nil UUID contract', () => {
      const valid = observationHeadersSchema.safeParse({
        'idempotency-key': '550e8400-e29b-41d4-a716-446655440000',
        'x-session-id': '123e4567-e89b-42d3-a456-426614174000'
      });
      assert.equal(valid.success, true);

      const invalid = observationHeadersSchema.safeParse({
        'idempotency-key': 'not-a-uuid',
        'x-session-id': '123e4567-e89b-42d3-a456-426614174000'
      });
      assert.equal(invalid.success, false);
      assert.match(invalid.error.issues[0].message, /valid UUID/);

      const nilUuid = observationHeadersSchema.safeParse({
        'idempotency-key': '00000000-0000-0000-0000-000000000000',
        'x-session-id': '550e8400-e29b-41d4-a716-446655440000'
      });
      assert.equal(nilUuid.success, true);

      const badLat = weatherQuerySchema.safeParse({ lat: 'abc', lon: '73.85' });
      assert.equal(badLat.success, false);
      assert.equal(badLat.error.issues[0].message, 'Latitude must be a valid number');
    });
  });

  describe('6. env.js & errorHandler.js ZodError formatting', () => {
    it('parses valid environment and formats ZodError into 400 VALIDATION_ERROR', () => {
      const cfg = validateEnv({ PORT: '3001', NODE_ENV: 'test' });
      assert.equal(cfg.PORT, 3001);

      const parsed = getRainfallQuerySchema.safeParse({ limit: '9999' });
      assert.equal(parsed.success, false);

      let statusCode = null;
      let jsonBody = null;
      const res = {
        status(code) {
          statusCode = code;
          return this;
        },
        json(body) {
          jsonBody = body;
          return this;
        }
      };

      errorHandler(parsed.error, { id: 'req-zod4-1' }, res, () => {});
      assert.equal(statusCode, 400);
      assert.equal(jsonBody.error.code, 'VALIDATION_ERROR');
      assert.ok(Array.isArray(jsonBody.error.details));
      assert.equal(jsonBody.error.details[0].path, 'limit');
    });
  });
});

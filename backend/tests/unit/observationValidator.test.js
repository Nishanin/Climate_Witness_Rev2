import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  observationHeadersSchema,
  createObservationSchema,
  buildCreateObservationSchema,
  getObservationsQuerySchema,
  MAX_FUTURE_TOLERANCE_MS,
  MAX_AGE_MS,
  REVIEW_THRESHOLD_AGE_MS
} from '../../src/validators/observationValidator.js';

describe('Observation Validator Unit Tests (observationValidator.test.js)', () => {
  const validUUID1 = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
  const validUUID2 = 'f8a129d3-5b32-47ef-87b4-329482103821';

  describe('Headers Validation (observationHeadersSchema)', () => {
    it('should accept valid UUID headers', () => {
      const headers = {
        'idempotency-key': validUUID1,
        'x-session-id': validUUID2
      };
      const parsed = observationHeadersSchema.parse(headers);
      assert.equal(parsed['idempotency-key'], validUUID1);
      assert.equal(parsed['x-session-id'], validUUID2);
    });

    it('should reject missing idempotency-key header', () => {
      const headers = { 'x-session-id': validUUID2 };
      assert.throws(
        () => observationHeadersSchema.parse(headers),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('idempotency-key')));
          return true;
        }
      );
    });

    it('should reject non-UUID idempotency-key header', () => {
      const headers = {
        'idempotency-key': 'not-a-uuid-string',
        'x-session-id': validUUID2
      };
      assert.throws(
        () => observationHeadersSchema.parse(headers),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('valid UUID')));
          return true;
        }
      );
    });

    it('should reject missing x-session-id header', () => {
      const headers = { 'idempotency-key': validUUID1 };
      assert.throws(
        () => observationHeadersSchema.parse(headers),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('x-session-id')));
          return true;
        }
      );
    });

    it('should reject non-UUID x-session-id header', () => {
      const headers = {
        'idempotency-key': validUUID1,
        'x-session-id': 'invalid-session'
      };
      assert.throws(
        () => observationHeadersSchema.parse(headers),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('valid UUID')));
          return true;
        }
      );
    });
  });

  describe('Payload Validation (createObservationSchema)', () => {
    const getValidPayload = () => ({
      observationType: 'flood_report',
      reportedSeverity: 'moderate',
      description: 'Water overflowing curb near Shivajinagar junction',
      observedAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(), // 30 min ago
      location: {
        latitude: 18.5312,
        longitude: 73.8445,
        accuracyM: 12.5,
        method: 'gps'
      }
    });

    it('should accept a well-formed valid payload', () => {
      const payload = getValidPayload();
      const parsed = createObservationSchema.parse(payload);
      assert.equal(parsed.observationType, 'flood_report');
      assert.equal(parsed.reportedSeverity, 'moderate');
      assert.equal(parsed.location.latitude, 18.5312);
    });

    it('should default reportedSeverity to "unknown" when omitted', () => {
      const payload = getValidPayload();
      delete payload.reportedSeverity;
      const parsed = createObservationSchema.parse(payload);
      assert.equal(parsed.reportedSeverity, 'unknown');
    });

    it('should reject client-supplied authoritative sourceId', () => {
      const payload = { ...getValidPayload(), sourceId: '1' };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('authoritative')));
          return true;
        }
      );
    });

    it('should reject client-supplied authoritative reporterRef', () => {
      const payload = { ...getValidPayload(), reporterRef: 'spoofed_ref' };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('authoritative')));
          return true;
        }
      );
    });

    it('should reject client-supplied authoritative spatialUnitId', () => {
      const payload = { ...getValidPayload(), spatialUnitId: '527' };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('authoritative')));
          return true;
        }
      );
    });

    it('should reject invalid observationType', () => {
      const payload = { ...getValidPayload(), observationType: 'earthquake' };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('observationType')));
          return true;
        }
      );
    });

    it('should reject description exceeding 2000 characters', () => {
      const payload = { ...getValidPayload(), description: 'x'.repeat(2001) };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('2000 characters')));
          return true;
        }
      );
    });

    it('should reject future timestamp exceeding 5 minutes tolerance', () => {
      const futureMs = Date.now() + 6 * 60 * 1000; // 6 minutes in future
      const payload = { ...getValidPayload(), observedAt: new Date(futureMs).toISOString() };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('more than 5 minutes in the future')));
          return true;
        }
      );
    });

    it('should accept future timestamp within 5 minutes tolerance', () => {
      const futureMs = Date.now() + 3 * 60 * 1000; // 3 minutes in future (e.g. slight clock skew)
      const payload = { ...getValidPayload(), observedAt: new Date(futureMs).toISOString() };
      const parsed = createObservationSchema.parse(payload);
      assert.ok(parsed);
    });

    it('should reject historical timestamp older than 48 hours', () => {
      const oldMs = Date.now() - 49 * 60 * 60 * 1000; // 49 hours ago
      const payload = { ...getValidPayload(), observedAt: new Date(oldMs).toISOString() };
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('older than 48 hours')));
          return true;
        }
      );
    });

    it('should accept historical timestamp within 48 hours (e.g. 30 hours ago)', () => {
      const oldMs = Date.now() - 30 * 60 * 60 * 1000; // 30 hours ago (valid, but >24h for review)
      const payload = { ...getValidPayload(), observedAt: new Date(oldMs).toISOString() };
      const parsed = createObservationSchema.parse(payload);
      assert.ok(parsed);
    });

    it('should reject invalid coordinates (latitude out of range)', () => {
      const payload = getValidPayload();
      payload.location.latitude = 95.0;
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('latitude')));
          return true;
        }
      );
    });

    it('should reject invalid coordinates (longitude out of range)', () => {
      const payload = getValidPayload();
      payload.location.longitude = -190.0;
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('longitude')));
          return true;
        }
      );
    });

    it('should reject negative location accuracy', () => {
      const payload = getValidPayload();
      payload.location.accuracyM = -5;
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('accuracyM')));
          return true;
        }
      );
    });

    it('should reject invalid location method', () => {
      const payload = getValidPayload();
      payload.location.method = 'telepathy';
      assert.throws(
        () => createObservationSchema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.path.includes('method')));
          return true;
        }
      );
    });

    it('should reject unknown additional fields via strict()', () => {
      const payload = { ...getValidPayload(), unexpectedField: 'injected' };
      assert.throws(() => createObservationSchema.parse(payload));
    });
  });

  describe('GET Query Validation (getObservationsQuerySchema)', () => {
    it('should accept empty query with defaults', () => {
      const parsed = getObservationsQuerySchema.parse({});
      assert.equal(parsed.limit, 50);
    });

    it('should accept valid query parameters', () => {
      const query = {
        asOf: '2026-10-25T12:00:00.000Z',
        from: '2026-10-25T00:00:00.000Z',
        to: '2026-10-25T12:00:00.000Z',
        bbox: '73.80,18.50,73.90,18.60',
        limit: '100',
        cursor: 'ZXlKa...'
      };
      const parsed = getObservationsQuerySchema.parse(query);
      assert.equal(parsed.limit, 100);
      assert.deepEqual(parsed.bbox, [73.80, 18.50, 73.90, 18.60]);
    });

    it('should reject from date later than to date', () => {
      const query = {
        from: '2026-10-25T18:00:00.000Z',
        to: '2026-10-25T06:00:00.000Z'
      };
      assert.throws(
        () => getObservationsQuerySchema.parse(query),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('earlier than or equal to')));
          return true;
        }
      );
    });

    it('should reject limit greater than 200', () => {
      assert.throws(() => getObservationsQuerySchema.parse({ limit: '500' }));
    });
  });

  describe('F-01 Reference-Time Boundary Validation (buildCreateObservationSchema)', () => {
    const fixedReferenceTime = new Date('2026-10-25T12:00:00.000Z');
    const refMs = fixedReferenceTime.getTime();

    const getBasePayload = () => ({
      observationType: 'flood_report',
      reportedSeverity: 'moderate',
      description: 'Water accumulation on roadway',
      observedAt: fixedReferenceTime.toISOString(),
      location: {
        latitude: 18.5204,
        longitude: 73.8567,
        accuracyM: 5.0,
        method: 'gps'
      }
    });

    it('should accept a timestamp exactly 5 minutes in the future', () => {
      const exactFutureMs = refMs + MAX_FUTURE_TOLERANCE_MS; // +300000 ms
      const payload = { ...getBasePayload(), observedAt: new Date(exactFutureMs).toISOString() };
      const schema = buildCreateObservationSchema(fixedReferenceTime);
      const parsed = schema.parse(payload);
      assert.equal(parsed.observedAt, new Date(exactFutureMs).toISOString());
    });

    it('should reject a timestamp just beyond the 5-minute allowance (5m + 1ms)', () => {
      const beyondFutureMs = refMs + MAX_FUTURE_TOLERANCE_MS + 1; // +300001 ms
      const payload = { ...getBasePayload(), observedAt: new Date(beyondFutureMs).toISOString() };
      const schema = buildCreateObservationSchema(fixedReferenceTime);
      assert.throws(
        () => schema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('more than 5 minutes in the future')));
          return true;
        }
      );
    });

    it('should accept a timestamp exactly 24 hours old', () => {
      const exact24hMs = refMs - REVIEW_THRESHOLD_AGE_MS; // -86400000 ms
      const payload = { ...getBasePayload(), observedAt: new Date(exact24hMs).toISOString() };
      const schema = buildCreateObservationSchema(fixedReferenceTime);
      const parsed = schema.parse(payload);
      assert.equal(parsed.observedAt, new Date(exact24hMs).toISOString());
    });

    it('should accept a timestamp older than 24 hours in validator (e.g. 25 hours ago)', () => {
      const older24hMs = refMs - (REVIEW_THRESHOLD_AGE_MS + 3600 * 1000); // -25 hours
      const payload = { ...getBasePayload(), observedAt: new Date(older24hMs).toISOString() };
      const schema = buildCreateObservationSchema(fixedReferenceTime);
      const parsed = schema.parse(payload);
      assert.ok(parsed);
    });

    it('should accept a timestamp exactly 48 hours old', () => {
      const exact48hMs = refMs - MAX_AGE_MS; // -172800000 ms
      const payload = { ...getBasePayload(), observedAt: new Date(exact48hMs).toISOString() };
      const schema = buildCreateObservationSchema(fixedReferenceTime);
      const parsed = schema.parse(payload);
      assert.equal(parsed.observedAt, new Date(exact48hMs).toISOString());
    });

    it('should reject a timestamp beyond 48 hours (48h + 1ms)', () => {
      const beyond48hMs = refMs - MAX_AGE_MS - 1; // -172800001 ms
      const payload = { ...getBasePayload(), observedAt: new Date(beyond48hMs).toISOString() };
      const schema = buildCreateObservationSchema(fixedReferenceTime);
      assert.throws(
        () => schema.parse(payload),
        (err) => {
          assert.ok(err.issues.some((i) => i.message.includes('older than 48 hours')));
          return true;
        }
      );
    });

    it('should isolate evaluation from system clock drift via explicit reference time', () => {
      // Simulate an observation that would be rejected under the real current time,
      // but is completely valid under the historical reference time.
      const historicRef = new Date('2024-07-25T10:00:00.000Z');
      const validHistoricObs = new Date('2024-07-25T09:30:00.000Z').toISOString();
      const payload = { ...getBasePayload(), observedAt: validHistoricObs };

      // Under default schema (evaluating against now), 2024 is older than 48h and rejected
      assert.throws(() => createObservationSchema.parse(payload));

      // Under injected reference time, it is evaluated relative to 2024-07-25 and accepted
      const customSchema = buildCreateObservationSchema(historicRef);
      const parsed = customSchema.parse(payload);
      assert.equal(parsed.observedAt, validHistoricObs);
    });
  });
});


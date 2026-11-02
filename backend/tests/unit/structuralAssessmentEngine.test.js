import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStructuralValidity,
  VALIDITY_STATUS,
  REASON_CODES,
  REVIEW_FLAGS
} from '../../src/services/structuralAssessmentEngine.js';

describe('CLIMORA Milestone 3A — Structural Assessment Engine', () => {
  const FIXED_REF_TIME = new Date('2026-10-25T12:00:00.000Z');

  function createValidInput(overrides = {}) {
    return {
      observationType: 'flood_report',
      description: 'Water overflowing the road junction up to curb level along Karve Road near the metro station.',
      reportedSeverity: 'moderate',
      observedAt: new Date(FIXED_REF_TIME.getTime() - 2 * 60 * 60 * 1000).toISOString(), // 2 hours ago
      location: {
        latitude: 18.5204,
        longitude: 73.8567,
        accuracyM: 15.0,
        method: 'gps'
      },
      properties: {
        waterDepthCm: 30,
        roadPassable: false
      },
      ...overrides
    };
  }

  describe('1. Perfect Baseline Observation & Canonical Shape', () => {
    it('should assign a score of 1.00 and passed_structural_checks for a complete report in canonical camelCase shape', () => {
      const input = createValidInput();
      const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

      // Verify canonical camelCase properties
      assert.equal(result.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
      assert.equal(result.qualityScore, 1.0);
      assert.deepEqual(result.flags, []);
      assert.deepEqual(result.reasonCodes, []);
      assert.equal(typeof result.checks, 'object');
      assert.equal(result.assessedAt, FIXED_REF_TIME.toISOString());

      // Verify checks breakdown
      assert.equal(result.checks.description.penalty, 0.0);
      assert.equal(result.checks.location.penalty, 0.0);
      assert.equal(result.checks.temporal.penalty, 0.0);
      assert.equal(result.checks.severity.penalty, 0.0);
      assert.equal(result.checks.properties.penalty, 0.0);

      // Verify that duplicate snake_case keys are completely absent
      assert.equal(Object.prototype.hasOwnProperty.call(result, 'validity_status'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(result, 'quality_score'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(result, 'reason_codes'), false);

      // Verify exact keys of canonical contract
      const resultKeys = Object.keys(result).sort();
      assert.deepEqual(resultKeys, ['assessedAt', 'checks', 'flags', 'qualityScore', 'reasonCodes', 'validityStatus']);
    });
  });

  describe('2. Description Scoring Thresholds', () => {
    it('should incur no penalty for description length >= 50 characters', () => {
      const desc50 = 'A'.repeat(50);
      const input = createValidInput({ description: desc50 });
      const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.equal(result.checks.description.penalty, 0.0);
      assert.equal(result.checks.description.status, 'passed');
      assert.equal(result.qualityScore, 1.0);
    });

    it('should deduct 0.15 for description length between 10 and 49 characters (upper boundary 49)', () => {
      const desc49 = 'A'.repeat(49);
      const input = createValidInput({ description: desc49 });
      const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.equal(result.checks.description.penalty, 0.15);
      assert.equal(result.qualityScore, 0.85);
      assert.ok(result.reasonCodes.includes(REASON_CODES.DESCRIPTION_LENGTH_10_TO_49));
    });

    it('should deduct 0.15 for description length between 10 and 49 characters (lower boundary 10)', () => {
      const desc10 = 'A'.repeat(10);
      const input = createValidInput({ description: desc10 });
      const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.equal(result.checks.description.penalty, 0.15);
      assert.equal(result.qualityScore, 0.85);
      assert.ok(result.reasonCodes.includes(REASON_CODES.DESCRIPTION_LENGTH_10_TO_49));
    });

    it('should deduct 0.30 for description length < 10 characters (boundary 9)', () => {
      const desc9 = 'A'.repeat(9);
      const input = createValidInput({ description: desc9 });
      const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.equal(result.checks.description.penalty, 0.30);
      assert.equal(result.qualityScore, 0.70);
      assert.ok(result.reasonCodes.includes(REASON_CODES.DESCRIPTION_SHORT_OR_NULL));
    });

    it('should deduct 0.30 for empty string, whitespace only, or null/undefined description', () => {
      for (const emptyDesc of ['', '     ', null, undefined]) {
        const input = createValidInput({ description: emptyDesc });
        const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

        assert.equal(result.checks.description.penalty, 0.30);
        assert.equal(result.qualityScore, 0.70);
        assert.ok(result.reasonCodes.includes(REASON_CODES.DESCRIPTION_SHORT_OR_NULL));
      }
    });
  });

  describe('3. Location Accuracy and Method Thresholds', () => {
    it('should incur no penalty for GPS accuracy <= 30m (boundary 30)', () => {
      const input = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 30.0, method: 'gps' }
      });
      const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.equal(result.checks.location.penalty, 0.0);
      assert.equal(result.qualityScore, 1.0);
    });

    it('should incur no penalty for valid pin_drop method regardless of accuracy', () => {
      for (const acc of [null, undefined, 0, 150, 500]) {
        const input = createValidInput({
          location: { latitude: 18.52, longitude: 73.85, accuracyM: acc, method: 'pin_drop' }
        });
        const result = evaluateStructuralValidity(input, FIXED_REF_TIME);

        assert.equal(result.checks.location.penalty, 0.0);
        assert.equal(result.qualityScore, 1.0);
      }
    });

    it('should deduct 0.10 for accuracy > 30m through 100m (boundary 30.1 and 100)', () => {
      const input31 = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 30.1, method: 'gps' }
      });
      const res31 = evaluateStructuralValidity(input31, FIXED_REF_TIME);
      assert.equal(res31.checks.location.penalty, 0.10);
      assert.equal(res31.qualityScore, 0.90);
      assert.ok(res31.reasonCodes.includes(REASON_CODES.LOCATION_ACCURACY_30M_TO_100M));

      const input100 = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 100.0, method: 'gps' }
      });
      const res100 = evaluateStructuralValidity(input100, FIXED_REF_TIME);
      assert.equal(res100.checks.location.penalty, 0.10);
      assert.equal(res100.qualityScore, 0.90);
      assert.ok(res100.reasonCodes.includes(REASON_CODES.LOCATION_ACCURACY_30M_TO_100M));
    });

    it('should deduct 0.20 for accuracy > 100m through 200m (boundary 100.1 and 200)', () => {
      const input101 = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 100.1, method: 'gps' }
      });
      const res101 = evaluateStructuralValidity(input101, FIXED_REF_TIME);
      assert.equal(res101.checks.location.penalty, 0.20);
      assert.equal(res101.qualityScore, 0.80);
      assert.ok(res101.reasonCodes.includes(REASON_CODES.LOCATION_ACCURACY_100M_TO_200M));

      const input200 = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 200.0, method: 'gps' }
      });
      const res200 = evaluateStructuralValidity(input200, FIXED_REF_TIME);
      assert.equal(res200.checks.location.penalty, 0.20);
      assert.equal(res200.qualityScore, 0.80);
      assert.ok(res200.reasonCodes.includes(REASON_CODES.LOCATION_ACCURACY_100M_TO_200M));
    });

    it('should deduct 0.30 and raise uncertain_location flag for accuracy > 200m', () => {
      const input201 = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 200.1, method: 'gps' }
      });
      const res201 = evaluateStructuralValidity(input201, FIXED_REF_TIME);
      assert.equal(res201.checks.location.penalty, 0.30);
      assert.equal(res201.qualityScore, 0.70);
      assert.ok(res201.reasonCodes.includes(REASON_CODES.LOCATION_ACCURACY_OVER_200M));
      assert.ok(res201.flags.includes(REVIEW_FLAGS.UNCERTAIN_LOCATION));
      // Flag forces needs_review even though score 0.70 >= 0.50
      assert.equal(res201.validityStatus, VALIDITY_STATUS.NEEDS_REVIEW);
    });

    it('should deduct 0.30 and raise uncertain_location flag for missing required GPS accuracy', () => {
      const inputMissingGpsAcc = createValidInput({
        location: { latitude: 18.52, longitude: 73.85, accuracyM: null, method: 'gps' }
      });
      const res = evaluateStructuralValidity(inputMissingGpsAcc, FIXED_REF_TIME);
      assert.equal(res.checks.location.penalty, 0.30);
      assert.equal(res.qualityScore, 0.70);
      assert.ok(res.reasonCodes.includes(REASON_CODES.LOCATION_GPS_ACCURACY_MISSING));
      assert.ok(res.flags.includes(REVIEW_FLAGS.UNCERTAIN_LOCATION));
      assert.equal(res.validityStatus, VALIDITY_STATUS.NEEDS_REVIEW);
    });
  });

  describe('4. Observation Age Boundaries & Numeric Timestamp Zero', () => {
    it('should correctly accept numeric timestamp 0 (Unix epoch) without treating it as missing', () => {
      // Injected referenceTime is 2 hours after Unix epoch
      const epochPlus2h = new Date(2 * 60 * 60 * 1000);
      const input = createValidInput({
        observedAt: 0 // Epoch 1970-01-01T00:00:00.000Z
      });
      const res = evaluateStructuralValidity(input, epochPlus2h);

      assert.equal(res.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
      assert.equal(res.checks.temporal.observedAt, '1970-01-01T00:00:00.000Z');
      assert.equal(res.checks.temporal.ageHours, 2.0);
      assert.equal(res.checks.temporal.penalty, 0.0);
      assert.equal(res.qualityScore, 1.0);
    });

    it('should route numeric timestamp 0 to needs_review when reference time is modern (>48h)', () => {
      const input = createValidInput({
        observedAt: 0
      });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.equal(res.validityStatus, VALIDITY_STATUS.NEEDS_REVIEW);
      assert.equal(res.checks.temporal.penalty, 0.25);
      assert.ok(res.reasonCodes.includes(REASON_CODES.OBSERVATION_AGE_OVER_48H));
      assert.ok(res.flags.includes(REVIEW_FLAGS.STALE_OBSERVATION));
    });

    it('should incur no penalty for observation age up to 6 hours (boundary 0h and 6h)', () => {
      const inputNow = createValidInput({
        observedAt: FIXED_REF_TIME.toISOString()
      });
      const resNow = evaluateStructuralValidity(inputNow, FIXED_REF_TIME);
      assert.equal(resNow.checks.temporal.penalty, 0.0);
      assert.equal(resNow.qualityScore, 1.0);

      const input6h = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() - 6 * 60 * 60 * 1000).toISOString()
      });
      const res6h = evaluateStructuralValidity(input6h, FIXED_REF_TIME);
      assert.equal(res6h.checks.temporal.penalty, 0.0);
      assert.equal(res6h.qualityScore, 1.0);
    });

    it('should deduct 0.10 for age over 6 hours through 24 hours (boundary 6.01h and 24h)', () => {
      const input6_1h = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() - (6 * 60 + 1) * 60 * 1000).toISOString()
      });
      const res6_1h = evaluateStructuralValidity(input6_1h, FIXED_REF_TIME);
      assert.equal(res6_1h.checks.temporal.penalty, 0.10);
      assert.equal(res6_1h.qualityScore, 0.90);
      assert.ok(res6_1h.reasonCodes.includes(REASON_CODES.OBSERVATION_AGE_6H_TO_24H));

      const input24h = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() - 24 * 60 * 60 * 1000).toISOString()
      });
      const res24h = evaluateStructuralValidity(input24h, FIXED_REF_TIME);
      assert.equal(res24h.checks.temporal.penalty, 0.10);
      assert.equal(res24h.qualityScore, 0.90);
      assert.ok(res24h.reasonCodes.includes(REASON_CODES.OBSERVATION_AGE_6H_TO_24H));
    });

    it('should deduct 0.25 for age over 24 hours through 48 hours (boundary 24.01h and 48h)', () => {
      const input24_1h = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() - (24 * 60 + 1) * 60 * 1000).toISOString()
      });
      const res24_1h = evaluateStructuralValidity(input24_1h, FIXED_REF_TIME);
      assert.equal(res24_1h.checks.temporal.penalty, 0.25);
      assert.equal(res24_1h.qualityScore, 0.75);
      assert.ok(res24_1h.reasonCodes.includes(REASON_CODES.OBSERVATION_AGE_24H_TO_48H));

      const input48h = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() - 48 * 60 * 60 * 1000).toISOString()
      });
      const res48h = evaluateStructuralValidity(input48h, FIXED_REF_TIME);
      assert.equal(res48h.checks.temporal.penalty, 0.25);
      assert.equal(res48h.qualityScore, 0.75);
      assert.ok(res48h.reasonCodes.includes(REASON_CODES.OBSERVATION_AGE_24H_TO_48H));
    });

    it('should deduct 0.25 and add stale_observation flag for age over 48 hours (kept in needs_review, not rejected)', () => {
      const input49h = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() - 49 * 60 * 60 * 1000).toISOString()
      });
      const res49h = evaluateStructuralValidity(input49h, FIXED_REF_TIME);
      assert.equal(res49h.checks.temporal.penalty, 0.25);
      assert.equal(res49h.qualityScore, 0.75);
      assert.ok(res49h.reasonCodes.includes(REASON_CODES.OBSERVATION_AGE_OVER_48H));
      assert.ok(res49h.flags.includes(REVIEW_FLAGS.STALE_OBSERVATION));
      assert.equal(res49h.validityStatus, VALIDITY_STATUS.NEEDS_REVIEW);
    });

    it('should tolerate slight clock drift up to 5 minutes into the future without penalty', () => {
      const inputDrift4Min = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() + 4 * 60 * 1000).toISOString()
      });
      const res = evaluateStructuralValidity(inputDrift4Min, FIXED_REF_TIME);
      assert.equal(res.checks.temporal.penalty, 0.0);
      assert.equal(res.qualityScore, 1.0);
      assert.equal(res.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
    });

    it('should reject timestamps more than 5 minutes into the future as a fatal invariant violation', () => {
      const inputFuture6Min = createValidInput({
        observedAt: new Date(FIXED_REF_TIME.getTime() + 6 * 60 * 1000).toISOString()
      });
      const res = evaluateStructuralValidity(inputFuture6Min, FIXED_REF_TIME);
      assert.equal(res.validityStatus, VALIDITY_STATUS.REJECTED);
      assert.equal(res.qualityScore, 0.0);
      assert.ok(res.reasonCodes.includes(REASON_CODES.FATAL_FUTURE_TIMESTAMP));
    });
  });

  describe('5. Severity Scoring Rules (No Automatic Critical Triage)', () => {
    it('should incur no penalty for known severity values (low, moderate, high, critical)', () => {
      for (const sev of ['low', 'moderate', 'high', 'critical', 'LOW', 'Moderate', 'CRITICAL']) {
        const input = createValidInput({ reportedSeverity: sev });
        const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
        assert.equal(res.checks.severity.penalty, 0.0);
        assert.equal(res.qualityScore, 1.0);
        assert.equal(res.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
      }
    });

    it('should deduct 0.15 for unknown, invalid, or missing severity', () => {
      for (const invalidSev of ['unknown', 'severe', 'catastrophic', '', null, undefined]) {
        const input = createValidInput({ reportedSeverity: invalidSev });
        const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
        assert.equal(res.checks.severity.penalty, 0.15);
        assert.equal(res.qualityScore, 0.85);
        assert.ok(res.reasonCodes.includes(REASON_CODES.SEVERITY_UNKNOWN_OR_INVALID));
      }
    });
  });

  describe('6. Properties Scoring Rules', () => {
    it('should incur no penalty for a non-empty properties object', () => {
      const input = createValidInput({ properties: { water_level_inches: 12 } });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.checks.properties.penalty, 0.0);
      assert.equal(res.qualityScore, 1.0);
    });

    it('should deduct 0.05 for empty object, null, or undefined properties', () => {
      for (const emptyProps of [{}, null, undefined]) {
        const input = createValidInput({ properties: emptyProps });
        const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
        assert.equal(res.checks.properties.penalty, 0.05);
        assert.equal(res.qualityScore, 0.95);
        assert.ok(res.reasonCodes.includes(REASON_CODES.PROPERTIES_EMPTY));
      }
    });
  });

  describe('7. Score Clamping, Decimal Rounding & Combinations', () => {
    it('should accumulate all deductions accurately without floating point rounding anomalies', () => {
      // Deductions: desc (10-49) = -0.15, loc (30-100) = -0.10, age (6-24) = -0.10, props empty = -0.05
      // Expected raw = 1.00 - 0.15 - 0.10 - 0.10 - 0.05 = 0.60
      const input = createValidInput({
        description: 'Water has gathered near the curb outside building', // 49 chars
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 50.0, method: 'gps' },
        observedAt: new Date(FIXED_REF_TIME.getTime() - 10 * 60 * 60 * 1000).toISOString(), // 10h ago
        reportedSeverity: 'moderate',
        properties: {}
      });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.qualityScore, 0.60);
      assert.equal(res.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
    });

    it('should clamp accumulated penalties to 0.00 when penalties exceed 1.00', () => {
      // Deductions: desc (<10) = 0.30, loc (>200) = 0.30, age (24-48) = 0.25, sev unknown = 0.15, props empty = 0.05
      // Total penalties = 1.05. Raw score = -0.05 -> clamped to 0.00
      const input = createValidInput({
        description: 'Rain',
        location: { latitude: 18.52, longitude: 73.85, accuracyM: 300.0, method: 'gps' },
        observedAt: new Date(FIXED_REF_TIME.getTime() - 30 * 60 * 60 * 1000).toISOString(),
        reportedSeverity: 'unknown',
        properties: {}
      });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.qualityScore, 0.0);
      assert.equal(res.validityStatus, VALIDITY_STATUS.NEEDS_REVIEW);
      assert.ok(res.reasonCodes.includes(REASON_CODES.SCORE_BELOW_THRESHOLD));
    });
  });

  describe('8. Status Precedence and Review Thresholds', () => {
    it('should transition to needs_review when score drops below 0.50 even if no specific flag is raised', () => {
      // Deductions: desc (<10) = 0.30, age (24-48) = 0.25 -> total penalty 0.55. Score = 0.45 (< 0.50)
      const input = createValidInput({
        description: 'Deep pond',
        observedAt: new Date(FIXED_REF_TIME.getTime() - 25 * 60 * 60 * 1000).toISOString()
      });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.qualityScore, 0.45);
      assert.equal(res.validityStatus, VALIDITY_STATUS.NEEDS_REVIEW);
      assert.ok(res.reasonCodes.includes(REASON_CODES.SCORE_BELOW_THRESHOLD));
      assert.ok(res.flags.includes(REVIEW_FLAGS.LOW_COMPLETENESS_SCORE));
    });

    it('should enforce status precedence: rejected overrides needs_review and passed_structural_checks', () => {
      // Payload with both fatal violation (out of range latitude) and low score
      const input = createValidInput({
        location: { latitude: 95.0, longitude: 73.85, accuracyM: 500.0, method: 'gps' },
        description: 'Short'
      });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.validityStatus, VALIDITY_STATUS.REJECTED);
      assert.ok(res.reasonCodes.includes(REASON_CODES.FATAL_INVALID_COORDINATES));
    });
  });

  describe('9. Fatal Invariant Boundaries', () => {
    it('should reject non-object or null input payloads', () => {
      for (const badInput of [null, undefined, 'string', 123, []]) {
        const res = evaluateStructuralValidity(badInput, FIXED_REF_TIME);
        assert.equal(res.validityStatus, VALIDITY_STATUS.REJECTED);
        assert.equal(res.qualityScore, 0.0);
        assert.ok(res.reasonCodes.includes(REASON_CODES.FATAL_INVALID_INPUT_PAYLOAD));
      }
    });

    it('should reject invalid or missing observation types', () => {
      for (const badType of [null, undefined, '', 'earthquake', 'wildfire', 'sensor_reading']) {
        const input = createValidInput({ observationType: badType });
        const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
        assert.equal(res.validityStatus, VALIDITY_STATUS.REJECTED);
        assert.ok(res.reasonCodes.includes(REASON_CODES.FATAL_INVALID_OBSERVATION_TYPE));
      }
    });

    it('should reject missing or non-numeric geographic coordinates', () => {
      for (const badCoords of [
        { latitude: null, longitude: 73.85 },
        { latitude: 'not-a-number', longitude: 73.85 },
        { latitude: 18.52, longitude: null },
        { latitude: -95.0, longitude: 73.85 },
        { latitude: 18.52, longitude: 185.0 }
      ]) {
        const input = createValidInput({ location: badCoords });
        const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
        assert.equal(res.validityStatus, VALIDITY_STATUS.REJECTED);
        assert.ok(res.reasonCodes.includes(REASON_CODES.FATAL_INVALID_COORDINATES));
      }
    });

    it('should reject unparseable or missing timestamps', () => {
      for (const badTime of [null, undefined, '', 'invalid-date-string', NaN]) {
        const input = createValidInput({ observedAt: badTime });
        const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
        assert.equal(res.validityStatus, VALIDITY_STATUS.REJECTED);
        assert.ok(res.reasonCodes.includes(REASON_CODES.FATAL_INVALID_TIMESTAMP));
      }
    });
  });

  describe('10. Deterministic Reference Time and Purity', () => {
    it('should produce identical results given identical inputs and reference time (deterministic)', () => {
      const input = createValidInput();
      const res1 = evaluateStructuralValidity(input, FIXED_REF_TIME);
      const res2 = evaluateStructuralValidity(input, FIXED_REF_TIME);

      assert.deepEqual(res1, res2);
    });

    it('should accept reference time as Date instance, ISO-8601 string, or epoch milliseconds', () => {
      const input = createValidInput();
      const resDate = evaluateStructuralValidity(input, FIXED_REF_TIME);
      const resStr = evaluateStructuralValidity(input, FIXED_REF_TIME.toISOString());
      const resEpoch = evaluateStructuralValidity(input, FIXED_REF_TIME.getTime());

      assert.equal(resDate.qualityScore, resStr.qualityScore);
      assert.equal(resDate.qualityScore, resEpoch.qualityScore);
      assert.equal(resDate.assessedAt, resStr.assessedAt);
    });

    it('should throw TypeError on invalid reference time parameter', () => {
      const input = createValidInput();
      assert.throws(() => {
        evaluateStructuralValidity(input, 'not-a-valid-date');
      }, TypeError);
    });

    it('should not mutate the input object', () => {
      const originalInput = createValidInput();
      const inputCopy = JSON.parse(JSON.stringify(originalInput));
      evaluateStructuralValidity(originalInput, FIXED_REF_TIME);

      assert.deepEqual(originalInput, inputCopy);
    });
  });

  describe('11. Flexible Input Geometries Support', () => {
    it('should support GeoJSON Point geometry in location', () => {
      const input = createValidInput({
        location: {
          type: 'Point',
          coordinates: [73.8567, 18.5204],
          accuracyM: 20,
          method: 'gps'
        }
      });
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
      assert.equal(res.checks.location.coordinates.lat, 18.5204);
      assert.equal(res.checks.location.coordinates.lon, 73.8567);
    });

    it('should support snake_case database-style field names', () => {
      const input = {
        observation_type: 'flood_report',
        description: 'Water overflowing the road junction up to curb level along Karve Road near the metro station.',
        reported_severity: 'critical',
        observed_at: new Date(FIXED_REF_TIME.getTime() - 3 * 60 * 60 * 1000).toISOString(),
        latitude: 18.5204,
        longitude: 73.8567,
        location_accuracy_m: 25.0,
        location_method: 'gps',
        properties: { flood_extent_meters: 50 }
      };
      const res = evaluateStructuralValidity(input, FIXED_REF_TIME);
      assert.equal(res.validityStatus, VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS);
      assert.equal(res.qualityScore, 1.0);
    });
  });
});

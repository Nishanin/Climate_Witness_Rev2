import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidCoordinate,
  normalizeCitizenObservation,
  normalizeLiveWeather,
  normalizeHistoricalRainfall
} from '../../src/services/hazard/evidenceNormalizer.js';

describe('Evidence Normalizer Unit Tests (evidenceNormalizer.js)', () => {
  const baseReference = new Date('2026-11-06T12:00:00.000Z');

  describe('isValidCoordinate()', () => {
    test('accepts valid WGS-84 coordinates', () => {
      assert.equal(isValidCoordinate(18.5204, 73.8567), true);
      assert.equal(isValidCoordinate('18.5204', '73.8567'), true);
      assert.equal(isValidCoordinate(0, 0), true);
      assert.equal(isValidCoordinate(-90, -180), true);
      assert.equal(isValidCoordinate(90, 180), true);
    });

    test('rejects invalid, out-of-range, or null coordinates', () => {
      assert.equal(isValidCoordinate(null, 73.8567), false);
      assert.equal(isValidCoordinate(18.5204, null), false);
      assert.equal(isValidCoordinate(undefined, 73.8567), false);
      assert.equal(isValidCoordinate('abc', 73.8567), false);
      assert.equal(isValidCoordinate(91.0, 73.8567), false);
      assert.equal(isValidCoordinate(-91.0, 73.8567), false);
      assert.equal(isValidCoordinate(18.5204, 181.0), false);
      assert.equal(isValidCoordinate(18.5204, -181.0), false);
    });
  });

  describe('normalizeCitizenObservation()', () => {
    test('normalizes a valid recent citizen observation with supporting role', () => {
      const obs = {
        id: 'obs-101',
        latitude: 18.5204,
        longitude: 73.8567,
        spatialUnitId: 'unit-1',
        reporterRef: 'witness-alpha',
        observedAt: new Date('2026-11-06T11:00:00.000Z'), // 1 hour ago
        reportedSeverity: 'high',
        description: 'Road submerged under 1 foot of water',
        assessment: {
          id: 'qc-1',
          validityStatus: 'passed_structural_checks',
          qualityScore: 1.0
        }
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.evidenceId, 'obs:obs-101');
      assert.equal(normalized.sourceType, 'citizen_observation');
      assert.equal(normalized.role, 'supporting');
      assert.equal(normalized.reasonCode, 'VALID_CITIZEN_REPORT');
      assert.equal(normalized.structuralStatus, 'passed_structural_checks');
      assert.ok(normalized.temporalDecay.weight > 0.79);
      assert.ok(normalized.contribution > 0.70);
      assert.equal(normalized.spatialUnitId, 'unit-1');
    });

    test('excludes observation with invalid coordinates', () => {
      const obs = {
        id: 'obs-bad-coord',
        latitude: 'not-a-number',
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:30:00.000Z'),
        reporterRef: 'witness-beta'
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.role, 'excluded');
      assert.equal(normalized.reasonCode, 'EXCLUDED_INVALID_COORDINATES');
      assert.equal(normalized.contribution, 0);
      assert.equal(normalized.location, null);
    });

    test('excludes observation older than 24h as stale', () => {
      const obs = {
        id: 'obs-stale',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-05T10:00:00.000Z'), // 26 hours ago
        reporterRef: 'witness-gamma'
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.role, 'excluded');
      assert.equal(normalized.reasonCode, 'EXCLUDED_STALE_AT_VALID_TIME');
      assert.equal(normalized.contribution, 0);
      assert.equal(normalized.temporalDecay.isStale, true);
    });

    test('excludes observation with future timestamp', () => {
      const obs = {
        id: 'obs-future',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T13:00:00.000Z'), // 1 hour in the future
        reporterRef: 'witness-delta'
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.role, 'excluded');
      assert.equal(normalized.reasonCode, 'EXCLUDED_FUTURE_TIMESTAMP');
      assert.equal(normalized.contribution, 0);
      assert.equal(normalized.temporalDecay.isFuture, true);
    });

    test('excludes observation rejected by structural assessment engine', () => {
      const obs = {
        id: 'obs-rejected',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:30:00.000Z'),
        reporterRef: 'witness-eps',
        assessment: {
          id: 'qc-rejected',
          validityStatus: 'rejected',
          qualityScore: 0.1,
          flags: ['INVALID_TEMPORAL_WINDOW'],
          reasonCodes: ['REJECTED_SYNTAX']
        }
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.role, 'excluded');
      assert.equal(normalized.reasonCode, 'EXCLUDED_STRUCTURAL_REJECTION');
      assert.equal(normalized.contribution, 0);
      assert.equal(normalized.structuralStatus, 'rejected');
    });

    test('demotes observation with needs_review structural status to contextual role', () => {
      const obs = {
        id: 'obs-review',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:45:00.000Z'),
        reporterRef: 'witness-zeta',
        assessment: {
          id: 'qc-review',
          validityStatus: 'needs_review',
          qualityScore: 0.8
        }
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.role, 'contextual');
      assert.equal(normalized.reasonCode, 'UNVERIFIED_NEEDS_REVIEW');
      assert.equal(normalized.structuralStatus, 'needs_review');
      assert.ok(normalized.contribution > 0);
    });

    test('evaluates attached ML non-flooded image classification as contradicting role', () => {
      const obs = {
        id: 'obs-img-dry',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:30:00.000Z'),
        reporterRef: 'witness-eta',
        image: {
          id: 'img-non-flood',
          classification: {
            predicted_class: 'non_flooded',
            confidence: 0.95,
            entropy: 0.12,
            status: 'completed'
          }
        }
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.role, 'contradicting');
      assert.equal(normalized.reasonCode, 'IMAGE_CONTRADICTS_FLOOD_REPORT');
      assert.ok(normalized.contribution < 0);
      assert.equal(normalized.imageEvidence.isAmbiguous, false);
    });

    test('flags ambiguous ML image inference without forcing contradiction', () => {
      const obs = {
        id: 'obs-img-ambig',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:30:00.000Z'),
        reporterRef: 'witness-theta',
        image: {
          id: 'img-ambiguous',
          classification: {
            predicted_class: 'non_flooded',
            confidence: 0.55,
            entropy: 0.65, // high entropy
            status: 'completed'
          }
        }
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.imageEvidence.isAmbiguous, true);
      // Because it's ambiguous, it does not contradict
      assert.equal(normalized.role, 'supporting');
    });
  });

  describe('normalizeLiveWeather()', () => {
    test('normalizes torrential live precipitation (>= 15mm) as supporting', () => {
      const weather = {
        latitude: 18.52,
        longitude: 73.85,
        current: {
          time: '2026-11-06T11:30:00Z',
          precipitation: 18.5,
          weather_code: 65
        }
      };

      const normalized = normalizeLiveWeather(weather, baseReference);
      assert.ok(normalized);
      assert.equal(normalized.sourceType, 'live_weather');
      assert.equal(normalized.role, 'supporting');
      assert.equal(normalized.reasonCode, 'TORRENTIAL_ATMOSPHERIC_RAIN');
      assert.ok(normalized.contribution > 0.3);
    });

    test('normalizes heavy precipitation (>= 7.5mm) as supporting', () => {
      const weather = {
        latitude: 18.52,
        longitude: 73.85,
        current: {
          time: '2026-11-06T11:30:00Z',
          precipitation: 9.0,
          weather_code: 63
        }
      };

      const normalized = normalizeLiveWeather(weather, baseReference);
      assert.equal(normalized.role, 'supporting');
      assert.equal(normalized.reasonCode, 'HEAVY_ATMOSPHERIC_RAIN');
    });

    test('normalizes dry atmospheric conditions as contradicting', () => {
      const weather = {
        latitude: 18.52,
        longitude: 73.85,
        current: {
          time: '2026-11-06T11:30:00Z',
          precipitation: 0.0,
          weather_code: 0
        }
      };

      const normalized = normalizeLiveWeather(weather, baseReference);
      assert.equal(normalized.role, 'contradicting');
      assert.equal(normalized.reasonCode, 'DRY_ATMOSPHERIC_CONDITIONS');
      assert.equal(normalized.contribution, 0);
    });

    test('returns null when current weather is missing', () => {
      assert.equal(normalizeLiveWeather(null, baseReference), null);
      assert.equal(normalizeLiveWeather({}, baseReference), null);
    });
  });

  describe('normalizeHistoricalRainfall()', () => {
    test('normalizes heavy satellite rainfall record as supporting', () => {
      const imerg = {
        cellId: 'imerg-cell-42',
        spatialUnitId: 'unit-1',
        rainRateMmHr: 12.5,
        timestamp: '2026-11-06T10:00:00Z'
      };

      const normalized = normalizeHistoricalRainfall(imerg, baseReference);
      assert.ok(normalized);
      assert.equal(normalized.sourceType, 'historical_rainfall');
      assert.equal(normalized.role, 'supporting');
      assert.equal(normalized.reasonCode, 'HEAVY_HISTORICAL_PRECIPITATION_FOOTPRINT');
      assert.ok(normalized.contribution > 0.15);
    });

    test('normalizes trace or zero satellite rain as contextual', () => {
      const imerg = {
        cellId: 'imerg-cell-43',
        spatialUnitId: 'unit-1',
        rainRateMmHr: 0.2,
        timestamp: '2026-11-06T10:00:00Z'
      };

      const normalized = normalizeHistoricalRainfall(imerg, baseReference);
      assert.equal(normalized.role, 'contextual');
      assert.equal(normalized.reasonCode, 'COARSE_RAIN_CONTEXT');
      assert.equal(normalized.contribution, 0);
    });

    test('returns null for missing record', () => {
      assert.equal(normalizeHistoricalRainfall(null, baseReference), null);
    });
  });
});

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
      assert.ok(normalized.contribution > 0.10);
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

    test('AUD-02 Guardrail: Historical July 2024 IMERG record evaluated at Nov 2026 cutoff must be excluded as stale', () => {
      const historicalImerg = {
        id: 'imerg-july-2024-cloudburst',
        cellId: 'imerg-cell-pune-core',
        spatialUnitId: 'unit-1',
        rainRateMmHr: 22.4, // Extreme rain during July 2024 cloudburst
        validStart: '2024-07-25T08:30:00.000Z',
        dataOrigin: 'historical'
      };

      const liveNov2026Reference = new Date('2026-11-06T12:00:00.000Z');
      const normalized = normalizeHistoricalRainfall(historicalImerg, liveNov2026Reference);

      assert.ok(normalized);
      assert.equal(normalized.role, 'excluded');
      assert.equal(normalized.reasonCode, 'EXCLUDED_STALE_AT_VALID_TIME');
      assert.equal(normalized.contribution, 0);
      assert.equal(normalized.temporalDecay.isStale, true);
    });

    test('AUD-09 Guardrail: Anonymous observations without reporterRef use distinct anonymous IDs', () => {
      const obs1 = {
        id: 'obs-anon-1',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:45:00.000Z')
      };
      const obs2 = {
        id: 'obs-anon-2',
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:46:00.000Z')
      };

      const norm1 = normalizeCitizenObservation(obs1, baseReference);
      const norm2 = normalizeCitizenObservation(obs2, baseReference);

      assert.equal(norm1.reporterRef, 'anon_obs_obs-anon-1');
      assert.equal(norm2.reporterRef, 'anon_obs_obs-anon-2');
      assert.notEqual(norm1.reporterRef, norm2.reporterRef);
      assert.equal(norm1.witnessIndependence, 'unverified_anonymous');
    });

    test('Image Class Enum Normalization: Handles flooded, non_flooded, water_accumulation, uncertain', () => {
      const baseObs = {
        latitude: 18.5204,
        longitude: 73.8567,
        observedAt: new Date('2026-11-06T11:45:00.000Z'),
        reporterRef: 'reporter-1'
      };

      const obsFlooded = normalizeCitizenObservation({
        ...baseObs,
        id: 'obs-f1',
        image: { predicted_class: 'flooded', confidence: 0.95, entropy: 0.12 }
      }, baseReference);
      assert.equal(obsFlooded.imageEvidence.predictedClass, 'flood');
      assert.equal(obsFlooded.imageEvidence.isAmbiguous, false);

      const obsWaterAccum = normalizeCitizenObservation({
        ...baseObs,
        id: 'obs-wa',
        image: { predicted_class: 'water_accumulation', confidence: 0.88, entropy: 0.20 }
      }, baseReference);
      assert.equal(obsWaterAccum.imageEvidence.predictedClass, 'water_accumulation');
      assert.equal(obsWaterAccum.imageEvidence.isAmbiguous, false);

      const obsNonFlooded = normalizeCitizenObservation({
        ...baseObs,
        id: 'obs-nf',
        image: { predicted_class: 'non_flooded', confidence: 0.92, entropy: 0.15 }
      }, baseReference);
      assert.equal(obsNonFlooded.imageEvidence.predictedClass, 'no_flood');
      assert.equal(obsNonFlooded.role, 'contradicting');
      assert.equal(obsNonFlooded.reasonCode, 'IMAGE_CONTRADICTS_FLOOD_REPORT');

      const obsUncertain = normalizeCitizenObservation({
        ...baseObs,
        id: 'obs-u',
        image: { predicted_class: 'flooded', confidence: 0.50, entropy: 0.85 }
      }, baseReference);
      assert.equal(obsUncertain.imageEvidence.isAmbiguous, true);
    });

    test('observation with multiple attached photos produces single evidence item referencing primary photo', () => {
      const obs = {
        id: 'obs-multi-photo',
        latitude: 18.5204,
        longitude: 73.8567,
        reporterRef: 'witness-multi',
        observedAt: new Date('2026-11-06T11:45:00.000Z'),
        images: [
          { id: 'img-1', predicted_class: 'flood', confidence: 0.95, entropy: 0.10 },
          { id: 'img-2', predicted_class: 'flood', confidence: 0.92, entropy: 0.12 },
          { id: 'img-3', predicted_class: 'water_accumulation', confidence: 0.88, entropy: 0.20 }
        ]
      };

      const normalized = normalizeCitizenObservation(obs, baseReference);
      assert.equal(normalized.evidenceId, 'obs:obs-multi-photo');
      assert.equal(normalized.reporterRef, 'witness-multi');
      assert.equal(normalized.imageEvidence.imageId, 'img-1');
      assert.equal(normalized.imageEvidence.predictedClass, 'flood');
    });
  });
});

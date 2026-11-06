import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  get30MinuteBucket,
  aggregateEvidenceBySpatialUnit,
  DEDUPLICATION_WINDOW_MS
} from '../../src/services/hazard/spatialAggregator.js';

describe('Spatial Aggregator & Deduplication Unit Tests (spatialAggregator.js)', () => {
  describe('get30MinuteBucket()', () => {
    test('rounds timestamps down to consistent 30-minute intervals', () => {
      const b1 = get30MinuteBucket('2026-11-06T10:14:23.000Z');
      const b2 = get30MinuteBucket('2026-11-06T10:29:59.000Z');
      const b3 = get30MinuteBucket('2026-11-06T10:30:00.000Z');

      assert.equal(b1, '2026-11-06T10:00');
      assert.equal(b2, '2026-11-06T10:00');
      assert.equal(b3, '2026-11-06T10:30');
    });

    test('deduplication window constant equals 30 minutes', () => {
      assert.equal(DEDUPLICATION_WINDOW_MS, 30 * 60 * 1000);
    });
  });

  describe('aggregateEvidenceBySpatialUnit()', () => {
    test('initializes pre-configured spatial units properly', () => {
      const spatialUnits = [
        { id: 'unit-1', cellKey: 'cell_500m_01', geometry: { type: 'Polygon', coordinates: [] } },
        { id: 'unit-2', cellKey: 'cell_500m_02', geometry: { type: 'Polygon', coordinates: [] } }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit([], spatialUnits);
      assert.equal(aggMap.size, 2);
      assert.ok(aggMap.has('unit-1'));
      assert.ok(aggMap.has('unit-2'));

      const u1 = aggMap.get('unit-1');
      assert.equal(u1.cellKey, 'cell_500m_01');
      assert.equal(u1.evidenceItems.length, 0);
      assert.equal(u1.uniqueWitnesses.size, 0);
    });

    test('bins valid reports from distinct witnesses into the same spatial unit', () => {
      const evidence = [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          spatialUnitId: 'unit-1',
          reporterRef: 'reporter-A',
          observedAt: '2026-11-06T10:05:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          imageEvidence: { predictedClass: 'flood', isAmbiguous: false },
          contribution: 0.85,
          limitations: []
        },
        {
          evidenceId: 'obs:2',
          sourceType: 'citizen_observation',
          spatialUnitId: 'unit-1',
          reporterRef: 'reporter-B',
          observedAt: '2026-11-06T10:15:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          imageEvidence: null,
          contribution: 0.80,
          limitations: []
        }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit(evidence, [{ id: 'unit-1' }]);
      const u1 = aggMap.get('unit-1');

      assert.equal(u1.evidenceItems.length, 2);
      assert.equal(u1.uniqueWitnesses.size, 2);
      assert.ok(u1.uniqueWitnesses.has('reporter-A'));
      assert.ok(u1.uniqueWitnesses.has('reporter-B'));
      assert.equal(u1.passedQcCount, 2);
      assert.equal(u1.floodImageCount, 1);
    });

    test('deduplicates multiple reports from the same reporter within the 30-minute bucket', () => {
      const evidence = [
        {
          evidenceId: 'obs:first',
          sourceType: 'citizen_observation',
          spatialUnitId: 'unit-1',
          reporterRef: 'reporter-spam',
          observedAt: '2026-11-06T10:05:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          imageEvidence: null,
          contribution: 0.80,
          limitations: []
        },
        {
          evidenceId: 'obs:duplicate',
          sourceType: 'citizen_observation',
          spatialUnitId: 'unit-1',
          reporterRef: 'reporter-spam',
          observedAt: '2026-11-06T10:18:00.000Z', // 13 mins later, same 30m bucket
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          imageEvidence: null,
          contribution: 0.80,
          limitations: []
        }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit(evidence, [{ id: 'unit-1' }]);
      const u1 = aggMap.get('unit-1');

      assert.equal(u1.evidenceItems.length, 1);
      assert.equal(u1.excludedItems.length, 1);
      assert.equal(u1.uniqueWitnesses.size, 1);

      const duplicate = u1.excludedItems[0];
      assert.equal(duplicate.evidenceId, 'obs:duplicate');
      assert.equal(duplicate.role, 'excluded');
      assert.equal(duplicate.reasonCode, 'DUPLICATE_OF_GROUP');
      assert.equal(duplicate.contribution, 0);
      assert.ok(duplicate.independenceGroup.includes('reporter-spam'));
    });

    test('aggregates weather and historical rainfall metrics correctly', () => {
      const evidence = [
        {
          evidenceId: 'weather:open-meteo:18.52,73.85',
          sourceType: 'live_weather',
          spatialUnitId: 'unit-1',
          precipitationRateMmHr: 16.5,
          role: 'supporting',
          contribution: 0.35,
          limitations: []
        },
        {
          evidenceId: 'imerg:1',
          sourceType: 'historical_rainfall',
          spatialUnitId: 'unit-1',
          rainRateMmHr: 12.0,
          role: 'supporting',
          contribution: 0.20,
          limitations: []
        }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit(evidence, [{ id: 'unit-1' }]);
      const u1 = aggMap.get('unit-1');

      assert.equal(u1.ambientLiveRainMmHr, 16.5);
      assert.equal(u1.maxHistoricalRainMmHr, 12.0);
      assert.equal(u1.evidenceItems.length, 2);
    });
    test('AUD-03 Guardrail: Regional ambient weather and satellite rain without spatialUnitId propagate to all units as contextual evidence', () => {
      const evidence = [
        {
          evidenceId: 'weather:open-meteo:basin',
          sourceType: 'live_weather',
          spatialUnitId: null, // Regional basin telemetry
          precipitationMm: 11.2,
          role: 'supporting',
          contribution: 0.25,
          limitations: ['Regional basin telemetry']
        },
        {
          evidenceId: 'imerg:basin-footprint',
          sourceType: 'historical_rainfall',
          spatialUnitId: null, // Regional satellite footprint
          rainRateMmHr: 18.0,
          role: 'supporting',
          contribution: 0.30,
          limitations: ['Regional satellite footprint']
        }
      ];

      const spatialUnits = [
        { id: 'unit-1', cellKey: 'cell_01' },
        { id: 'unit-2', cellKey: 'cell_02' }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit(evidence, spatialUnits);

      const u1 = aggMap.get('unit-1');
      const u2 = aggMap.get('unit-2');

      assert.equal(u1.ambientLiveRainMmHr, 11.2);
      assert.equal(u1.maxHistoricalRainMmHr, 18.0);
      assert.ok(u1.evidenceItems.some((e) => e.evidenceId === 'weather:open-meteo:basin'));
      assert.ok(u1.evidenceItems.some((e) => e.evidenceId === 'imerg:basin-footprint'));

      assert.equal(u2.ambientLiveRainMmHr, 11.2);
      assert.equal(u2.maxHistoricalRainMmHr, 18.0);
      assert.ok(u2.evidenceItems.some((e) => e.evidenceId === 'weather:open-meteo:basin'));
      assert.ok(u2.evidenceItems.some((e) => e.evidenceId === 'imerg:basin-footprint'));
    });

    test('tracks verified witnesses vs unverified anonymous witnesses', () => {
      const evidence = [
        {
          evidenceId: 'obs:verified',
          sourceType: 'citizen_observation',
          spatialUnitId: 'unit-1',
          reporterRef: 'reporter-alpha',
          witnessIndependence: 'identified',
          observedAt: '2026-11-06T10:05:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          contribution: 0.85,
          limitations: []
        },
        {
          evidenceId: 'obs:anon',
          sourceType: 'citizen_observation',
          spatialUnitId: 'unit-1',
          reporterRef: 'anon_obs_123',
          witnessIndependence: 'unverified_anonymous',
          observedAt: '2026-11-06T10:15:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          contribution: 0.80,
          limitations: []
        }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit(evidence, [{ id: 'unit-1' }]);
      const u1 = aggMap.get('unit-1');

      assert.equal(u1.uniqueWitnesses.size, 2);
      assert.equal(u1.verifiedWitnesses.size, 1);
      assert.ok(u1.verifiedWitnesses.has('reporter-alpha'));
      assert.ok(!u1.verifiedWitnesses.has('anon_obs_123'));
    });

    test('multiple photographs from one report count as one witness', () => {
      const evidence = [
        {
          evidenceId: 'obs:rep1:img1',
          sourceType: 'citizen_observation',
          observationId: 'obs-1',
          spatialUnitId: 'unit-1',
          reporterRef: 'witness-alpha',
          witnessIndependence: 'identified',
          observedAt: '2026-11-06T10:05:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          imageEvidence: { imageId: 'img-1', predictedClass: 'flood', isAmbiguous: false },
          contribution: 0.85,
          limitations: []
        },
        {
          evidenceId: 'obs:rep1:img2',
          sourceType: 'citizen_observation',
          observationId: 'obs-1',
          spatialUnitId: 'unit-1',
          reporterRef: 'witness-alpha',
          witnessIndependence: 'identified',
          observedAt: '2026-11-06T10:06:00.000Z',
          role: 'supporting',
          structuralStatus: 'passed_structural_checks',
          imageEvidence: { imageId: 'img-2', predictedClass: 'flood', isAmbiguous: false },
          contribution: 0.85,
          limitations: []
        }
      ];

      const aggMap = aggregateEvidenceBySpatialUnit(evidence, [{ id: 'unit-1' }]);
      const u1 = aggMap.get('unit-1');

      assert.equal(u1.uniqueWitnesses.size, 1);
      assert.equal(u1.verifiedWitnesses.size, 1);
      assert.equal(u1.evidenceItems.length, 1);
      assert.equal(u1.excludedItems.length, 1);
      assert.equal(u1.excludedItems[0].reasonCode, 'DUPLICATE_OF_GROUP');
    });
  });
});

import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateUnitHazard,
  computeConfigHash,
  METHOD_B2_QC_FUSION,
  ALGORITHM_VERSION
} from '../../src/services/hazard/hazardAssessmentEngine.js';

describe('Deterministic Hazard Assessment Engine Unit Tests (hazardAssessmentEngine.js)', () => {
  const defaultContext = {
    studyAreaId: '1',
    validAt: '2026-11-06T12:00:00.000Z',
    evidenceCutoffAt: '2026-11-06T12:00:00.000Z'
  };

  test('computeConfigHash returns deterministic 16-char hex string', () => {
    const hash1 = computeConfigHash();
    const hash2 = computeConfigHash();
    assert.equal(hash1, hash2);
    assert.equal(typeof hash1, 'string');
    assert.equal(hash1.length, 16);
  });

  test('Rule 1 (Insufficient Evidence): Zero reports and no precipitation must yield insufficient_evidence and score_kind none', () => {
    const unitData = {
      spatialUnitId: 'unit-empty',
      cellKey: 'cell_empty',
      geometry: null,
      evidenceItems: [],
      excludedItems: [],
      uniqueWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'insufficient_evidence');
    assert.equal(assessment.assessmentCategory, 'insufficient_evidence');
    assert.equal(assessment.scoreKind, 'none');
    assert.equal(assessment.evidenceSupportScore, null);
    assert.equal(assessment.method, METHOD_B2_QC_FUSION);
    assert.equal(assessment.methodVersion, ALGORITHM_VERSION);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_ZERO_REPORTS_NO_ATMOSPHERIC_PRECIPITATION'));
    assert.ok(assessment.explanation.toLowerCase().includes('insufficient'));
  });

  test('Rule 2 (No Evidence of Hazard / Low Concern): Ambient precipitation without ground reports', () => {
    const unitData = {
      spatialUnitId: 'unit-light-rain',
      cellKey: 'cell_light',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'weather:open-meteo:18.52,73.85',
          sourceType: 'live_weather',
          role: 'contextual',
          reasonCode: 'AMBIENT_WEATHER_CONTEXT',
          contribution: 0.05
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 1.5
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'no_evidence_of_hazard');
    assert.equal(assessment.assessmentCategory, 'low_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.10);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_LIGHT_AMBIENT_RAIN_NO_GROUND_REPORTS'));
  });

  test('Rule 4 (Weak Support / Moderate Concern): Single uncorroborated ground report passed QC', () => {
    const unitData = {
      spatialUnitId: 'unit-single-rep',
      cellKey: 'cell_single',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'moderate',
          contribution: 0.60
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['witness-1']),
      passedQcCount: 1,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'weak_support');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.45);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_SINGLE_UNCORROBORATED_REPORT'));
  });

  test('Rule 3 (Corroborated / High Concern): Multi-witness convergence (2 independent reporters)', () => {
    const unitData = {
      spatialUnitId: 'unit-corroborated',
      cellKey: 'cell_corroborated',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'moderate',
          independenceGroup: 'grp:w1:1000',
          contribution: 0.60
        },
        {
          evidenceId: 'obs:2',
          sourceType: 'citizen_observation',
          observationId: '2',
          evidenceAssessmentId: 'qc-2',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'moderate',
          independenceGroup: 'grp:w2:1000',
          contribution: 0.60
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1', 'w2']),
      passedQcCount: 2,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'high_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.75);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_MULTI_WITNESS_CORROBORATION'));
  });

  test('Rule 3 Escalation (Corroborated / Urgent Review): Critical severity + 2 witnesses + positive ML flood image', () => {
    const unitData = {
      spatialUnitId: 'unit-urgent',
      cellKey: 'cell_urgent',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'critical',
          independenceGroup: 'grp:w1:1000',
          contribution: 0.95
        },
        {
          evidenceId: 'obs:2',
          sourceType: 'citizen_observation',
          observationId: '2',
          evidenceAssessmentId: 'qc-2',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'high',
          independenceGroup: 'grp:w2:1000',
          contribution: 0.85
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1', 'w2']),
      passedQcCount: 2,
      floodImageCount: 1,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 6.0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'urgent_review');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.90);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_MULTI_SOURCE_CONVERGENCE_URGENT_REVIEW'));
  });

  test('AUD-05 Guardrail: Single report + ML flood image without second witness or heavy rain yields weak_support (moderate_concern, score 0.55)', () => {
    const unitData = {
      spatialUnitId: 'unit-single-ml',
      cellKey: 'cell_single_ml',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'critical',
          contribution: 0.80
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1']),
      passedQcCount: 1,
      floodImageCount: 1,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'weak_support');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.55);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_SINGLE_REPORT_WITH_ML_FLOOD_IMAGE'));
    assert.ok(assessment.explanation.includes('automated positive flood image detection'));
  });

  test('Rule 3 Sensor Corroboration: Single report + heavy live rain (>= 7.5 mm/hr) yields corroborated (high_concern, score 0.75)', () => {
    const unitData = {
      spatialUnitId: 'unit-sensor-corroborated',
      cellKey: 'cell_sensor_corroborated',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'moderate',
          contribution: 0.60
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1']),
      passedQcCount: 1,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 8.5
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'high_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.75);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_MULTI_WITNESS_CORROBORATION'));
  });

  test('Deterministic execution: Same inputs yield identical assessment output', () => {
    const unitData = {
      spatialUnitId: 'unit-det',
      cellKey: 'cell_det',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'high',
          contribution: 0.75
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1']),
      passedQcCount: 1,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const deterministicContext = {
      ...defaultContext,
      computedAt: '2026-11-06T12:00:00.000Z'
    };

    const res1 = evaluateUnitHazard(unitData, deterministicContext);
    const res2 = evaluateUnitHazard(unitData, deterministicContext);

    assert.deepEqual(res1, res2);
    assert.equal(res1.evidenceSupportScore, res2.evidenceSupportScore);
    assert.equal(res1.assessmentCategory, res2.assessmentCategory);
    assert.equal(res1.state, res2.state);
  });

  test('Evidence links adhere to schema contract', () => {
    const unitData = {
      spatialUnitId: 'unit-links',
      cellKey: 'cell_links',
      evidenceItems: [
        {
          evidenceId: 'obs:1',
          sourceType: 'citizen_observation',
          observationId: '1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          independenceGroup: 'grp:w1:1000',
          contribution: 0.75
        },
        {
          evidenceId: 'meas:1',
          sourceType: 'historical_rainfall',
          measurementId: 'meas-1',
          role: 'contextual',
          reasonCode: 'COARSE_RAIN_CONTEXT',
          contribution: 0.10
        }
      ],
      excludedItems: [
        {
          evidenceId: 'obs:dup',
          sourceType: 'citizen_observation',
          observationId: 'dup-1',
          role: 'excluded',
          reasonCode: 'DUPLICATE_OF_GROUP',
          contribution: 0
        }
      ],
      uniqueWitnesses: new Set(['w1']),
      passedQcCount: 1,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 2.0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);
    assert.equal(assessment.evidenceLinks.length, 3);

    const citizenLink = assessment.evidenceLinks.find((l) => l.evidenceId === 'obs:1');
    assert.ok(citizenLink);
    assert.equal(citizenLink.role, 'supporting');
    assert.equal(citizenLink.reasonCode, 'VALID_CITIZEN_REPORT');
    assert.equal(citizenLink.observationId, '1');
    assert.equal(citizenLink.evidenceAssessmentId, 'qc-1');

    const measLink = assessment.evidenceLinks.find((l) => l.evidenceId === 'meas:1');
    assert.ok(measLink);
    assert.equal(measLink.role, 'contextual');
    assert.equal(measLink.measurementId, 'meas-1');

    const dupLink = assessment.evidenceLinks.find((l) => l.evidenceId === 'obs:dup');
    assert.ok(dupLink);
    assert.equal(dupLink.role, 'excluded');
    assert.equal(dupLink.reasonCode, 'DUPLICATE_OF_GROUP');
  });

  test('Anonymous reports without verified independence cannot satisfy multi-witness corroboration (Rule 4 fallback)', () => {
    const unitData = {
      spatialUnitId: 'unit-anon-witnesses',
      cellKey: 'cell_anon_witnesses',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:anon-1',
          sourceType: 'citizen_observation',
          observationId: 'anon-1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'moderate',
          contribution: 0.60
        },
        {
          evidenceId: 'obs:anon-2',
          sourceType: 'citizen_observation',
          observationId: 'anon-2',
          evidenceAssessmentId: 'qc-2',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'moderate',
          contribution: 0.60
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['anon_obs_1', 'anon_obs_2']),
      verifiedWitnesses: new Set(),
      passedQcCount: 2,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'weak_support');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.45);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_UNVERIFIED_ANONYMOUS_REPORTS'));
    assert.ok(assessment.explanation.toLowerCase().includes('anonymous'));
  });
});

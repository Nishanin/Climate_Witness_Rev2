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

  test('One citizen report plus regional rainfall cannot independently establish confirmed flooding (yields weak_support / moderate_concern)', () => {
    const unitData = {
      spatialUnitId: 'unit-single-plus-rain',
      cellKey: 'cell_single_plus_rain',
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
        },
        {
          evidenceId: 'weather:open-meteo:live',
          sourceType: 'live_weather',
          role: 'contextual',
          reasonCode: 'HEAVY_ATMOSPHERIC_RAIN',
          precipitationRateMmHr: 12.5,
          contribution: 0.25
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1']),
      verifiedWitnesses: new Set(['w1']),
      passedQcCount: 1,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 12.5
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    // Must NOT be corroborated (high_concern)
    assert.equal(assessment.state, 'weak_support');
    assert.notEqual(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.notEqual(assessment.assessmentCategory, 'high_concern');
    assert.equal(assessment.scoreKind, 'uncalibrated_heuristic');
    assert.equal(assessment.evidenceSupportScore, 0.55);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_SINGLE_REPORT_WITH_REGIONAL_RAIN'));
    assert.ok(assessment.explanation.toLowerCase().includes('regional'));
  });

  test('One anonymous report plus rainfall cannot establish confirmed flooding (yields weak_support / moderate_concern)', () => {
    const unitData = {
      spatialUnitId: 'unit-anon-plus-rain',
      cellKey: 'cell_anon_plus_rain',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'obs:anon-1',
          sourceType: 'citizen_observation',
          observationId: 'anon-1',
          evidenceAssessmentId: 'qc-1',
          role: 'supporting',
          reasonCode: 'VALID_CITIZEN_REPORT',
          reportedSeverity: 'high',
          contribution: 0.60
        },
        {
          evidenceId: 'weather:open-meteo:live',
          sourceType: 'live_weather',
          role: 'contextual',
          reasonCode: 'TORRENTIAL_ATMOSPHERIC_RAIN',
          precipitationRateMmHr: 18.0,
          contribution: 0.35
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['anon_obs_1']),
      verifiedWitnesses: new Set(),
      passedQcCount: 1,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 18.0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'weak_support');
    assert.notEqual(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.notEqual(assessment.assessmentCategory, 'urgent_review');
    assert.notEqual(assessment.assessmentCategory, 'high_concern');
    assert.equal(assessment.evidenceSupportScore, 0.55);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_SINGLE_REPORT_WITH_REGIONAL_RAIN'));
  });

  test('Regional rainfall alone cannot establish confirmed flooding (yields weak_support / moderate_concern, score 0.35)', () => {
    const unitData = {
      spatialUnitId: 'unit-rain-alone',
      cellKey: 'cell_rain_alone',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'weather:open-meteo:live',
          sourceType: 'live_weather',
          role: 'contextual',
          reasonCode: 'TORRENTIAL_ATMOSPHERIC_RAIN',
          precipitationRateMmHr: 22.0,
          contribution: 0.40
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(),
      verifiedWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 22.0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'weak_support');
    assert.notEqual(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.equal(assessment.evidenceSupportScore, 0.35);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_HEAVY_RAIN_WITHOUT_GROUND_EVIDENCE'));
    assert.ok(assessment.explanation.toLowerCase().includes('regional'));
  });

  test('ML confidence and entropy cannot independently establish confirmed flooding (yields weak_support / moderate_concern, score 0.55)', () => {
    const unitData = {
      spatialUnitId: 'unit-ml-alone',
      cellKey: 'cell_ml_alone',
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
          imageEvidence: {
            predictedClass: 'flood',
            confidence: 0.99,
            entropy: 0.02,
            isAmbiguous: false
          },
          contribution: 0.85
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['witness-1']),
      verifiedWitnesses: new Set(['witness-1']),
      passedQcCount: 1,
      floodImageCount: 1,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'weak_support');
    assert.notEqual(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.equal(assessment.evidenceSupportScore, 0.55);
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_SINGLE_REPORT_WITH_ML_FLOOD_IMAGE'));
  });

  test('Historical July 2024 IMERG cannot contribute to a current November 2026 assessment (excluded as stale, yields insufficient_evidence if sole data)', () => {
    const unitData = {
      spatialUnitId: 'unit-stale-imerg',
      cellKey: 'cell_stale_imerg',
      geometry: null,
      evidenceItems: [],
      excludedItems: [
        {
          evidenceId: 'imerg:july-2024',
          sourceType: 'historical_rainfall',
          role: 'excluded',
          reasonCode: 'EXCLUDED_STALE_AT_VALID_TIME',
          contribution: 0
        }
      ],
      uniqueWitnesses: new Set(),
      verifiedWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    assert.equal(assessment.state, 'insufficient_evidence');
    assert.equal(assessment.assessmentCategory, 'insufficient_evidence');
    assert.equal(assessment.evidenceSupportScore, null);
    assert.equal(assessment.scoreKind, 'none');
    assert.ok(assessment.inputManifest.rulesApplied.includes('RULE_ZERO_REPORTS_NO_ATMOSPHERIC_PRECIPITATION'));
    assert.ok(assessment.explanation.toLowerCase().includes('insufficient'));
  });

  test('No evidence is never represented as certified safe (insufficient_evidence / low_concern explicit disclaimer)', () => {
    const zeroEvidenceUnit = {
      spatialUnitId: 'unit-zero',
      cellKey: 'cell_zero',
      geometry: null,
      evidenceItems: [],
      excludedItems: [],
      uniqueWitnesses: new Set(),
      verifiedWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    };

    const zeroRes = evaluateUnitHazard(zeroEvidenceUnit, defaultContext);
    assert.equal(zeroRes.state, 'insufficient_evidence');
    assert.equal(zeroRes.assessmentCategory, 'insufficient_evidence');
    assert.notEqual(zeroRes.assessmentCategory, 'safe');
    assert.ok(zeroRes.explanation.includes('does NOT prove the absence'));

    const dryUnit = {
      spatialUnitId: 'unit-dry',
      cellKey: 'cell_dry',
      geometry: null,
      evidenceItems: [
        {
          evidenceId: 'weather:dry',
          sourceType: 'live_weather',
          role: 'contextual',
          precipitationRateMmHr: 0.5,
          contribution: 0.05
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(),
      verifiedWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0.5
    };

    const dryRes = evaluateUnitHazard(dryUnit, defaultContext);
    assert.equal(dryRes.state, 'no_evidence_of_hazard');
    assert.equal(dryRes.assessmentCategory, 'low_concern');
    assert.notEqual(dryRes.assessmentCategory, 'safe');
    assert.ok(dryRes.explanation.includes('not certified safe'));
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

  test('Two verified witnesses where only one passed QC cannot satisfy Rule 3 corroboration or urgent_review (Rule 4 fallback)', () => {
    const unitData = {
      spatialUnitId: 'unit-one-qc-pass',
      cellKey: 'cell_one_qc_pass',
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
          structuralStatus: 'passed_structural_checks',
          contribution: 0.85
        },
        {
          evidenceId: 'obs:2',
          sourceType: 'citizen_observation',
          observationId: '2',
          evidenceAssessmentId: 'qc-2',
          role: 'contextual',
          reasonCode: 'UNVERIFIED_NEEDS_REVIEW',
          reportedSeverity: 'high',
          structuralStatus: 'needs_review',
          contribution: 0.40
        }
      ],
      excludedItems: [],
      uniqueWitnesses: new Set(['w1', 'w2']),
      verifiedWitnesses: new Set(['w1', 'w2']),
      passedQcCount: 1, // Only 1 passed QC!
      floodImageCount: 1,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 18.0 // Torrential rain
    };

    const assessment = evaluateUnitHazard(unitData, defaultContext);

    // Must NOT bypass to urgent_review or corroborated!
    assert.equal(assessment.state, 'weak_support');
    assert.notEqual(assessment.state, 'corroborated');
    assert.equal(assessment.assessmentCategory, 'moderate_concern');
    assert.notEqual(assessment.assessmentCategory, 'urgent_review');
    assert.notEqual(assessment.assessmentCategory, 'high_concern');
  });
});

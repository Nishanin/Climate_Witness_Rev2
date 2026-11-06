/**
 * CLIMORA — Milestone 4: Deterministic Hazard Assessment Engine
 *
 * Implements deterministic evidence fusion across:
 *   1. Citizen flood observations
 *   2. Structural QC validation (Pratik's engine)
 *   3. Temporal decay (3h half-life, 24h stale cutoff)
 *   4. Image classification (Model V2 ML inference)
 *   5. Live atmospheric weather (Open-Meteo)
 *   6. Historical satellite precipitation footprints (NASA GPM IMERG V07B)
 *
 * Guarantees scientific integrity:
 *   - Strictly outputs uncalibrated heuristic scores, NEVER calibrated flood probabilities
 *   - Explicitly adheres to database check constraints in database/001_core_revised.sql
 *   - Zero reports NEVER equals absolute safety (categorized as insufficient_evidence)
 *   - Multi-source corroboration strictly requires >= 2 independent verified witnesses
 *   - Regional atmospheric rainfall and ML image classifications cannot independently corroborate a single report
 *   - Anonymous reports with unverified independence cannot satisfy multi-witness corroboration
 */

import crypto from 'node:crypto';

export const METHOD_B2_QC_FUSION = 'B2_qc_fusion';
export const ALGORITHM_VERSION = '1.0.0';

/**
 * Computes a frozen SHA-256 configuration hash of the evaluation thresholds.
 */
export function computeConfigHash(config = {}) {
  const canonical = JSON.stringify({
    method: METHOD_B2_QC_FUSION,
    version: ALGORITHM_VERSION,
    halfLifeHours: config.halfLifeHours ?? 3.0,
    maxActiveAgeHours: config.maxActiveAgeHours ?? 24.0,
    rainThresholds: { light: 2.5, heavy: 7.5, torrential: 15.0 },
    witnessThresholds: { single: 1, corroborated: 2 }
  });
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/**
 * Evaluates a single spatial unit's aggregated evidence deterministically.
 *
 * @param {object} unitData Aggregated unit evidence from spatialAggregator
 * @param {object} context Evaluation context
 * @param {string | number} context.studyAreaId
 * @param {Date | string} [context.validAt]
 * @param {Date | string} [context.windowStart]
 * @param {Date | string} [context.evidenceCutoffAt]
 * @returns {object} Deterministic assessment record adhering to hazard_assessments and hazard_evidence_links
 */
export function evaluateUnitHazard(unitData, context = {}) {
  const {
    spatialUnitId,
    cellKey,
    geometry,
    evidenceItems = [],
    excludedItems = [],
    uniqueWitnesses,
    verifiedWitnesses,
    passedQcCount,
    floodImageCount,
    hasContradictingImage,
    maxHistoricalRainMmHr,
    ambientLiveRainMmHr
  } = unitData;

  const validAt = context.validAt ? new Date(context.validAt).toISOString() : new Date().toISOString();
  const evidenceCutoffAt = context.evidenceCutoffAt ? new Date(context.evidenceCutoffAt).toISOString() : validAt;
  const windowStart = context.windowStart
    ? new Date(context.windowStart).toISOString()
    : new Date(new Date(validAt).getTime() - 24 * 60 * 60 * 1000).toISOString();

  const studyAreaId = context.studyAreaId ? String(context.studyAreaId) : '1';
  const configHash = computeConfigHash();

  const numWitnesses = uniqueWitnesses ? uniqueWitnesses.size : 0;
  let numVerifiedWitnesses = 0;
  if (verifiedWitnesses) {
    numVerifiedWitnesses = verifiedWitnesses.size;
  } else if (uniqueWitnesses) {
    for (const w of uniqueWitnesses) {
      if (!String(w).startsWith('anon_')) {
        numVerifiedWitnesses += 1;
      }
    }
  }

  const activeObservations = evidenceItems.filter((e) => e.sourceType === 'citizen_observation');
  const hasLiveWeather = evidenceItems.some((e) => e.sourceType === 'live_weather');
  const hasHistoricalRain = evidenceItems.some((e) => e.sourceType === 'historical_rainfall');

  let state = 'insufficient_evidence';
  let assessmentCategory = 'insufficient_evidence';
  let evidenceSupportScore = null;
  let scoreKind = 'none';
  const appliedRules = [];
  let primaryExplanation = '';

  // -------------------------------------------------------------------------
  // RULE 1: INSUFFICIENT EVIDENCE
  // Triggered when zero valid reports exist AND no environmental or sensor evidence
  // -------------------------------------------------------------------------
  if (activeObservations.length === 0 && !hasLiveWeather && !hasHistoricalRain) {
    state = 'insufficient_evidence';
    assessmentCategory = 'insufficient_evidence';
    scoreKind = 'none';
    evidenceSupportScore = null;
    appliedRules.push('RULE_ZERO_REPORTS_NO_ATMOSPHERIC_PRECIPITATION');
    primaryExplanation =
      'Insufficient ground or environmental evidence available for this 500m cell. ' +
      'Absence of citizen reports does NOT prove the absence of localized street flooding or drainage hazards.';
  }
  // -------------------------------------------------------------------------
  // RULE 2: NO EVIDENCE OF HAZARD (Low Concern)
  // Ambient weather/satellite data present and light/dry, zero citizen flood reports
  // -------------------------------------------------------------------------
  else if (activeObservations.length === 0 && ambientLiveRainMmHr < 2.5 && maxHistoricalRainMmHr < 5.0) {
    state = 'no_evidence_of_hazard';
    assessmentCategory = 'low_concern';
    scoreKind = 'uncalibrated_heuristic';
    evidenceSupportScore = 0.10;
    appliedRules.push('RULE_LIGHT_AMBIENT_RAIN_NO_GROUND_REPORTS');
    const rainSnippet = ambientLiveRainMmHr > 0
      ? `${ambientLiveRainMmHr} mm/hr live`
      : `${maxHistoricalRainMmHr} mm/hr historical`;
    primaryExplanation =
      `Light ambient precipitation recorded (${rainSnippet}) ` +
      'without any citizen ground reports. No active indication of significant roadway flooding; not certified safe from unmonitored hazards.';
  }
  // -------------------------------------------------------------------------
  // RULE 3: CORROBORATED EVIDENCE (High Concern or Urgent Review)
  // Multi-source convergence strictly requires at least 2 independent verified witnesses
  // whose reports passed structural QC (passedQcCount >= 2).
  // Regional atmospheric rainfall telemetry and automated ML image classifications
  // CANNOT independently corroborate a single citizen report, as coarse meteorological
  // context is not independent, location-relevant physical confirmation of street-level flooding.
  // -------------------------------------------------------------------------
  else if (numVerifiedWitnesses >= 2 && passedQcCount >= 2) {
    state = 'corroborated';
    scoreKind = 'uncalibrated_heuristic';

    // Check for critical escalation (urgent review)
    const hasCriticalSeverity = activeObservations.some((o) => o.reportedSeverity === 'critical' || o.reportedSeverity === 'high');
    const isTorrential = ambientLiveRainMmHr >= 15.0;

    if (hasCriticalSeverity && (floodImageCount >= 1 || isTorrential)) {
      assessmentCategory = 'urgent_review';
      evidenceSupportScore = 0.90;
      appliedRules.push('RULE_MULTI_SOURCE_CONVERGENCE_URGENT_REVIEW');
      const imgNote = floodImageCount > 0 ? `, supported by ${floodImageCount} positive flood image classification(s)` : '';
      const rainNote = ambientLiveRainMmHr >= 7.5 ? `, with ${ambientLiveRainMmHr} mm/hr concurrent rainfall` : '';
      primaryExplanation =
        `Urgent Review: Multi-source evidence convergence in 500m unit. ` +
        `${numVerifiedWitnesses} independent verified witness(es) reported severe flooding` +
        imgNote + rainNote + '.';
    } else {
      assessmentCategory = 'high_concern';
      evidenceSupportScore = 0.75;
      appliedRules.push('RULE_MULTI_WITNESS_CORROBORATION');
      const imgNote = floodImageCount > 0 ? ` with ${floodImageCount} visual flood detection(s)` : '';
      const rainNote = ambientLiveRainMmHr > 0 ? ` and ${ambientLiveRainMmHr} mm/hr live precipitation` : '';
      primaryExplanation =
        `High Concern: Corroborated hazard indications. ` +
        `${numVerifiedWitnesses} independent verified citizen report(s) passed structural QC` +
        imgNote + rainNote + '.';
    }
  }
  // -------------------------------------------------------------------------
  // RULE 4: WEAK SUPPORT (Moderate Concern)
  // Evaluated when evidence is insufficient for corroboration:
  // - Single report with concurrent regional rain (rain indicates potential, not confirmed flooding)
  // - Single report with ML flood image (ML cannot act as independent witness)
  // - Multiple anonymous reports with unverified independence
  // - Single uncorroborated report passed QC
  // - Single report needing QC review
  // - Regional heavy rain alone without ground observations
  // -------------------------------------------------------------------------
  else {
    state = 'weak_support';
    assessmentCategory = 'moderate_concern';
    scoreKind = 'uncalibrated_heuristic';

    if (activeObservations.length >= 1) {
      const hasSignificantRain = ambientLiveRainMmHr >= 7.5 || maxHistoricalRainMmHr >= 15.0;

      if (hasSignificantRain && floodImageCount >= 1 && !hasContradictingImage) {
        evidenceSupportScore = 0.60;
        appliedRules.push('RULE_SINGLE_REPORT_WITH_RAIN_AND_IMAGE');
        primaryExplanation =
          'Moderate Concern: Single ground observation coincides with regional rainfall and positive ML flood image detection. ' +
          'Regional rain indicates flood potential and ML provides visual support, but neither constitutes independent physical confirmation of street-level flooding. Awaiting secondary independent ground witness.';
      } else if (hasSignificantRain) {
        evidenceSupportScore = 0.55;
        appliedRules.push('RULE_SINGLE_REPORT_WITH_REGIONAL_RAIN');
        primaryExplanation =
          `Moderate Concern: Single ground observation coincides with significant regional atmospheric precipitation (${ambientLiveRainMmHr || maxHistoricalRainMmHr} mm/hr). ` +
          'Regional rain indicates potential runoff but does NOT provide independent confirmation of localized street flooding. Awaiting secondary independent ground witness.';
      } else if (floodImageCount >= 1 && !hasContradictingImage) {
        evidenceSupportScore = 0.55;
        appliedRules.push('RULE_SINGLE_REPORT_WITH_ML_FLOOD_IMAGE');
        primaryExplanation =
          'Moderate Concern: Ground observation accompanied by automated positive flood image detection. ' +
          'Visual detection provides elevated confidence, but automated classification cannot act as an independent witness. Corroboration requires an independent verified witness.';
      } else if (numWitnesses >= 2 && numVerifiedWitnesses < 2) {
        evidenceSupportScore = 0.45;
        appliedRules.push('RULE_UNVERIFIED_ANONYMOUS_REPORTS');
        primaryExplanation =
          'Moderate Concern: Multiple citizen observations recorded, but witness independence cannot be verified (anonymous submissions). ' +
          'Awaiting verified witness corroboration.';
      } else if (passedQcCount >= 1) {
        evidenceSupportScore = 0.45;
        appliedRules.push('RULE_SINGLE_UNCORROBORATED_REPORT');
        primaryExplanation =
          'Moderate Concern: Single ground observation passed format validation. Awaiting secondary independent witness or sensor corroboration.';
      } else {
        evidenceSupportScore = 0.30;
        appliedRules.push('RULE_REPORT_NEEDS_QC_REVIEW');
        primaryExplanation =
          'Moderate Concern: Ground observation flagged as needing manual review by structural validation engine. Uncorroborated signal.';
      }
    } else {
      evidenceSupportScore = 0.35;
      appliedRules.push('RULE_HEAVY_RAIN_WITHOUT_GROUND_EVIDENCE');
      primaryExplanation =
        `Moderate Concern: Significant regional atmospheric precipitation (${ambientLiveRainMmHr || maxHistoricalRainMmHr} mm/hr) ` +
        'indicates regional runoff potential, but no ground reports have confirmed street-level flooding.';
    }
  }

  // -------------------------------------------------------------------------
  // Assemble Traceable Evidence Links (hazard_evidence_links contract)
  // -------------------------------------------------------------------------
  const evidenceLinks = [];

  for (const item of evidenceItems) {
    evidenceLinks.push({
      evidenceId: item.evidenceId,
      sourceType: item.sourceType,
      observationId: item.observationId || null,
      evidenceAssessmentId: item.evidenceAssessmentId || null,
      measurementId: item.measurementId || null,
      role: item.role,
      reasonCode: item.reasonCode,
      independenceGroup: item.independenceGroup || null,
      contribution: item.contribution || 0
    });
  }

  for (const item of excludedItems) {
    evidenceLinks.push({
      evidenceId: item.evidenceId,
      sourceType: item.sourceType,
      observationId: item.observationId || null,
      evidenceAssessmentId: item.evidenceAssessmentId || null,
      measurementId: item.measurementId || null,
      role: 'excluded',
      reasonCode: item.reasonCode,
      independenceGroup: item.independenceGroup || null,
      contribution: 0
    });
  }

  // -------------------------------------------------------------------------
  // Assemble Input Manifest & Metadata
  // -------------------------------------------------------------------------
  const inputManifest = {
    studyAreaId,
    spatialUnitId,
    cellKey,
    evidenceCutoffAt,
    evaluationWindow: { windowStart, validAt },
    method: METHOD_B2_QC_FUSION,
    methodVersion: ALGORITHM_VERSION,
    configHash,
    evidenceCounts: {
      totalSupporting: evidenceItems.filter((e) => e.role === 'supporting').length,
      totalContextual: evidenceItems.filter((e) => e.role === 'contextual').length,
      totalContradicting: evidenceItems.filter((e) => e.role === 'contradicting').length,
      totalExcluded: excludedItems.length,
      uniqueWitnesses: numWitnesses,
      verifiedWitnesses: numVerifiedWitnesses,
      passedQcCount,
      floodImageCount
    },
    environmentalContext: {
      liveRainMmHr: ambientLiveRainMmHr,
      maxHistoricalRainMmHr
    },
    rulesApplied: appliedRules
  };

  const limitations = [
    'Assessment scores are uncalibrated deterministic heuristics, NOT scientifically validated flood probabilities.',
    'Rainfall thresholds (7.5 mm/hr, 15.0 mm/hr) are provisional engineering heuristics, NOT scientifically validated or locally calibrated flood thresholds.',
    'Atmospheric rainfall reflects coarse regional satellite/station telemetry and does NOT measure localized street gutter depths or confirm surface ponding.',
    'Citizen reports are witness evidence and do not constitute independent ground truth until verified-multi-witness corroborated.',
    'Absence of citizen observations must never be interpreted as certified safety from flood hazard.'
  ];

  return {
    studyAreaId,
    spatialUnitId,
    cellKey,
    geometry,
    hazardType: 'urban_flooding',
    validAt,
    windowStart,
    evidenceCutoffAt,
    computedAt: context.computedAt ? new Date(context.computedAt).toISOString() : new Date().toISOString(),
    method: METHOD_B2_QC_FUSION,
    methodVersion: ALGORITHM_VERSION,
    configHash,
    state,
    assessmentCategory,
    evidenceSupportScore,
    scoreKind,
    explanation: primaryExplanation,
    evidenceSummary: {
      totalEvidenceItems: evidenceItems.length,
      excludedEvidenceItems: excludedItems.length,
      uniqueWitnesses: numWitnesses,
      passedQcCount,
      floodImageCount,
      hasLiveWeather,
      hasHistoricalRain
    },
    evidenceLinks,
    inputManifest,
    limitations
  };
}

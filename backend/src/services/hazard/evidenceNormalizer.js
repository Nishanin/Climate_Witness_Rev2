/**
 * CLIMORA — Milestone 4: Multi-Source Evidence Normalization
 *
 * Normalizes citizen observations, structural assessments, ML image inferences,
 * Open-Meteo live weather, and NASA GPM IMERG rainfall records into a uniform,
 * traceable evidence schema with explicit epistemic roles and reason codes.
 */

import { calculateTemporalDecay } from './temporalDecay.js';

/**
 * Validates whether latitude and longitude are valid finite numbers within WGS84 bounds.
 */
export function isValidCoordinate(lat, lon) {
  if (lat === null || lat === undefined || lon === null || lon === undefined) {
    return false;
  }
  const nLat = Number(lat);
  const nLon = Number(lon);
  if (Number.isNaN(nLat) || Number.isNaN(nLon)) {
    return false;
  }
  return nLat >= -90 && nLat <= 90 && nLon >= -180 && nLon <= 180;
}

/**
 * Normalizes a citizen ground observation and its associated QC & image classifications.
 *
 * @param {object} obs Raw observation record
 * @param {Date | string | number} referenceTime Cutoff / evaluation reference timestamp
 * @param {object} [options]
 * @returns {object} Normalized observation evidence item
 */
export function normalizeCitizenObservation(obs, referenceTime = new Date(), options = {}) {
  const obsId = String(obs.id || obs._id || 'unknown');
  const lat = obs.location?.latitude ?? obs.latitude;
  const lon = obs.location?.longitude ?? obs.longitude;
  const spatialUnitId = obs.spatialUnitId ? String(obs.spatialUnitId) : null;

  // Reporter Reference & Witness Independence (AUD-09: unique fallback prevents anonymous collision)
  const reporterRef = obs.reporterRef
    ? String(obs.reporterRef)
    : (obs.sourceId
      ? String(obs.sourceId)
      : (obs.sessionId ? `anon_session_${obs.sessionId}` : `anon_obs_${obsId}`));

  const witnessIndependence = obs.reporterRef
    ? 'identified'
    : (obs.sourceId ? 'source_known' : (obs.sessionId ? 'anonymous_session' : 'unverified_anonymous'));

  // 1. Coordinate check
  if (!isValidCoordinate(lat, lon)) {
    return {
      evidenceId: `obs:${obsId}`,
      sourceType: 'citizen_observation',
      sourceRecordId: obsId,
      observationId: obsId,
      evidenceAssessmentId: null,
      measurementId: null,
      role: 'excluded',
      reasonCode: 'EXCLUDED_INVALID_COORDINATES',
      location: null,
      spatialUnitId,
      reporterRef,
      witnessIndependence,
      observedAt: obs.observedAt ? new Date(obs.observedAt).toISOString() : null,
      temporalDecay: { weight: 0, freshness: 'invalid', isStale: true },
      qualityScore: 0,
      structuralStatus: 'unverified',
      imageEvidence: null,
      contribution: 0,
      limitations: ['Invalid or missing geographical coordinates; excluded from spatial hazard evaluation.']
    };
  }

  const validLocation = {
    latitude: Number(lat),
    longitude: Number(lon),
    accuracyM: obs.location?.accuracyM ?? null,
    method: obs.location?.method || 'gps'
  };

  // 2. Temporal Decay & Recency
  const temporal = calculateTemporalDecay(obs.observedAt, referenceTime, options);
  if (temporal.isStale || temporal.isFuture) {
    return {
      evidenceId: `obs:${obsId}`,
      sourceType: 'citizen_observation',
      sourceRecordId: obsId,
      observationId: obsId,
      evidenceAssessmentId: null,
      measurementId: null,
      role: 'excluded',
      reasonCode: temporal.reasonCode,
      location: validLocation,
      spatialUnitId,
      reporterRef,
      witnessIndependence,
      observedAt: new Date(obs.observedAt).toISOString(),
      temporalDecay: temporal,
      qualityScore: 0,
      structuralStatus: 'stale',
      imageEvidence: null,
      contribution: 0,
      limitations: [
        temporal.isFuture
          ? 'Observation has a future timestamp relative to the evaluation cutoff.'
          : 'Observation event occurred more than 24 hours prior to evaluation; preserved in history but excluded from active hazard state.'
      ]
    };
  }

  // 3. Structural Assessment Engine Validation (Pratik's QC checks)
  const structural = obs.assessment || obs.structuralAssessment || {};
  const validityStatus = structural.validityStatus || 'passed_structural_checks'; // default if unassessed
  const qualityScore = typeof structural.qualityScore === 'number' ? structural.qualityScore : 1.0;

  if (validityStatus === 'rejected') {
    return {
      evidenceId: `obs:${obsId}`,
      sourceType: 'citizen_observation',
      sourceRecordId: obsId,
      observationId: obsId,
      evidenceAssessmentId: structural.id ? String(structural.id) : null,
      measurementId: null,
      role: 'excluded',
      reasonCode: 'EXCLUDED_STRUCTURAL_REJECTION',
      location: validLocation,
      spatialUnitId,
      reporterRef,
      witnessIndependence,
      observedAt: new Date(obs.observedAt).toISOString(),
      temporalDecay: temporal,
      qualityScore,
      structuralStatus: 'rejected',
      imageEvidence: null,
      contribution: 0,
      limitations: [
        `Rejected by structural assessment engine: flags=[${(structural.flags || []).join(', ')}] reason=[${(structural.reasonCodes || []).join(', ')}]`
      ]
    };
  }

  // 4. Attached Image Classification Evaluation (Model V2 ML inference & Class Enum Standardization)
  let imageEvidence = null;
  const image = obs.image || (Array.isArray(obs.images) && obs.images[0]) || null;
  if (image && (image.classification || image.predicted_class || image.predictedClass)) {
    const cls = image.classification || image;
    let rawClass = cls.predicted_class || cls.predictedClass || cls.class || '';
    if (typeof rawClass === 'string') rawClass = rawClass.toLowerCase().trim();

    let predictedClass = 'uncertain';
    if (rawClass === 'flooded' || rawClass === 'flood' || rawClass === 'flood_detected') {
      predictedClass = 'flood';
    } else if (rawClass === 'non_flooded' || rawClass === 'no_flood' || rawClass === 'no_flood_detected') {
      predictedClass = 'no_flood';
    } else if (rawClass === 'water_accumulation' || rawClass === 'accumulation') {
      predictedClass = 'water_accumulation';
    } else if (rawClass === 'not_applicable' || rawClass === 'n/a') {
      predictedClass = 'not_applicable';
    }

    const confidence = typeof cls.confidence === 'number' ? cls.confidence : null;
    const entropy = typeof cls.entropy === 'number' ? cls.entropy : null;
    const isAmbiguous =
      (entropy !== null && entropy > 0.40) ||
      (confidence !== null && confidence < 0.65) ||
      predictedClass === 'uncertain';

    imageEvidence = {
      imageId: String(image.id || 'img-1'),
      predictedClass,
      rawClass,
      confidence,
      entropy,
      isAmbiguous,
      status: cls.status || 'completed'
    };
  }

  // 5. Epistemic Role & Base Contribution
  let role = 'supporting';
  let reasonCode = 'VALID_CITIZEN_REPORT';
  let roleFactor = 1.0;

  if (validityStatus === 'needs_review') {
    role = 'contextual';
    reasonCode = 'UNVERIFIED_NEEDS_REVIEW';
    roleFactor = 0.50; // Discounted until corroborated
  }

  // Image modifier: Contradicting visual evidence (no_flood with high confidence)
  if (imageEvidence && imageEvidence.predictedClass === 'no_flood' && !imageEvidence.isAmbiguous) {
    role = 'contradicting';
    reasonCode = 'IMAGE_CONTRADICTS_FLOOD_REPORT';
    roleFactor = -0.50;
  } else if (imageEvidence && (imageEvidence.predictedClass === 'flood' || imageEvidence.predictedClass === 'water_accumulation') && !imageEvidence.isAmbiguous) {
    roleFactor = 1.15; // Visual confirmation elevates confidence
  } else if (imageEvidence && (imageEvidence.isAmbiguous || imageEvidence.predictedClass === 'uncertain' || imageEvidence.predictedClass === 'not_applicable')) {
    roleFactor = 0.85; // Ambiguity slightly dampens weight
  }

  // Severity scaling (severity reflects citizen claim, not ground truth probability)
  const severityMultipliers = {
    critical: 1.25,
    high: 1.0,
    moderate: 0.75,
    low: 0.5,
    unknown: 0.6
  };
  const severityMultiplier = severityMultipliers[obs.reportedSeverity] || 0.75;

  // Final deterministic evidence contribution: temporal.weight * qualityScore * severityMultiplier * roleFactor
  const rawContribution = temporal.weight * qualityScore * severityMultiplier * roleFactor;
  const contribution = Number(rawContribution.toFixed(4));

  return {
    evidenceId: `obs:${obsId}`,
    sourceType: 'citizen_observation',
    sourceRecordId: obsId,
    observationId: obsId,
    evidenceAssessmentId: structural.id ? String(structural.id) : null,
    measurementId: null,
    role,
    reasonCode,
    location: validLocation,
    spatialUnitId,
    reporterRef,
    witnessIndependence,
    observedAt: new Date(obs.observedAt).toISOString(),
    temporalDecay: temporal,
    qualityScore,
    structuralStatus: validityStatus,
    imageEvidence,
    contribution,
    reportedSeverity: obs.reportedSeverity || 'unknown',
    description: obs.description || null,
    limitations: [
      'Citizen ground report is witness testimony; represents an unverified observational signal requiring spatial corroboration.',
      'Quality score evaluates format/syntactic integrity, not physical water depth or flood hazard probability.'
    ]
  };
}

/**
 * Normalizes Open-Meteo live weather data for the Pune basin.
 *
 * @param {object} weather Weather telemetry response from Open-Meteo
 * @param {Date | string | number} referenceTime Cutoff / evaluation reference timestamp
 * @returns {object} Normalized live weather evidence item
 */
export function normalizeLiveWeather(weather, referenceTime = new Date()) {
  if (!weather || !weather.current) {
    return null;
  }

  const precipMm = Number(weather.current.precipitation ?? 0);
  const weatherCode = Number(weather.current.weather_code ?? 0);
  const weatherTime = weather.current.time ? new Date(weather.current.time) : new Date(referenceTime);
  const temporal = calculateTemporalDecay(weatherTime, referenceTime, { halfLifeHours: 2.0 });

  let role = 'contextual';
  let reasonCode = 'AMBIENT_WEATHER_CONTEXT';
  let contribution = 0.0;

  if (precipMm >= 15.0) {
    role = 'supporting';
    reasonCode = 'TORRENTIAL_ATMOSPHERIC_RAIN';
    contribution = Number((0.40 * temporal.weight).toFixed(4));
  } else if (precipMm >= 7.5) {
    role = 'supporting';
    reasonCode = 'HEAVY_ATMOSPHERIC_RAIN';
    contribution = Number((0.25 * temporal.weight).toFixed(4));
  } else if (precipMm >= 2.5) {
    role = 'contextual';
    reasonCode = 'MODERATE_ATMOSPHERIC_RAIN';
    contribution = Number((0.15 * temporal.weight).toFixed(4));
  } else if (precipMm === 0.0 && (weatherCode === 0 || weatherCode === 1)) {
    role = 'contradicting';
    reasonCode = 'DRY_ATMOSPHERIC_CONDITIONS';
    contribution = 0.0;
  }

  return {
    evidenceId: `weather:open-meteo:${Number(weather.latitude || 18.52).toFixed(2)},${Number(weather.longitude || 73.85).toFixed(2)}`,
    sourceType: 'live_weather',
    sourceRecordId: 'open-meteo-basin-telemetry',
    observationId: null,
    evidenceAssessmentId: null,
    measurementId: null,
    role,
    reasonCode,
    precipitationMm: precipMm,
    weatherCode,
    weatherDescription: weather.current.weather_description || 'Clear',
    temporalDecay: temporal,
    contribution,
    limitations: [
      'Atmospheric precipitation rate measured at regional meteorological station scale; does not measure street-level runoff or drainage surcharge.',
      'Weather measurements alone do not confirm localized roadway flooding.'
    ]
  };
}

/**
 * Normalizes a NASA GPM IMERG satellite precipitation estimate with temporal cutoff enforcement.
 *
 * @param {object} record Environmental measurement row
 * @param {Date | string | number} [referenceTime=new Date()] Evaluation reference timestamp
 * @returns {object} Normalized IMERG evidence item
 */
export function normalizeHistoricalRainfall(record, referenceTime = new Date()) {
  if (!record) return null;

  const rawVal = record.value ?? record.rainRateMmHr;
  const value = typeof rawVal === 'number' ? rawVal : parseFloat(rawVal || '0');
  const measurementId = String(record.id || 'meas-1');
  const spatialUnitId = record.spatialUnitId ? String(record.spatialUnitId) : null;
  const measuredAt =
    record.validStart ||
    record.valid_start ||
    record.measuredAt ||
    record.observedAt ||
    record.timestamp ||
    record.availableAt;

  // Temporal validation: exclude measurements outside the active 24-hour evaluation window (AUD-02)
  if (measuredAt) {
    const temporal = calculateTemporalDecay(measuredAt, referenceTime, {
      halfLifeHours: 3.0,
      maxActiveAgeHours: 24.0
    });

    if (temporal.isStale || temporal.isFuture) {
      return {
        evidenceId: `imerg:${measurementId}`,
        sourceType: 'historical_rainfall',
        sourceRecordId: measurementId,
        observationId: null,
        evidenceAssessmentId: null,
        measurementId,
        spatialUnitId,
        role: 'excluded',
        reasonCode: temporal.reasonCode || 'EXCLUDED_STALE_AT_VALID_TIME',
        rainRateMmHr: value,
        dataOrigin: record.dataOrigin || 'historical',
        temporalDecay: temporal,
        contribution: 0,
        limitations: [
          'Historical satellite precipitation record outside active 24-hour evaluation window; excluded from active live hazard contribution.'
        ]
      };
    }

    // Within active window: apply half-life decay
    let role = 'contextual';
    let reasonCode = 'COARSE_RAIN_CONTEXT';
    let baseContribution = 0.0;

    if (value >= 15.0) {
      role = 'supporting';
      reasonCode = 'EXTREME_HISTORICAL_PRECIPITATION_FOOTPRINT';
      baseContribution = 0.30;
    } else if (value >= 7.5) {
      role = 'supporting';
      reasonCode = 'HEAVY_HISTORICAL_PRECIPITATION_FOOTPRINT';
      baseContribution = 0.20;
    } else if (value >= 2.5) {
      role = 'contextual';
      reasonCode = 'MODERATE_HISTORICAL_PRECIPITATION_FOOTPRINT';
      baseContribution = 0.10;
    }

    const contribution = Number((baseContribution * temporal.weight).toFixed(4));

    return {
      evidenceId: `imerg:${measurementId}`,
      sourceType: 'historical_rainfall',
      sourceRecordId: measurementId,
      observationId: null,
      evidenceAssessmentId: null,
      measurementId,
      spatialUnitId,
      role,
      reasonCode,
      rainRateMmHr: value,
      dataOrigin: record.dataOrigin || 'historical',
      temporalDecay: temporal,
      contribution,
      limitations: [
        'NASA GPM IMERG satellite precipitation estimate (~10 km regional resolution).',
        'Atmospheric precipitation pattern; does not measure micro-drainage water accumulation or localized street flooding.'
      ]
    };
  }

  // Fallback when timestamp is completely missing
  let role = 'contextual';
  let reasonCode = 'COARSE_RAIN_CONTEXT';
  let contribution = 0.0;

  if (value >= 15.0) {
    role = 'supporting';
    reasonCode = 'EXTREME_HISTORICAL_PRECIPITATION_FOOTPRINT';
    contribution = 0.30;
  } else if (value >= 7.5) {
    role = 'supporting';
    reasonCode = 'HEAVY_HISTORICAL_PRECIPITATION_FOOTPRINT';
    contribution = 0.20;
  } else if (value >= 2.5) {
    role = 'contextual';
    reasonCode = 'MODERATE_HISTORICAL_PRECIPITATION_FOOTPRINT';
    contribution = 0.10;
  }

  return {
    evidenceId: `imerg:${measurementId}`,
    sourceType: 'historical_rainfall',
    sourceRecordId: measurementId,
    observationId: null,
    evidenceAssessmentId: null,
    measurementId,
    spatialUnitId,
    role,
    reasonCode,
    rainRateMmHr: value,
    dataOrigin: record.dataOrigin || 'historical',
    contribution,
    limitations: [
      'NASA GPM IMERG satellite precipitation estimate (~10 km regional resolution).',
      'Atmospheric precipitation pattern; does not measure micro-drainage water accumulation or localized street flooding.'
    ]
  };
}

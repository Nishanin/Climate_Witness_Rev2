/**
 * CLIMORA Milestone 3A — Structural Assessment Engine
 *
 * Deterministic, pure, side-effect-free structural validation and assessment
 * for citizen-submitted ground observations.
 *
 * Fully decoupled from HTTP, database connections, environment-dependent time,
 * and meteorological/weather dependencies.
 */

export const VALIDITY_STATUS = Object.freeze({
  PASSED_STRUCTURAL_CHECKS: 'passed_structural_checks',
  NEEDS_REVIEW: 'needs_review',
  REJECTED: 'rejected'
});

export const REASON_CODES = Object.freeze({
  // Fatal rejection codes
  FATAL_INVALID_INPUT_PAYLOAD: 'FATAL_INVALID_INPUT_PAYLOAD',
  FATAL_INVALID_OBSERVATION_TYPE: 'FATAL_INVALID_OBSERVATION_TYPE',
  FATAL_INVALID_COORDINATES: 'FATAL_INVALID_COORDINATES',
  FATAL_INVALID_TIMESTAMP: 'FATAL_INVALID_TIMESTAMP',
  FATAL_FUTURE_TIMESTAMP: 'FATAL_FUTURE_TIMESTAMP',

  // Description penalties
  DESCRIPTION_LENGTH_10_TO_49: 'DESCRIPTION_LENGTH_10_TO_49',
  DESCRIPTION_SHORT_OR_NULL: 'DESCRIPTION_SHORT_OR_NULL',

  // Location accuracy penalties
  LOCATION_ACCURACY_30M_TO_100M: 'LOCATION_ACCURACY_30M_TO_100M',
  LOCATION_ACCURACY_100M_TO_200M: 'LOCATION_ACCURACY_100M_TO_200M',
  LOCATION_ACCURACY_OVER_200M: 'LOCATION_ACCURACY_OVER_200M',
  LOCATION_GPS_ACCURACY_MISSING: 'LOCATION_GPS_ACCURACY_MISSING',
  LOCATION_ACCURACY_MISSING: 'LOCATION_ACCURACY_MISSING',

  // Temporal observation age penalties
  OBSERVATION_AGE_6H_TO_24H: 'OBSERVATION_AGE_6H_TO_24H',
  OBSERVATION_AGE_24H_TO_48H: 'OBSERVATION_AGE_24H_TO_48H',
  OBSERVATION_AGE_OVER_48H: 'OBSERVATION_AGE_OVER_48H',

  // Severity penalty
  SEVERITY_UNKNOWN_OR_INVALID: 'SEVERITY_UNKNOWN_OR_INVALID',

  // Properties penalty
  PROPERTIES_EMPTY: 'PROPERTIES_EMPTY',

  // Score threshold flag
  SCORE_BELOW_THRESHOLD: 'SCORE_BELOW_THRESHOLD'
});

export const REVIEW_FLAGS = Object.freeze({
  UNCERTAIN_LOCATION: 'uncertain_location',
  STALE_OBSERVATION: 'stale_observation',
  LOW_COMPLETENESS_SCORE: 'low_completeness_score'
});

export const ALLOWED_OBSERVATION_TYPES = Object.freeze([
  'flood_report',
  'water_level',
  'road_condition',
  'other'
]);

export const KNOWN_SEVERITY_VALUES = Object.freeze([
  'low',
  'moderate',
  'high',
  'critical'
]);

export const BASE_SCORE = 1.00;
export const REVIEW_SCORE_THRESHOLD = 0.50;
export const MAX_CLOCK_DRIFT_MS = 5 * 60 * 1000; // 5 minutes in ms

/**
 * Extracts normalized coordinate fields [lat, lon] from various supported input shapes.
 * Returns null if coordinates cannot be parsed or are not finite numbers.
 *
 * @param {object} input
 * @returns {{ lat: number, lon: number } | null}
 */
function extractCoordinates(input) {
  let lat = null;
  let lon = null;

  if (input.location && typeof input.location === 'object') {
    // GeoJSON Point: { type: 'Point', coordinates: [lon, lat] }
    if (Array.isArray(input.location.coordinates) && input.location.coordinates.length >= 2) {
      lon = input.location.coordinates[0];
      lat = input.location.coordinates[1];
    } else {
      lat = input.location.latitude ?? input.location.lat;
      lon = input.location.longitude ?? input.location.lon ?? input.location.lng;
    }
  }

  // Top-level fallbacks
  if (lat == null) {
    lat = input.latitude ?? input.lat;
  }
  if (lon == null) {
    lon = input.longitude ?? input.lon ?? input.lng;
  }

  if (lat == null || lon == null) {
    return null;
  }

  const numLat = Number(lat);
  const numLon = Number(lon);

  if (!Number.isFinite(numLat) || !Number.isFinite(numLon)) {
    return null;
  }

  return { lat: numLat, lon: numLon };
}

/**
 * Extracts location accuracy in meters, or null if missing/invalid.
 *
 * @param {object} input
 * @returns {number | null}
 */
function extractAccuracy(input) {
  let acc = null;
  if (input.location && typeof input.location === 'object') {
    acc = input.location.accuracyM ?? input.location.accuracy;
  }
  if (acc == null) {
    acc = input.locationAccuracyM ?? input.location_accuracy_m ?? input.accuracyM ?? input.accuracy;
  }

  if (acc == null || acc === '') {
    return null;
  }

  const numAcc = Number(acc);
  if (!Number.isFinite(numAcc) || numAcc < 0) {
    return null;
  }

  return numAcc;
}

/**
 * Extracts location method string, or empty string if missing.
 *
 * @param {object} input
 * @returns {string}
 */
function extractMethod(input) {
  let m = null;
  if (input.location && typeof input.location === 'object') {
    m = input.location.method;
  }
  if (m == null) {
    m = input.locationMethod ?? input.location_method ?? input.method;
  }
  return typeof m === 'string' ? m.trim().toLowerCase() : '';
}

/**
 * Evaluates the structural completeness and validity of a citizen-submitted ground observation.
 *
 * Pure function: Deterministic, side-effect-free, zero dependencies on network, DB, or HTTP.
 *
 * @param {object} input Citizen observation submission payload
 * @param {Date | string | number} [referenceTime=new Date()] Injected assessment reference timestamp
 * @returns {{
 *   validityStatus: 'passed_structural_checks' | 'needs_review' | 'rejected',
 *   qualityScore: number,
 *   flags: string[],
 *   reasonCodes: string[],
 *   checks: object,
 *   assessedAt: string
 * }}
 */
export function evaluateStructuralValidity(input, referenceTime = new Date()) {
  // 1. Resolve and validate reference time
  const refTime = referenceTime instanceof Date ? referenceTime : new Date(referenceTime);
  if (isNaN(refTime.getTime())) {
    throw new TypeError('referenceTime must be a valid Date, ISO-8601 string, or timestamp');
  }
  const assessedAtIso = refTime.toISOString();

  // 2. Fatal invariant check: Input payload object integrity
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      validityStatus: VALIDITY_STATUS.REJECTED,
      qualityScore: 0.0,
      flags: [],
      reasonCodes: [REASON_CODES.FATAL_INVALID_INPUT_PAYLOAD],
      checks: {},
      assessedAt: assessedAtIso
    };
  }

  const fatalErrors = [];

  // 3. Fatal invariant check: Observation type
  const rawType = input.observationType ?? input.observation_type ?? input.type;
  const normType = typeof rawType === 'string' ? rawType.trim().toLowerCase() : '';
  if (!normType || !ALLOWED_OBSERVATION_TYPES.includes(normType)) {
    fatalErrors.push(REASON_CODES.FATAL_INVALID_OBSERVATION_TYPE);
  }

  // 4. Fatal invariant check: Geographic coordinates bounds (-90..90 lat, -180..180 lon)
  const coords = extractCoordinates(input);
  if (!coords || coords.lat < -90 || coords.lat > 90 || coords.lon < -180 || coords.lon > 180) {
    fatalErrors.push(REASON_CODES.FATAL_INVALID_COORDINATES);
  }

  // 5. Fatal invariant check: Timestamp validity and future timestamp guard
  // Note: Check for undefined/null/empty string explicitly so numeric timestamp 0 is preserved.
  const rawObservedAt = input.observedAt ?? input.observed_at ?? input.timestamp;
  let obsDate = null;
  let diffMs = 0;
  let ageHours = 0;

  if (rawObservedAt === undefined || rawObservedAt === null || rawObservedAt === '') {
    fatalErrors.push(REASON_CODES.FATAL_INVALID_TIMESTAMP);
  } else {
    obsDate = rawObservedAt instanceof Date ? rawObservedAt : new Date(rawObservedAt);
    if (isNaN(obsDate.getTime())) {
      fatalErrors.push(REASON_CODES.FATAL_INVALID_TIMESTAMP);
    } else {
      diffMs = refTime.getTime() - obsDate.getTime();
      // Future timestamp check: Cannot be more than 5 minutes ahead of reference time
      if (diffMs < -MAX_CLOCK_DRIFT_MS) {
        fatalErrors.push(REASON_CODES.FATAL_FUTURE_TIMESTAMP);
      } else {
        // Allow clock drift up to 5 min without negative age penalty
        ageHours = Math.max(0, diffMs / (1000 * 60 * 60));
      }
    }
  }

  // If any fatal invariant failed, return REJECTED immediately
  if (fatalErrors.length > 0) {
    return {
      validityStatus: VALIDITY_STATUS.REJECTED,
      qualityScore: 0.0,
      flags: [],
      reasonCodes: fatalErrors,
      checks: {
        fatalErrors,
        coordinates: coords,
        observationType: normType || null,
        observedAt: obsDate && !isNaN(obsDate.getTime()) ? obsDate.toISOString() : null
      },
      assessedAt: assessedAtIso
    };
  }

  // =========================================================================
  // Frozen Scoring Rules Computation
  // =========================================================================
  const reasonCodes = [];
  const flags = [];
  let currentScore = BASE_SCORE;

  // --- Rule 1: Description ---
  // Length >= 50: no penalty.
  // Length 10–49: subtract 0.15.
  // Length < 10 or null: subtract 0.30.
  const rawDesc = input.description;
  const descStr = typeof rawDesc === 'string' ? rawDesc.trim() : null;
  const descLength = descStr !== null ? descStr.length : 0;
  let descPenalty = 0.0;
  let descStatus = 'passed';

  if (descStr === null || descLength < 10) {
    descPenalty = 0.30;
    descStatus = 'penalized';
    reasonCodes.push(REASON_CODES.DESCRIPTION_SHORT_OR_NULL);
  } else if (descLength < 50) {
    descPenalty = 0.15;
    descStatus = 'penalized';
    reasonCodes.push(REASON_CODES.DESCRIPTION_LENGTH_10_TO_49);
  }
  currentScore -= descPenalty;

  // --- Rule 2: Location accuracy & method ---
  // Accuracy <= 30 m or valid "pin_drop" method: no penalty.
  // Accuracy > 30 m through 100 m: subtract 0.10.
  // Accuracy > 100 m through 200 m: subtract 0.20.
  // Accuracy > 200 m or missing required GPS accuracy: subtract 0.30.
  const method = extractMethod(input);
  const accuracy = extractAccuracy(input);
  let locPenalty = 0.0;
  let locStatus = 'passed';

  if (method === 'pin_drop') {
    // Human pin-drop is valid by definition with zero penalty
    locPenalty = 0.0;
    locStatus = 'passed';
  } else if (accuracy === null) {
    locPenalty = 0.30;
    locStatus = 'penalized';
    if (method === 'gps') {
      reasonCodes.push(REASON_CODES.LOCATION_GPS_ACCURACY_MISSING);
    } else {
      reasonCodes.push(REASON_CODES.LOCATION_ACCURACY_MISSING);
    }
    flags.push(REVIEW_FLAGS.UNCERTAIN_LOCATION);
  } else if (accuracy <= 30) {
    locPenalty = 0.0;
    locStatus = 'passed';
  } else if (accuracy <= 100) {
    locPenalty = 0.10;
    locStatus = 'penalized';
    reasonCodes.push(REASON_CODES.LOCATION_ACCURACY_30M_TO_100M);
  } else if (accuracy <= 200) {
    locPenalty = 0.20;
    locStatus = 'penalized';
    reasonCodes.push(REASON_CODES.LOCATION_ACCURACY_100M_TO_200M);
  } else {
    // accuracy > 200
    locPenalty = 0.30;
    locStatus = 'penalized';
    reasonCodes.push(REASON_CODES.LOCATION_ACCURACY_OVER_200M);
    flags.push(REVIEW_FLAGS.UNCERTAIN_LOCATION);
  }
  currentScore -= locPenalty;

  // --- Rule 3: Observation age ---
  // Up to 6 hours: no penalty.
  // Over 6 hours through 24 hours: subtract 0.10.
  // Over 24 hours through 48 hours: subtract 0.25.
  // Over 48 hours: subtract 0.25 and flag as stale_observation for review (needs_review, not rejected).
  let agePenalty = 0.0;
  let ageStatus = 'passed';

  if (ageHours <= 6) {
    agePenalty = 0.0;
    ageStatus = 'passed';
  } else if (ageHours <= 24) {
    agePenalty = 0.10;
    ageStatus = 'penalized';
    reasonCodes.push(REASON_CODES.OBSERVATION_AGE_6H_TO_24H);
  } else if (ageHours <= 48) {
    agePenalty = 0.25;
    ageStatus = 'penalized';
    reasonCodes.push(REASON_CODES.OBSERVATION_AGE_24H_TO_48H);
  } else {
    // ageHours > 48
    agePenalty = 0.25;
    ageStatus = 'penalized';
    reasonCodes.push(REASON_CODES.OBSERVATION_AGE_OVER_48H);
    flags.push(REVIEW_FLAGS.STALE_OBSERVATION);
  }
  currentScore -= agePenalty;

  // --- Rule 4: Severity ---
  // Known value ("low", "moderate", "high", "critical"): no penalty.
  // Unknown or invalid: subtract 0.15.
  const rawSev = input.reportedSeverity ?? input.reported_severity ?? input.severity;
  const normSev = typeof rawSev === 'string' ? rawSev.trim().toLowerCase() : '';
  let sevPenalty = 0.0;
  let sevStatus = 'passed';

  if (normSev && KNOWN_SEVERITY_VALUES.includes(normSev)) {
    sevPenalty = 0.0;
    sevStatus = 'passed';
  } else {
    sevPenalty = 0.15;
    sevStatus = 'penalized';
    reasonCodes.push(REASON_CODES.SEVERITY_UNKNOWN_OR_INVALID);
  }
  currentScore -= sevPenalty;

  // --- Rule 5: Properties ---
  // Nonempty object: no penalty.
  // Empty object: subtract 0.05.
  const rawProps = input.properties;
  const isPropsObject = rawProps !== null && typeof rawProps === 'object' && !Array.isArray(rawProps);
  const propKeyCount = isPropsObject ? Object.keys(rawProps).length : 0;
  let propPenalty = 0.0;
  let propStatus = 'passed';

  if (propKeyCount > 0) {
    propPenalty = 0.0;
    propStatus = 'passed';
  } else {
    propPenalty = 0.05;
    propStatus = 'penalized';
    reasonCodes.push(REASON_CODES.PROPERTIES_EMPTY);
  }
  currentScore -= propPenalty;

  // Clamp the final score to [0, 1] and round to two decimal places
  const clampedScore = Math.max(0.0, Math.min(1.0, currentScore));
  const qualityScore = Math.round(clampedScore * 100) / 100;

  // Status and review condition check
  // Return "needs_review" when score < 0.50 or any review flag applies
  if (qualityScore < REVIEW_SCORE_THRESHOLD) {
    reasonCodes.push(REASON_CODES.SCORE_BELOW_THRESHOLD);
    flags.push(REVIEW_FLAGS.LOW_COMPLETENESS_SCORE);
  }

  // Deduplicate flags and reason codes
  const uniqueFlags = Array.from(new Set(flags));
  const uniqueReasonCodes = Array.from(new Set(reasonCodes));

  let validityStatus = VALIDITY_STATUS.PASSED_STRUCTURAL_CHECKS;
  if (qualityScore < REVIEW_SCORE_THRESHOLD || uniqueFlags.length > 0) {
    validityStatus = VALIDITY_STATUS.NEEDS_REVIEW;
  }

  // Return canonical camelCase output contract
  return {
    validityStatus,
    qualityScore,
    flags: uniqueFlags,
    reasonCodes: uniqueReasonCodes,
    checks: {
      description: {
        rawLength: typeof rawDesc === 'string' ? rawDesc.length : 0,
        trimmedLength: descLength,
        penalty: descPenalty,
        status: descStatus
      },
      location: {
        method: method || 'unknown',
        accuracyM: accuracy,
        coordinates: coords,
        penalty: locPenalty,
        status: locStatus
      },
      temporal: {
        observedAt: obsDate.toISOString(),
        referenceTime: assessedAtIso,
        ageHours: Number(ageHours.toFixed(4)),
        penalty: agePenalty,
        status: ageStatus
      },
      severity: {
        value: normSev || 'unknown',
        penalty: sevPenalty,
        status: sevStatus
      },
      properties: {
        keyCount: propKeyCount,
        penalty: propPenalty,
        status: propStatus
      }
    },
    assessedAt: assessedAtIso
  };
}

/**
 * CLIMORA — Milestone 4: Temporal Decay & Freshness Evaluation
 *
 * Implements a transparent, deterministic half-life decay function:
 *   w(Δt) = exp( - ln(2) * (Δt / t_half) )
 *
 * Distinguishes observation recency:
 *   - Fresh (< 3h): Full to high influence (weight >= 0.50)
 *   - Aging (3h - 12h): Moderate influence (0.0625 <= weight < 0.50)
 *   - Decayed (12h - 24h): Minimal background influence (0 < weight < 0.0625)
 *   - Stale (> 24h): Zero weight, excluded from active hazard calculations
 *   - Future (Δt < 0): Invalid, weight 0
 */

export const DEFAULT_HALF_LIFE_HOURS = 3.0;
export const DEFAULT_MAX_ACTIVE_AGE_HOURS = 24.0;

/**
 * Calculates temporal decay weight and freshness metadata for an event timestamp.
 *
 * @param {Date | string | number} eventTime Timestamp of the event
 * @param {Date | string | number} referenceTime Cutoff / evaluation reference timestamp
 * @param {object} [options]
 * @param {number} [options.halfLifeHours=3.0] Half-life in hours
 * @param {number} [options.maxActiveAgeHours=24.0] Stale cutoff in hours
 * @returns {object} Temporal decay result
 */
export function calculateTemporalDecay(
  eventTime,
  referenceTime = new Date(),
  options = {}
) {
  const halfLifeHours = options.halfLifeHours ?? DEFAULT_HALF_LIFE_HOURS;
  const maxActiveAgeHours = options.maxActiveAgeHours ?? DEFAULT_MAX_ACTIVE_AGE_HOURS;

  const tEvent = new Date(eventTime).getTime();
  const tRef = new Date(referenceTime).getTime();

  if (Number.isNaN(tEvent) || Number.isNaN(tRef)) {
    return {
      weight: 0,
      ageHours: null,
      freshness: 'invalid',
      isStale: true,
      isFuture: false,
      reasonCode: 'INVALID_TIMESTAMP'
    };
  }

  const ageMs = tRef - tEvent;
  const ageHours = ageMs / (1000 * 60 * 60);

  // Future timestamp guard
  if (ageHours < -0.01) { // 36s tolerance for clock skew
    return {
      weight: 0,
      ageHours: Number(ageHours.toFixed(2)),
      freshness: 'future',
      isStale: true,
      isFuture: true,
      reasonCode: 'EXCLUDED_FUTURE_TIMESTAMP'
    };
  }

  // Clamped non-negative age
  const effectiveAgeHours = Math.max(0, ageHours);

  // Stale guard (> 24 hours)
  if (effectiveAgeHours > maxActiveAgeHours) {
    return {
      weight: 0,
      ageHours: Number(effectiveAgeHours.toFixed(2)),
      freshness: 'stale',
      isStale: true,
      isFuture: false,
      reasonCode: 'EXCLUDED_STALE_AT_VALID_TIME'
    };
  }

  // Exponential half-life decay: w = exp( - ln(2) * (age / t_half) )
  const weight = Math.exp(-Math.LN2 * (effectiveAgeHours / halfLifeHours));
  const roundedWeight = Number(weight.toFixed(4));

  let freshness = 'fresh';
  if (effectiveAgeHours > 12) {
    freshness = 'decayed';
  } else if (effectiveAgeHours > 3) {
    freshness = 'aging';
  }

  return {
    weight: roundedWeight,
    ageHours: Number(effectiveAgeHours.toFixed(2)),
    freshness,
    isStale: false,
    isFuture: false,
    reasonCode: 'ACTIVE_EVALUATION'
  };
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateTemporalDecay } from '../../src/services/hazard/temporalDecay.js';

describe('Temporal Decay & Freshness Unit Tests (temporalDecay.js)', () => {
  const refTime = new Date('2026-11-06T12:00:00.000Z');

  it('calculates exact half-life decay weights at key milestones', () => {
    // 1. Zero age (just observed) -> weight = 1.00
    const zero = calculateTemporalDecay(refTime, refTime, { halfLifeHours: 3.0 });
    assert.equal(zero.weight, 1.0);
    assert.equal(zero.freshness, 'fresh');
    assert.equal(zero.isStale, false);
    assert.equal(zero.isFuture, false);

    // 2. Exactly one half-life (3 hours ago) -> weight = 0.50
    const threeHoursAgo = new Date(refTime.getTime() - 3 * 3600 * 1000);
    const halfLife1 = calculateTemporalDecay(threeHoursAgo, refTime, { halfLifeHours: 3.0 });
    assert.equal(halfLife1.weight, 0.5);
    assert.equal(halfLife1.freshness, 'fresh');

    // 3. Exactly two half-lives (6 hours ago) -> weight = 0.25
    const sixHoursAgo = new Date(refTime.getTime() - 6 * 3600 * 1000);
    const halfLife2 = calculateTemporalDecay(sixHoursAgo, refTime, { halfLifeHours: 3.0 });
    assert.equal(halfLife2.weight, 0.25);
    assert.equal(halfLife2.freshness, 'aging');

    // 4. Four half-lives (12 hours ago) -> weight = 0.0625
    const twelveHoursAgo = new Date(refTime.getTime() - 12 * 3600 * 1000);
    const halfLife4 = calculateTemporalDecay(twelveHoursAgo, refTime, { halfLifeHours: 3.0 });
    assert.equal(halfLife4.weight, 0.0625);

    // 5. 18 hours ago -> decayed
    const eighteenHoursAgo = new Date(refTime.getTime() - 18 * 3600 * 1000);
    const decayed = calculateTemporalDecay(eighteenHoursAgo, refTime, { halfLifeHours: 3.0 });
    assert.equal(decayed.freshness, 'decayed');
    assert.ok(decayed.weight < 0.02);
  });

  it('excludes stale observations older than 24 hours', () => {
    const twentyFiveHoursAgo = new Date(refTime.getTime() - 25 * 3600 * 1000);
    const stale = calculateTemporalDecay(twentyFiveHoursAgo, refTime, { maxActiveAgeHours: 24.0 });

    assert.equal(stale.weight, 0);
    assert.equal(stale.isStale, true);
    assert.equal(stale.freshness, 'stale');
    assert.equal(stale.reasonCode, 'EXCLUDED_STALE_AT_VALID_TIME');
  });

  it('rejects future timestamps with weight 0 and appropriate error reason', () => {
    const oneHourInFuture = new Date(refTime.getTime() + 3600 * 1000);
    const future = calculateTemporalDecay(oneHourInFuture, refTime);

    assert.equal(future.weight, 0);
    assert.equal(future.isFuture, true);
    assert.equal(future.isStale, true);
    assert.equal(future.freshness, 'future');
    assert.equal(future.reasonCode, 'EXCLUDED_FUTURE_TIMESTAMP');
  });

  it('handles invalid or non-parsable timestamps safely', () => {
    const invalid = calculateTemporalDecay('not-a-valid-date', refTime);
    assert.equal(invalid.weight, 0);
    assert.equal(invalid.freshness, 'invalid');
    assert.equal(invalid.isStale, true);
    assert.equal(invalid.reasonCode, 'INVALID_TIMESTAMP');
  });
});

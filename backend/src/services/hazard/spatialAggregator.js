/**
 * CLIMORA — Milestone 4: Spatial Aggregator & Deduplication
 *
 * Bins normalized multi-source evidence into 500m spatial index units, assigns
 * independence groups to detect duplicate citizen submissions, and computes
 * localized evidence convergence statistics.
 */

/**
 * Window interval for reporter deduplication in milliseconds (30 minutes).
 */
export const DEDUPLICATION_WINDOW_MS = 30 * 60 * 1000;

/**
 * Derives a deterministic temporal window identifier for deduplication (30-minute buckets).
 *
 * @param {string | Date} timestamp
 * @returns {string} Bucket identifier e.g. "2026-11-06T01:30"
 */
export function get30MinuteBucket(timestamp) {
  const d = new Date(timestamp);
  const ms = d.getTime();
  const bucketMs = Math.floor(ms / DEDUPLICATION_WINDOW_MS) * DEDUPLICATION_WINDOW_MS;
  return new Date(bucketMs).toISOString().slice(0, 16);
}

/**
 * Groups and deduplicates evidence items by spatial unit.
 *
 * @param {Array<object>} normalizedEvidence List of normalized evidence items
 * @param {Array<object>} [spatialUnits=[]] Known study area spatial units
 * @returns {Map<string, object>} Map of spatialUnitId -> Aggregated unit evidence
 */
export function aggregateEvidenceBySpatialUnit(normalizedEvidence = [], spatialUnits = []) {
  const unitMap = new Map();

  // 1. Initialize map with known spatial units if supplied
  for (const unit of spatialUnits) {
    const unitId = String(unit.id);
    unitMap.set(unitId, {
      spatialUnitId: unitId,
      cellKey: unit.cellKey || `cell_${unitId}`,
      geometry: unit.geometry || null,
      evidenceItems: [],
      excludedItems: [],
      uniqueWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    });
  }

  // 2. Bin evidence items and assign independence groups
  const seenReporterBuckets = new Map(); // key: `${spatialUnitId}:${reporterRef}:${bucket}` -> first evidenceId

  for (const item of normalizedEvidence) {
    const unitId = item.spatialUnitId ? String(item.spatialUnitId) : 'unassigned';

    if (!unitMap.has(unitId)) {
      unitMap.set(unitId, {
        spatialUnitId: unitId,
        cellKey: `cell_${unitId}`,
        geometry: null,
        evidenceItems: [],
        excludedItems: [],
        uniqueWitnesses: new Set(),
        passedQcCount: 0,
        floodImageCount: 0,
        hasContradictingImage: false,
        maxHistoricalRainMmHr: 0,
        ambientLiveRainMmHr: 0
      });
    }

    const unitData = unitMap.get(unitId);

    // If item was already excluded during normalization (e.g. invalid coords, rejected QC, stale)
    if (item.role === 'excluded') {
      unitData.excludedItems.push(item);
      continue;
    }

    // Citizen Observation Deduplication check
    if (item.sourceType === 'citizen_observation') {
      const bucket = get30MinuteBucket(item.observedAt);
      const dedupKey = `${unitId}:${item.reporterRef}:${bucket}`;

      if (seenReporterBuckets.has(dedupKey)) {
        // Duplicate report from same witness within 30 minutes in same unit
        const firstEvidenceId = seenReporterBuckets.get(dedupKey);
        const duplicateItem = {
          ...item,
          role: 'excluded',
          reasonCode: 'DUPLICATE_OF_GROUP',
          independenceGroup: `grp:${item.reporterRef}:${bucket}`,
          contribution: 0,
          limitations: [
            ...item.limitations,
            `Duplicate submission from same reporter reference within a 30-minute window (matches ${firstEvidenceId}).`
          ]
        };
        unitData.excludedItems.push(duplicateItem);
        continue;
      }

      // First report in this bucket from this reporter: assign independence group
      seenReporterBuckets.set(dedupKey, item.evidenceId);
      const independentItem = {
        ...item,
        independenceGroup: `grp:${item.reporterRef}:${bucket}`
      };

      unitData.evidenceItems.push(independentItem);
      unitData.uniqueWitnesses.add(item.reporterRef);

      if (item.structuralStatus === 'passed_structural_checks') {
        unitData.passedQcCount += 1;
      }

      if (
        item.imageEvidence &&
        (item.imageEvidence.predictedClass === 'flooded' || item.imageEvidence.predictedClass === 'flood') &&
        !item.imageEvidence.isAmbiguous
      ) {
        unitData.floodImageCount += 1;
      }

      if (item.imageEvidence && item.imageEvidence.predictedClass === 'non_flooded' && !item.imageEvidence.isAmbiguous) {
        unitData.hasContradictingImage = true;
      }
    } else if (item.sourceType === 'historical_rainfall') {
      unitData.evidenceItems.push(item);
      const rain = item.rainRateMmHr ?? item.value ?? 0;
      if (rain > unitData.maxHistoricalRainMmHr) {
        unitData.maxHistoricalRainMmHr = rain;
      }
    } else if (item.sourceType === 'live_weather') {
      unitData.evidenceItems.push(item);
      const livePrecip = item.precipitationMm ?? item.precipitationRateMmHr ?? 0;
      if (livePrecip > unitData.ambientLiveRainMmHr) {
        unitData.ambientLiveRainMmHr = livePrecip;
      }
    } else {
      unitData.evidenceItems.push(item);
    }
  }

  return unitMap;
}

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
      verifiedWitnesses: new Set(),
      passedQcCount: 0,
      floodImageCount: 0,
      hasContradictingImage: false,
      maxHistoricalRainMmHr: 0,
      ambientLiveRainMmHr: 0
    });
  }

  // 2. Identify regional / basin-wide environmental telemetry (without specific spatial unit assignment)
  let regionalAmbientLiveRain = 0;
  let regionalMaxHistoricalRain = 0;
  const regionalEnvironmentalItems = [];

  for (const item of normalizedEvidence) {
    if (item.role === 'excluded') continue;

    const isUnassigned = !item.spatialUnitId || item.spatialUnitId === 'unassigned';
    if (isUnassigned && item.sourceType === 'live_weather') {
      const livePrecip = item.precipitationMm ?? item.precipitationRateMmHr ?? 0;
      if (livePrecip > regionalAmbientLiveRain) {
        regionalAmbientLiveRain = livePrecip;
      }
      regionalEnvironmentalItems.push(item);
    } else if (isUnassigned && item.sourceType === 'historical_rainfall') {
      const rain = item.rainRateMmHr ?? item.value ?? 0;
      if (rain > regionalMaxHistoricalRain) {
        regionalMaxHistoricalRain = rain;
      }
      regionalEnvironmentalItems.push(item);
    }
  }

  // 3. Bin evidence items and assign independence groups
  const seenReporterBuckets = new Map(); // key: `${spatialUnitId}:${reporterRef}:${bucket}` -> first evidenceId

  for (const item of normalizedEvidence) {
    const unitId = item.spatialUnitId ? String(item.spatialUnitId) : 'unassigned';

    // If unit is unassigned and is regional environmental telemetry, it was already collected
    if (unitId === 'unassigned' && (item.sourceType === 'live_weather' || item.sourceType === 'historical_rainfall')) {
      continue;
    }

    if (!unitMap.has(unitId)) {
      unitMap.set(unitId, {
        spatialUnitId: unitId,
        cellKey: `cell_${unitId}`,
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
      });
    }

    const unitData = unitMap.get(unitId);

    // If item was already excluded during normalization (e.g. invalid coords, rejected QC, stale)
    if (item.role === 'excluded') {
      unitData.excludedItems.push(item);
      continue;
    }

    // Citizen Observation Deduplication check (AUD-09)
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

      const isVerified =
        item.witnessIndependence === 'identified' ||
        item.witnessIndependence === 'source_known' ||
        (!item.witnessIndependence && !String(item.reporterRef).startsWith('anon_'));
      if (isVerified) {
        unitData.verifiedWitnesses.add(item.reporterRef);
      }

      if (item.structuralStatus === 'passed_structural_checks') {
        unitData.passedQcCount += 1;
      }

      if (
        item.imageEvidence &&
        (item.imageEvidence.predictedClass === 'flood' ||
          item.imageEvidence.predictedClass === 'flooded' ||
          item.imageEvidence.predictedClass === 'water_accumulation') &&
        !item.imageEvidence.isAmbiguous
      ) {
        unitData.floodImageCount += 1;
      }

      if (
        item.imageEvidence &&
        (item.imageEvidence.predictedClass === 'no_flood' || item.imageEvidence.predictedClass === 'non_flooded') &&
        !item.imageEvidence.isAmbiguous
      ) {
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

  // 4. Associate regional basin environmental context with all study area units (AUD-03)
  for (const unit of spatialUnits) {
    const unitId = String(unit.id);
    const unitData = unitMap.get(unitId);
    if (!unitData) continue;

    if (regionalAmbientLiveRain > unitData.ambientLiveRainMmHr) {
      unitData.ambientLiveRainMmHr = regionalAmbientLiveRain;
    }
    if (regionalMaxHistoricalRain > unitData.maxHistoricalRainMmHr) {
      unitData.maxHistoricalRainMmHr = regionalMaxHistoricalRain;
    }

    for (const regItem of regionalEnvironmentalItems) {
      const alreadyAttached = unitData.evidenceItems.some((e) => e.evidenceId === regItem.evidenceId);
      if (!alreadyAttached) {
        unitData.evidenceItems.push({
          ...regItem,
          spatialUnitId: unitId,
          role: 'contextual',
          limitations: [
            ...regItem.limitations,
            'Regional basin telemetry; not downscaled to 500m cell resolution.'
          ]
        });
      }
    }
  }

  return unitMap;
}

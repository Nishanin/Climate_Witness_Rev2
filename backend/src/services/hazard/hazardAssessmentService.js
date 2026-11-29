/**
 * CLIMORA — Milestone 4: Hazard Assessment Service Orchestrator
 *
 * Coordinates multi-source evidence retrieval, deterministic fusion, spatial
 * binning, and response serialization without modifying protected databases.
 */

import { studyAreaRepository } from '../../repositories/studyAreaRepository.js';
import { observationRepository } from '../../repositories/observationRepository.js';
import { environmentalRepository } from '../../repositories/environmentalRepository.js';
import { weatherService } from '../weatherService.js';
import {
  normalizeCitizenObservation,
  normalizeLiveWeather,
  normalizeHistoricalRainfall
} from './evidenceNormalizer.js';
import { aggregateEvidenceBySpatialUnit } from './spatialAggregator.js';
import { evaluateUnitHazard, ALGORITHM_VERSION, METHOD_B2_QC_FUSION } from './hazardAssessmentEngine.js';
import { AppError } from '../../middleware/errorHandler.js';

export class HazardAssessmentService {
  constructor(options = {}) {
    this.cacheTtlMs = options.cacheTtlMs || 30 * 1000; // 30s cache
    this.cache = new Map();
    this.studyAreaRepo = options.studyAreaRepository || studyAreaRepository;
    this.observationRepo = options.observationRepository || observationRepository;
    this.environmentalRepo = options.environmentalRepository || environmentalRepository;
    this.weatherSvc = options.weatherService || weatherService;
  }

  /**
   * Evaluates and retrieves hazard assessments across a study area.
   *
   * @param {string | number} studyAreaId
   * @param {object} [options]
   * @param {number} [options.limit=100]
   * @param {number} [options.offset=0]
   * @param {number[]} [options.bbox] [minLon, minLat, maxLon, maxLat]
   * @param {string} [options.asOf] Cutoff timestamp
   * @param {string} [options.format='json'] 'json' or 'geojson'
   * @param {boolean} [options.activeOnly=false] Only return units with active concern
   * @param {Array<object>} [options.spatialUnits] Optional injected spatial units for unit tests
   * @param {number} [options.totalUnits] Optional count of injected spatial units
   * @returns {Promise<object>}
   */
  async getStudyAreaAssessments(studyAreaId, options = {}) {
    const {
      limit = 100,
      offset = 0,
      bbox,
      asOf,
      format = 'json',
      activeOnly = false
    } = options;

    const referenceTime = asOf ? new Date(asOf) : new Date();
    const windowStart = new Date(referenceTime.getTime() - 24 * 60 * 60 * 1000);

    // 1. Fetch Spatial Units for the study area (fail-closed if database is unavailable)
    let spatialUnits = [];
    let totalUnits = 0;
    let resolvedStudyAreaId = String(studyAreaId);
    let resolvedStudyAreaName = null;

    if (Array.isArray(options.spatialUnits)) {
      spatialUnits = options.spatialUnits;
      totalUnits = typeof options.totalUnits === 'number' ? options.totalUnits : spatialUnits.length;
    } else {
      // Resolve study area identifier (supports numeric ID or canonical name e.g. 'PMC_Pune')
      if (this.studyAreaRepo && typeof this.studyAreaRepo.findByIdOrName === 'function') {
        let studyAreaRecord = null;
        try {
          studyAreaRecord = await this.studyAreaRepo.findByIdOrName(String(studyAreaId));
        } catch (err) {
          if (err instanceof AppError) throw err;
          throw new AppError(
            'DATABASE_UNAVAILABLE',
            `Study area resolution service unavailable for ${studyAreaId}: ${err.message}`,
            503
          );
        }

        if (!studyAreaRecord) {
          throw new AppError(
            'NOT_FOUND',
            `Study area "${studyAreaId}" not found`,
            404,
            { studyAreaId }
          );
        }

        resolvedStudyAreaId = String(studyAreaRecord.id);
        resolvedStudyAreaName = studyAreaRecord.name;
      }

      try {
        spatialUnits = await this.studyAreaRepo.findSpatialUnits(resolvedStudyAreaId, {
          limit,
          offset,
          bbox
        });
        totalUnits = await this.studyAreaRepo.countSpatialUnits(resolvedStudyAreaId, { bbox });
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
          'DATABASE_UNAVAILABLE',
          `Spatial unit service unavailable for study area ${studyAreaId}: ${err.message}`,
          503
        );
      }
    }

    // 2. Fetch Observations (fail-closed if database is unavailable)
    let rawObservations = [];
    if (this.observationRepo) {
      try {
        const obsResult = await this.observationRepo.findObservations({
          studyAreaId: resolvedStudyAreaId,
          bbox,
          from: windowStart.toISOString(),
          to: referenceTime.toISOString(),
          limit: 500
        });

        if (Array.isArray(obsResult)) {
          rawObservations = obsResult;
        } else if (obsResult && Array.isArray(obsResult.items)) {
          rawObservations = obsResult.items;
        } else if (obsResult && Array.isArray(obsResult.rows)) {
          rawObservations = obsResult.rows;
        } else if (obsResult == null) {
          rawObservations = [];
        } else {
          throw new AppError(
            'REPOSITORY_CONTRACT_ERROR',
            `Observation repository returned unrecognized structure for study area ${studyAreaId}`,
            500
          );
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
          'DATABASE_UNAVAILABLE',
          `Observation repository unavailable for study area ${studyAreaId}: ${err.message}`,
          503
        );
      }
    }

    // 3. Fetch Live Weather for Pune core basin using { lat, lon } object signature
    let liveWeather = null;
    try {
      liveWeather = await this.weatherSvc.getCurrentWeather({ lat: 18.5204, lon: 73.8567 });
    } catch {
      liveWeather = null;
    }

    // 4. Fetch Historical IMERG rainfall strictly bounded to active 24h evaluation window
    let historicalRainfall = [];
    if (this.environmentalRepo) {
      try {
        const rainResult = await this.environmentalRepo.findMeasurements({
          bbox,
          from: windowStart.toISOString(),
          to: referenceTime.toISOString(),
          limit: 200
        });

        if (Array.isArray(rainResult)) {
          historicalRainfall = rainResult;
        } else if (rainResult && Array.isArray(rainResult.items)) {
          historicalRainfall = rainResult.items;
        } else if (rainResult && Array.isArray(rainResult.rows)) {
          historicalRainfall = rainResult.rows;
        } else if (rainResult == null) {
          historicalRainfall = [];
        } else {
          throw new AppError(
            'REPOSITORY_CONTRACT_ERROR',
            'Environmental repository returned unrecognized structure',
            500
          );
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
          'DATABASE_UNAVAILABLE',
          `Environmental repository unavailable: ${err.message}`,
          503
        );
      }
    }

    // 5. Normalize all incoming evidence
    const normalizedEvidence = [];

    for (const obs of rawObservations) {
      const norm = normalizeCitizenObservation(obs, referenceTime);
      if (norm) normalizedEvidence.push(norm);
    }

    if (liveWeather) {
      const normWeather = normalizeLiveWeather(liveWeather, referenceTime);
      if (normWeather) normalizedEvidence.push(normWeather);
    }

    for (const rain of historicalRainfall) {
      const normRain = normalizeHistoricalRainfall(rain, referenceTime);
      if (normRain) normalizedEvidence.push(normRain);
    }

    // 6. Aggregate by 500m Spatial Units (associates ambient weather/IMERG across study area)
    const aggregatedUnits = aggregateEvidenceBySpatialUnit(normalizedEvidence, spatialUnits);

    // 7. Run Deterministic Assessment Engine for each unit
    const assessments = [];

    for (const [unitId, unitData] of aggregatedUnits.entries()) {
      // Exclude unassigned coordinates from grid collection
      if (unitId === 'unassigned') continue;

      const assessment = evaluateUnitHazard(unitData, {
        studyAreaId: resolvedStudyAreaId,
        validAt: referenceTime,
        windowStart,
        evidenceCutoffAt: referenceTime
      });

      if (activeOnly && assessment.state === 'insufficient_evidence') {
        continue;
      }

      assessments.push(assessment);
    }

    // 8. Format response (GeoJSON vs JSON)
    if (format === 'geojson') {
      const features = assessments.map((a) => ({
        type: 'Feature',
        geometry: a.geometry,
        properties: {
          spatialUnitId: a.spatialUnitId,
          cellKey: a.cellKey,
          hazardType: a.hazardType,
          state: a.state,
          assessmentCategory: a.assessmentCategory,
          evidenceSupportScore: a.evidenceSupportScore,
          scoreKind: a.scoreKind,
          explanation: a.explanation,
          uniqueWitnesses: a.evidenceSummary.uniqueWitnesses,
          passedQcCount: a.evidenceSummary.passedQcCount,
          floodImageCount: a.evidenceSummary.floodImageCount,
          validAt: a.validAt,
          computedAt: a.computedAt,
          limitations: a.limitations
        }
      }));

      return {
        type: 'FeatureCollection',
        features,
        meta: {
          studyAreaId: resolvedStudyAreaId,
          ...(resolvedStudyAreaName ? { studyAreaName: resolvedStudyAreaName } : {}),
          algorithmVersion: ALGORITHM_VERSION,
          method: METHOD_B2_QC_FUSION,
          referenceTime: referenceTime.toISOString(),
          pagination: {
            total: totalUnits,
            limit,
            offset,
            returned: features.length
          },
          scientificDisclaimers: [
            'Assessment scores are uncalibrated deterministic heuristics, NOT calibrated flood probabilities.',
            'Absence of citizen reports does not guarantee safety from localized flooding.'
          ]
        }
      };
    }

    return {
      data: assessments,
      meta: {
        studyAreaId: resolvedStudyAreaId,
        ...(resolvedStudyAreaName ? { studyAreaName: resolvedStudyAreaName } : {}),
        algorithmVersion: ALGORITHM_VERSION,
        method: METHOD_B2_QC_FUSION,
        referenceTime: referenceTime.toISOString(),
        pagination: {
          total: totalUnits,
          limit,
          offset,
          returned: assessments.length
        },
        scientificDisclaimers: [
          'Assessment scores are uncalibrated deterministic heuristics, NOT calibrated flood probabilities.',
          'Atmospheric satellite precipitation does not confirm street-level drain surcharge.',
          'Citizen observations are witness evidence requiring sensor/multi-witness corroboration.',
          'Absence of citizen reports does not guarantee safety from localized flooding.'
        ]
      }
    };
  }

  /**
   * Retrieves single spatial unit assessment with full evidence provenance links.
   *
   * @param {string | number} studyAreaId
   * @param {string | number} spatialUnitId
   * @param {object} [options]
   * @returns {Promise<object>}
   */
  async getSpatialUnitAssessment(studyAreaId, spatialUnitId, options = {}) {
    const res = await this.getStudyAreaAssessments(studyAreaId, {
      ...options,
      format: 'json',
      limit: 100
    });

    const assessment = res.data?.find((a) => String(a.spatialUnitId) === String(spatialUnitId));
    if (!assessment) {
      throw new AppError(
        'SPATIAL_UNIT_NOT_FOUND',
        `Spatial unit ${spatialUnitId} not found in study area ${studyAreaId}`,
        404
      );
    }

    return {
      data: assessment,
      meta: res.meta
    };
  }
}

export const hazardAssessmentService = new HazardAssessmentService();
export default hazardAssessmentService;

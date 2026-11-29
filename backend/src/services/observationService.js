import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { observationRepository } from '../repositories/observationRepository.js';
import { studyAreaRepository } from '../repositories/studyAreaRepository.js';
import {
  evaluateStructuralValidity,
  isAssessmentEngineAvailable
} from './structuralAssessment.js';
import { REVIEW_THRESHOLD_AGE_MS } from '../validators/observationValidator.js';

/**
 * Computes canonical deterministic SHA-256 hash of the normalized request payload.
 * Eliminates JSON key ordering variance.
 *
 * @param {object} payload
 * @returns {string} Hex SHA-256 hash
 */
export function computeCanonicalPayloadHash(payload) {
  const canonicalObj = {
    observationType: payload.observationType,
    reportedSeverity: payload.reportedSeverity || 'unknown',
    description: payload.description ?? null,
    observedAt: new Date(payload.observedAt).toISOString(),
    location: {
      latitude: Number(payload.location.latitude),
      longitude: Number(payload.location.longitude),
      accuracyM: payload.location.accuracyM !== undefined && payload.location.accuracyM !== null
        ? Number(payload.location.accuracyM)
        : null,
      method: payload.location.method
    }
  };

  const canonicalJson = JSON.stringify(canonicalObj);
  return crypto.createHash('sha256').update(canonicalJson).digest('hex');
}

/**
 * Derives a pseudonymous reporter reference from the session ID using HMAC-SHA256.
 * Guarantees privacy: raw session ID and IP/device tokens are never stored.
 *
 * @param {string} sessionId
 * @param {string} [hmacSecret]
 * @returns {string} Hex HMAC digest
 */
export function deriveReporterRef(sessionId, hmacSecret = env.HMAC_SECRET) {
  if (!sessionId || typeof sessionId !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'X-Session-ID is required to derive reporter reference', 400);
  }
  return crypto.createHmac('sha256', hmacSecret).update(sessionId).digest('hex');
}

/**
 * Sanitizes an observation record for client response by stripping internal hashes.
 *
 * @param {object} obs
 * @returns {object}
 */
export function sanitizeObservation(obs, accessContext = null) {
  const { requestHash, idempotencyKey, reporterRef, ...sanitized } = obs;
  if (accessContext && typeof accessContext === 'object') {
    const isAdmin = Boolean(accessContext.isAdmin);
    const callerRef = accessContext.callerReporterRef || null;
    sanitized.canManage = Boolean(isAdmin || (callerRef && reporterRef && reporterRef === callerRef));
  }
  return sanitized;
}

/**
 * ObservationService coordinates validation, idempotency, structural assessment,
 * and atomic database transaction persistence for citizen ground evidence.
 */
export class ObservationService {
  constructor(deps = {}) {
    this.observationRepo = deps.observationRepository || observationRepository;
    this.studyAreaRepo = deps.studyAreaRepository || studyAreaRepository;
    this.evaluateAssessment = deps.evaluateStructuralValidity || evaluateStructuralValidity;
    this.checkEngineAvailable = deps.isAssessmentEngineAvailable || isAssessmentEngineAvailable;
  }

  /**
   * Submits a new citizen ground observation.
   * Handles idempotency replay, payload conflict detection, structural evaluation,
   * spatial containment resolution, and single-transaction persistence.
   *
   * @param {object} payload Validated observation payload
   * @param {object} headers Validated headers containing idempotency-key and x-session-id
   * @param {Date | string} [receivedAt] Authoritative request receipt timestamp
   * @returns {Promise<{ isReplay: boolean; observation: object }>}
   */
  async createObservation(payload, headers, receivedAt = new Date(), trustedReporterRef = null) {
    const idempotencyKey = headers['idempotency-key'];
    const sessionId = headers['x-session-id'];

    // 0. Normalize authoritative request reference timestamp
    const receivedDate = receivedAt instanceof Date ? receivedAt : new Date(receivedAt);
    const receivedIso = receivedDate.toISOString();
    const receivedMs = receivedDate.getTime();
    const observedMs = new Date(payload.observedAt).getTime();

    // 1. Derive deterministic request hash and resolve pseudonymous reporter reference
    const requestHash = computeCanonicalPayloadHash(payload);
    let reporterRef = trustedReporterRef;
    if (!reporterRef && sessionId) {
      reporterRef = deriveReporterRef(sessionId);
    }
    if (!reporterRef) {
      throw new AppError('UNAUTHORIZED', 'Valid reporter session is required to create an observation', 401);
    }

    // 2. Resolve canonical citizen data source ID
    const sourceId = await this.observationRepo.getOrCreateCitizenSource();

    // 3. Idempotency Check: search for prior submission with identical key
    const existing = await this.observationRepo.findByIdempotency(sourceId, reporterRef, idempotencyKey);
    if (existing) {
      if (existing.requestHash === requestHash) {
        // Idempotent Replay (200 OK)
        return {
          isReplay: true,
          observation: sanitizeObservation(existing)
        };
      }

      // Reused key with different payload => 409 Conflict
      throw new AppError(
        'IDEMPOTENCY_KEY_REUSED',
        'The provided Idempotency-Key has already been used with a different request payload',
        409
      );
    }

    // 4. For new submissions: fail closed if assessment engine is unavailable (guarantees production safety)
    if (!this.checkEngineAvailable()) {
      throw new AppError(
        'ASSESSMENT_ENGINE_UNAVAILABLE',
        'Structural assessment engine is unavailable. Integration with Pratik\'s assessment module is pending.',
        503
      );
    }

    // 5. Resolve active PMC study area
    const studyArea = await this.studyAreaRepo.findByIdOrName('PMC_Pune');
    if (!studyArea || !studyArea.active) {
      throw new AppError(
        'STUDY_AREA_UNAVAILABLE',
        'Active study area PMC_Pune is not configured or unavailable',
        503
      );
    }
    const studyAreaId = studyArea.id;

    // 6. Review flag for observations older than 24 hours based on authoritative reference time
    const isStaleForReview = observedMs < (receivedMs - REVIEW_THRESHOLD_AGE_MS);

    // 7. Execute synchronous structural assessment with identical reference time
    const assessmentInput = {
      observationType: payload.observationType,
      reportedSeverity: payload.reportedSeverity,
      observedAt: payload.observedAt,
      receivedAt: receivedIso,
      location: payload.location,
      description: payload.description
    };

    const assessmentResult = this.evaluateAssessment(assessmentInput, receivedDate);

    // Add stale review flag if older than 24 hours
    if (isStaleForReview) {
      if (!assessmentResult.flags.includes('STALE_OBSERVATION_GT_24H')) {
        assessmentResult.flags.push('STALE_OBSERVATION_GT_24H');
      }
      if (assessmentResult.validityStatus === 'passed_structural_checks') {
        assessmentResult.validityStatus = 'needs_review';
      }
    }

    // 8. Atomic transaction: insert observation and assessment
    try {
      const createdRecord = await this.observationRepo.transaction(async (client) => {
        // Insert observation (trigger observations_before_insert validates boundary & sets spatial_unit_id)
        const obs = await this.observationRepo.createObservation(client, {
          sourceId,
          studyAreaId,
          observationType: payload.observationType,
          description: payload.description,
          reportedSeverity: payload.reportedSeverity,
          observedAt: payload.observedAt,
          receivedAt: receivedIso,
          availableAt: receivedIso,
          location: payload.location,
          reporterRef,
          requestHash,
          idempotencyKey
        });

        // Insert evidence assessment
        const assessment = await this.observationRepo.createAssessment(client, {
          observationId: obs.id,
          policyVersion: assessmentResult.policyVersion || '0.1.0',
          assessedAt: assessmentResult.assessedAt || receivedIso,
          evidenceCutoffAt: assessmentResult.evidenceCutoffAt || receivedIso,
          validityStatus: assessmentResult.validityStatus,
          flags: assessmentResult.flags || [],
          checks: assessmentResult.checks || {},
          reasonCodes: assessmentResult.reasonCodes || [],
          qualityScore: assessmentResult.qualityScore ?? null
        });

        return {
          ...obs,
          assessment
        };
      });

      return {
        isReplay: false,
        observation: sanitizeObservation(createdRecord, { callerReporterRef: reporterRef, isAdmin: false })
      };
    } catch (err) {
      // Map PostGIS containment trigger violation to 422 OUTSIDE_STUDY_AREA
      if (err.message && err.message.includes('location outside study area')) {
        throw new AppError(
          'OUTSIDE_STUDY_AREA',
          'Report coordinates fall outside active study area boundary (PMC_Pune)',
          422,
          { location: payload.location }
        );
      }

      // Map spatial unit assignment failure
      if (err.message && err.message.includes('does not fall inside any configured spatial unit')) {
        throw new AppError(
          'OUTSIDE_SPATIAL_UNITS',
          'Report coordinates fall outside configured spatial units',
          422,
          { location: payload.location }
        );
      }

      // Handle race condition on unique index (concurrent retry)
      if (err.code === '23505' && err.constraint && err.constraint.includes('observations_idem_uidx')) {
        const concurrentExisting = await this.observationRepo.findByIdempotency(
          sourceId,
          reporterRef,
          idempotencyKey
        );
        if (concurrentExisting) {
          if (concurrentExisting.requestHash === requestHash) {
            return {
              isReplay: true,
              observation: sanitizeObservation(concurrentExisting)
            };
          }
          throw new AppError(
            'IDEMPOTENCY_KEY_REUSED',
            'The provided Idempotency-Key has already been used with a different request payload',
            409
          );
        }
      }

      throw err;
    }
  }

  /**
   * Retrieves paginated observations supporting historical replay cutoff (asOf)
   * and spatial bounding box filtering.
   *
   * @param {object} query
   * @returns {Promise<{ items: Array<object>; meta: object }>}
   */
  async listObservations(query, accessContext = null) {
    const { asOf, bbox, from, to, limit = 50, cursor } = query;

    const result = await this.observationRepo.findObservations({
      asOf,
      bbox,
      from,
      to,
      limit,
      cursor
    });

    return {
      items: result.items.map((obs) => sanitizeObservation(obs, accessContext)),
      meta: {
        pagination: {
          total: result.total,
          limit,
          cursor: result.nextCursor,
          hasMore: result.hasMore
        }
      }
    };
  }

  /**
   * Retrieves a single observation by string ID.
   *
   * @param {string} id
   * @param {{ callerReporterRef?: string | null; isAdmin?: boolean } | null} [accessContext]
   * @returns {Promise<object>}
   */
  async getObservation(id, accessContext = null) {
    const obs = await this.observationRepo.findById(id);
    if (!obs || (obs.redactedAt !== null && obs.redactedAt !== undefined)) {
      throw new AppError('NOT_FOUND', `Observation with ID "${id}" was not found`, 404, { id });
    }
    return sanitizeObservation(obs, accessContext);
  }
  /**
   * Updates an observation description.
   * Requires caller to be the original reporter (matching HMAC of X-Session-ID) or admin.
   *
   * @param {string} id Observation ID
   * @param {{ description?: string | null }} data Updated fields
   * @param {string} [sessionId] Caller session ID
   * @param {boolean} [isAdmin=false] Whether caller is admin
   * @returns {Promise<object>}
   */
  async updateObservation(id, data, reporterRefOrSessionId, isAdmin = false) {
    if (!id) {
      throw new AppError('VALIDATION_ERROR', 'observationId is required', 400);
    }

    let reporterRef = null;
    if (reporterRefOrSessionId) {
      if (typeof reporterRefOrSessionId === 'string' && /^[0-9a-f]{64}$/i.test(reporterRefOrSessionId)) {
        reporterRef = reporterRefOrSessionId;
      } else {
        try {
          reporterRef = deriveReporterRef(reporterRefOrSessionId);
        } catch {
          reporterRef = reporterRefOrSessionId;
        }
      }
    }

    if (!isAdmin && !reporterRef) {
      throw new AppError('UNAUTHORIZED', 'Valid reporter session or administrative authorization is required to update an observation', 401);
    }

    const result = await this.observationRepo.updateObservation(id, data, reporterRef, isAdmin);

    if (!result.found) {
      throw new AppError('NOT_FOUND', `Observation with ID "${id}" was not found`, 404, { id });
    }

    if (!result.authorized) {
      throw new AppError('FORBIDDEN', 'You do not have permission to update this observation. Only the reporter or an administrator may update it.', 403, { id });
    }

    return sanitizeObservation(result.observation);
  }

  /**
   * Soft-deletes (redacts) an observation by setting redacted_at = NOW().
   * Requires caller to be the original reporter (matching HMAC of X-Session-ID) or admin.
   *
   * @param {string} id Observation ID
   * @param {string} [sessionId] Caller session ID
   * @param {boolean} [isAdmin=false] Whether caller is admin
   * @returns {Promise<{ id: string; deleted: boolean }>}
   */
  async deleteObservation(id, reporterRefOrSessionId, isAdmin = false) {
    if (!id) {
      throw new AppError('VALIDATION_ERROR', 'observationId is required', 400);
    }

    let reporterRef = null;
    if (reporterRefOrSessionId) {
      if (typeof reporterRefOrSessionId === 'string' && /^[0-9a-f]{64}$/i.test(reporterRefOrSessionId)) {
        reporterRef = reporterRefOrSessionId;
      } else {
        try {
          reporterRef = deriveReporterRef(reporterRefOrSessionId);
        } catch {
          reporterRef = reporterRefOrSessionId;
        }
      }
    }

    if (!isAdmin && !reporterRef) {
      throw new AppError('UNAUTHORIZED', 'Valid reporter session or administrative authorization is required to delete an observation', 401);
    }

    const result = await this.observationRepo.redactObservation(id, reporterRef, isAdmin);

    if (!result.found) {
      throw new AppError('NOT_FOUND', `Observation with ID "${id}" was not found`, 404, { id });
    }

    if (!result.authorized) {
      throw new AppError('FORBIDDEN', 'You do not have permission to delete this observation. Only the reporter or an administrator may redact it.', 403, { id });
    }

    return {
      id: result.id,
      deleted: true
    };
  }
}

export const observationService = new ObservationService();
export default observationService;

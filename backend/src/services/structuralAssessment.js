import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import { evaluateStructuralValidity as pratikEvaluateEngine } from './structuralAssessmentEngine.js';

/**
 * Runtime Zod validation schema for structural assessment engine output.
 * Guarantees that any assessment engine conforms strictly to the agreed Milestone 3A
 * contract and PostgreSQL database check constraints before persistence.
 */
export const structuralAssessmentOutputSchema = z.object({
  validityStatus: z.enum(['passed_structural_checks', 'needs_review', 'rejected']),
  qualityScore: z.number().min(0).max(1),
  flags: z.array(z.string()),
  reasonCodes: z.array(z.string()),
  checks: z.record(z.string(), z.any()),
  assessedAt: z.union([z.string(), z.instanceof(Date)]).transform((val) => {
    return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
  }),
  policyVersion: z.string().optional()
});

/**
 * Global reference to the registered structural assessment engine.
 * Defaults to Pratik's authoritative implementation from structuralAssessmentEngine.js.
 *
 * @type {((input: object, referenceTime?: Date | string | number) => object) | null}
 */
let registeredAssessmentEngine = pratikEvaluateEngine;

/**
 * Registers a structural assessment engine implementation (e.g. delivered by Pratik or a test double).
 *
 * @param {(input: object, referenceTime?: Date | string | number) => object} engineFn
 */
export function setStructuralAssessmentEngine(engineFn) {
  if (typeof engineFn !== 'function') {
    throw new TypeError('Assessment engine must be a function');
  }
  registeredAssessmentEngine = engineFn;
}

/**
 * Clears any registered assessment engine (resets to null).
 * Used to verify fail-closed 503 behavior in unit tests.
 */
export function resetStructuralAssessmentEngine() {
  registeredAssessmentEngine = null;
}

/**
 * Restores the production assessment engine (Pratik's implementation).
 */
export function restoreProductionAssessmentEngine() {
  registeredAssessmentEngine = pratikEvaluateEngine;
}

/**
 * Checks whether an assessment engine is registered and ready for execution.
 *
 * @returns {boolean}
 */
export function isAssessmentEngineAvailable() {
  return typeof registeredAssessmentEngine === 'function';
}

/**
 * Adapter that reconciles raw assessment engine output with database schema requirements:
 * 1. Validates output at runtime via Zod schema (status, score, flags, reasonCodes, checks, assessedAt).
 * 2. Supplies `policyVersion: '0.1.0'` (Milestone 3A contract).
 * 3. Sets `evidenceCutoffAt` using the captured server receipt/reference timestamp.
 *
 * @param {object} rawOutput Raw return from the structural assessment engine
 * @param {Date | string | number} referenceTime Authoritative request receipt/reference timestamp
 * @param {string} [policyVersion='0.1.0'] Active assessment policy version
 * @returns {object} Reconciled database-ready assessment object
 */
export function adaptStructuralAssessment(rawOutput, referenceTime, policyVersion = '0.1.0') {
  if (!rawOutput || typeof rawOutput !== 'object') {
    throw new AppError(
      'INVALID_ASSESSMENT_RESULT',
      'Structural assessment engine returned non-object or null result',
      502
    );
  }

  const parsed = structuralAssessmentOutputSchema.safeParse(rawOutput);
  if (!parsed.success) {
    throw new AppError(
      'INVALID_ASSESSMENT_RESULT',
      'Structural assessment engine output failed schema validation',
      502,
      parsed.error.format()
    );
  }

  const validated = parsed.data;
  const cutoffDate = referenceTime instanceof Date ? referenceTime : new Date(referenceTime);

  return {
    validityStatus: validated.validityStatus,
    qualityScore: validated.qualityScore,
    flags: [...validated.flags],
    reasonCodes: [...validated.reasonCodes],
    checks: validated.checks,
    assessedAt: validated.assessedAt,
    evidenceCutoffAt: cutoffDate.toISOString(),
    policyVersion: validated.policyVersion || policyVersion
  };
}

/**
 * Evaluates the structural validity of an incoming observation and adapts it for the database.
 * Adheres to the frozen Milestone 3A integration interface:
 *
 * Signature: evaluateStructuralValidity(input, referenceTime?, policyVersion?)
 *
 * If no engine is registered, fails closed by throwing HTTP 503 ASSESSMENT_ENGINE_UNAVAILABLE.
 * If the engine produces an invalid result, fails closed by throwing HTTP 502 INVALID_ASSESSMENT_RESULT.
 *
 * @param {object} input Observation structural input
 * @param {Date | string | number} [referenceTime=new Date()] Optional evaluation reference timestamp
 * @param {string} [policyVersion='0.1.0'] Active policy version
 * @returns {object} Reconciled assessment result conforming to evidence_assessments schema
 */
export function evaluateStructuralValidity(input, referenceTime = new Date(), policyVersion = '0.1.0') {
  if (!registeredAssessmentEngine) {
    throw new AppError(
      'ASSESSMENT_ENGINE_UNAVAILABLE',
      'Structural assessment engine is unavailable. Integration with Pratik\'s assessment module is pending.',
      503
    );
  }

  let rawResult;
  try {
    rawResult = registeredAssessmentEngine(input, referenceTime);
  } catch (err) {
    throw new AppError(
      'ASSESSMENT_EVALUATION_FAILED',
      `Structural assessment engine threw an unhandled error: ${err.message}`,
      502
    );
  }

  return adaptStructuralAssessment(rawResult, referenceTime, policyVersion);
}

/**
 * Helper to construct an in-memory mock assessment engine for isolated unit testing.
 *
 * @param {Partial<object>} [defaults] Overrides for mock return value
 * @returns {(input: object, referenceTime?: Date | string | number) => object}
 */
export function createMockAssessmentEngine(defaults = {}) {
  return (input, referenceTime = new Date()) => ({
    validityStatus: 'passed_structural_checks',
    policyVersion: '0.1.0',
    flags: [],
    reasonCodes: ['COORDINATES_VALID_WGS84', 'TIMESTAMP_WITHIN_FRESHNESS_WINDOW'],
    qualityScore: 1.0,
    checks: {
      schemaValid: { passed: true, rule: 'zod_structural_schema' },
      coordinatesWithinStudyArea: { passed: true, rule: 'postgis_study_area_containment' },
      timestampFreshness: { passed: true, rule: 'temporal_freshness_window' }
    },
    assessedAt: referenceTime instanceof Date ? referenceTime.toISOString() : new Date(referenceTime).toISOString(),
    ...defaults
  });
}


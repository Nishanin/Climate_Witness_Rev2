import { z } from 'zod';

/**
 * Bounding box schema: parses 'minLon,minLat,maxLon,maxLat'
 */
const bboxSchema = z
  .string()
  .regex(
    /^-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/,
    'Bounding box must be formatted as minLon,minLat,maxLon,maxLat'
  )
  .superRefine((val, ctx) => {
    const parts = val.split(',').map(Number);
    const [minLon, minLat, maxLon, maxLat] = parts;
    if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Coordinates out of range (-180..180 lon, -90..90 lat)'
      });
    }
    if (minLon >= maxLon || minLat >= maxLat) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid bounds: min values must be strictly less than max values'
      });
    }
  })
  .transform((val) => val.split(',').map(Number));

/**
 * Authoritative fields that the client is strictly forbidden from supplying.
 */
const FORBIDDEN_AUTHORITATIVE_FIELDS = [
  'sourceId',
  'source_id',
  'reporterRef',
  'reporter_ref',
  'spatialUnitId',
  'spatial_unit_id',
  'availableAt',
  'available_at',
  'receivedAt',
  'received_at',
  'dataOrigin',
  'data_origin'
];

/**
 * Maximum future timestamp tolerance in milliseconds (5 minutes).
 */
export const MAX_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * Maximum historical age tolerance in milliseconds (48 hours).
 */
export const MAX_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Review threshold for older observations in milliseconds (24 hours).
 */
export const REVIEW_THRESHOLD_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Mandatory header schema for observation submission.
 * Validates Idempotency-Key and X-Session-ID as UUIDs.
 */
export const observationHeadersSchema = z
  .object({
    'idempotency-key': z
      .string({ error: (issue) => (issue.input === undefined ? 'Idempotency-Key header is required' : undefined) })
      .uuid('Idempotency-Key header must be a valid UUID'),
    'x-session-id': z
      .string({ error: (issue) => (issue.input === undefined ? 'X-Session-ID header is required' : undefined) })
      .uuid('X-Session-ID header must be a valid UUID')
  })
  .passthrough();

/**
 * Location object schema.
 */
export const locationSchema = z
  .object({
    latitude: z
      .number({ error: (issue) => (issue.input === undefined ? 'latitude is required' : undefined) })
      .min(-90, 'latitude must be between -90 and 90')
      .max(90, 'latitude must be between -90 and 90'),
    longitude: z
      .number({ error: (issue) => (issue.input === undefined ? 'longitude is required' : undefined) })
      .min(-180, 'longitude must be between -180 and 180')
      .max(180, 'longitude must be between -180 and 180'),
    accuracyM: z
      .number()
      .min(0, 'accuracyM must be non-negative')
      .optional()
      .nullable(),
    method: z.enum(['gps', 'pin_drop', 'geocoded', 'fixture'], {
      error: (issue) => (issue.input === undefined ? 'location.method is required' : undefined)
    })
  })
  .strict();

/**
 * Allowed top-level fields for createObservationSchema.
 */
const ALLOWED_BODY_FIELDS = new Set([
  'observationType',
  'reportedSeverity',
  'description',
  'observedAt',
  'location'
]);

/**
 * Builds the Zod schema for validating POST /api/v1/observations payload,
 * evaluated against an authoritative request reference timestamp.
 *
 * @param {Date | string | null} [referenceTime] Authoritative reference time. If omitted or null, defaults dynamically to request validation time.
 * @returns {import('zod').ZodType}
 */
export function buildCreateObservationSchema(referenceTime = null) {
  return z
    .object({
      observationType: z.enum(
        ['flood_report', 'water_level', 'road_condition', 'other'],
        { error: (issue) => (issue.input === undefined ? 'observationType is required' : undefined) }
      ),
      reportedSeverity: z
        .enum(['unknown', 'low', 'moderate', 'high', 'critical'])
        .default('unknown'),
      description: z
        .string()
        .max(2000, 'description must not exceed 2000 characters')
        .optional()
        .nullable(),
      observedAt: z
        .string({ error: (issue) => (issue.input === undefined ? 'observedAt is required' : undefined) })
        .datetime({ message: 'observedAt must be a valid ISO 8601 UTC timestamp' }),
      location: locationSchema
    })
    .passthrough()
    .superRefine((val, ctx) => {
      // 1. Explicitly check and reject client-supplied authoritative fields
      for (const forbiddenKey of FORBIDDEN_AUTHORITATIVE_FIELDS) {
        if (forbiddenKey in val) {
          ctx.addIssue({
            code: 'custom',
            path: [forbiddenKey],
            message: `Field '${forbiddenKey}' is authoritative and must not be supplied by the client`
          });
        }
      }

      // 2. Reject any unknown fields (strict behavior)
      for (const key of Object.keys(val)) {
        if (!ALLOWED_BODY_FIELDS.has(key) && !FORBIDDEN_AUTHORITATIVE_FIELDS.includes(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `Unrecognized key in payload: '${key}'`
          });
        }
      }

      // 3. Validate timestamp bounds against authoritative reference time
      const observedMs = new Date(val.observedAt).getTime();
      const refDate = referenceTime
        ? (referenceTime instanceof Date ? referenceTime : new Date(referenceTime))
        : new Date();
      const refMs = refDate.getTime();

      // Maximum future tolerance: exactly 5 minutes allowed
      if (observedMs > refMs + MAX_FUTURE_TOLERANCE_MS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['observedAt'],
          message: 'Timestamp observedAt cannot be more than 5 minutes in the future'
        });
      }

      // Maximum historical age tolerance: up to 48 hours allowed
      if (observedMs < refMs - MAX_AGE_MS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['observedAt'],
          message: 'Timestamp observedAt cannot be older than 48 hours'
        });
      }
    });
}

/**
 * Payload validation schema for POST /api/v1/observations.
 * Backward-compatible default schema evaluating reference time at parse time.
 */
export const createObservationSchema = buildCreateObservationSchema();

/**
 * Query schema for GET /api/v1/observations.
 */
export const getObservationsQuerySchema = z
  .object({
    asOf: z.string().datetime().optional(),
    bbox: bboxSchema.optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().optional()
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.from && val.to) {
      const fromMs = new Date(val.from).getTime();
      const toMs = new Date(val.to).getTime();
      if (fromMs > toMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['from'],
          message: 'Parameter "from" must be earlier than or equal to "to"'
        });
      }
    }
  });

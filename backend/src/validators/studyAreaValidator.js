import { z } from 'zod';

/**
 * Parses a comma-separated bbox string 'minLon,minLat,maxLon,maxLat'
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

export const getStudyAreasQuerySchema = z
  .object({
    active: z.enum(['true', 'false']).optional(),
    format: z.enum(['json', 'geojson']).default('json')
  })
  .strict();

export const getStudyAreaParamsSchema = z
  .object({
    studyAreaId: z.string().min(1, 'studyAreaId is required')
  })
  .strict();

export const getSpatialUnitsParamsSchema = z
  .object({
    studyAreaId: z.string().min(1, 'studyAreaId is required')
  })
  .strict();

export const getSpatialUnitsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(2000).default(100),
    offset: z.coerce.number().int().min(0).default(0),
    format: z.enum(['json', 'geojson']).default('json'),
    bbox: bboxSchema.optional()
  })
  .strict();

import { z } from 'zod';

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

export const getRainfallQuerySchema = z
  .object({
    from: z.string().datetime({ message: 'from must be a valid ISO 8601 UTC timestamp' }).optional(),
    to: z.string().datetime({ message: 'to must be a valid ISO 8601 UTC timestamp' }).optional(),
    asOf: z.string().datetime({ message: 'asOf must be a valid ISO 8601 UTC timestamp' }).optional(),
    variable: z.enum(['rain_rate', 'rain_accum', 'water_level']).default('rain_rate'),
    origin: z.enum(['historical', 'synthetic', 'all']).default('all'),
    bbox: bboxSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
    format: z.enum(['json', 'geojson']).default('json')
  })
  .strict();

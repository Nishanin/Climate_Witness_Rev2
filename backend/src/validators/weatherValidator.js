import { z } from 'zod';

/**
 * Coordinate validation schemas for Open-Meteo weather requests.
 */
export const weatherQuerySchema = z
  .object({
    lat: z.coerce
      .number({ invalid_type_error: 'Latitude must be a valid number' })
      .min(-90, { message: 'Latitude must be between -90 and 90 degrees' })
      .max(90, { message: 'Latitude must be between -90 and 90 degrees' }),
    lon: z.coerce
      .number({ invalid_type_error: 'Longitude must be a valid number' })
      .min(-180, { message: 'Longitude must be between -180 and 180 degrees' })
      .max(180, { message: 'Longitude must be between -180 and 180 degrees' }),
    hourly: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true')
  })
  .strict();


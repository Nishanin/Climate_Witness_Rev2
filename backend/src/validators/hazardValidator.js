/**
 * CLIMORA — Milestone 4: Hazard Assessment API Query Validators
 */

import { z } from 'zod';

export const listHazardAssessmentsQuerySchema = z.object({
  studyAreaId: z.string().default('1'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  bbox: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (!val) return undefined;
      const parts = val.split(',').map((p) => parseFloat(p.trim()));
      if (parts.length !== 4 || parts.some(Number.isNaN)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid bbox: expected minLon,minLat,maxLon,maxLat'
        });
        return z.NEVER;
      }
      return parts;
    }),
  asOf: z
    .string()
    .optional()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), {
      message: 'Invalid asOf: expected valid ISO 8601 timestamp'
    }),
  format: z.enum(['json', 'geojson']).default('json'),
  activeOnly: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((val) => val === 'true' || val === '1')
});

export const getUnitHazardQuerySchema = z.object({
  asOf: z
    .string()
    .optional()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), {
      message: 'Invalid asOf: expected valid ISO 8601 timestamp'
    })
});

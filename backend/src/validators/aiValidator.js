/**
 * CLIMORA — AI Route Request Validators
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 */

import { z } from 'zod';

export const interpretReportSchema = z.object({
  description: z
    .string({
      error: (issue) => (issue.input === undefined ? 'description is required' : 'description must be a string')
    })
    .trim()
    .min(3, 'description must be at least 3 characters')
    .max(2000, 'description cannot exceed 2000 characters'),
  observationId: z
    .union([z.string().min(1), z.number().int().positive()])
    .nullish(),
  observation_id: z
    .union([z.string().min(1), z.number().int().positive()])
    .nullish()
});


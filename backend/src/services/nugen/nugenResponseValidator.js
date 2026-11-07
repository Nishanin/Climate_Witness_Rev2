/**
 * CLIMORA — Nugen Intelligence Response Validator
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 *
 * Validates, sanitizes, and normalizes structured JSON output from Nugen AI models.
 */

import { z } from 'zod';
import { ALLOWED_REPORTED_CONDITIONS } from './nugenPromptBuilder.js';

/**
 * Strips HTML tags and potential script injections from text.
 *
 * @param {string} text
 * @returns {string}
 */
function sanitizeString(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/<[^>]*>/g, '').trim();
}

/**
 * Normalizes nullable string fields, converting string "null" / "none" to actual null.
 *
 * @param {any} val
 * @returns {string | null}
 */
function sanitizeNullableString(val) {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'string') return null;
  const clean = val.replace(/<[^>]*>/g, '').trim();
  const lower = clean.toLowerCase();
  if (lower === 'null' || lower === 'none' || lower === 'n/a' || lower === '') {
    return null;
  }
  return clean.slice(0, 500);
}

/**
 * Strict Zod schema for Nugen structured interpretation output.
 */
export const nugenInterpretationSchema = z.object({
  summary: z
    .string()
    .min(1, 'Summary cannot be empty')
    .max(500, 'Summary exceeds 500 characters')
    .transform(sanitizeString),
  reported_condition: z.enum(ALLOWED_REPORTED_CONDITIONS, {
    errorMap: () => ({
      message: `Invalid reported_condition. Allowed values: ${ALLOWED_REPORTED_CONDITIONS.join(', ')}`
    })
  }),
  reported_impact: z
    .union([z.string(), z.null(), z.undefined()])
    .transform(sanitizeNullableString),
  reported_time: z
    .union([z.string(), z.null(), z.undefined()])
    .transform(sanitizeNullableString),
  missing_information: z
    .array(z.string().max(200).transform(sanitizeString))
    .max(15)
    .default([]),
  requires_human_review: z.boolean().default(false)
});

/**
 * Extracts JSON content from raw model text output, handling optional markdown fences.
 *
 * @param {string} rawText
 * @returns {string}
 */
export function extractJsonFromModelOutput(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Model output is empty or non-string');
  }

  let trimmed = rawText.trim();

  // 1. Check for ```json ... ``` or ``` ... ```
  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch && codeBlockMatch[1]) {
    trimmed = codeBlockMatch[1].trim();
  }

  // 2. Locate opening brace
  const firstBrace = trimmed.indexOf('{');
  if (firstBrace !== -1) {
    trimmed = trimmed.slice(firstBrace);
  }

  // 3. Locate closing brace or complete truncated ending
  const lastBrace = trimmed.lastIndexOf('}');
  if (lastBrace !== -1 && lastBrace > 0) {
    trimmed = trimmed.slice(0, lastBrace + 1);
  } else if (!trimmed.endsWith('}')) {
    trimmed = trimmed.replace(/,\s*$/, '') + '\n}';
  }

  return trimmed;
}

/**
 * Validates and normalizes raw model text output into structured interpretation.
 *
 * @param {string} rawContent Raw string returned from Nugen model
 * @returns {{ success: true; data: z.infer<typeof nugenInterpretationSchema> } | { success: false; error: string; rawContent: string }}
 */
export function validateNugenResponse(rawContent) {
  try {
    const jsonStr = extractJsonFromModelOutput(rawContent);
    const parsed = JSON.parse(jsonStr);

    const validated = nugenInterpretationSchema.safeParse(parsed);
    if (!validated.success) {
      const issueMsgs = validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      return {
        success: false,
        error: `Validation error: ${issueMsgs}`,
        rawContent
      };
    }

    return {
      success: true,
      data: validated.data
    };
  } catch (err) {
    return {
      success: false,
      error: `JSON parse error: ${err.message}`,
      rawContent
    };
  }
}

/**
 * Generates safe fallback interpretation structure for uninterpretable or failing reports.
 *
 * @param {string} rawDescription
 * @param {string} reason
 * @returns {z.infer<typeof nugenInterpretationSchema>}
 */
export function createFallbackInterpretation(rawDescription, reason = 'Automated AI interpretation unavailable') {
  return {
    summary: rawDescription ? sanitizeString(rawDescription.slice(0, 150)) : 'No description provided.',
    reported_condition: 'uncertain',
    reported_impact: null,
    reported_time: null,
    missing_information: [reason, 'Manual citizen report verification required'],
    requires_human_review: true
  };
}


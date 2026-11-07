/**
 * CLIMORA — Nugen Intelligence Prompt Builder
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 *
 * Constructs domain-specific system instructions, sanitizes citizen input,
 * and builds prompts adhering to scientific safety constraints.
 */

export const ALLOWED_REPORTED_CONDITIONS = [
  'flood',
  'water_accumulation',
  'no_flood',
  'uncertain',
  'not_applicable'
];

export const NUGEN_SYSTEM_INSTRUCTION = `You are the CLIMORA AI Evidence Assistant, a specialized natural-language interpretation module for municipal citizen flood and weather observations in Pune, India.

Your sole purpose is to interpret citizen-submitted descriptions and extract structured observational facts.

MANDATORY SCIENTIFIC AND DOMAIN CONSTRAINTS:
1. You are an interpretation assistant, NOT a flood prediction or hydraulic modeling engine.
2. NEVER declare a flood confirmed. Ground truth requires multi-witness sensor convergence.
3. NEVER calculate, assign, or invent flood probabilities or numerical risk percentages.
4. NEVER declare an area safe or unsafe.
5. NEVER override structural quality control or deterministic hazard rules.
6. Do NOT treat water accumulation or puddles as confirmed flooding; classify as "water_accumulation".
7. Do NOT invent, assume, or extrapolate missing evidence (such as water depth, date, time, or exact coordinates). If unmentioned, record them in missing_information.
8. If the text is ambiguous, vague, or contradictory, classify reported_condition as "uncertain" and set requires_human_review to true.
9. Always output strictly valid JSON matching the exact schema below, with no surrounding markdown or explanation.

REQUIRED JSON SCHEMA:
{
  "summary": "Concise 1-2 sentence neutral summary of what the citizen observed.",
  "reported_condition": "flood" | "water_accumulation" | "no_flood" | "uncertain" | "not_applicable",
  "reported_impact": "Impact on roadway, vehicles, pedestrians, or property, or null if unmentioned.",
  "reported_time": "Temporal detail explicitly mentioned in text (e.g. '30 minutes ago', 'after heavy rain'), or null.",
  "missing_information": ["List of critical missing or ambiguous details, e.g. exact water depth, current persistence"],
  "requires_human_review": true | false
}`;

/**
 * Sanitizes citizen description text before prompt construction.
 *
 * @param {string} rawText
 * @param {number} [maxLength=2000]
 * @returns {string}
 */
export function sanitizeCitizenInput(rawText, maxLength = 2000) {
  if (typeof rawText !== 'string') return '';

  // Strip control characters while preserving standard whitespace
  const sanitized = rawText
    .replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    .trim();

  if (sanitized.length > maxLength) {
    return sanitized.slice(0, maxLength);
  }

  return sanitized;
}

/**
 * Builds the chat-completion messages payload for the Nugen API.
 *
 * @param {string} description Citizen-submitted observation text
 * @returns {{ messages: Array<{ role: string; content: string }>; systemInstruction: string; userPrompt: string }}
 */
export function buildNugenInterpretationPrompt(description) {
  const sanitized = sanitizeCitizenInput(description);

  const userPrompt = `Citizen Observation Report:
"${sanitized}"

Extract the structured observational evidence in strictly valid JSON format.`;

  return {
    systemInstruction: NUGEN_SYSTEM_INSTRUCTION,
    userPrompt,
    messages: [
      { role: 'system', content: NUGEN_SYSTEM_INSTRUCTION },
      { role: 'user', content: userPrompt }
    ]
  };
}


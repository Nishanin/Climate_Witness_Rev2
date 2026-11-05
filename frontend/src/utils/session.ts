/**
 * CLIMORA Citizen Reporting — Session & Idempotency Key Management
 * Strictly adheres to the frozen API contract:
 * - Session ID persisted in localStorage under 'climora_reporter_session_id'
 * - Idempotency key generated per unique submission and reused only on retry
 */

export const REPORTER_SESSION_STORAGE_KEY = 'climora_reporter_session_id';

/**
 * Fallback UUID generator if crypto.randomUUID is unavailable in older runtimes
 */
function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC4122 version 4 compliant fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Retrieve or generate the persistent pseudonymous reporter session UUID.
 * Never sets authoritative server-side reporterRef or user identities.
 */
export function getReporterSessionId(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(REPORTER_SESSION_STORAGE_KEY);
      if (existing && isValidUUID(existing)) {
        return existing;
      }
      const newId = generateUUID();
      window.localStorage.setItem(REPORTER_SESSION_STORAGE_KEY, newId);
      return newId;
    }
  } catch (err) {
    console.warn('LocalStorage unavailable for reporter session:', err);
  }
  return generateUUID();
}

/**
 * Generates a fresh, unique Idempotency-Key (UUID v4) for a new report submission.
 * Must NOT be reused across different reports.
 */
export function generateIdempotencyKey(): string {
  return generateUUID();
}

/**
 * Validates standard UUID v4 string syntax
 */
export function isValidUUID(uuid: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

/**
 * Fast deterministic hash string helper for detecting payload modifications with the same idempotency key
 */
export function hashPayload(payload: unknown): string {
  const str = JSON.stringify(payload, Object.keys(payload as object).sort());
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return `h_${Math.abs(hash).toString(16)}`;
}

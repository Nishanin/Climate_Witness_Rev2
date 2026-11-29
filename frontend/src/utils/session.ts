/**
 * CLIMORA Citizen Reporting — Session & Idempotency Key Management
 * Adheres to Hybrid Citizen Identity Architecture:
 * - Anonymous reporters use secure, server-issued reporter sessions
 * - Cookie 'climora_session' is HttpOnly, SameSite=Lax (sent automatically via credentials: 'include')
 * - In-memory CSRF token binds to the session
 * - Idempotency key generated per unique submission and reused only on retry
 */

export const REPORTER_SESSION_STORAGE_KEY = 'climora_reporter_session_id';
export const CSRF_TOKEN_STORAGE_KEY = 'climora_csrf_token';
export const SESSION_EXPIRES_STORAGE_KEY = 'climora_session_expires';
export const SESSION_INSTANCE_STORAGE_KEY = 'climora_session_instance_id';

export interface SessionState {
  csrfToken: string | null;
  expiresAt: string | null;
  sessionInstanceId: string | null;
  active: boolean;
}

let inMemorySession: SessionState = {
  csrfToken: null,
  expiresAt: null,
  sessionInstanceId: null,
  active: false
};

let sessionInitPromise: Promise<SessionState> | null = null;

function safeGetSessionStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(key);
    }
  } catch {}
  return null;
}

function safeSetSessionStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, value);
    }
  } catch {}
}

function safeRemoveSessionStorage(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(key);
    }
  } catch {}
}

export function getCsrfToken(): string | null {
  if (inMemorySession.csrfToken) {
    return inMemorySession.csrfToken;
  }
  const storedCsrf = safeGetSessionStorage(CSRF_TOKEN_STORAGE_KEY);
  const storedExpires = safeGetSessionStorage(SESSION_EXPIRES_STORAGE_KEY);
  const storedInstanceId = safeGetSessionStorage(SESSION_INSTANCE_STORAGE_KEY);
  if (storedCsrf) {
    if (storedExpires && new Date(storedExpires) <= new Date()) {
      clearSession();
      return null;
    }
    inMemorySession = {
      csrfToken: storedCsrf,
      expiresAt: storedExpires,
      sessionInstanceId: storedInstanceId || hashPayload(storedCsrf),
      active: true
    };
    return storedCsrf;
  }
  return null;
}

export function hasActiveSession(): boolean {
  return Boolean(getCsrfToken());
}

export function getSessionState(): SessionState {
  if (!inMemorySession.active && getCsrfToken()) {
    // getCsrfToken() restored state from sessionStorage
  }
  return { ...inMemorySession };
}

export function getSessionInstanceId(): string {
  if (inMemorySession.sessionInstanceId) {
    return inMemorySession.sessionInstanceId;
  }
  const stored = safeGetSessionStorage(SESSION_INSTANCE_STORAGE_KEY);
  if (stored) {
    inMemorySession.sessionInstanceId = stored;
    return stored;
  }
  const csrf = getCsrfToken();
  if (csrf) {
    const derived = hashPayload(csrf);
    inMemorySession.sessionInstanceId = derived;
    safeSetSessionStorage(SESSION_INSTANCE_STORAGE_KEY, derived);
    return derived;
  }
  // Fallback to client reporter session ID if no server session active yet
  return getReporterSessionId();
}

export function hasSessionIdentityChanged(storedInstanceId?: string | null): boolean {
  if (!storedInstanceId) return false;
  const current = getSessionInstanceId();
  if (current === storedInstanceId) {
    return false;
  }
  // Migration compatibility: if storedInstanceId is legacy 32-bit format (h_...)
  // and current active session has a CSRF token, check if the legacy hash of the current CSRF matches.
  if (storedInstanceId.startsWith('h_')) {
    const csrf = getCsrfToken();
    if (csrf && hashPayload(csrf) === storedInstanceId) {
      return false; // Still the same active server session
    }
  }
  return true;
}

export function setSessionState(
  csrfToken: string | null,
  expiresAt: string | null = null,
  sessionInstanceId: string | null = null
): void {
  const instanceId = sessionInstanceId || (csrfToken ? hashPayload(csrfToken) : null);
  inMemorySession = {
    csrfToken,
    expiresAt,
    sessionInstanceId: instanceId,
    active: Boolean(csrfToken)
  };
  if (csrfToken) {
    safeSetSessionStorage(CSRF_TOKEN_STORAGE_KEY, csrfToken);
    if (expiresAt) safeSetSessionStorage(SESSION_EXPIRES_STORAGE_KEY, expiresAt);
    if (instanceId) safeSetSessionStorage(SESSION_INSTANCE_STORAGE_KEY, instanceId);
  } else {
    safeRemoveSessionStorage(CSRF_TOKEN_STORAGE_KEY);
    safeRemoveSessionStorage(SESSION_EXPIRES_STORAGE_KEY);
    safeRemoveSessionStorage(SESSION_INSTANCE_STORAGE_KEY);
  }
}

export function clearSession(): void {
  inMemorySession = {
    csrfToken: null,
    expiresAt: null,
    sessionInstanceId: null,
    active: false
  };
  sessionInitPromise = null;
  safeRemoveSessionStorage(CSRF_TOKEN_STORAGE_KEY);
  safeRemoveSessionStorage(SESSION_EXPIRES_STORAGE_KEY);
  safeRemoveSessionStorage(SESSION_INSTANCE_STORAGE_KEY);
}

/**
 * Initializes a new secure anonymous reporter session from the server.
 * Sets the HttpOnly session cookie via browser credentials and caches CSRF token in memory and sessionStorage.
 *
 * @param {string} [baseUrl='/api/v1'] API base URL
 * @param {boolean} [force=false] Force fresh session even if an active session exists
 */
export async function initializeSession(baseUrl = '/api/v1', force = false): Promise<SessionState> {
  if (!force && hasActiveSession()) {
    return getSessionState();
  }

  if (sessionInitPromise) {
    return sessionInitPromise;
  }

  sessionInitPromise = (async () => {
    try {
      const cleanBase = baseUrl.replace(/\/+$/, '');
      let fullUrl = `${cleanBase}/sessions/anonymous`;
      if (typeof window !== 'undefined' && window.location?.origin && fullUrl.startsWith('/')) {
        fullUrl = `${window.location.origin}${fullUrl}`;
      }
      const res = await fetch(fullUrl, {
        method: 'POST',
        headers: {
          'Accept': 'application/json'
        },
        credentials: 'include'
      });

      if (!res.ok) {
        throw new Error(`Failed to initialize anonymous session: HTTP ${res.status}`);
      }

      const json = await res.json();
      const { csrfToken, expiresAt } = json.data || {};
      let sha256Fingerprint: string | null = null;
      if (csrfToken) {
        sha256Fingerprint = await computeSha256Fingerprint(csrfToken);
      }
      setSessionState(csrfToken || null, expiresAt || null, sha256Fingerprint);
      return inMemorySession;
    } catch (err) {
      clearSession();
      throw err;
    } finally {
      sessionInitPromise = null;
    }
  })();

  return sessionInitPromise;
}

/**
 * Revokes the active session on the server and clears local in-memory session credentials.
 */
export async function revokeSession(baseUrl = '/api/v1'): Promise<void> {
  try {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    let fullUrl = `${cleanBase}/sessions/revoke`;
    if (typeof window !== 'undefined' && window.location?.origin && fullUrl.startsWith('/')) {
      fullUrl = `${window.location.origin}${fullUrl}`;
    }
    const headers: Record<string, string> = {
      'Accept': 'application/json'
    };
    if (inMemorySession.csrfToken) {
      headers['X-CSRF-Token'] = inMemorySession.csrfToken;
    }
    await fetch(fullUrl, {
      method: 'POST',
      headers,
      credentials: 'include'
    });
  } catch {
    // Non-blocking revocation failure
  } finally {
    clearSession();
  }
}

/**
 * Fallback UUID generator if crypto.randomUUID is unavailable in older runtimes
 */
function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Fallback UUID helper for client tracking and legacy compatibility.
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
 * Computes a cryptographic SHA-256 hexadecimal digest of the given input string using Web Crypto.
 * Used for session identity fingerprinting without storing raw secrets in client-accessible storage.
 * Falls back to deterministic hashPayload if crypto.subtle is unavailable (e.g. non-secure context or older test runner).
 */
export async function computeSha256Fingerprint(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(input);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      return `sha256_${hex.slice(0, 32)}`;
    } catch {
      // Fallback on unexpected crypto error
    }
  }
  return hashPayload(input);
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
    hash |= 0;
  }
  return `h_${Math.abs(hash).toString(16)}`;
}

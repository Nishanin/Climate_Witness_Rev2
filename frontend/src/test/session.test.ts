import { describe, it, expect, beforeEach } from 'vitest';
import {
  getReporterSessionId,
  generateIdempotencyKey,
  isValidUUID,
  hashPayload,
  computeSha256Fingerprint,
  setSessionState,
  getSessionInstanceId,
  clearSession,
  REPORTER_SESSION_STORAGE_KEY
} from '../utils/session';

describe('Reporter Session & Idempotency Key Management', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearSession();
  });

  it('generates and persists a valid session UUID in localStorage', () => {
    const sessionId1 = getReporterSessionId();
    expect(isValidUUID(sessionId1)).toBe(true);

    // Verify persisted in localStorage under 'climora_reporter_session_id'
    expect(window.localStorage.getItem(REPORTER_SESSION_STORAGE_KEY)).toBe(sessionId1);

    // Subsequent retrieval must return the exact same persisted session UUID
    const sessionId2 = getReporterSessionId();
    expect(sessionId2).toBe(sessionId1);
  });

  it('generates distinct, fresh idempotency keys per unique invocation', () => {
    const key1 = generateIdempotencyKey();
    const key2 = generateIdempotencyKey();

    expect(isValidUUID(key1)).toBe(true);
    expect(isValidUUID(key2)).toBe(true);
    expect(key1).not.toBe(key2);
  });

  it('correctly hashes payload and detects differences', () => {
    const payloadA = {
      observationType: 'flood_report',
      description: 'Waterlogging at Alka Talkies',
      reportedSeverity: 'moderate',
      observedAt: '2026-10-25T10:00:00Z',
      location: { latitude: 18.5135, longitude: 73.8475, method: 'gps' }
    };

    const payloadB = {
      ...payloadA,
      reportedSeverity: 'critical' // modified field
    };

    const hashA1 = hashPayload(payloadA);
    const hashA2 = hashPayload({ ...payloadA });
    const hashB = hashPayload(payloadB);

    expect(hashA1).toBe(hashA2);
    expect(hashA1).not.toBe(hashB);
  });

  it('computes cryptographic SHA-256 fingerprint from CSRF token', async () => {
    const tokenA = 'csrf-token-sample-1234567890abcdef';
    const tokenB = 'csrf-token-sample-different-abcdef';

    const fpA1 = await computeSha256Fingerprint(tokenA);
    const fpA2 = await computeSha256Fingerprint(tokenA);
    const fpB = await computeSha256Fingerprint(tokenB);

    expect(fpA1).toBe(fpA2);
    expect(fpA1).not.toBe(fpB);
    expect(fpA1).toMatch(/^sha256_[0-9a-f]{32}$/);
  });

  it('preserves stable sessionInstanceId in session state', async () => {
    const token = 'active-csrf-test-token';
    const fp = await computeSha256Fingerprint(token);
    setSessionState(token, new Date(Date.now() + 3600000).toISOString(), fp);

    const instanceId1 = getSessionInstanceId();
    expect(instanceId1).toBe(fp);

    // Stable on second call
    const instanceId2 = getSessionInstanceId();
    expect(instanceId2).toBe(instanceId1);
  });
});

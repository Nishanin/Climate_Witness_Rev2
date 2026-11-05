import { describe, it, expect, beforeEach } from 'vitest';
import {
  getReporterSessionId,
  generateIdempotencyKey,
  isValidUUID,
  hashPayload,
  REPORTER_SESSION_STORAGE_KEY
} from '../utils/session';

describe('Reporter Session & Idempotency Key Management', () => {
  beforeEach(() => {
    window.localStorage.clear();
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
});

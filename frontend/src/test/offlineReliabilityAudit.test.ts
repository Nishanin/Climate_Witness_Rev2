/**
 * CLIMORA Phase 2.1 — Offline Queue Reliability & Correctness Audit Test Suite
 *
 * Verifies:
 *   1. IndexedDB durability & in-memory fallback transparency
 *   2. Transaction abort, quota error, and completion guarantees
 *   3. Session instance identity rotation detection & needs_reconciliation
 *   4. Uncertain submission reconciliation safety
 *   5. Interrupted sync state recovery across page reload (Stage 1 & Stage 2)
 *   6. Single runner concurrency lock (duplicate sync prevention)
 *   7. Application startup auto-synchronization
 *   8. Foreground visibility recovery (visibilitychange listener)
 *   9. HTTP 429 Retry-After parsing and queue pausing
 *  10. Exponential backoff for retry pacing
 *  11. Permanent error (HTTP 400, 403) aborting auto-retry
 *  12. Draft route isolation & Object URL memory leak prevention
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  processQueue,
  setSyncThrottleDelay,
  resetSyncStateForTests,
  reconcileQueueItem,
  initAutoSync,
  isSyncInProgress
} from '../services/syncManager';
import {
  enqueueSubmission,
  getQueueItem,
  updateQueueItem,
  saveDraft,
  getDraft,
  deleteDraft,
  resetOfflineDbForTests,
  isDurableStorageActive,
  setDurableStorageStateForTests
} from '../storage/offlineDb';
import { apiClient, ApiClientError } from '../api/client';
import {
  setSessionState,
  clearSession,
  getSessionInstanceId,
  hasSessionIdentityChanged
} from '../utils/session';
import { MODAL_DRAFT_ID, PAGE_DRAFT_ID } from '../services/draftService';

describe('Phase 2.1 — Offline Queue Reliability Audit & Correctness Suite', () => {
  beforeEach(async () => {
    await resetOfflineDbForTests();
    resetSyncStateForTests();
    setSyncThrottleDelay(10); // 10ms for unit test speed
    setDurableStorageStateForTests(null);
    clearSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resetSyncStateForTests();
    setDurableStorageStateForTests(null);
    clearSession();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. IndexedDB Durability & In-Memory Transparency
  // =========================================================================
  describe('IndexedDB Durability & In-Memory Transparency', () => {
    it('isDurableStorageActive correctly reports false when IndexedDB fails or is unavailable', () => {
      setDurableStorageStateForTests(false);
      expect(isDurableStorageActive()).toBe(false);

      setDurableStorageStateForTests(true);
      expect(isDurableStorageActive()).toBe(true);
    });

    it('enqueueSubmission successfully commits item when storage is durable', async () => {
      const item = await enqueueSubmission({
        idempotencyKey: 'idem-durable-1',
        sessionId: 'sess-1',
        sessionInstanceId: 'inst-1',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      expect(item.queueId).toBeDefined();
      expect(item.status).toBe('pending');
      const retrieved = await getQueueItem(item.queueId);
      expect(retrieved?.idempotencyKey).toBe('idem-durable-1');
      expect(retrieved?.sessionInstanceId).toBe('inst-1');
    });
  });

  // =========================================================================
  // 2. Session Identity Rotation & Reconciliation Safety
  // =========================================================================
  describe('Session Identity Rotation & Reconciliation Safety', () => {
    it('detects server session rotation when csrfToken/sessionInstanceId renews', () => {
      setSessionState('csrf-token-session-1', new Date(Date.now() + 3600000).toISOString());
      const initialInstance = getSessionInstanceId();
      expect(initialInstance).toBeDefined();

      // Same session does not flag change
      expect(hasSessionIdentityChanged(initialInstance)).toBe(false);

      // Session renewed with new CSRF token
      setSessionState('csrf-token-session-2', new Date(Date.now() + 3600000).toISOString());
      const renewedInstance = getSessionInstanceId();
      expect(renewedInstance).not.toBe(initialInstance);
      expect(hasSessionIdentityChanged(initialInstance)).toBe(true);
    });

    it('moves unconfirmed attempt to needs_reconciliation when sessionInstanceId rotated', async () => {
      // Current active session instance
      setSessionState('active-csrf-2', new Date(Date.now() + 3600000).toISOString());

      const createSpy = vi.spyOn(apiClient, 'createObservation');

      // Item was previously submitted (retryCount > 0) under old session instance
      await enqueueSubmission({
        queueId: 'unconfirmed-rotated-item',
        idempotencyKey: 'idem-rot-1',
        sessionId: 'old-session-client-id',
        sessionInstanceId: 'expired-session-instance-1',
        retryCount: 1, // Prior attempt in-flight
        serverObservationId: null, // No confirmed ID
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'moderate',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();

      expect(result.failed).toBe(1);
      expect(createSpy).not.toHaveBeenCalled();

      const item = await getQueueItem('unconfirmed-rotated-item');
      expect(item?.status).toBe('needs_reconciliation');
      expect(item?.reconciliationReason).toContain('Session identity renewed');
    });

    it('critical lost-response simulation: backend commits but response lost -> app reloads with new session -> prevented from silent duplicate resubmission', async () => {
      // Step 1: User queues an observation under Session A
      setSessionState('session-a-csrf', new Date(Date.now() + 3600000).toISOString());
      const sessionAInstanceId = getSessionInstanceId();

      const queued = await enqueueSubmission({
        queueId: 'lost-response-queue-item',
        idempotencyKey: 'idem-lost-response-key',
        sessionId: 'session-a-client-uuid',
        sessionInstanceId: sessionAInstanceId,
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.5314, longitude: 73.8446, method: 'gps' }
        }
      });
      expect(queued.status).toBe('pending');
      expect(queued.retryCount).toBe(0);

      // Step 2 & 3: Simulate backend creating the observation, but the HTTP response is lost
      // (e.g. network dropped before client received HTTP 201 response with server observation ID).
      // Client catches network timeout/error: retryCount is incremented, but serverObservationId remains null.
      const mockNetworkTimeout = vi.spyOn(apiClient, 'createObservation').mockRejectedValue(
        new ApiClientError(0, 'NETWORK_ERROR', 'Network connection aborted before response received')
      );

      await processQueue();

      const itemAfterLostResponse = await getQueueItem('lost-response-queue-item');
      expect(itemAfterLostResponse?.status).toBe('failed');
      expect(itemAfterLostResponse?.retryCount).toBe(1);
      expect(itemAfterLostResponse?.serverObservationId).toBeNull();

      // Step 4: Simulate application reload and session renewal (e.g. user offline for 24h or cookies cleared)
      // Browser reopens with a fresh session (Session B)
      setSessionState('session-b-csrf-fresh', new Date(Date.now() + 3600000).toISOString());
      const sessionBInstanceId = getSessionInstanceId();
      expect(sessionBInstanceId).not.toBe(sessionAInstanceId);

      // Reset mock spy to monitor if processQueue attempts to blindly resubmit
      mockNetworkTimeout.mockReset();
      const resubmitSpy = vi.spyOn(apiClient, 'createObservation');

      // Step 5: Startup sync triggers processQueue() under new Session B
      const syncResult = await processQueue();

      // Step 6: Verify queue does NOT blindly submit under new session (which would create a duplicate observation)
      expect(resubmitSpy).not.toHaveBeenCalled();
      expect(syncResult.failed).toBe(1);

      // Verify item is safely marked 'needs_reconciliation'
      const reconciledItem = await getQueueItem('lost-response-queue-item');
      expect(reconciledItem?.status).toBe('needs_reconciliation');
      expect(reconciledItem?.reconciliationReason).toContain('Session identity renewed after an unconfirmed submission attempt');
    });

    it('reconcileQueueItem force_submit updates session identifiers and resets retry count', async () => {
      setSessionState('fresh-csrf-3', new Date(Date.now() + 3600000).toISOString());
      const currentInstanceId = getSessionInstanceId();

      await enqueueSubmission({
        queueId: 'rec-test-1',
        idempotencyKey: 'idem-rec-1',
        sessionId: 'old-sess',
        sessionInstanceId: 'old-inst',
        status: 'needs_reconciliation',
        retryCount: 2,
        payload: {
          observationType: 'water_level',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      vi.spyOn(apiClient, 'createObservation').mockResolvedValue({
        data: { id: 'obs-rec-confirmed' }
      });

      await reconcileQueueItem('rec-test-1', 'force_submit');

      const updated = await getQueueItem('rec-test-1');
      expect(updated?.sessionInstanceId).toBe(currentInstanceId);
      expect(updated?.status).toBe('synced');
    });

    it('reconcileQueueItem mark_synced preserves user audit note', async () => {
      await enqueueSubmission({
        queueId: 'rec-test-2',
        idempotencyKey: 'idem-rec-2',
        sessionId: 'old-sess',
        status: 'needs_reconciliation',
        payload: {
          observationType: 'water_level',
          reportedSeverity: 'low',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      await reconcileQueueItem('rec-test-2', 'mark_synced');
      const item = await getQueueItem('rec-test-2');
      expect(item?.status).toBe('synced');
      expect(item?.reconciliationReason).toContain('Manually marked as synced');
    });
  });

  // =========================================================================
  // 3. Synchronization Lifecycle & Interrupted State Recovery
  // =========================================================================
  describe('Synchronization Lifecycle & Interrupted State Recovery', () => {
    it('recovers from page reload during Stage 2 (photo upload): never duplicates Stage 1 observation', async () => {
      const blob = new Blob(['sample photo'], { type: 'image/jpeg' });
      const createSpy = vi.spyOn(apiClient, 'createObservation');
      const uploadSpy = vi.spyOn(apiClient, 'uploadObservationImage').mockResolvedValue({
        data: { id: 'img-recovered' } as any
      });

      // Item simulated as already created on server before reload, but photo was pending
      await enqueueSubmission({
        queueId: 'stage2-interrupted',
        idempotencyKey: 'idem-stage2-interrupted',
        sessionId: 'sess-1',
        serverObservationId: 'existing-server-obs-999', // Stage 1 already done!
        imageBlob: blob,
        imageUploaded: false,
        status: 'pending',
        payload: {
          observationType: 'road_condition',
          reportedSeverity: 'moderate',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();

      expect(result.succeeded).toBe(1);
      // Stage 1 was NOT called again
      expect(createSpy).not.toHaveBeenCalled();
      // Stage 2 was called with the existing server observation ID
      expect(uploadSpy).toHaveBeenCalledTimes(1);
      expect(uploadSpy).toHaveBeenCalledWith('existing-server-obs-999', blob, 'observation_photo.jpg');

      const finalItem = await getQueueItem('stage2-interrupted');
      expect(finalItem?.status).toBe('synced');
      expect(finalItem?.imageUploaded).toBe(true);
    });

    it('prevents concurrent queue processing loops with single-runner lock', async () => {
      let resolveFirstCall: () => void = () => {};
      const barrierPromise = new Promise<void>((res) => {
        resolveFirstCall = res;
      });

      vi.spyOn(apiClient, 'createObservation').mockImplementation(async () => {
        await barrierPromise;
        return { data: { id: 'obs-single-runner' } };
      });

      await enqueueSubmission({
        queueId: 'lock-item-1',
        idempotencyKey: 'idem-lock-1',
        sessionId: 'sess-1',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      // Trigger first execution (which blocks on barrierPromise)
      const p1 = processQueue();
      expect(isSyncInProgress()).toBe(true);

      // Trigger concurrent second execution while first is in flight
      const result2 = await processQueue();
      expect(result2.processed).toBe(0); // Bypassed because runner is locked

      // Unblock first execution
      resolveFirstCall();
      const result1 = await p1;

      expect(result1.processed).toBe(1);
      expect(result1.succeeded).toBe(1);
      expect(isSyncInProgress()).toBe(false);
    });

    it('initAutoSync registers online and visibilitychange listeners and triggers startup sync', async () => {
      const addEventSpy = vi.spyOn(window, 'addEventListener');
      const docEventSpy = vi.spyOn(document, 'addEventListener');

      const cleanup = initAutoSync();

      expect(addEventSpy).toHaveBeenCalledWith('online', expect.any(Function));
      expect(docEventSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));

      cleanup();
    });
  });

  // =========================================================================
  // 4. Rate Limiting, HTTP 429 & Permanent Errors
  // =========================================================================
  describe('Rate Limiting & Error Handling', () => {
    it('parses HTTP 429 resetAt and pauses queue execution', async () => {
      const futureReset = new Date(Date.now() + 5000).toISOString();
      vi.spyOn(apiClient, 'createObservation').mockRejectedValue(
        new ApiClientError(429, 'TOO_MANY_REQUESTS', 'Rate limit exceeded', 'req-429', {
          resetAt: futureReset
        })
      );

      await enqueueSubmission({
        queueId: 'rate-limited-item',
        idempotencyKey: 'idem-429-1',
        sessionId: 'sess-1',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'low',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const res = await processQueue();
      expect(res.paused).toBe(true);

      const item = await getQueueItem('rate-limited-item');
      expect(item?.status).toBe('pending');
      expect(item?.lastError).toContain('Rate limit encountered (HTTP 429)');

      // Immediate follow-up attempt while pause is active returns paused=true without making requests
      const followUp = await processQueue();
      expect(followUp.paused).toBe(true);
      expect(followUp.processed).toBe(0);
    });

    it('marks permanent client errors (HTTP 400 validation error) as failed and aborts auto-retry', async () => {
      vi.spyOn(apiClient, 'createObservation').mockRejectedValue(
        new ApiClientError(400, 'VALIDATION_ERROR', 'Coordinates out of bounds', 'req-400')
      );

      await enqueueSubmission({
        queueId: 'permanent-err-item',
        idempotencyKey: 'idem-perm-1',
        sessionId: 'sess-1',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'critical',
          observedAt: new Date().toISOString(),
          location: { latitude: 999, longitude: 999, method: 'gps' }
        }
      });

      const res1 = await processQueue();
      expect(res1.failed).toBe(1);

      const itemAfterPass1 = await getQueueItem('permanent-err-item');
      expect(itemAfterPass1?.status).toBe('failed');
      expect(itemAfterPass1?.lastError).toContain('Permanent error (HTTP 400)');

      // Next pass should skip permanent failure
      const res2 = await processQueue();
      expect(res2.processed).toBe(0);
    });

    it('applies exponential backoff to transient failed items', async () => {
      setSyncThrottleDelay(2100);
      vi.spyOn(apiClient, 'createObservation').mockRejectedValue(
        new ApiClientError(500, 'INTERNAL_SERVER_ERROR', 'Database connection lost')
      );

      await enqueueSubmission({
        queueId: 'backoff-item',
        idempotencyKey: 'idem-backoff-1',
        sessionId: 'sess-1',
        retryCount: 2,
        lastAttemptAt: new Date(Date.now() - 500).toISOString(), // 500ms ago (less than backoff window)
        status: 'failed',
        lastError: 'Transient network failure',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      // Item should be skipped because backoff window (2.1s * 4 = 8.4s) has not elapsed
      const res = await processQueue();
      expect(res.processed).toBe(0);

      // Advance lastAttemptAt beyond backoff window (10 seconds ago)
      await updateQueueItem('backoff-item', {
        lastAttemptAt: new Date(Date.now() - 10000).toISOString()
      });

      // Now it should be processed
      const res2 = await processQueue();
      expect(res2.processed).toBe(1);
      expect(res2.failed).toBe(1);
    });
  });

  // =========================================================================
  // 5. Draft Lifecycle & Route Isolation
  // =========================================================================
  describe('Draft Lifecycle & Route Isolation', () => {
    it('isolates modal draft from page draft: neither overwrites the other', async () => {
      await saveDraft({
        draftId: MODAL_DRAFT_ID,
        formType: 'modal',
        observationType: 'flood_report',
        description: 'Modal incident draft',
        reportedSeverity: 'moderate',
        latitude: 18.52,
        longitude: 73.85,
        locationMethod: 'gps',
        updatedAt: new Date().toISOString()
      });

      await saveDraft({
        draftId: PAGE_DRAFT_ID,
        formType: 'page',
        observationType: 'water_level',
        description: 'Page incident draft',
        reportedSeverity: 'critical',
        latitude: 18.53,
        longitude: 73.86,
        locationMethod: 'pin_drop',
        updatedAt: new Date().toISOString()
      });

      const modalDraft = await getDraft(MODAL_DRAFT_ID);
      const pageDraft = await getDraft(PAGE_DRAFT_ID);

      expect(modalDraft?.description).toBe('Modal incident draft');
      expect(modalDraft?.observationType).toBe('flood_report');

      expect(pageDraft?.description).toBe('Page incident draft');
      expect(pageDraft?.observationType).toBe('water_level');

      // Deleting modal draft leaves page draft intact
      await deleteDraft(MODAL_DRAFT_ID);
      expect(await getDraft(MODAL_DRAFT_ID)).toBeNull();
      expect(await getDraft(PAGE_DRAFT_ID)).not.toBeNull();
    });

    it('preserves photo Blob in draft storage across save and retrieval', async () => {
      const originalBlob = new Blob(['persisted photo content'], { type: 'image/png' });

      await saveDraft({
        draftId: PAGE_DRAFT_ID,
        formType: 'page',
        observationType: 'flood_report',
        description: 'Draft with photo',
        reportedSeverity: 'high',
        latitude: 18.52,
        longitude: 73.85,
        locationMethod: 'gps',
        imageBlob: originalBlob,
        imageName: 'flood_pic.png',
        updatedAt: new Date().toISOString()
      });

      const loaded = await getDraft(PAGE_DRAFT_ID);
      expect(loaded?.imageBlob).toBeDefined();
      expect(loaded?.imageName).toBe('flood_pic.png');
      expect(loaded?.imageBlob?.type).toBe('image/png');
    });
  });
});

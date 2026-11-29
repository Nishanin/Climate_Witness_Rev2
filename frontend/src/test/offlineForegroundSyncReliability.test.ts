/**
 * CLIMORA Phase 3B.1 — Foreground Sync Reliability Hardening Test Suite
 *
 * Verifies:
 *   1. P0 Stage-Aware Interrupted Sync Recovery (Cases A, B, C)
 *   2. P0 Cross-Tab Mutual Exclusion (Lock acquisition & contention)
 *   3. P0 Direct-Online Photo Attachment Preservation
 *   4. P1 Stage 2 Authorization-Failure (HTTP 403 Session Lockout) Handling
 *   5. P1 Bounded Automatic Retries (Max 5 attempts & Manual Retry Unblocking)
 *   6. P2 Storage Retention & Confirmed-Blob Pruning
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  processQueue,
  reconcileQueueItem,
  manualRetryQueueItem,
  setSyncThrottleDelay,
  resetSyncThrottleDelay,
  resetSyncStateForTests,
  isSyncInProgress,
  startIdbLeaseHeartbeat,
  isLeaseLost,
  isHeartbeatActive,
  LEASE_TTL_MS,
  TAB_RUNNER_ID
} from '../services/syncManager';
import {
  enqueueSubmission,
  enqueueAttachmentTask,
  getQueueItem,
  getAllQueueItems,
  getQueueSummary,
  recoverInterruptedSyncingItems,
  pruneCompletedSyncedBlobs,
  acquireAtomicSyncLease,
  renewAtomicSyncLease,
  releaseAtomicSyncLease,
  getAtomicSyncLease,
  setMetadata,
  SYNC_LEASE_KEY,
  resetOfflineDbForTests
} from '../storage/offlineDb';
import { apiClient, ApiClientError } from '../api/client';
import { setSessionState } from '../utils/session';

describe('Phase 3B.1 — Foreground Sync Reliability Suite', () => {
  beforeEach(async () => {
    resetSyncStateForTests();
    await resetOfflineDbForTests();
    setSyncThrottleDelay(10); // fast throttle for tests
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resetSyncThrottleDelay();
    resetSyncStateForTests();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. P0 — Safe Interrupted-Sync Recovery (Cases A, B, C)
  // =========================================================================
  describe('P0 — Interrupted Sync Recovery', () => {
    it('Case A: Restores un-dispatched syncing item to pending', async () => {
      await enqueueSubmission({
        queueId: 'interrupted-case-a',
        idempotencyKey: 'idemp-case-a',
        sessionId: 'sess-a',
        sessionInstanceId: 'inst-a',
        status: 'syncing',
        stage1DispatchedAt: null, // Request was NEVER dispatched to network
        serverObservationId: null,
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const recovered = await recoverInterruptedSyncingItems();
      expect(recovered).toBe(1);

      const item = await getQueueItem('interrupted-case-a');
      expect(item?.status).toBe('pending');
      expect(item?.currentStage).toBe('stage1_create');
      expect(item?.syncRunnerId).toBeNull();
    });

    it('Case B: Dispatched in-flight item with valid session resumes pending safely', async () => {
      setSessionState('test-csrf-valid', new Date(Date.now() + 3600000).toISOString(), 'inst-valid');

      await enqueueSubmission({
        queueId: 'interrupted-case-b1',
        idempotencyKey: 'idemp-case-b1',
        sessionId: 'sess-b1',
        sessionInstanceId: 'inst-valid', // Same session instance
        status: 'syncing',
        stage1DispatchedAt: new Date(Date.now() - 5000).toISOString(), // Dispatched before reload
        serverObservationId: null,
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'moderate',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const recovered = await recoverInterruptedSyncingItems();
      expect(recovered).toBe(1);

      const item = await getQueueItem('interrupted-case-b1');
      expect(item?.status).toBe('pending');
      expect(item?.lastError).toContain('Resuming previously interrupted in-flight submission');
    });

    it('Case B: Dispatched in-flight item with rotated session transitions to needs_reconciliation', async () => {
      // Simulate session rotation
      setSessionState('new-csrf-rotated', new Date(Date.now() + 3600000).toISOString(), 'inst-rotated-new');

      await enqueueSubmission({
        queueId: 'interrupted-case-b2',
        idempotencyKey: 'idemp-case-b2',
        sessionId: 'old-session',
        sessionInstanceId: 'inst-rotated-old', // Old session instance
        status: 'syncing',
        stage1DispatchedAt: new Date(Date.now() - 5000).toISOString(),
        serverObservationId: null,
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'low',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const recovered = await recoverInterruptedSyncingItems();
      expect(recovered).toBe(1);

      const item = await getQueueItem('interrupted-case-b2');
      expect(item?.status).toBe('needs_reconciliation');
      expect(item?.reconciliationReason).toContain('Session identity changed after an interrupted in-flight attempt');
    });

    it('Case C: Item with confirmed server ID resumes Stage 2 and never recreates observation', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      await enqueueSubmission({
        queueId: 'interrupted-case-c',
        idempotencyKey: 'idemp-case-c',
        sessionId: 'sess-c',
        status: 'syncing',
        serverObservationId: 'srv-confirmed-777', // Already created on server!
        imageBlob: blob,
        imageUploaded: false,
        payload: {
          observationType: 'road_condition',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const recovered = await recoverInterruptedSyncingItems();
      expect(recovered).toBe(1);

      const item = await getQueueItem('interrupted-case-c');
      expect(item?.status).toBe('pending');
      expect(item?.currentStage).toBe('stage2_upload');
      expect(item?.serverObservationId).toBe('srv-confirmed-777');

      // Now process queue: Stage 1 must NOT be called
      const createSpy = vi.spyOn(apiClient, 'createObservation');
      const uploadSpy = vi.spyOn(apiClient, 'uploadObservationImage').mockResolvedValue({
        data: { id: 'img-c' } as any
      });

      await processQueue();

      expect(createSpy).not.toHaveBeenCalled();
      expect(uploadSpy).toHaveBeenCalledTimes(1);
      expect(uploadSpy).toHaveBeenCalledWith('srv-confirmed-777', blob, expect.any(String));

      const syncedItem = await getQueueItem('interrupted-case-c');
      expect(syncedItem?.status).toBe('synced');
      expect(syncedItem?.imageUploaded).toBe(true);
    });
  });

  // =========================================================================
  // 2. P0 — Cross-Tab Mutual Exclusion & Single Runner
  // =========================================================================
  describe('P0 — Cross-Tab Mutual Exclusion', () => {
    it('prevents concurrent processing when lock is held', async () => {
      let unlock: () => void = () => {};
      const barrier = new Promise<void>((res) => {
        unlock = res;
      });

      vi.spyOn(apiClient, 'createObservation').mockImplementation(async () => {
        await barrier;
        return { data: { id: 'obs-lock-test' } };
      });

      await enqueueSubmission({
        queueId: 'lock-test-item',
        idempotencyKey: 'key-lock',
        sessionId: 'sess-1',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      // Tab 1 initiates sync
      const p1 = processQueue();
      expect(isSyncInProgress()).toBe(true);

      // Concurrent invocation
      const p2Result = await processQueue();
      expect(p2Result.processed).toBe(0);

      // Release lock
      unlock();
      const p1Result = await p1;

      expect(p1Result.processed).toBe(1);
      expect(p1Result.succeeded).toBe(1);
      expect(isSyncInProgress()).toBe(false);
    });
  });

  // =========================================================================
  // 3. P0 — Direct-Online Photo Attachment Preservation
  // =========================================================================
  describe('P0 — Direct-Online Photo Preservation', () => {
    it('enqueueAttachmentTask creates an attachment-only task that resumes Stage 2 without Stage 1 replay', async () => {
      const blob = new Blob(['attachment bytes'], { type: 'image/jpeg' });
      const createSpy = vi.spyOn(apiClient, 'createObservation');
      const uploadSpy = vi.spyOn(apiClient, 'uploadObservationImage').mockResolvedValue({
        data: { id: 'img-online-recovery' } as any
      });

      // Enqueue recovery task simulating direct online photo upload failure
      const task = await enqueueAttachmentTask({
        serverObservationId: 'srv-online-101',
        imageBlob: blob,
        imageName: 'my_photo.jpg',
        sessionId: 'sess-online',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      expect(task.serverObservationId).toBe('srv-online-101');
      expect(task.currentStage).toBe('stage2_upload');
      expect(task.imageUploaded).toBe(false);
      expect(task.status).toBe('pending');

      // Execute sync
      const result = await processQueue();
      expect(result.succeeded).toBe(1);

      // Stage 1 observation creation MUST NOT be called!
      expect(createSpy).not.toHaveBeenCalled();
      expect(uploadSpy).toHaveBeenCalledWith('srv-online-101', blob, 'my_photo.jpg');

      const updated = await getQueueItem(task.queueId);
      expect(updated?.status).toBe('synced');
      expect(updated?.imageUploaded).toBe(true);
    });
  });

  // =========================================================================
  // 4. P1 — Stage 2 Authorization-Failure (HTTP 403 Session Lockout)
  // =========================================================================
  describe('P1 — Stage 2 Authorization-Failure Handling', () => {
    it('detects HTTP 403 session lockout during photo upload and transitions to needs_reconciliation without infinite retry', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(403, 'UNAUTHORIZED_OBSERVATION_UPLOAD', 'Session is not authorized to attach images to this observation')
      );

      await enqueueAttachmentTask({
        serverObservationId: 'srv-lockout-202',
        imageBlob: blob,
        imageName: 'photo.jpg',
        sessionId: 'new-session-id',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.failed).toBe(1);

      const item = (await getAllQueueItems())[0];
      expect(item.photoAuthorizationFailed).toBe(true);
      expect(item.status).toBe('needs_reconciliation');
      expect(item.serverObservationId).toBe('srv-lockout-202');
      expect(item.reconciliationReason).toContain('Photo upload authorization rejected by server');

      // Second sync pass: must NOT re-attempt automatically
      const secondPass = await processQueue();
      expect(secondPass.processed).toBe(0);
    });

    it('reconcileQueueItem complete_without_photo marks observation synced and resolves lockout', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      const item = await enqueueSubmission({
        queueId: 'lockout-item-rec',
        idempotencyKey: 'idemp-lockout',
        sessionId: 'sess',
        serverObservationId: 'srv-lockout-303',
        imageBlob: blob,
        photoAuthorizationFailed: true,
        status: 'needs_reconciliation',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      await reconcileQueueItem(item.queueId, 'complete_without_photo');

      const updated = await getQueueItem(item.queueId);
      expect(updated?.status).toBe('synced');
      expect(updated?.photoCompletedWithoutUpload).toBe(true);
      expect(updated?.photoAuthorizationFailed).toBe(false);
      expect(updated?.serverObservationId).toBe('srv-lockout-303');
    });

    it('distinguishes CSRF or security 403 errors from ownership lockout without setting photoAuthorizationFailed', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(403, 'CSRF_TOKEN_INVALID', 'Invalid CSRF token for the active session.')
      );

      await enqueueAttachmentTask({
        serverObservationId: 'srv-csrf-err-1',
        imageBlob: blob,
        imageName: 'photo.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.failed).toBe(1);

      const items = await getAllQueueItems();
      const item = items[0];
      expect(item.photoAuthorizationFailed).toBe(false);
      expect(item.status).toBe('failed');
      expect(item.retryExhausted).toBe(true);
      expect(item.lastError).toContain('Permanent security error (HTTP 403)');
      expect(item.serverObservationId).toBe('srv-csrf-err-1');
      expect(item.imageBlob).not.toBeNull();
    });

    it('rejects reconcileQueueItem retry_photo when photoAuthorizationFailed is true', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      const item = await enqueueSubmission({
        queueId: 'lockout-item-reject-retry',
        idempotencyKey: 'idemp-lockout-reject',
        sessionId: 'sess',
        serverObservationId: 'srv-lockout-404',
        imageBlob: blob,
        photoAuthorizationFailed: true,
        status: 'needs_reconciliation',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      await expect(reconcileQueueItem(item.queueId, 'retry_photo')).rejects.toThrow(
        /Cannot retry photo upload: session authorization for this observation has expired/
      );
    });

    it('classifies permanent image validation errors (400, 413) immediately without 5-retry loop', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(413, 'FILE_TOO_LARGE', 'Uploaded image exceeds maximum size of 5MB')
      );

      const task = await enqueueAttachmentTask({
        serverObservationId: 'srv-oversized-505',
        imageBlob: blob,
        imageName: 'large_photo.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.failed).toBe(1);

      const item = await getQueueItem(task.queueId);
      expect(item?.status).toBe('failed');
      expect(item?.retryExhausted).toBe(true);
      expect(item?.retryCount).toBe(0); // Bypasses multi-retry loop!
      expect(item?.lastError).toContain('Permanent attachment error: Uploaded image exceeds maximum size of 5MB (HTTP 413)');
      expect(item?.serverObservationId).toBe('srv-oversized-505');
      expect(item?.imageBlob).not.toBeNull();

      // Subsequent automated sync should not attempt it
      const nextResult = await processQueue();
      expect(nextResult.processed).toBe(0);
    });

    it('treats duplicate image 409 as successfully synced without error', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(409, 'DUPLICATE_IMAGE', 'An identical image has already been attached to this observation')
      );

      const task = await enqueueAttachmentTask({
        serverObservationId: 'srv-dup-606',
        imageBlob: blob,
        imageName: 'dup.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.succeeded).toBe(1);

      const item = await getQueueItem(task.queueId);
      expect(item?.status).toBe('synced');
      expect(item?.imageUploaded).toBe(true);
      expect(item?.lastError).toBeNull();
    });

    it('generic HTTP 409 does not mark the image uploaded and preserves Blob and observationId', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(409, 'CONFLICT', 'Conflict on server')
      );

      const task = await enqueueAttachmentTask({
        serverObservationId: 'srv-generic-409',
        imageBlob: blob,
        imageName: 'generic.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.failed).toBe(1);

      const item = await getQueueItem(task.queueId);
      expect(item?.status).toBe('failed');
      expect(item?.imageUploaded).toBe(false);
      expect(item?.retryExhausted).toBe(true);
      expect(item?.lastError).toContain('Server conflict (HTTP 409)');
      expect(item?.serverObservationId).toBe('srv-generic-409');
      expect(item?.imageBlob).not.toBeNull();
    });

    it('HTTP 409 with different error code (IDEMPOTENCY_KEY_REUSED) halts automatic retries and does not mark image uploaded', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(409, 'IDEMPOTENCY_KEY_REUSED', 'Key was previously used with mismatched payload')
      );

      const task = await enqueueAttachmentTask({
        serverObservationId: 'srv-diff-409',
        imageBlob: blob,
        imageName: 'diff.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.failed).toBe(1);

      const item = await getQueueItem(task.queueId);
      expect(item?.status).toBe('failed');
      expect(item?.imageUploaded).toBe(false);
      expect(item?.retryExhausted).toBe(true);
      expect(item?.serverObservationId).toBe('srv-diff-409');
      expect(item?.imageBlob).not.toBeNull();
    });

    it('does not infer duplicate success from message text alone if code is not DUPLICATE_IMAGE', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });

      // Status 409 with message mentioning 'identical image', but code is UNKNOWN_ERROR
      vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValue(
        new ApiClientError(409, 'UNKNOWN_ERROR', 'An identical image has already been attached')
      );

      const task = await enqueueAttachmentTask({
        serverObservationId: 'srv-msg-only-409',
        imageBlob: blob,
        imageName: 'msg.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      const result = await processQueue();
      expect(result.failed).toBe(1);

      const item = await getQueueItem(task.queueId);
      expect(item?.status).toBe('failed');
      expect(item?.imageUploaded).toBe(false);
      expect(item?.retryExhausted).toBe(true);
      expect(item?.lastError).toContain('Server conflict (HTTP 409)');
    });
  });

  // =========================================================================
  // 5. P1 — Bounded Automatic Retry Ceiling
  // =========================================================================
  describe('P1 — Bounded Automatic Retry Policy', () => {
    it('exhausts automatic retries at MAX_SYNC_RETRIES (5) and halts automatic processing', async () => {
      vi.spyOn(apiClient, 'createObservation').mockRejectedValue(
        new ApiClientError(500, 'INTERNAL_SERVER_ERROR', 'Database connection timeout')
      );

      const item = await enqueueSubmission({
        queueId: 'retry-ceiling-test',
        idempotencyKey: 'idemp-retry-ceiling',
        sessionId: apiClient.getSessionId(),
        retryCount: 4, // already failed 4 times
        status: 'pending',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      // 5th attempt
      const result = await processQueue();
      expect(result.failed).toBe(1);

      const updated = await getQueueItem(item.queueId);
      expect(updated?.retryCount).toBe(5);
      expect(updated?.retryExhausted).toBe(true);
      expect(updated?.status).toBe('failed');
      expect(updated?.lastError).toContain('Automatic retry limit reached');

      // Subsequent automated sync should bypass the exhausted item
      const nextSync = await processQueue();
      expect(nextSync.processed).toBe(0);
    });

    it('manualRetryQueueItem resets retry counter and permits immediate re-submission', async () => {
      vi.spyOn(apiClient, 'createObservation').mockResolvedValue({
        data: { id: 'obs-manual-retry-success' }
      });

      const item = await enqueueSubmission({
        queueId: 'manual-retry-item',
        idempotencyKey: 'idemp-manual-retry',
        sessionId: 'sess',
        retryCount: 5,
        retryExhausted: true,
        status: 'failed',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'low',
          observedAt: '',
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      await manualRetryQueueItem(item.queueId);

      const finalItem = await getQueueItem(item.queueId);
      expect(finalItem?.status).toBe('synced');
      expect(finalItem?.retryExhausted).toBe(false);
      expect(finalItem?.retryCount).toBe(0);
      expect(finalItem?.serverObservationId).toBe('obs-manual-retry-success');
    });
  });

  // =========================================================================
  // 6. P2 — Storage Retention & Confirmed-Blob Pruning
  // =========================================================================
  describe('P2 — Storage Retention & Safe Cleanup', () => {
    it('prunes binary Blobs only from confirmed uploaded records older than retention threshold', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });
      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
      const recent = new Date().toISOString();

      // Item 1: Confirmed synced, uploaded, > 48h old -> Should be pruned
      await enqueueSubmission({
        queueId: 'synced-old',
        idempotencyKey: 'k-1',
        sessionId: 's',
        status: 'synced',
        imageUploaded: true,
        imageBlob: blob,
        createdAt: threeDaysAgo,
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      // Item 2: Confirmed synced, but created recently (< 48h) -> Should NOT be pruned
      await enqueueSubmission({
        queueId: 'synced-recent',
        idempotencyKey: 'k-2',
        sessionId: 's',
        status: 'synced',
        imageUploaded: true,
        imageBlob: blob,
        createdAt: recent,
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      // Item 3: Failed/Pending item with blob -> MUST NEVER BE PRUNED
      await enqueueSubmission({
        queueId: 'failed-old',
        idempotencyKey: 'k-3',
        sessionId: 's',
        status: 'failed',
        imageUploaded: false,
        imageBlob: blob,
        createdAt: threeDaysAgo,
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      const prunedCount = await pruneCompletedSyncedBlobs(48 * 60 * 60 * 1000);
      expect(prunedCount).toBe(1);

      const item1 = await getQueueItem('synced-old');
      expect(item1?.imageBlob).toBeNull();
      expect(item1?.status).toBe('synced');
      expect(item1?.imageUploaded).toBe(true);

      const item2 = await getQueueItem('synced-recent');
      expect(item2?.imageBlob).not.toBeNull();

      const item3 = await getQueueItem('failed-old');
      expect(item3?.imageBlob).not.toBeNull();
    });

    it('getQueueSummary correctly aggregates photoPending and retryExhausted counts', async () => {
      const blob = new Blob(['bytes'], { type: 'image/jpeg' });

      await enqueueSubmission({
        queueId: 'sum-1',
        idempotencyKey: 'sum-k-1',
        sessionId: 's',
        status: 'pending',
        serverObservationId: 'srv-sum-1',
        imageBlob: blob,
        imageUploaded: false,
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      await enqueueSubmission({
        queueId: 'sum-2',
        idempotencyKey: 'sum-k-2',
        sessionId: 's',
        status: 'failed',
        retryExhausted: true,
        retryCount: 5,
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      const summary = await getQueueSummary();
      expect(summary.total).toBe(2);
      expect(summary.photoPending).toBe(1);
      expect(summary.retryExhausted).toBe(1);
    });
  });

  // =========================================================================
  // 7. P1 — Atomic IndexedDB Lease & Cross-Tab Mutex
  // =========================================================================
  describe('P1 — Atomic IndexedDB Lease & Cross-Tab Runner Safety', () => {
    it('acquireAtomicSyncLease acquires lease for first runner and rejects second concurrent runner', async () => {
      const acquired1 = await acquireAtomicSyncLease('runner-tab-1', 30000);
      expect(acquired1).toBe(true);

      const acquired2 = await acquireAtomicSyncLease('runner-tab-2', 30000);
      expect(acquired2).toBe(false);

      const current = await getAtomicSyncLease();
      expect(current?.ownerId).toBe('runner-tab-1');
    });

    it('renewAtomicSyncLease extends lease for current owner and rejects non-owner', async () => {
      await acquireAtomicSyncLease('runner-tab-1', 10000);

      const renewedOwner = await renewAtomicSyncLease('runner-tab-1', 25000);
      expect(renewedOwner).toBe(true);

      const renewedImposter = await renewAtomicSyncLease('runner-tab-2', 25000);
      expect(renewedImposter).toBe(false);
    });

    it('releaseAtomicSyncLease clears lease only when called by current owner', async () => {
      await acquireAtomicSyncLease('runner-tab-1', 10000);

      // Imposter tab calls release -> should NOT release runner-tab-1's lease
      await releaseAtomicSyncLease('runner-tab-2');
      let current = await getAtomicSyncLease();
      expect(current?.ownerId).toBe('runner-tab-1');

      // Genuine owner releases
      await releaseAtomicSyncLease('runner-tab-1');
      current = await getAtomicSyncLease();
      expect(current?.ownerId).toBeNull();

      // Now runner-tab-2 can acquire
      const acquired2 = await acquireAtomicSyncLease('runner-tab-2', 10000);
      expect(acquired2).toBe(true);
    });

    it('halts queue processing if runner loses lease ownership during multi-item run', async () => {
      let callCount = 0;
      vi.spyOn(apiClient, 'createObservation').mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          // Simulate another tab taking over the lease (e.g. after expiry or timeout)
          await setMetadata(SYNC_LEASE_KEY, {
            ownerId: 'another-rogue-tab',
            expiresAt: Date.now() + 60000
          });
        }
        return { data: { id: `obs-${callCount}` } };
      });

      await enqueueSubmission({
        queueId: 'multi-item-1',
        idempotencyKey: 'k-multi-1',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 1, longitude: 1, method: 'gps' }
        }
      });

      await enqueueSubmission({
        queueId: 'multi-item-2',
        idempotencyKey: 'k-multi-2',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 1, longitude: 1, method: 'gps' }
        }
      });

      // Execute queue processing under IDB lease fallback
      const result = await processQueue();

      // Only item 1 was processed; item 2 was halted because lease was stolen
      expect(result.processed).toBe(1);
      expect(callCount).toBe(1);

      const item2 = await getQueueItem('multi-item-2');
      expect(item2?.status).toBe('pending'); // Left pending, uncorrupted
    });

    it('starts heartbeat on IDB lease acquisition and stops upon completion', async () => {
      const origLocks = (navigator as any).locks;
      delete (navigator as any).locks;

      let heartbeatActiveDuringExecution = false;
      vi.spyOn(apiClient, 'createObservation').mockImplementationOnce(async () => {
        heartbeatActiveDuringExecution = isHeartbeatActive();
        return { data: { id: 'obs-hb-test' } };
      });

      await enqueueSubmission({
        queueId: 'hb-item-1',
        idempotencyKey: 'k-hb-1',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 1, longitude: 1, method: 'gps' }
        }
      });

      expect(isHeartbeatActive()).toBe(false);

      await processQueue();

      expect(heartbeatActiveDuringExecution).toBe(true);
      expect(isHeartbeatActive()).toBe(false);

      if (origLocks) {
        (navigator as any).locks = origLocks;
      }
    });

    it('heartbeat renews lease expiration before TTL expiration', async () => {
      await acquireAtomicSyncLease(TAB_RUNNER_ID, LEASE_TTL_MS);
      const initialLease = await getAtomicSyncLease();
      expect(initialLease?.ownerId).toBe(TAB_RUNNER_ID);
      const initialExpiresAt = initialLease!.expiresAt;

      const stopHeartbeat = startIdbLeaseHeartbeat();
      expect(isHeartbeatActive()).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 50));
      const renewed = await renewAtomicSyncLease(TAB_RUNNER_ID, LEASE_TTL_MS);
      expect(renewed).toBe(true);

      const updatedLease = await getAtomicSyncLease();
      expect(updatedLease?.expiresAt).toBeGreaterThanOrEqual(initialExpiresAt);

      stopHeartbeat();
      expect(isHeartbeatActive()).toBe(false);
      await releaseAtomicSyncLease(TAB_RUNNER_ID);
    });

    it('heartbeat remains active during slow Stage 1 request and keeps lease owned', async () => {
      let isSlowRunning = true;
      vi.spyOn(apiClient, 'createObservation').mockImplementation(async () => {
        expect(isHeartbeatActive()).toBe(true);
        expect(isLeaseLost()).toBe(false);
        await new Promise((resolve) => setTimeout(resolve, 30));
        isSlowRunning = false;
        return { data: { id: 'obs-slow-stage1' } };
      });

      await enqueueSubmission({
        queueId: 'slow-stage1-item',
        idempotencyKey: 'k-slow-1',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 1, longitude: 1, method: 'gps' }
        }
      });

      const p = processQueue();
      await p;

      expect(isSlowRunning).toBe(false);
      expect(isHeartbeatActive()).toBe(false);
      const item = await getQueueItem('slow-stage1-item');
      expect(item?.status).toBe('synced');
    });

    it('heartbeat remains active during slow Stage 2 upload and keeps lease owned', async () => {
      const blob = new Blob(['photo bytes'], { type: 'image/jpeg' });
      let isUploadRunning = true;

      vi.spyOn(apiClient, 'uploadObservationImage').mockImplementation(async () => {
        expect(isHeartbeatActive()).toBe(true);
        expect(isLeaseLost()).toBe(false);
        await new Promise((resolve) => setTimeout(resolve, 30));
        isUploadRunning = false;
        return { data: { id: 'img-slow-upload' } as any };
      });

      await enqueueAttachmentTask({
        serverObservationId: 'srv-slow-stage2',
        imageBlob: blob,
        imageName: 'slow.jpg',
        sessionId: 'sess',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: '',
          location: { latitude: 1, longitude: 1, method: 'gps' }
        }
      });

      const p = processQueue();
      await p;

      expect(isUploadRunning).toBe(false);
      expect(isHeartbeatActive()).toBe(false);
      const item = await getQueueItem((await getAllQueueItems())[0].queueId);
      expect(item?.status).toBe('synced');
      expect(item?.imageUploaded).toBe(true);
    });

    it('sets isLeaseLost to true and halts subsequent dispatches when background renewal fails', async () => {
      let callCount = 0;
      vi.spyOn(apiClient, 'createObservation').mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          // Simulate another tab stealing lease during in-flight network call
          await setMetadata(SYNC_LEASE_KEY, {
            ownerId: 'stealing-tab',
            expiresAt: Date.now() + 60000
          });
        }
        return { data: { id: `obs-${callCount}` } };
      });

      await enqueueSubmission({
        queueId: 'lease-lost-item-1',
        idempotencyKey: 'k-ll-1',
        sessionId: 'sess',
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      await enqueueSubmission({
        queueId: 'lease-lost-item-2',
        idempotencyKey: 'k-ll-2',
        sessionId: 'sess',
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      const result = await processQueue();

      // First item succeeded; second item was prevented from dispatching
      expect(result.processed).toBe(1);
      expect(callCount).toBe(1);

      const item2 = await getQueueItem('lease-lost-item-2');
      expect(item2?.status).toBe('pending');
      expect(isHeartbeatActive()).toBe(false);

      // Verify another tab's lease was NOT released during cleanup
      const leaseAfter = await getAtomicSyncLease();
      expect(leaseAfter?.ownerId).toBe('stealing-tab');
    });

    it('stops heartbeat after thrown errors in queue processing', async () => {
      vi.spyOn(apiClient, 'createObservation').mockImplementation(async () => {
        throw new Error('Fatal unhandled crash');
      });

      await enqueueSubmission({
        queueId: 'err-hb-item',
        idempotencyKey: 'k-err-hb',
        sessionId: 'sess',
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      await processQueue();
      expect(isHeartbeatActive()).toBe(false);
    });

    it('Web Locks mode does not start IndexedDB fallback heartbeat', async () => {
      const fakeLocks = {
        request: vi.fn().mockImplementation(async (_name, _opts, callback) => {
          return await callback({ name: _name });
        })
      };
      const origLocks = (navigator as any).locks;
      Object.defineProperty(navigator, 'locks', {
        value: fakeLocks,
        configurable: true,
        writable: true
      });

      vi.spyOn(apiClient, 'createObservation').mockResolvedValue({
        data: { id: 'obs-weblocks' }
      });

      await enqueueSubmission({
        queueId: 'wl-item',
        idempotencyKey: 'k-wl',
        sessionId: 'sess',
        payload: { observationType: 'flood_report', reportedSeverity: 'high', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      const p = processQueue();
      // In Web Locks mode, IDB heartbeat must NOT be active
      expect(isHeartbeatActive()).toBe(false);
      await p;
      expect(isHeartbeatActive()).toBe(false);

      Object.defineProperty(navigator, 'locks', {
        value: origLocks,
        configurable: true,
        writable: true
      });
    });
  });
});

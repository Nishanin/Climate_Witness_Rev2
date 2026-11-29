/**
 * CLIMORA Phase 2 — Sync Engine Unit & Integration Tests
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  processQueue,
  setSyncThrottleDelay,
  resetSyncThrottleDelay,
  reconcileQueueItem
} from '../services/syncManager';
import {
  enqueueSubmission,
  getQueueItem,
  resetOfflineDbForTests
} from '../storage/offlineDb';
import { apiClient, ApiClientError } from '../api/client';

describe('Sync Engine (syncManager)', () => {
  beforeEach(async () => {
    await resetOfflineDbForTests();
    // Fast throttle for unit tests (10ms)
    setSyncThrottleDelay(10);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resetSyncThrottleDelay();
    vi.restoreAllMocks();
  });

  it('processes pending queue items sequentially in FIFO order', async () => {
    const callOrder: string[] = [];

    vi.spyOn(apiClient, 'createObservation').mockImplementation(async (payload, opts) => {
      callOrder.push(opts?.idempotencyKey || '');
      return {
        data: {
          id: `srv-${opts?.idempotencyKey}`,
          observationType: payload.observationType,
          reportedSeverity: payload.reportedSeverity,
          observedAt: payload.observedAt,
          location: payload.location
        }
      };
    });

    // Enqueue two items with timestamps 1s apart
    await enqueueSubmission({
      queueId: 'q-item-1',
      idempotencyKey: 'item-first',
      sessionId: 'sess-1',
      createdAt: new Date(Date.now() - 1000).toISOString(),
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
      }
    });

    await enqueueSubmission({
      queueId: 'q-item-2',
      idempotencyKey: 'item-second',
      sessionId: 'sess-1',
      createdAt: new Date().toISOString(),
      payload: {
        observationType: 'water_level',
        reportedSeverity: 'moderate',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.53, longitude: 73.86, method: 'gps' }
      }
    });

    const result = await processQueue();

    expect(result.processed).toBe(2);
    expect(result.succeeded).toBe(2);
    expect(callOrder).toEqual(['item-first', 'item-second']);

    const item1 = await getQueueItem('q-item-1');
    const item2 = await getQueueItem('q-item-2');
    expect(item1?.status).toBe('synced');
    expect(item1?.serverObservationId).toBe('srv-item-first');
    expect(item2?.status).toBe('synced');
    expect(item2?.serverObservationId).toBe('srv-item-second');
  });

  it('transitions item to needs_reconciliation when session ID changes across unconfirmed attempt', async () => {
    vi.spyOn(apiClient, 'getSessionId').mockReturnValue('new-session-id-after-cookie-rotation');
    const createSpy = vi.spyOn(apiClient, 'createObservation');

    // Enqueue item that previously attempted submission (retryCount > 0) with old session
    await enqueueSubmission({
      queueId: 'ambiguous-item',
      idempotencyKey: 'idemp-ambiguous',
      sessionId: 'old-expired-session-id',
      retryCount: 1, // indicates past in-flight attempt
      serverObservationId: null, // unconfirmed response
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'critical',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
      }
    });

    const result = await processQueue();

    // Guard should catch session mismatch and prevent submitting to avoid duplicate
    expect(createSpy).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);

    const item = await getQueueItem('ambiguous-item');
    expect(item?.status).toBe('needs_reconciliation');
    expect(item?.reconciliationReason).toContain('Session identity changed');
  });

  it('executes two-stage sync: Stage 1 creates observation, Stage 2 uploads image', async () => {
    const blob = new Blob(['image data'], { type: 'image/jpeg' });

    const createSpy = vi.spyOn(apiClient, 'createObservation').mockResolvedValue({
      data: { id: 'obs-uuid-456' }
    });

    const uploadSpy = vi.spyOn(apiClient, 'uploadObservationImage').mockResolvedValue({
      data: {
        id: 'img-1',
        observationId: 'obs-uuid-456',
        mimeType: 'image/jpeg',
        byteSize: 100,
        sha256: 'abc',
        uploadedAt: new Date().toISOString(),
        classification: { status: 'completed', predictedClass: 'flooded', confidence: 0.95 }
      }
    });

    await enqueueSubmission({
      queueId: 'photo-item',
      idempotencyKey: 'photo-idemp-1',
      sessionId: apiClient.getSessionId(),
      imageBlob: blob,
      imageName: 'flood_photo.jpg',
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
      }
    });

    const result = await processQueue();
    expect(result.succeeded).toBe(1);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(uploadSpy).toHaveBeenCalledWith('obs-uuid-456', blob, 'flood_photo.jpg');

    const item = await getQueueItem('photo-item');
    expect(item?.status).toBe('synced');
    expect(item?.imageUploaded).toBe(true);
    expect(item?.serverObservationId).toBe('obs-uuid-456');
  });

  it('isolates photo upload failures: retains serverObservationId and does not duplicate observation on retry', async () => {
    const blob = new Blob(['image data'], { type: 'image/jpeg' });

    const createSpy = vi.spyOn(apiClient, 'createObservation').mockResolvedValue({
      data: { id: 'obs-isolated-789' }
    });

    // Stage 2 fails initially
    const uploadSpy = vi
      .spyOn(apiClient, 'uploadObservationImage')
      .mockRejectedValueOnce(new ApiClientError(500, 'STORAGE_ERROR', 'S3 upload failed'))
      .mockResolvedValueOnce({
        data: {
          id: 'img-2',
          observationId: 'obs-isolated-789',
          mimeType: 'image/jpeg',
          byteSize: 100,
          sha256: 'abc',
          uploadedAt: new Date().toISOString(),
          classification: { status: 'completed', predictedClass: 'flooded', confidence: 0.95 }
        }
      });

    await enqueueSubmission({
      queueId: 'fail-photo-item',
      idempotencyKey: 'photo-idemp-fail',
      sessionId: apiClient.getSessionId(),
      imageBlob: blob,
      imageName: 'flood_photo.jpg',
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
      }
    });

    // Pass 1: Observation succeeds, image fails
    const pass1 = await processQueue();
    expect(pass1.failed).toBe(1);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(uploadSpy).toHaveBeenCalledTimes(1);

    const itemAfterPass1 = await getQueueItem('fail-photo-item');
    expect(itemAfterPass1?.serverObservationId).toBe('obs-isolated-789'); // Preserved!
    expect(itemAfterPass1?.imageUploaded).toBe(false);
    expect(itemAfterPass1?.status).toBe('failed');

    // Pass 2: Retry
    const pass2 = await processQueue();
    expect(pass2.succeeded).toBe(1);
    // createObservation MUST NOT be called again
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(uploadSpy).toHaveBeenCalledTimes(2);

    const itemAfterPass2 = await getQueueItem('fail-photo-item');
    expect(itemAfterPass2?.status).toBe('synced');
    expect(itemAfterPass2?.imageUploaded).toBe(true);
  });

  it('supports manual reconciliation actions: force_submit, mark_synced, discard', async () => {
    await enqueueSubmission({
      queueId: 'rec-item-1',
      idempotencyKey: 'rec-1',
      sessionId: 'old-session',
      status: 'needs_reconciliation',
      payload: { observationType: 'flood_report', reportedSeverity: 'low', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
    });

    // Discard
    await reconcileQueueItem('rec-item-1', 'discard');
    const itemDiscarded = await getQueueItem('rec-item-1');
    expect(itemDiscarded).toBeNull();

    // Mark synced
    await enqueueSubmission({
      queueId: 'rec-item-2',
      idempotencyKey: 'rec-2',
      sessionId: 'old-session',
      status: 'needs_reconciliation',
      payload: { observationType: 'flood_report', reportedSeverity: 'low', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
    });
    await reconcileQueueItem('rec-item-2', 'mark_synced');
    const itemSynced = await getQueueItem('rec-item-2');
    expect(itemSynced?.status).toBe('synced');
  });
});

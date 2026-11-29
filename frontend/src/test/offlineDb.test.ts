/**
 * CLIMORA Phase 2 — IndexedDB Storage Engine Tests
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  saveDraft,
  getDraft,
  deleteDraft,
  listDrafts,
  enqueueSubmission,
  getQueueItem,
  getQueueItemByIdempotencyKey,
  updateQueueItem,
  getPendingQueueItems,
  getQueueSummary,
  clearCompletedQueueItems,
  setMetadata,
  getMetadata,
  resetOfflineDbForTests,
  setMockDbInstanceForTests
} from '../storage/offlineDb';
import type { ReportDraft } from '../storage/offlineTypes';

describe('IndexedDB Offline Storage Engine (climora_offline_v1)', () => {
  beforeEach(async () => {
    await resetOfflineDbForTests();
  });

  describe('Drafts Store Operations', () => {
    it('saves, retrieves, lists, and deletes report drafts', async () => {
      const draft: ReportDraft = {
        draftId: 'test_modal_draft',
        formType: 'modal',
        observationType: 'flood_report',
        description: 'Water accumulation at JM Road',
        reportedSeverity: 'high',
        latitude: 18.5204,
        longitude: 73.8567,
        locationMethod: 'pin_drop',
        updatedAt: new Date().toISOString()
      };

      await saveDraft(draft);

      const retrieved = await getDraft('test_modal_draft');
      expect(retrieved).not.toBeNull();
      expect(retrieved?.description).toBe('Water accumulation at JM Road');
      expect(retrieved?.reportedSeverity).toBe('high');

      const allDrafts = await listDrafts();
      expect(allDrafts.length).toBe(1);
      expect(allDrafts[0].draftId).toBe('test_modal_draft');

      await deleteDraft('test_modal_draft');
      const afterDelete = await getDraft('test_modal_draft');
      expect(afterDelete).toBeNull();
    });

    it('persists optional image blob in draft', async () => {
      const blob = new Blob(['fake image bytes'], { type: 'image/jpeg' });
      const draft: ReportDraft = {
        draftId: 'test_image_draft',
        formType: 'page',
        observationType: 'water_level',
        description: 'Rising water level',
        reportedSeverity: 'moderate',
        latitude: 18.52,
        longitude: 73.85,
        locationMethod: 'gps',
        imageBlob: blob,
        imageName: 'test_photo.jpg',
        updatedAt: new Date().toISOString()
      };

      await saveDraft(draft);
      const retrieved = await getDraft('test_image_draft');
      expect(retrieved).not.toBeNull();
      expect(retrieved?.imageBlob).toBeDefined();
      expect(retrieved?.imageName).toBe('test_photo.jpg');
    });
  });

  describe('Submission Queue Store Operations', () => {
    it('enqueues item and generates queueId if not provided', async () => {
      const queued = await enqueueSubmission({
        idempotencyKey: 'idemp-key-001',
        sessionId: 'session-xyz',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'critical',
          description: 'Submerged bridge',
          observedAt: new Date().toISOString(),
          location: {
            latitude: 18.515,
            longitude: 73.852,
            method: 'gps'
          }
        }
      });

      expect(queued.queueId).toBeDefined();
      expect(queued.status).toBe('pending');
      expect(queued.retryCount).toBe(0);
      expect(queued.imageUploaded).toBe(false);

      const item = await getQueueItem(queued.queueId);
      expect(item).not.toBeNull();
      expect(item?.idempotencyKey).toBe('idemp-key-001');
    });

    it('retrieves queue item by idempotencyKey index', async () => {
      await enqueueSubmission({
        queueId: 'q-idx-1',
        idempotencyKey: 'stable-key-99',
        sessionId: 'sess-1',
        payload: {
          observationType: 'road_condition',
          reportedSeverity: 'moderate',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.5, longitude: 73.8, method: 'pin_drop' }
        }
      });

      const found = await getQueueItemByIdempotencyKey('stable-key-99');
      expect(found).not.toBeNull();
      expect(found?.queueId).toBe('q-idx-1');
    });

    it('updates queue item status, serverObservationId, and retryCount', async () => {
      const queued = await enqueueSubmission({
        idempotencyKey: 'update-key',
        sessionId: 'sess-u',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'low',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.5, longitude: 73.8, method: 'pin_drop' }
        }
      });

      const updated = await updateQueueItem(queued.queueId, {
        status: 'syncing',
        retryCount: 1,
        serverObservationId: 'srv-obs-123'
      });

      expect(updated?.status).toBe('syncing');
      expect(updated?.retryCount).toBe(1);
      expect(updated?.serverObservationId).toBe('srv-obs-123');

      const reFetched = await getQueueItem(queued.queueId);
      expect(reFetched?.serverObservationId).toBe('srv-obs-123');
    });

    it('computes accurate queue summary across statuses', async () => {
      await enqueueSubmission({
        queueId: 'q-1',
        idempotencyKey: 'k-1',
        sessionId: 's',
        status: 'pending',
        payload: { observationType: 'flood_report', reportedSeverity: 'low', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });
      await enqueueSubmission({
        queueId: 'q-2',
        idempotencyKey: 'k-2',
        sessionId: 's',
        status: 'failed',
        payload: { observationType: 'flood_report', reportedSeverity: 'low', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });
      await enqueueSubmission({
        queueId: 'q-3',
        idempotencyKey: 'k-3',
        sessionId: 's',
        status: 'synced',
        payload: { observationType: 'flood_report', reportedSeverity: 'low', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });
      await enqueueSubmission({
        queueId: 'q-4',
        idempotencyKey: 'k-4',
        sessionId: 's',
        status: 'needs_reconciliation',
        payload: { observationType: 'flood_report', reportedSeverity: 'low', observedAt: '', location: { latitude: 1, longitude: 1, method: 'gps' } }
      });

      const summary = await getQueueSummary();
      expect(summary.total).toBe(4);
      expect(summary.pending).toBe(1);
      expect(summary.failed).toBe(1);
      expect(summary.synced).toBe(1);
      expect(summary.needsReconciliation).toBe(1);

      const pendingList = await getPendingQueueItems();
      expect(pendingList.length).toBe(2); // 'pending' + 'failed'

      const clearedCount = await clearCompletedQueueItems();
      expect(clearedCount).toBe(1);

      const afterClearSummary = await getQueueSummary();
      expect(afterClearSummary.total).toBe(3);
      expect(afterClearSummary.synced).toBe(0);
    });
  });

  describe('Sync Metadata Store Operations', () => {
    it('sets and retrieves metadata key-values', async () => {
      await setMetadata('lastSyncTimestamp', '2026-11-07T12:00:00Z');
      const val = await getMetadata('lastSyncTimestamp');
      expect(val).toBe('2026-11-07T12:00:00Z');

      const nonExistent = await getMetadata('unknown_key');
      expect(nonExistent).toBeNull();
    });
  });

  describe('Transaction Durability & Quota Error Handling', () => {
    afterEach(() => {
      setMockDbInstanceForTests(null);
      vi.restoreAllMocks();
    });

    it('rejects enqueueSubmission when transaction aborts or exceeds quota', async () => {
      const mockDb: any = {
        _isMock: true,
        transaction: () => {
          const req: any = {};
          const tx: any = {
            objectStore: () => ({
              put: () => {
                setTimeout(() => {
                  const quotaErr = new Error('QuotaExceededError: Storage limit reached');
                  quotaErr.name = 'QuotaExceededError';
                  tx.error = quotaErr;
                  tx.onabort?.(new Event('abort'));
                }, 5);
                return req;
              }
            })
          };
          return tx;
        }
      };

      setMockDbInstanceForTests(mockDb);

      await expect(
        enqueueSubmission({
          idempotencyKey: 'idem-quota-err',
          sessionId: 'sess-1',
          payload: {
            observationType: 'flood_report',
            reportedSeverity: 'high',
            observedAt: new Date().toISOString(),
            location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
          }
        })
      ).rejects.toThrow();
    });

    it('rejects saveDraft when transaction fails', async () => {
      const mockDb: any = {
        _isMock: true,
        transaction: () => {
          const req: any = {};
          const tx: any = {
            objectStore: () => ({
              put: () => {
                setTimeout(() => {
                  tx.error = new Error('Disk write error');
                  tx.onerror?.(new Event('error'));
                }, 5);
                return req;
              }
            })
          };
          return tx;
        }
      };

      setMockDbInstanceForTests(mockDb);

      await expect(
        saveDraft({
          draftId: 'fail-draft',
          formType: 'modal',
          observationType: 'flood_report',
          description: 'fail',
          reportedSeverity: 'high',
          latitude: 18.52,
          longitude: 73.85,
          locationMethod: 'gps',
          updatedAt: new Date().toISOString()
        })
      ).rejects.toThrow();
    });
  });
});

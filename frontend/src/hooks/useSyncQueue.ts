/**
 * CLIMORA Sync Queue Hook
 * Phase 3B.1 — Reactive Queue State, Controls & Observability
 */

import { useState, useEffect, useCallback } from 'react';
import {
  getAllQueueItems,
  getQueueSummary,
  clearCompletedQueueItems
} from '../storage/offlineDb';
import type { QueuedSubmission, QueueSummary } from '../storage/offlineTypes';
import * as syncEngine from '../services/syncManager';

const EMPTY_SUMMARY: QueueSummary = {
  total: 0,
  pending: 0,
  syncing: 0,
  synced: 0,
  failed: 0,
  needsReconciliation: 0,
  retryExhausted: 0,
  photoPending: 0,
  lastSyncTime: null,
  syncPausedUntil: null
};

export interface SyncQueueState {
  queue: QueuedSubmission[];
  summary: QueueSummary;
  isSyncing: boolean;
  isOnline: boolean;
  syncPausedUntil: number | null;
  pendingCount: number;
  syncNow: () => Promise<void>;
  retryItem: (queueId: string) => Promise<void>;
  reconcileItem: (
    queueId: string,
    action: 'force_submit' | 'mark_synced' | 'discard' | 'complete_without_photo' | 'retry_photo'
  ) => Promise<void>;
  clearCompleted: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useSyncQueue(): SyncQueueState {
  const [queue, setQueue] = useState<QueuedSubmission[]>([]);
  const [summary, setSummary] = useState<QueueSummary>(EMPTY_SUMMARY);
  const [isSyncing, setIsSyncing] = useState<boolean>(() => syncEngine.isSyncInProgress());
  const [isOnline, setIsOnline] = useState<boolean>(() => syncEngine.isBrowserOnline());
  const [syncPausedUntil, setSyncPausedUntil] = useState<number | null>(() => syncEngine.getSyncPausedUntil());

  const refresh = useCallback(async () => {
    try {
      const [items, sum] = await Promise.all([
        getAllQueueItems(),
        getQueueSummary()
      ]);
      setQueue(items);
      setSummary({
        ...sum,
        syncPausedUntil: syncEngine.getSyncPausedUntil()
      });
      setIsSyncing(syncEngine.isSyncInProgress());
      setIsOnline(syncEngine.isBrowserOnline());
      setSyncPausedUntil(syncEngine.getSyncPausedUntil());
    } catch {
      // In-memory fallback handles edge cases
    }
  }, []);

  useEffect(() => {
    // Initial fetch
    refresh();

    // Subscribe to internal sync engine updates
    const unsubscribe = syncEngine.subscribeToSync(() => {
      refresh();
    });

    // Start auto sync on mount
    const cleanupAutoSync = syncEngine.initAutoSync();

    // Listen to online/offline state
    const handleOnline = () => {
      setIsOnline(true);
      refresh();
    };
    const handleOffline = () => {
      setIsOnline(false);
      refresh();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('climora:sync-updated', refresh);

    return () => {
      unsubscribe();
      cleanupAutoSync();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('climora:sync-updated', refresh);
    };
  }, [refresh]);

  const handleSyncNow = useCallback(async () => {
    await syncEngine.syncNow();
    await refresh();
  }, [refresh]);

  const handleRetryItem = useCallback(
    async (queueId: string) => {
      await syncEngine.manualRetryQueueItem(queueId);
      await refresh();
    },
    [refresh]
  );

  const handleReconcileItem = useCallback(
    async (
      queueId: string,
      action: 'force_submit' | 'mark_synced' | 'discard' | 'complete_without_photo' | 'retry_photo'
    ) => {
      await syncEngine.reconcileQueueItem(queueId, action);
      await refresh();
    },
    [refresh]
  );

  const handleClearCompleted = useCallback(async () => {
    await clearCompletedQueueItems();
    await refresh();
  }, [refresh]);

  return {
    queue,
    summary,
    isSyncing,
    isOnline,
    syncPausedUntil,
    pendingCount: summary.pending + summary.failed + summary.syncing,
    syncNow: handleSyncNow,
    retryItem: handleRetryItem,
    reconcileItem: handleReconcileItem,
    clearCompleted: handleClearCompleted,
    refresh
  };
}

/**
 * CLIMORA Native IndexedDB Engine
 * Phase 2 — Persistent Drafts, Submission Queue, and Sync Engine
 *
 * Implements pure browser native IndexedDB with zero external dependencies.
 * Database: 'climora_offline_v1'
 * Stores:
 *   - 'drafts' (keyPath: 'draftId')
 *   - 'submissionQueue' (keyPath: 'queueId', indexes: status, createdAt, idempotencyKey)
 *   - 'syncMetadata' (keyPath: 'key')
 */

import type { ReportDraft, QueuedSubmission, SyncMetadata, QueueSummary } from './offlineTypes';
import type { CreateObservationPayload } from '../api/types';
import { hasSessionIdentityChanged } from '../utils/session';

export const DB_NAME = 'climora_offline_v1';
export const DB_VERSION = 1;

export const STORE_DRAFTS = 'drafts';
export const STORE_QUEUE = 'submissionQueue';
export const STORE_METADATA = 'syncMetadata';

// In-memory fallback if IndexedDB is unavailable in the environment
const inMemoryDrafts = new Map<string, ReportDraft>();
const inMemoryQueue = new Map<string, QueuedSubmission>();
const inMemoryMetadata = new Map<string, SyncMetadata>();

let dbInstance: IDBDatabase | null = null;
let lastOpenSucceeded: boolean | null = null;

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    return false;
  }
}

export function isDurableStorageActive(): boolean {
  if (lastOpenSucceeded !== null) return lastOpenSucceeded;
  if (!isIndexedDbAvailable()) return false;
  return true;
}

export function setDurableStorageStateForTests(active: boolean | null): void {
  lastOpenSucceeded = active;
}

export function setMockDbInstanceForTests(db: any): void {
  dbInstance = db;
  lastOpenSucceeded = db !== null;
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Open or initialize the IndexedDB instance
 */
export async function openDb(): Promise<IDBDatabase | null> {
  if (dbInstance) {
    try {
      // Test if connection is still usable
      dbInstance.transaction(STORE_DRAFTS, 'readonly');
      return dbInstance;
    } catch {
      if ((dbInstance as any)._isMock) {
        return dbInstance;
      }
      dbInstance = null;
    }
  }

  if (!isIndexedDbAvailable()) {
    return null;
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // 1. Drafts store
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: 'draftId' });
        }

        // 2. Submission queue store with indexes
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          const queueStore = db.createObjectStore(STORE_QUEUE, { keyPath: 'queueId' });
          queueStore.createIndex('status', 'status', { unique: false });
          queueStore.createIndex('createdAt', 'createdAt', { unique: false });
          queueStore.createIndex('idempotencyKey', 'idempotencyKey', { unique: true });
        }

        // 3. Sync metadata store
        if (!db.objectStoreNames.contains(STORE_METADATA)) {
          db.createObjectStore(STORE_METADATA, { keyPath: 'key' });
        }
      };

      request.onsuccess = (event) => {
        dbInstance = (event.target as IDBOpenDBRequest).result;
        lastOpenSucceeded = true;
        dbInstance.onversionchange = () => {
          dbInstance?.close();
          dbInstance = null;
          lastOpenSucceeded = false;
        };
        resolve(dbInstance);
      };

      request.onerror = () => {
        console.warn('IndexedDB open error, falling back to in-memory store:', request.error);
        lastOpenSucceeded = false;
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('IndexedDB database open blocked by another tab');
      };
    } catch (err) {
      console.warn('IndexedDB initialization failed, falling back to in-memory store:', err);
      lastOpenSucceeded = false;
      resolve(null);
    }
  });
}

// ==========================================
// DRAFTS OPERATIONS
// ==========================================

export async function saveDraft(draft: ReportDraft): Promise<void> {
  const db = await openDb();
  if (!db) {
    inMemoryDrafts.set(draft.draftId, { ...draft });
    return;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      const store = tx.objectStore(STORE_DRAFTS);
      const req = store.put(draft);
      let reqErr: any = null;
      req.onerror = () => {
        reqErr = req.error;
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || reqErr || new Error('IndexedDB transaction failed during saveDraft'));
      tx.onabort = () => reject(tx.error || reqErr || new Error('IndexedDB transaction aborted during saveDraft'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function getDraft(draftId: string): Promise<ReportDraft | null> {
  const db = await openDb();
  if (!db) {
    return inMemoryDrafts.get(draftId) || null;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const store = tx.objectStore(STORE_DRAFTS);
      const req = store.get(draftId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    } catch (err) {
      resolve(inMemoryDrafts.get(draftId) || null);
    }
  });
}

export async function deleteDraft(draftId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    inMemoryDrafts.delete(draftId);
    return;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      const store = tx.objectStore(STORE_DRAFTS);
      const req = store.delete(draftId);
      let reqErr: any = null;
      req.onerror = () => {
        reqErr = req.error;
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || reqErr || new Error('IndexedDB transaction failed during deleteDraft'));
      tx.onabort = () => reject(tx.error || reqErr || new Error('IndexedDB transaction aborted during deleteDraft'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function listDrafts(): Promise<ReportDraft[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(inMemoryDrafts.values());
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const store = tx.objectStore(STORE_DRAFTS);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    } catch (err) {
      resolve(Array.from(inMemoryDrafts.values()));
    }
  });
}

// ==========================================
// SUBMISSION QUEUE OPERATIONS
// ==========================================

export async function enqueueSubmission(
  item: Omit<QueuedSubmission, 'queueId' | 'status' | 'retryCount' | 'imageUploaded' | 'createdAt'> &
    Partial<Pick<QueuedSubmission, 'queueId' | 'status' | 'retryCount' | 'imageUploaded' | 'createdAt'>>
): Promise<QueuedSubmission> {
  const fullItem: QueuedSubmission = {
    queueId: item.queueId || generateUUID(),
    idempotencyKey: item.idempotencyKey,
    sessionId: item.sessionId,
    sessionInstanceId: item.sessionInstanceId,
    payload: item.payload,
    imageBlob: item.imageBlob || null,
    imageName: item.imageName || null,
    status: item.status || 'pending',
    serverObservationId: item.serverObservationId || null,
    imageUploaded: item.imageUploaded ?? false,
    currentStage: item.currentStage || (item.serverObservationId ? 'stage2_upload' : 'stage1_create'),
    stage1DispatchedAt: item.stage1DispatchedAt || null,
    stage2DispatchedAt: item.stage2DispatchedAt || null,
    syncRunnerId: item.syncRunnerId || null,
    retryExhausted: item.retryExhausted ?? false,
    photoAuthorizationFailed: item.photoAuthorizationFailed ?? false,
    photoCompletedWithoutUpload: item.photoCompletedWithoutUpload ?? false,
    retryCount: item.retryCount ?? 0,
    lastAttemptAt: item.lastAttemptAt || null,
    lastError: item.lastError || null,
    reconciliationReason: item.reconciliationReason || null,
    createdAt: item.createdAt || new Date().toISOString()
  };

  const db = await openDb();
  if (!db) {
    inMemoryQueue.set(fullItem.queueId, fullItem);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('climora:sync-updated'));
    }
    return fullItem;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_QUEUE);
      const req = store.put(fullItem);
      let reqErr: any = null;
      req.onerror = () => {
        reqErr = req.error;
      };
      tx.oncomplete = () => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('climora:sync-updated'));
        }
        resolve(fullItem);
      };
      tx.onerror = () => reject(tx.error || reqErr || new Error('IndexedDB transaction failed during enqueueSubmission'));
      tx.onabort = () => reject(tx.error || reqErr || new Error('IndexedDB transaction aborted during enqueueSubmission'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function getQueueItem(queueId: string): Promise<QueuedSubmission | null> {
  const db = await openDb();
  if (!db) {
    return inMemoryQueue.get(queueId) || null;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const store = tx.objectStore(STORE_QUEUE);
      const req = store.get(queueId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    } catch (err) {
      resolve(inMemoryQueue.get(queueId) || null);
    }
  });
}

export async function getQueueItemByIdempotencyKey(idempotencyKey: string): Promise<QueuedSubmission | null> {
  const db = await openDb();
  if (!db) {
    for (const item of inMemoryQueue.values()) {
      if (item.idempotencyKey === idempotencyKey) return item;
    }
    return null;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const store = tx.objectStore(STORE_QUEUE);
      const index = store.index('idempotencyKey');
      const req = index.get(idempotencyKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    } catch (err) {
      for (const item of inMemoryQueue.values()) {
        if (item.idempotencyKey === idempotencyKey) return resolve(item);
      }
      resolve(null);
    }
  });
}

export async function updateQueueItem(
  queueId: string,
  updates: Partial<QueuedSubmission>
): Promise<QueuedSubmission | null> {
  const existing = await getQueueItem(queueId);
  if (!existing) {
    return null;
  }

  const updated: QueuedSubmission = {
    ...existing,
    ...updates,
    queueId: existing.queueId // enforce immutable queueId
  };

  const db = await openDb();
  if (!db) {
    inMemoryQueue.set(queueId, updated);
    return updated;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_QUEUE);
      const req = store.put(updated);
      let reqErr: any = null;
      req.onerror = () => {
        reqErr = req.error;
      };
      tx.oncomplete = () => resolve(updated);
      tx.onerror = () => reject(tx.error || reqErr || new Error('IndexedDB transaction failed during updateQueueItem'));
      tx.onabort = () => reject(tx.error || reqErr || new Error('IndexedDB transaction aborted during updateQueueItem'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function deleteQueueItem(queueId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    inMemoryQueue.delete(queueId);
    return;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_QUEUE);
      const req = store.delete(queueId);
      let reqErr: any = null;
      req.onerror = () => {
        reqErr = req.error;
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || reqErr || new Error('IndexedDB transaction failed during deleteQueueItem'));
      tx.onabort = () => reject(tx.error || reqErr || new Error('IndexedDB transaction aborted during deleteQueueItem'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function getAllQueueItems(): Promise<QueuedSubmission[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(inMemoryQueue.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const store = tx.objectStore(STORE_QUEUE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items: QueuedSubmission[] = req.result || [];
        items.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    } catch (err) {
      const items = Array.from(inMemoryQueue.values()).sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      resolve(items);
    }
  });
}

export async function getPendingQueueItems(): Promise<QueuedSubmission[]> {
  const all = await getAllQueueItems();
  return all.filter((item) => item.status === 'pending' || item.status === 'failed');
}

export async function enqueueAttachmentTask(params: {
  serverObservationId: string;
  imageBlob: Blob;
  imageName?: string;
  sessionId: string;
  sessionInstanceId?: string;
  payload: CreateObservationPayload;
}): Promise<QueuedSubmission> {
  return enqueueSubmission({
    queueId: generateUUID(),
    idempotencyKey: generateUUID(),
    sessionId: params.sessionId,
    sessionInstanceId: params.sessionInstanceId,
    payload: params.payload,
    imageBlob: params.imageBlob,
    imageName: params.imageName || 'observation_photo.jpg',
    serverObservationId: params.serverObservationId,
    imageUploaded: false,
    currentStage: 'stage2_upload',
    status: 'pending',
    retryCount: 0,
    lastError: 'Observation accepted by server; photo attachment pending upload'
  });
}

/**
 * Stage-aware interrupted sync recovery (P0).
 * Handles queue items stranded in status: 'syncing' after reload, tab closure, or crash.
 */
export async function recoverInterruptedSyncingItems(): Promise<number> {
  const all = await getAllQueueItems();
  const interrupted = all.filter((item) => item.status === 'syncing');
  if (interrupted.length === 0) return 0;

  let recoveredCount = 0;
  for (const item of interrupted) {
    if (item.serverObservationId) {
      // Case C: Observation creation succeeded! Only Stage 2 was interrupted.
      // Resume Stage 2 only. Never recreate the observation.
      await updateQueueItem(item.queueId, {
        status: 'pending',
        currentStage: 'stage2_upload',
        stage2DispatchedAt: null,
        syncRunnerId: null,
        lastError: 'Resuming previously interrupted photo attachment upload'
      });
      recoveredCount++;
    } else if (!item.stage1DispatchedAt) {
      // Case A: Observation submission was never dispatched to the server network.
      // Completely safe to restore to pending.
      await updateQueueItem(item.queueId, {
        status: 'pending',
        currentStage: 'stage1_create',
        syncRunnerId: null
      });
      recoveredCount++;
    } else {
      // Case B: Observation request was dispatched, but response was never received or persisted.
      // Treat outcome as uncertain.
      const sessionRotated = hasSessionIdentityChanged(item.sessionInstanceId);
      if (sessionRotated) {
        // Session identity rotated while outcome is uncertain: do NOT replay under new identity!
        await updateQueueItem(item.queueId, {
          status: 'needs_reconciliation',
          syncRunnerId: null,
          reconciliationReason:
            'Session identity changed after an interrupted in-flight attempt. Outcome on server is uncertain; manual reconciliation required.'
        });
      } else {
        // Same session is still valid. Safe to resume pending using original idempotency key.
        await updateQueueItem(item.queueId, {
          status: 'pending',
          currentStage: 'stage1_create',
          syncRunnerId: null,
          lastError: 'Resuming previously interrupted in-flight submission under valid session'
        });
      }
      recoveredCount++;
    }
  }

  if (recoveredCount > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('climora:sync-updated'));
  }
  return recoveredCount;
}

/**
 * Safe Storage Retention: Prunes binary photo Blobs from confirmed uploaded records (P2).
 * Never touches pending, failed, or uncertain items. Preserves all observation metadata.
 */
export async function pruneCompletedSyncedBlobs(maxAgeMs = 48 * 60 * 60 * 1000): Promise<number> {
  const all = await getAllQueueItems();
  const now = Date.now();
  let prunedCount = 0;

  for (const item of all) {
    if (
      item.status === 'synced' &&
      item.imageUploaded === true &&
      item.imageBlob &&
      now - new Date(item.createdAt).getTime() > maxAgeMs
    ) {
      await updateQueueItem(item.queueId, {
        imageBlob: null
      });
      prunedCount++;
    }
  }

  return prunedCount;
}

export async function getQueueSummary(): Promise<QueueSummary> {
  const all = await getAllQueueItems();
  const summary: QueueSummary = {
    total: all.length,
    pending: 0,
    syncing: 0,
    synced: 0,
    failed: 0,
    needsReconciliation: 0,
    retryExhausted: 0,
    photoPending: 0
  };

  for (const item of all) {
    if (item.status === 'pending') summary.pending++;
    else if (item.status === 'syncing') summary.syncing++;
    else if (item.status === 'synced') summary.synced++;
    else if (item.status === 'failed') summary.failed++;
    else if (item.status === 'needs_reconciliation') summary.needsReconciliation++;

    if (item.retryExhausted) summary.retryExhausted++;
    if (item.serverObservationId && item.imageBlob && !item.imageUploaded && !item.photoCompletedWithoutUpload) {
      summary.photoPending++;
    }
  }

  return summary;
}

export async function clearCompletedQueueItems(): Promise<number> {
  const all = await getAllQueueItems();
  const completed = all.filter((item) => item.status === 'synced');
  for (const item of completed) {
    await deleteQueueItem(item.queueId);
  }
  return completed.length;
}

// ==========================================
// METADATA OPERATIONS
// ==========================================

export async function setMetadata(key: string, value: any): Promise<void> {
  const record: SyncMetadata = {
    key,
    value,
    updatedAt: new Date().toISOString()
  };

  const db = await openDb();
  if (!db) {
    inMemoryMetadata.set(key, record);
    return;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_METADATA, 'readwrite');
      const store = tx.objectStore(STORE_METADATA);
      const req = store.put(record);
      let reqErr: any = null;
      req.onerror = () => {
        reqErr = req.error;
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || reqErr || new Error('IndexedDB transaction failed during setMetadata'));
      tx.onabort = () => reject(tx.error || reqErr || new Error('IndexedDB transaction aborted during setMetadata'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function getMetadata(key: string): Promise<any> {
  const db = await openDb();
  if (!db) {
    return inMemoryMetadata.get(key)?.value ?? null;
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_METADATA, 'readonly');
      const store = tx.objectStore(STORE_METADATA);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error);
    } catch (err) {
      resolve(inMemoryMetadata.get(key)?.value ?? null);
    }
  });
}

// ==========================================
// ATOMIC SYNC LEASE OPERATIONS (P1)
// ==========================================

export interface SyncLeaseRecord {
  ownerId: string | null;
  expiresAt: number;
}

export const SYNC_LEASE_KEY = 'sync_lease';

/**
 * Atomically acquires or renews a cross-tab sync lease in a single readwrite transaction.
 * Returns true if acquired, false if held by another active runner.
 */
export async function acquireAtomicSyncLease(ownerId: string, ttlMs: number): Promise<boolean> {
  const now = Date.now();
  const db = await openDb();

  if (!db) {
    const existing = inMemoryMetadata.get(SYNC_LEASE_KEY)?.value as SyncLeaseRecord | undefined;
    if (existing && existing.expiresAt > now && existing.ownerId && existing.ownerId !== ownerId) {
      return false;
    }
    inMemoryMetadata.set(SYNC_LEASE_KEY, {
      key: SYNC_LEASE_KEY,
      value: { ownerId, expiresAt: now + ttlMs },
      updatedAt: new Date().toISOString()
    });
    return true;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_METADATA, 'readwrite');
      const store = tx.objectStore(STORE_METADATA);
      const getReq = store.get(SYNC_LEASE_KEY);
      let acquired = false;

      getReq.onsuccess = () => {
        const existing = getReq.result?.value as SyncLeaseRecord | undefined;
        if (existing && existing.expiresAt > now && existing.ownerId && existing.ownerId !== ownerId) {
          acquired = false;
          return;
        }

        acquired = true;
        store.put({
          key: SYNC_LEASE_KEY,
          value: { ownerId, expiresAt: now + ttlMs },
          updatedAt: new Date().toISOString()
        });
      };

      tx.oncomplete = () => resolve(acquired);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Atomically renews a sync lease if and only if it is currently owned by ownerId.
 * Returns true if renewed, false if lease was stolen, expired, or unowned.
 */
export async function renewAtomicSyncLease(ownerId: string, ttlMs: number): Promise<boolean> {
  const now = Date.now();
  const db = await openDb();

  if (!db) {
    const existing = inMemoryMetadata.get(SYNC_LEASE_KEY)?.value as SyncLeaseRecord | undefined;
    if (existing && existing.ownerId === ownerId) {
      inMemoryMetadata.set(SYNC_LEASE_KEY, {
        key: SYNC_LEASE_KEY,
        value: { ownerId, expiresAt: now + ttlMs },
        updatedAt: new Date().toISOString()
      });
      return true;
    }
    return false;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_METADATA, 'readwrite');
      const store = tx.objectStore(STORE_METADATA);
      const getReq = store.get(SYNC_LEASE_KEY);
      let renewed = false;

      getReq.onsuccess = () => {
        const existing = getReq.result?.value as SyncLeaseRecord | undefined;
        if (existing && existing.ownerId === ownerId) {
          renewed = true;
          store.put({
            key: SYNC_LEASE_KEY,
            value: { ownerId, expiresAt: now + ttlMs },
            updatedAt: new Date().toISOString()
          });
        } else {
          renewed = false;
        }
      };

      tx.oncomplete = () => resolve(renewed);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Atomically releases a sync lease if owned by ownerId.
 */
export async function releaseAtomicSyncLease(ownerId: string): Promise<void> {
  const db = await openDb();

  if (!db) {
    const existing = inMemoryMetadata.get(SYNC_LEASE_KEY)?.value as SyncLeaseRecord | undefined;
    if (existing && existing.ownerId === ownerId) {
      inMemoryMetadata.set(SYNC_LEASE_KEY, {
        key: SYNC_LEASE_KEY,
        value: { ownerId: null, expiresAt: 0 },
        updatedAt: new Date().toISOString()
      });
    }
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_METADATA, 'readwrite');
      const store = tx.objectStore(STORE_METADATA);
      const getReq = store.get(SYNC_LEASE_KEY);

      getReq.onsuccess = () => {
        const existing = getReq.result?.value as SyncLeaseRecord | undefined;
        if (existing && existing.ownerId === ownerId) {
          store.put({
            key: SYNC_LEASE_KEY,
            value: { ownerId: null, expiresAt: 0 },
            updatedAt: new Date().toISOString()
          });
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Reads current sync lease for diagnostics or testing.
 */
export async function getAtomicSyncLease(): Promise<SyncLeaseRecord | null> {
  const record = await getMetadata(SYNC_LEASE_KEY);
  return record || null;
}

/**
 * Test helper to reset database state between tests
 */
export async function resetOfflineDbForTests(): Promise<void> {
  inMemoryDrafts.clear();
  inMemoryQueue.clear();
  inMemoryMetadata.clear();

  if (dbInstance) {
    try {
      const tx = dbInstance.transaction([STORE_DRAFTS, STORE_QUEUE, STORE_METADATA], 'readwrite');
      tx.objectStore(STORE_DRAFTS).clear();
      tx.objectStore(STORE_QUEUE).clear();
      tx.objectStore(STORE_METADATA).clear();
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignored
    }
  }
}

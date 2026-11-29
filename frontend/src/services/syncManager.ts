/**
 * CLIMORA Offline Synchronization Engine
 * Phase 3B.1 — Foreground Sync Reliability Hardening
 *
 * Enforces:
 *   - Cross-tab mutual exclusion via Web Locks API (navigator.locks) with atomic IDB lease fallback
 *   - Safe interrupted-sync recovery (Case A un-dispatched, Case B uncertain/fenced, Case C photo-only)
 *   - Sequential queue processing (FIFO) with conservative request spacing (>=2100ms)
 *   - Bounded automatic retry policy (MAX_SYNC_RETRIES = 5) with dead-letter preservation
 *   - Stage 2 photo authorization-failure handling (HTTP 403 session lockout protection)
 *   - Manual retry pathway with strict idempotency and session safeguards
 *   - Zero database modifications or direct PostgreSQL access
 */

import { apiClient, ApiClientError } from '../api/client';
import { getSessionInstanceId, hasSessionIdentityChanged } from '../utils/session';
import {
  getAllQueueItems,
  getQueueItem,
  updateQueueItem,
  deleteQueueItem,
  setMetadata,
  acquireAtomicSyncLease,
  renewAtomicSyncLease,
  releaseAtomicSyncLease,
  recoverInterruptedSyncingItems,
  pruneCompletedSyncedBlobs
} from '../storage/offlineDb';
import type { QueueItemStatus } from '../storage/offlineTypes';

export const MIN_INTER_REQUEST_DELAY_MS = 2100; // >= 2.1s inter-request delay to strictly satisfy 30 req/min rate limit
export const MAX_SYNC_RETRIES = 5; // Automatic retry ceiling before moving to manual retry requirement
export const SYNC_LOCK_NAME = 'climora_sync_runner';
export const SYNC_LEASE_METADATA_KEY = 'sync_lease';
export const LEASE_TTL_MS = 45000;
export const LEASE_HEARTBEAT_INTERVAL_MS = 12000; // Background renewal interval (< 45s TTL)

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// Unique runner ID for this browser tab/process instance
export const TAB_RUNNER_ID = generateUUID();

let configuredInterRequestDelayMs = MIN_INTER_REQUEST_DELAY_MS;

type SyncEventListener = () => void;
const listeners = new Set<SyncEventListener>();

let isSyncRunning = false;
let syncPausedUntil: number | null = null;
let autoSyncInitialized = false;
let activeLockMode: 'web_locks' | 'idb_lease' | 'none' = 'none';
let isIdbLeaseLost = false;
let isHeartbeatRenewing = false;
let heartbeatTimerId: any = null;

export function getActiveLockMode(): 'web_locks' | 'idb_lease' | 'none' {
  return activeLockMode;
}

export function isLeaseLost(): boolean {
  return isIdbLeaseLost;
}

export function isHeartbeatActive(): boolean {
  return heartbeatTimerId !== null;
}

/**
 * Starts background lease renewal for IndexedDB fallback mode (P1).
 * Renews the lease every LEASE_HEARTBEAT_INTERVAL_MS (12s) to maintain ownership
 * throughout long-running network operations that exceed LEASE_TTL_MS (45s).
 * If renewal fails, sets isIdbLeaseLost = true to halt the runner.
 */
export function startIdbLeaseHeartbeat(): () => void {
  isIdbLeaseLost = false;
  isHeartbeatRenewing = false;

  const intervalId = setInterval(async () => {
    // Avoid concurrent overlapping renewals
    if (isHeartbeatRenewing || isIdbLeaseLost) return;
    isHeartbeatRenewing = true;
    try {
      const renewed = await renewAtomicSyncLease(TAB_RUNNER_ID, LEASE_TTL_MS);
      if (!renewed) {
        isIdbLeaseLost = true;
        console.warn(`[IDB Heartbeat] Runner ${TAB_RUNNER_ID} lost lease ownership during background renewal.`);
      }
    } catch (err) {
      isIdbLeaseLost = true;
      console.warn(`[IDB Heartbeat] Runner ${TAB_RUNNER_ID} encountered error during lease renewal:`, err);
    } finally {
      isHeartbeatRenewing = false;
    }
  }, LEASE_HEARTBEAT_INTERVAL_MS);

  heartbeatTimerId = intervalId;

  return () => {
    clearInterval(intervalId);
    if (heartbeatTimerId === intervalId) {
      heartbeatTimerId = null;
    }
    isHeartbeatRenewing = false;
  };
}

export function setSyncThrottleDelay(ms: number): void {
  configuredInterRequestDelayMs = ms;
}

export function resetSyncThrottleDelay(): void {
  configuredInterRequestDelayMs = MIN_INTER_REQUEST_DELAY_MS;
}

export function resetSyncStateForTests(): void {
  isSyncRunning = false;
  syncPausedUntil = null;
  autoSyncInitialized = false;
  activeLockMode = 'none';
  isIdbLeaseLost = false;
  isHeartbeatRenewing = false;
  if (heartbeatTimerId) {
    clearInterval(heartbeatTimerId);
    heartbeatTimerId = null;
  }
  configuredInterRequestDelayMs = MIN_INTER_REQUEST_DELAY_MS;
}

export function subscribeToSync(listener: SyncEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch (e) {
      console.warn('Sync listener error:', e);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('climora:sync-updated'));
  }
}

/**
 * Sleep helper for throttling
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Check if the browser is currently online
 */
export function isBrowserOnline(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export function isSyncInProgress(): boolean {
  return isSyncRunning;
}

export function getSyncPausedUntil(): number | null {
  return syncPausedUntil;
}

/**
 * Cross-tab mutual exclusion wrapper (P0/P1).
 * Uses navigator.locks.request with { ifAvailable: true }.
 * Falls back to atomic IndexedDB metadata lease when Web Locks API is unavailable.
 */
async function acquireCrossTabLock<T>(
  task: () => Promise<T>
): Promise<T | { lockContended: true }> {
  // 1. Primary: Native Web Locks API
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    try {
      return await navigator.locks.request(SYNC_LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          return { lockContended: true } as any;
        }
        activeLockMode = 'web_locks';
        try {
          return await task();
        } finally {
          activeLockMode = 'none';
        }
      });
    } catch (lockErr) {
      console.warn('Web Locks request failed, falling back to IDB lease:', lockErr);
    }
  }

  // 2. Fallback: Atomic IDB metadata lease with owner, expiration, and active heartbeat
  const acquired = await acquireAtomicSyncLease(TAB_RUNNER_ID, LEASE_TTL_MS);
  if (!acquired) {
    return { lockContended: true };
  }

  activeLockMode = 'idb_lease';
  const stopHeartbeat = startIdbLeaseHeartbeat();

  try {
    return await task();
  } finally {
    stopHeartbeat();
    try {
      // Do not release lease if another tab took over ownership
      if (!isIdbLeaseLost) {
        await releaseAtomicSyncLease(TAB_RUNNER_ID);
      }
    } catch {
      // Ignored
    }
    activeLockMode = 'none';
    isIdbLeaseLost = false;
  }
}

/**
 * Core sequential sync processor.
 * Protected by in-tab mutex and cross-tab Web Locks / lease mutual exclusion.
 */
export async function processQueue(): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
  paused: boolean;
  lockContended?: boolean;
}> {
  if (isSyncRunning) {
    return { processed: 0, succeeded: 0, failed: 0, paused: false };
  }

  if (!isBrowserOnline()) {
    return { processed: 0, succeeded: 0, failed: 0, paused: false };
  }

  // Check if paused due to HTTP 429
  if (syncPausedUntil && Date.now() < syncPausedUntil) {
    return { processed: 0, succeeded: 0, failed: 0, paused: true };
  }
  syncPausedUntil = null;

  // Immediately engage synchronous in-tab lock to prevent re-entrant calls within the same tick
  isSyncRunning = true;
  notifyListeners();

  try {
    // Execute inside cross-tab mutual exclusion
    const lockResult = await acquireCrossTabLock(async () => {
      return await executeQueueProcessing();
    });

    if (
      lockResult &&
      typeof lockResult === 'object' &&
      'lockContended' in lockResult &&
      (lockResult as any).lockContended
    ) {
      return { processed: 0, succeeded: 0, failed: 0, paused: false, lockContended: true };
    }

    return lockResult as {
      processed: number;
      succeeded: number;
      failed: number;
      paused: boolean;
    };
  } finally {
    isSyncRunning = false;
    notifyListeners();
  }
}

/**
 * Inner queue processing loop executed once cross-tab lock is established.
 */
async function executeQueueProcessing(): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
  paused: boolean;
}> {
  // P0: First recover any items stranded in status 'syncing' from interrupted runs
  try {
    await recoverInterruptedSyncingItems();
  } catch (recErr) {
    console.warn('Interrupted sync recovery warning:', recErr);
  }

  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let paused = false;

  const allItems = await getAllQueueItems();
  // Candidate items: 'pending' or non-permanent, non-exhausted 'failed'
  const candidateItems = allItems.filter(
    (item) =>
      item.status === 'pending' ||
      (item.status === 'failed' &&
        !item.retryExhausted &&
        !item.lastError?.startsWith('Permanent error'))
  );

  for (const item of candidateItems) {
    if (!isBrowserOnline()) {
      break;
    }

    if (syncPausedUntil && Date.now() < syncPausedUntil) {
      paused = true;
      break;
    }

    // Heartbeat & Mutual Exclusion Check (P1):
    // If operating under IDB fallback lease, verify lease was not lost during background renewal
    // and confirm/renew lease ownership before processing item
    if (activeLockMode === 'idb_lease') {
      if (isIdbLeaseLost) {
        console.warn(`Sync runner ${TAB_RUNNER_ID} lost IDB lease ownership. Halting queue processing.`);
        break;
      }
      const renewed = await renewAtomicSyncLease(TAB_RUNNER_ID, LEASE_TTL_MS);
      if (!renewed) {
        isIdbLeaseLost = true;
        console.warn(`Sync runner ${TAB_RUNNER_ID} lost IDB lease ownership. Halting queue processing.`);
        break;
      }
    }

    // Exponential backoff check for previously failed items
    if (
      item.status === 'failed' &&
      item.lastAttemptAt &&
      item.retryCount > 0 &&
      configuredInterRequestDelayMs >= 1000
    ) {
      const backoffMs = Math.min(
        60000,
        configuredInterRequestDelayMs * Math.pow(2, Math.min(item.retryCount, 5))
      );
      const elapsedMs = Date.now() - new Date(item.lastAttemptAt).getTime();
      if (elapsedMs < backoffMs) {
        // Skip item until backoff window has elapsed
        continue;
      }
    }

    processed++;

    // ==============================================================
    // GUARD: Session identity change & unconfirmed replay check
    // ==============================================================
    const currentSessionId = apiClient.getSessionId();
    const isSessionRotated =
      (item.sessionInstanceId && hasSessionIdentityChanged(item.sessionInstanceId)) ||
      (item.sessionId && currentSessionId && item.sessionId !== currentSessionId);

    if (item.retryCount > 0 && !item.serverObservationId && isSessionRotated) {
      // The previous attempt was in-flight and may have committed under the old session.
      // Retrying under the new session would not match the server unique index (source_id, reporter_ref, idempotency_key).
      // Safely move item to 'needs_reconciliation' to prevent accidental duplicate submission.
      await updateQueueItem(item.queueId, {
        status: 'needs_reconciliation',
        reconciliationReason:
          'Session identity changed. Session identity renewed after an unconfirmed submission attempt. Outcome on server is uncertain; manual reconciliation required.'
      });
      failed++;
      notifyListeners();
      continue;
    }

    // ==============================================================
    // STAGE 1: Submit Observation (if not already created on server)
    // ==============================================================
    let serverObsId = item.serverObservationId;

    if (!serverObsId) {
      if (activeLockMode === 'idb_lease' && isIdbLeaseLost) {
        console.warn(`Sync runner ${TAB_RUNNER_ID} lost lease before Stage 1 dispatch. Halting.`);
        break;
      }

      // Mark as syncing with stage-aware dispatched markers
      await updateQueueItem(item.queueId, {
        status: 'syncing',
        currentStage: 'stage1_create',
        stage1DispatchedAt: new Date().toISOString(),
        syncRunnerId: TAB_RUNNER_ID,
        lastAttemptAt: new Date().toISOString()
      });
      notifyListeners();

      try {
        const res = await apiClient.createObservation(item.payload, {
          idempotencyKey: item.idempotencyKey,
          sessionId: item.sessionId || currentSessionId
        });

        serverObsId = res.data?.id || (res.data as any)?.observationId;
        if (serverObsId) {
          await updateQueueItem(item.queueId, {
            serverObservationId: serverObsId,
            stage1DispatchedAt: null,
            currentStage: item.imageBlob ? 'stage2_upload' : null,
            lastError: null
          });
        }
      } catch (err: any) {
        failed++;
        let errorMessage = err.message || 'Submission failed';
        let newStatus: QueueItemStatus = 'failed';
        const nextRetryCount = item.retryCount + 1;
        const isExhausted = nextRetryCount >= MAX_SYNC_RETRIES;

        if (err instanceof ApiClientError) {
          errorMessage = `[${err.code}] ${err.message}`;

          if (err.status === 429) {
            // Rate limit encountered: inspect details or Retry-After
            let retryAfterSeconds = 60;
            if (err.details && typeof err.details === 'object' && (err.details as any).resetAt) {
              const diffMs = new Date((err.details as any).resetAt).getTime() - Date.now();
              if (diffMs > 0) retryAfterSeconds = Math.ceil(diffMs / 1000);
            }
            syncPausedUntil = Date.now() + retryAfterSeconds * 1000;
            paused = true;
            await updateQueueItem(item.queueId, {
              status: 'pending',
              stage1DispatchedAt: null,
              syncRunnerId: null,
              lastError: `Rate limit encountered (HTTP 429). Pausing queue for ${retryAfterSeconds}s.`
            });
            notifyListeners();
            break;
          }

          if (err.status === 409) {
            // Idempotency key reused with mismatched payload
            newStatus = 'needs_reconciliation';
            errorMessage =
              'Payload conflict on server (HTTP 409). Request payload differs from prior submission with this key.';
          } else if (err.status === 400 || err.status === 403) {
            // Permanent client errors: schema violation, invalid coordinates, forbidden
            newStatus = 'failed';
            errorMessage = `Permanent error (HTTP ${err.status}): ${err.message}. Automatic retry aborted.`;
          }
        }

        if (newStatus === 'failed' && isExhausted) {
          errorMessage = `Automatic retry limit reached (${MAX_SYNC_RETRIES} attempts). ${errorMessage}. Tap Retry to attempt again.`;
        }

        await updateQueueItem(item.queueId, {
          status: newStatus,
          retryCount: nextRetryCount,
          retryExhausted: newStatus === 'failed' ? isExhausted : false,
          stage1DispatchedAt: null,
          syncRunnerId: null,
          lastError: errorMessage
        });
        notifyListeners();

        // Wait before processing next item to avoid rapid error loops
        await sleep(configuredInterRequestDelayMs);
        continue;
      }

      // Wait inter-request throttle delay before possible Stage 2
      await sleep(configuredInterRequestDelayMs);
    }

    // ==============================================================
    // STAGE 2: Upload Photo Attachment (if present and not uploaded)
    // ==============================================================
    if (
      serverObsId &&
      item.imageBlob &&
      !item.imageUploaded &&
      !item.photoCompletedWithoutUpload
    ) {
      if (activeLockMode === 'idb_lease' && isIdbLeaseLost) {
        console.warn(`Sync runner ${TAB_RUNNER_ID} lost lease before Stage 2 dispatch. Halting.`);
        break;
      }

      await updateQueueItem(item.queueId, {
        status: 'syncing',
        currentStage: 'stage2_upload',
        stage2DispatchedAt: new Date().toISOString(),
        syncRunnerId: TAB_RUNNER_ID,
        lastAttemptAt: new Date().toISOString()
      });
      notifyListeners();

      try {
        await apiClient.uploadObservationImage(
          serverObsId,
          item.imageBlob,
          item.imageName || 'observation_photo.jpg'
        );

        await updateQueueItem(item.queueId, {
          imageUploaded: true,
          currentStage: null,
          stage2DispatchedAt: null,
          syncRunnerId: null,
          status: 'synced',
          lastError: null
        });
        succeeded++;
        notifyListeners();
      } catch (imgErr: any) {
        // Fault isolation: Observation exists on server! Do NOT create a duplicate observation on retry.
        failed++;

        // 1. Strict Duplicate Image (HTTP 409):
        // Only exact DUPLICATE_IMAGE error code from backend represents successful idempotent duplicate attachment
        const isDuplicateImg =
          imgErr instanceof ApiClientError &&
          (imgErr.code === 'DUPLICATE_IMAGE' ||
            (imgErr.details &&
              typeof imgErr.details === 'object' &&
              (imgErr.details as any).code === 'DUPLICATE_IMAGE'));

        // 2. Exact Session Ownership Lockout (P0):
        // Observation was created by an anonymous session that has rotated/expired.
        // Backend returns UNAUTHORIZED_OBSERVATION_UPLOAD (403) with message 'Session is not authorized to attach images to this observation'
        const isOwnershipLockout =
          imgErr instanceof ApiClientError &&
          (imgErr.code === 'UNAUTHORIZED_OBSERVATION_UPLOAD' ||
            (imgErr.status === 403 &&
              (imgErr.message?.toLowerCase().includes('authorized to attach') ||
               imgErr.message?.toLowerCase().includes('not authorized to attach images'))));

        // 3. Permanent Security / Origin / CSRF Rejection (P0):
        // Do NOT classify as session ownership expiry; report permanent security rejection
        const isSecurityError =
          imgErr instanceof ApiClientError &&
          (imgErr.code === 'CSRF_TOKEN_MISSING' ||
           imgErr.code === 'CSRF_TOKEN_INVALID' ||
           imgErr.code === 'UNTRUSTED_ORIGIN' ||
           imgErr.code === 'UNTRUSTED_REFERER' ||
           imgErr.code === 'INVALID_REFERER' ||
           (imgErr.details &&
             typeof imgErr.details === 'object' &&
             ['CSRF_TOKEN_MISSING', 'CSRF_TOKEN_INVALID', 'UNTRUSTED_ORIGIN'].includes(
               (imgErr.details as any).code
             )) ||
           imgErr.status === 401 ||
           imgErr.code === 'UNAUTHORIZED' ||
           (imgErr.status === 403 && !isOwnershipLockout));

        // 4. Permanent Image Validation Rejection (P1) (413 Payload Too Large, 400 Bad Request):
        // Empty file, oversized file, invalid magic bytes/signature, corrupt image dimensions
        const isPermanentImageValidation =
          (imgErr instanceof ApiClientError &&
            (imgErr.status === 413 || (imgErr.status === 400 && imgErr.code !== 'VALIDATION_ERROR'))) ||
          imgErr?.code === 'FILE_TOO_LARGE' ||
          imgErr?.code === 'EMPTY_FILE' ||
          imgErr?.code === 'NO_FILE_UPLOADED' ||
          imgErr?.code === 'INVALID_IMAGE_TYPE' ||
          imgErr?.code === 'MALFORMED_IMAGE' ||
          imgErr?.code === 'INVALID_IMAGE_DIMENSIONS' ||
          imgErr?.code === 'IMAGE_DECODE_FAILED';

        // 5. Unknown Server Conflict (HTTP 409 without exact DUPLICATE_IMAGE code):
        const isUnknownConflict =
          imgErr instanceof ApiClientError &&
          imgErr.status === 409 &&
          !isDuplicateImg;

        if (isDuplicateImg) {
          // Exact duplicate image confirmed on server: treat Stage 2 as successfully completed
          await updateQueueItem(item.queueId, {
            imageUploaded: true,
            currentStage: null,
            stage2DispatchedAt: null,
            syncRunnerId: null,
            status: 'synced',
            lastError: null
          });
          failed--;
          succeeded++;
        } else if (isUnknownConflict) {
          // Unknown conflict on server: conservative non-success error path
          // Preserves serverObservationId and imageBlob; halts automatic retries
          await updateQueueItem(item.queueId, {
            imageUploaded: false,
            status: 'failed',
            retryExhausted: true,
            stage2DispatchedAt: null,
            syncRunnerId: null,
            lastError: `Server conflict (HTTP 409): ${imgErr.message || imgErr.code || 'Conflict'}. Automatic retry aborted.`
          });
        } else if (isOwnershipLockout) {
          // P0: Exact ownership lockout — session renewed after observation was created
          await updateQueueItem(item.queueId, {
            imageUploaded: false,
            photoAuthorizationFailed: true,
            status: 'needs_reconciliation',
            stage2DispatchedAt: null,
            syncRunnerId: null,
            reconciliationReason: `Photo upload authorization rejected by server: session authorization expired after observation #${serverObsId.slice(
              0,
              8
            )} was created. Anonymous photo attachments cannot be authorized under renewed sessions.`,
            lastError: `Observation #${serverObsId.slice(
              0,
              8
            )} recorded, but photo upload rejected (session expired)`
          });
        } else if (isSecurityError) {
          // P0: Permanent security rejection (CSRF, Origin, or general 403/401)
          await updateQueueItem(item.queueId, {
            imageUploaded: false,
            photoAuthorizationFailed: false,
            status: 'failed',
            retryExhausted: true,
            stage2DispatchedAt: null,
            syncRunnerId: null,
            lastError: `Permanent security error (HTTP ${imgErr.status || 403}): ${imgErr.message || imgErr.code}. Automatic retry aborted.`
          });
        } else if (isPermanentImageValidation) {
          // P1: Permanent image validation failure (413, 400 EMPTY_FILE, INVALID_IMAGE_TYPE, etc.)
          await updateQueueItem(item.queueId, {
            imageUploaded: false,
            photoAuthorizationFailed: false,
            status: 'failed',
            retryExhausted: true,
            stage2DispatchedAt: null,
            syncRunnerId: null,
            lastError: `Permanent attachment error: ${imgErr.message || imgErr.code} (HTTP ${imgErr.status || 400}). Automatic retry aborted.`
          });
        } else {
          // Transient photo upload error (network drops, 5xx): bounded retry loop
          const nextRetryCount = item.retryCount + 1;
          const isExhausted = nextRetryCount >= MAX_SYNC_RETRIES;
          let imgMessage = imgErr.message || 'Photo upload failed';

          if (isExhausted) {
            imgMessage = `Automatic retry limit reached (${MAX_SYNC_RETRIES} attempts). Observation saved, but photo upload failed: ${imgMessage}`;
          } else {
            imgMessage = `Observation saved, but photo upload failed: ${imgMessage}`;
          }

          await updateQueueItem(item.queueId, {
            imageUploaded: false,
            status: 'failed',
            retryCount: nextRetryCount,
            retryExhausted: isExhausted,
            stage2DispatchedAt: null,
            syncRunnerId: null,
            lastError: imgMessage
          });
        }
        notifyListeners();
      }

      // Wait inter-request throttle delay before processing next item
      await sleep(configuredInterRequestDelayMs);
    } else if (serverObsId) {
      // Stage 1 succeeded and no pending image upload (or completed without photo)
      await updateQueueItem(item.queueId, {
        status: 'synced',
        currentStage: null,
        stage1DispatchedAt: null,
        stage2DispatchedAt: null,
        syncRunnerId: null,
        lastError: null
      });
      succeeded++;
      notifyListeners();

      // Wait inter-request throttle delay before processing next item
      await sleep(configuredInterRequestDelayMs);
    }
  }

  await setMetadata('lastSyncTime', new Date().toISOString());
  return { processed, succeeded, failed, paused };
}

/**
 * Manual reconciliation handler for queue items flagged as needs_reconciliation
 */
export async function reconcileQueueItem(
  queueId: string,
  action: 'force_submit' | 'mark_synced' | 'discard' | 'complete_without_photo' | 'retry_photo'
): Promise<void> {
  const item = await getQueueItem(queueId);
  if (!item) return;

  if (action === 'discard') {
    await deleteQueueItem(queueId);
  } else if (action === 'mark_synced') {
    await updateQueueItem(queueId, {
      status: 'synced',
      reconciliationReason: 'Manually marked as synced by user (assumed already received by server)',
      lastError: null
    });
  } else if (action === 'complete_without_photo') {
    // P1: Citizen confirms completing observation on server without photo attachment
    await updateQueueItem(queueId, {
      status: 'synced',
      photoCompletedWithoutUpload: true,
      photoAuthorizationFailed: false,
      reconciliationReason: null,
      lastError: 'Observation confirmed on server; completed without photo attachment by user request'
    });
  } else if (action === 'retry_photo') {
    if (item.photoAuthorizationFailed) {
      throw new Error(
        'Cannot retry photo upload: session authorization for this observation has expired and cannot be authorized under a renewed anonymous session.'
      );
    }
    // Retry Stage 2 image upload
    await updateQueueItem(queueId, {
      status: 'pending',
      currentStage: 'stage2_upload',
      photoAuthorizationFailed: false,
      retryExhausted: false,
      retryCount: 0,
      reconciliationReason: null,
      lastError: null
    });
    await processQueue();
  } else if (action === 'force_submit') {
    const currentSessionId = apiClient.getSessionId();
    const currentInstanceId = getSessionInstanceId();
    await updateQueueItem(queueId, {
      status: 'pending',
      sessionId: currentSessionId,
      sessionInstanceId: currentInstanceId,
      reconciliationReason: null,
      lastError: null,
      retryCount: 0,
      retryExhausted: false
    });
    await processQueue();
  }

  notifyListeners();
}

/**
 * Manual retry handler for safely retryable items (P1).
 * Resets retryExhausted and retryCount to 0 and triggers sync.
 */
export async function manualRetryQueueItem(queueId: string): Promise<void> {
  const item = await getQueueItem(queueId);
  if (!item || item.status === 'synced') return;

  // If item is in needs_reconciliation with uncertain Stage 1 outcome, require reconciliation choice
  if (item.status === 'needs_reconciliation' && !item.serverObservationId) {
    throw new Error(
      'This report has an uncertain server outcome. Please choose an option in the offline queue modal.'
    );
  }

  await updateQueueItem(queueId, {
    status: 'pending',
    retryExhausted: false,
    retryCount: 0,
    lastError: null
  });

  syncPausedUntil = null; // Clear rate-limit pause on explicit manual user action
  notifyListeners();
  await processQueue();
}

/**
 * User-triggered manual synchronization
 */
export async function syncNow(): Promise<void> {
  syncPausedUntil = null; // Clear pause on explicit user action
  await processQueue();
}

/**
 * Automatic background synchronization on reconnection, foreground visibility, and app startup
 */
export function initAutoSync(): () => void {
  if (autoSyncInitialized || typeof window === 'undefined') {
    return () => {};
  }

  autoSyncInitialized = true;

  // On application startup: clean up completed blobs older than 48 hours and recover interrupted items
  pruneCompletedSyncedBlobs().catch(() => {});
  recoverInterruptedSyncingItems().catch(() => {});

  let onlineTimerId: ReturnType<typeof setTimeout> | null = null;
  let startupTimerId: ReturnType<typeof setTimeout> | null = null;

  const handleOnline = () => {
    // Slight pause to ensure socket stability after reconnect
    if (onlineTimerId) clearTimeout(onlineTimerId);
    onlineTimerId = setTimeout(() => {
      onlineTimerId = null;
      processQueue().catch((err) => console.warn('Auto-sync execution error:', err));
    }, 1000);
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible' && isBrowserOnline() && !isSyncRunning) {
      processQueue().catch(() => {});
    }
  };

  window.addEventListener('online', handleOnline);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Application startup trigger: if already online on initialization, sync pending items
  if (isBrowserOnline() && !isSyncRunning) {
    startupTimerId = setTimeout(() => {
      startupTimerId = null;
      processQueue().catch(() => {});
    }, 500);
  }

  // Periodic poll every 45 seconds if online and there are pending items
  const intervalId = setInterval(() => {
    if (isBrowserOnline() && !isSyncRunning) {
      processQueue().catch(() => {});
    }
  }, 45000);

  return () => {
    window.removeEventListener('online', handleOnline);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (onlineTimerId) clearTimeout(onlineTimerId);
    if (startupTimerId) clearTimeout(startupTimerId);
    clearInterval(intervalId);
    autoSyncInitialized = false;
  };
}

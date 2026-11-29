/**
 * CLIMORA Offline Storage Types (IndexedDB)
 * Phase 2 — Persistent Drafts, Submission Queue, and Sync Engine
 */

import type { ObservationType, ReportedSeverity, LocationMethod, CreateObservationPayload } from '../api/types';

export type DraftFormType = 'modal' | 'page';

export interface ReportDraft {
  draftId: string; // e.g. 'report_modal_draft' | 'report_incident_page_draft'
  formType: DraftFormType;
  observationType: ObservationType;
  description: string;
  reportedSeverity: ReportedSeverity;
  observedAt?: string;
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  locationMethod: LocationMethod;
  imageBlob?: Blob | null;
  imageName?: string | null;
  updatedAt: string; // ISO timestamp
}

export type QueueItemStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'needs_reconciliation';

export type SubmissionStage = 'stage1_create' | 'stage2_upload';

export interface QueuedSubmission {
  queueId: string; // UUID primary key
  idempotencyKey: string; // Stable idempotency key
  sessionId: string; // Session ID when queued
  sessionInstanceId?: string; // Server session instance ID when queued
  payload: CreateObservationPayload;
  imageBlob?: Blob | null; // Optional photo Blob stored in IndexedDB
  imageName?: string | null; // Original filename
  status: QueueItemStatus;
  serverObservationId?: string | null; // Set once observation is created on server
  imageUploaded: boolean; // Set once image attachment completes
  currentStage?: SubmissionStage | null; // Currently executing or interrupted stage
  stage1DispatchedAt?: string | null; // Recorded immediately prior to Stage 1 HTTP dispatch
  stage2DispatchedAt?: string | null; // Recorded immediately prior to Stage 2 HTTP dispatch
  syncRunnerId?: string | null; // Tab/runner instance identifier
  retryExhausted?: boolean; // True when max automatic retries (5) has been reached
  photoAuthorizationFailed?: boolean; // True when server rejected photo attachment with HTTP 403
  photoCompletedWithoutUpload?: boolean; // True when citizen opted to complete observation without photo
  retryCount: number;
  lastAttemptAt?: string | null;
  lastError?: string | null;
  reconciliationReason?: string | null;
  createdAt: string; // ISO timestamp
}

export interface SyncMetadata {
  key: string;
  value: any;
  updatedAt: string;
}

export interface QueueSummary {
  total: number;
  pending: number;
  syncing: number;
  synced: number;
  failed: number;
  needsReconciliation: number;
  retryExhausted: number;
  photoPending: number;
  lastSyncTime?: string | null;
  syncPausedUntil?: number | null;
}

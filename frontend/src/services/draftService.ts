/**
 * CLIMORA Draft Service
 * Phase 2 — Persistent Report Drafts
 *
 * Saves, restores, debounces, and deletes report drafts from IndexedDB.
 */

import { saveDraft, getDraft, deleteDraft, listDrafts } from '../storage/offlineDb';
import type { ReportDraft } from '../storage/offlineTypes';

export const MODAL_DRAFT_ID = 'report_modal_draft';
export const PAGE_DRAFT_ID = 'report_incident_page_draft';

const debounceTimers = new Map<string, any>();

/**
 * Persist a draft immediately to IndexedDB
 */
export async function persistDraft(draft: ReportDraft): Promise<void> {
  const normalized: ReportDraft = {
    ...draft,
    updatedAt: new Date().toISOString()
  };
  await saveDraft(normalized);
}

/**
 * Debounced draft saving (default 1500ms delay) to prevent storage thrashing while typing
 */
export function debounceSaveDraft(draft: ReportDraft, delayMs = 1500): Promise<void> {
  return new Promise((resolve) => {
    if (debounceTimers.has(draft.draftId)) {
      clearTimeout(debounceTimers.get(draft.draftId));
    }

    const timer = setTimeout(async () => {
      debounceTimers.delete(draft.draftId);
      await persistDraft(draft);
      resolve();
    }, delayMs);

    debounceTimers.set(draft.draftId, timer);
  });
}

/**
 * Cancel any pending debounced save for a draft
 */
export function cancelDebouncedDraft(draftId: string): void {
  if (debounceTimers.has(draftId)) {
    clearTimeout(debounceTimers.get(draftId));
    debounceTimers.delete(draftId);
  }
}

/**
 * Retrieve a draft by draftId
 */
export async function loadDraft(draftId: string): Promise<ReportDraft | null> {
  return getDraft(draftId);
}

/**
 * Discard / delete a draft by draftId
 */
export async function discardDraft(draftId: string): Promise<void> {
  cancelDebouncedDraft(draftId);
  await deleteDraft(draftId);
}

/**
 * Check whether a valid non-empty draft exists
 */
export async function checkHasDraft(draftId: string): Promise<boolean> {
  const draft = await getDraft(draftId);
  if (!draft) return false;
  // Non-empty if description is non-empty or photo attached
  return Boolean(draft.description?.trim() || draft.imageBlob);
}

/**
 * List all saved drafts
 */
export async function getAllDrafts(): Promise<ReportDraft[]> {
  return listDrafts();
}

/**
 * CLIMORA Phase 2 — Offline Reporting & Draft Persistence Integration Tests
 * Covers both ReportForm (modal) and ReportIncidentPage (full page).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReportForm } from '../components/reporting/ReportForm';
import { ReportIncidentPage } from '../pages/ReportIncidentPage';
import {
  resetOfflineDbForTests,
  getPendingQueueItems,
  getDraft,
  saveDraft,
  setDurableStorageStateForTests
} from '../storage/offlineDb';
import { MODAL_DRAFT_ID, PAGE_DRAFT_ID } from '../services/draftService';
import * as syncManager from '../services/syncManager';
import { apiClient } from '../api/client';

describe('ReportForm Offline Draft & Queue Integration', () => {
  beforeEach(async () => {
    await resetOfflineDbForTests();
    setDurableStorageStateForTests(true);
    vi.restoreAllMocks();
  });

  it('restores saved draft when user clicks Restore Draft in ReportForm', async () => {
    await saveDraft({
      draftId: MODAL_DRAFT_ID,
      formType: 'modal',
      observationType: 'flood_report',
      description: 'Preserved draft from yesterday',
      reportedSeverity: 'critical',
      latitude: 18.5204,
      longitude: 73.8567,
      locationMethod: 'pin_drop',
      updatedAt: new Date().toISOString()
    });

    render(<ReportForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    // Draft restore banner should be visible
    await waitFor(() => {
      expect(screen.getByText(/Unsaved draft found/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Restore Draft/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Restore Draft/i }));

    // Form inputs should now reflect the restored draft
    const descInput = screen.getByLabelText(/Observation Description/i) as HTMLTextAreaElement;
    expect(descInput.value).toBe('Preserved draft from yesterday');

    // Restore banner disappears after restoring
    expect(screen.queryByText(/Unsaved draft found/i)).toBeNull();
  });

  it('queues observation directly into submissionQueue when submitting while offline', async () => {
    vi.spyOn(syncManager, 'isBrowserOnline').mockReturnValue(false);
    const createSpy = vi.spyOn(apiClient, 'createObservation');

    render(<ReportForm onSuccess={vi.fn()} onCancel={vi.fn()} />);

    const descInput = screen.getByLabelText(/Observation Description/i);
    fireEvent.change(descInput, { target: { value: 'Severe waterlogging at Swargate' } });

    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    // Should render offline saved panel
    await waitFor(() => {
      expect(screen.getByText(/Saved Offline on This Device/i)).toBeInTheDocument();
    });

    // Should NOT have called the network API
    expect(createSpy).not.toHaveBeenCalled();

    // Should be saved in IndexedDB submissionQueue
    const queuedItems = await getPendingQueueItems();
    expect(queuedItems.length).toBe(1);
    expect(queuedItems[0].payload.description).toBe('Severe waterlogging at Swargate');
    expect(queuedItems[0].status).toBe('pending');

    // Draft should be cleared after enqueue
    const draft = await getDraft(MODAL_DRAFT_ID);
    expect(draft).toBeNull();
  });
});

describe('ReportIncidentPage Offline Draft & Queue Integration', () => {
  beforeEach(async () => {
    await resetOfflineDbForTests();
    setDurableStorageStateForTests(true);
    vi.restoreAllMocks();
  });

  it('restores draft in ReportIncidentPage', async () => {
    await saveDraft({
      draftId: PAGE_DRAFT_ID,
      formType: 'page',
      observationType: 'water_level',
      description: 'Page draft description',
      reportedSeverity: 'high',
      latitude: 18.52,
      longitude: 73.85,
      locationMethod: 'gps',
      updatedAt: new Date().toISOString()
    });

    render(
      <MemoryRouter>
        <ReportIncidentPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Unsaved draft found/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Restore Draft/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Restore Draft/i }));

    const descInput = screen.getByLabelText(/Description & Nearby Landmarks/i) as HTMLTextAreaElement;
    expect(descInput.value).toBe('Page draft description');
  });

  it('queues report in ReportIncidentPage when offline', async () => {
    vi.spyOn(syncManager, 'isBrowserOnline').mockReturnValue(false);
    const createSpy = vi.spyOn(apiClient, 'createObservation');

    render(
      <MemoryRouter>
        <ReportIncidentPage />
      </MemoryRouter>
    );

    const descInput = screen.getByLabelText(/Description & Nearby Landmarks/i);
    fireEvent.change(descInput, { target: { value: 'Submerged pedestrian underpass' } });

    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Saved Offline on This Device/i)).toBeInTheDocument();
    });

    expect(createSpy).not.toHaveBeenCalled();

    const queuedItems = await getPendingQueueItems();
    expect(queuedItems.length).toBe(1);
    expect(queuedItems[0].payload.description).toBe('Submerged pedestrian underpass');
  });
});

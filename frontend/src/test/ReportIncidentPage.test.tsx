import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReportIncidentPage } from '../pages/ReportIncidentPage';
import { ObservationsFeed } from '../components/dashboard/ObservationsFeed';
import { apiClient, ApiClientError } from '../api/client';
import * as offlineDb from '../storage/offlineDb';
import * as syncManager from '../services/syncManager';
import type { ObservationResponse, ObservationListResponse } from '../api/types';

const mockSuccessResponse: ObservationResponse = {
  data: {
    id: 'test-obs-1234',
    observationType: 'flood_report',
    reportedSeverity: 'high',
    description: 'Deccan Gymkhana underpass submerged',
    observedAt: '2026-11-05T12:00:00Z',
    location: {
      latitude: 18.5204,
      longitude: 73.8567,
      accuracyM: 10,
      method: 'gps'
    },
    structuralAssessment: {
      validityStatus: 'passed_structural_checks',
      confidenceScore: 0.95,
      flags: [],
      engineVersion: 'v1.0.0'
    }
  }
};

const defaultEmptyListResponse: ObservationListResponse = {
  data: [],
  meta: { count: 0 }
};

describe('ReportIncidentPage Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:mock'), writable: true });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    }
    vi.spyOn(apiClient, 'listObservations').mockResolvedValue(defaultEmptyListResponse);
  });

  it('renders form inputs with default Pune coordinates', async () => {
    render(<ReportIncidentPage />);
    expect(screen.getByRole('heading', { name: /Report an Incident/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/What did you observe\?/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Observed Severity/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Description & Nearby Landmarks/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('18.5204')).toBeInTheDocument();
    expect(screen.getByDisplayValue('73.8567')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit Ground Observation/i })).toBeInTheDocument();
  });

  it('validates description input before submission', async () => {
    render(<ReportIncidentPage />);
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    const form = submitBtn.closest('form')!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/Please provide a short description of the incident/i)).toBeInTheDocument();
    });
  });

  it('preserves form inputs and retains idempotency key on failure for retry', async () => {
    let capturedKeys: string[] = [];
    let capturedObservedAt: string[] = [];

    const mockCreate = vi.spyOn(apiClient, 'createObservation').mockImplementation(async (payload, options) => {
      if (options?.idempotencyKey) {
        capturedKeys.push(options.idempotencyKey);
      }
      capturedObservedAt.push(payload.observedAt);
      throw new ApiClientError(503, 'DATABASE_ERROR', 'Connection refused on port 5433');
    });

    render(<ReportIncidentPage />);

    // Fill in description
    const descInput = screen.getByLabelText(/Description & Nearby Landmarks/i);
    fireEvent.change(descInput, { target: { value: 'Water level rising rapidly at JM Road' } });

    // Submit form (1st attempt)
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    // Expect friendly error banner and preserved inputs
    await waitFor(() => {
      expect(screen.getByText(/The reporting database is currently unavailable/i)).toBeInTheDocument();
      expect(screen.getByText(/Your entered description and coordinates have been safely preserved/i)).toBeInTheDocument();
    });

    // Inputs must remain in the input elements
    expect(screen.getByDisplayValue('Water level rising rapidly at JM Road')).toBeInTheDocument();
    expect(screen.getByDisplayValue('18.5204')).toBeInTheDocument();

    // Submit button transitions to "Retry Incident Submission"
    const retryBtn = screen.getByRole('button', { name: /Retry Incident Submission/i });
    expect(retryBtn).toBeInTheDocument();

    // Now mock success for the second attempt
    mockCreate.mockImplementationOnce(async (payload, options) => {
      if (options?.idempotencyKey) {
        capturedKeys.push(options.idempotencyKey);
      }
      capturedObservedAt.push(payload.observedAt);
      return mockSuccessResponse;
    });

    // Click retry
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText(/Report Submitted Successfully/i)).toBeInTheDocument();
    });

    // Verify idempotencyKey AND observedAt were retained across retry attempt!
    expect(capturedKeys.length).toBe(2);
    expect(capturedKeys[0]).toBe(capturedKeys[1]);
    expect(capturedObservedAt[0]).toBe(capturedObservedAt[1]);
  });

  it('reports queued photo status when direct upload fails but offline queue succeeds', async () => {
    vi.spyOn(apiClient, 'createObservation').mockResolvedValueOnce(mockSuccessResponse);
    vi.spyOn(apiClient, 'uploadObservationImage').mockRejectedValueOnce(new Error('Upload timeout'));
    const enqueueSpy = vi.spyOn(offlineDb, 'enqueueAttachmentTask').mockResolvedValueOnce({} as any);

    const { container } = render(<ReportIncidentPage />);
    fireEvent.change(screen.getByLabelText(/Description & Nearby Landmarks/i), {
      target: { value: 'Waterlogging near FC Road' }
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const photo = new File(['img-bytes'], 'flood.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [photo] } });

    fireEvent.click(screen.getByRole('button', { name: /Submit Ground Observation/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Observation Recorded — Photo Queued for Sync/i })).toBeInTheDocument();
      expect(screen.getByText('queued')).toBeInTheDocument();
    });
    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Report Submitted Successfully/i)).not.toBeInTheDocument();
  });

  it('warns when photo upload and queue persistence both fail, and retries photo only without duplicating observation', async () => {
    const createSpy = vi.spyOn(apiClient, 'createObservation').mockResolvedValueOnce(mockSuccessResponse);
    const uploadSpy = vi
      .spyOn(apiClient, 'uploadObservationImage')
      .mockRejectedValueOnce(new Error('Upload failed'))
      .mockResolvedValueOnce({} as any);
    vi.spyOn(offlineDb, 'enqueueAttachmentTask').mockRejectedValueOnce(new Error('IndexedDB QuotaExceededError'));

    const { container } = render(<ReportIncidentPage />);
    fireEvent.change(screen.getByLabelText(/Description & Nearby Landmarks/i), {
      target: { value: 'Drain overflow at Kothrud' }
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const photo = new File(['img-bytes'], 'drain.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [photo] } });

    fireEvent.click(screen.getByRole('button', { name: /Submit Ground Observation/i }));

    await waitFor(() => {
      expect(screen.getByText(/Observation Recorded — Photo Not Saved/i)).toBeInTheDocument();
      expect(screen.getByText(/IndexedDB QuotaExceededError/i)).toBeInTheDocument();
    });
    expect(screen.getByText('test-obs-1234')).toBeInTheDocument();

    const retryPhotoBtn = screen.getByRole('button', { name: /Retry Photo Upload/i });
    fireEvent.click(retryPhotoBtn);

    await waitFor(() => {
      expect(screen.getByText(/Report Submitted Successfully/i)).toBeInTheDocument();
      expect(screen.getByText(/observation and photo attachment have been uploaded/i)).toBeInTheDocument();
    });

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(uploadSpy).toHaveBeenCalledTimes(2);
    expect(uploadSpy).toHaveBeenLastCalledWith('test-obs-1234', photo, 'drain.jpg');
  });

  it('clears pendingObservedAtRef upon durable photo retry so a subsequent report gets a fresh observedAt and idempotencyKey', async () => {
    let isoTick = 0;
    vi.spyOn(Date.prototype, 'toISOString').mockImplementation(
      () => `2026-11-28T12:00:${String(++isoTick).padStart(2, '0')}.000Z`
    );

    const capturedKeys: string[] = [];
    const capturedObservedAt: string[] = [];
    const createSpy = vi.spyOn(apiClient, 'createObservation').mockImplementation(async (payload, options) => {
      if (options?.idempotencyKey) capturedKeys.push(options.idempotencyKey);
      capturedObservedAt.push(payload.observedAt);
      return mockSuccessResponse;
    });
    vi.spyOn(apiClient, 'uploadObservationImage')
      .mockRejectedValueOnce(new Error('Upload failed'))
      .mockResolvedValueOnce({} as any);
    vi.spyOn(offlineDb, 'enqueueAttachmentTask').mockRejectedValueOnce(new Error('IDB full'));

    const { container } = render(<ReportIncidentPage />);
    fireEvent.change(screen.getByLabelText(/Description & Nearby Landmarks/i), {
      target: { value: 'First incident with failed photo' }
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const photo = new File(['img-bytes'], 'first.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [photo] } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Ground Observation/i }));

    await waitFor(() => {
      expect(screen.getByText(/Observation Recorded — Photo Not Saved/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry Photo Upload/i }));
    await waitFor(() => {
      expect(screen.getByText(/Report Submitted Successfully/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit Another Report/i }));
    fireEvent.change(screen.getByLabelText(/Description & Nearby Landmarks/i), {
      target: { value: 'Second independent incident' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Ground Observation/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(2);
    });

    expect(capturedKeys[0]).not.toBe(capturedKeys[1]);
    expect(capturedObservedAt[0]).not.toBe(capturedObservedAt[1]);
  });

  it('transitions from Saved Offline on This Device to server-synchronized success when sync completes and after remount', async () => {
    vi.spyOn(syncManager, 'isBrowserOnline').mockReturnValue(false);
    vi.spyOn(offlineDb, 'isDurableStorageActive').mockReturnValue(true);
    let storedItem: any = null;
    vi.spyOn(offlineDb, 'enqueueSubmission').mockImplementation(async (item: any) => {
      storedItem = { ...item, queueId: 'q-sync-1', createdAt: '2026-11-29T10:00:00Z', updatedAt: '2026-11-29T10:00:00Z', retryCount: 0 };
      return storedItem;
    });
    vi.spyOn(offlineDb, 'getQueueItemByIdempotencyKey').mockImplementation(async (key: string) => {
      return storedItem && storedItem.idempotencyKey === key ? storedItem : null;
    });

    const { container, unmount } = render(<ReportIncidentPage />);
    fireEvent.change(screen.getByLabelText(/Description & Nearby Landmarks/i), {
      target: { value: 'Offline report awaiting sync' }
    });
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const photo = new File(['img-bytes'], 'offline.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [photo] } });

    fireEvent.click(screen.getByRole('button', { name: /Submit Ground Observation/i }));

    await waitFor(() => {
      expect(screen.getByText(/Saved Offline on This Device/i)).toBeInTheDocument();
    });

    // Simulate background sync completing with server observation ID and uploaded photo
    storedItem = {
      ...storedItem,
      status: 'synced',
      serverObservationId: 'obs-synced-77',
      imageUploaded: true,
      updatedAt: '2026-11-29T10:05:00Z'
    };
    window.dispatchEvent(new CustomEvent('climora:sync-updated'));

    await waitFor(() => {
      expect(screen.getByText(/Report Submitted Successfully/i)).toBeInTheDocument();
      expect(screen.getByText('obs-synced-77')).toBeInTheDocument();
      expect(screen.getByText('uploaded')).toBeInTheDocument();
    });

    // Navigate away (unmount) and return: persisted sync key still reflects synced server state
    unmount();
    render(<ReportIncidentPage />);

    await waitFor(() => {
      expect(screen.getByText(/Report Submitted Successfully/i)).toBeInTheDocument();
      expect(screen.getByText('obs-synced-77')).toBeInTheDocument();
    });
  });
});

describe('ObservationsFeed Component — Distinct States', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('renders unavailable state with retry when database is offline', async () => {
    vi.spyOn(apiClient, 'listObservations').mockRejectedValue(
      new ApiClientError(503, 'SERVICE_UNAVAILABLE', 'Database is not ready')
    );

    render(<ObservationsFeed />);

    await waitFor(() => {
      expect(screen.getByText(/Community reports are temporarily unavailable/i)).toBeInTheDocument();
      expect(screen.getByText(/The local observation database service could not be reached/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Retry Fetch/i })).toBeInTheDocument();
    });

    // Must NOT display misleading "0 on file"
    expect(screen.queryByText(/0 on file/i)).not.toBeInTheDocument();
  });

  it('renders loaded empty state when 0 observations exist', async () => {
    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce(defaultEmptyListResponse);

    render(<ObservationsFeed />);

    await waitFor(() => {
      expect(screen.getByText(/0 submitted/i)).toBeInTheDocument();
      expect(screen.getByText(/No community reports have been submitted yet/i)).toBeInTheDocument();
    });
  });

  it('renders populated state when observations exist', async () => {
    const populatedResponse: ObservationListResponse = {
      data: [mockSuccessResponse.data],
      meta: { count: 1 }
    };
    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce(populatedResponse);

    render(<ObservationsFeed />);

    await waitFor(() => {
      expect(screen.getByText(/1 on file/i)).toBeInTheDocument();
      expect(screen.getByText(/Deccan Gymkhana underpass submerged/i)).toBeInTheDocument();
    });
  });
});

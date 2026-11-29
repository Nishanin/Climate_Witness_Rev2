/**
 * CLIMORA Phase 2 — Offline Banner & Queue Modal Component Tests
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OfflineBanner } from '../components/common/OfflineBanner';
import { OfflineQueueModal } from '../components/reporting/OfflineQueueModal';
import { resetOfflineDbForTests, enqueueSubmission } from '../storage/offlineDb';
import * as syncManager from '../services/syncManager';

describe('OfflineBanner Component', () => {
  beforeEach(async () => {
    syncManager.resetSyncStateForTests();
    await resetOfflineDbForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    syncManager.resetSyncStateForTests();
  });

  it('renders nothing when online and queue is empty', () => {
    vi.spyOn(syncManager, 'isBrowserOnline').mockReturnValue(true);

    const { container } = render(<OfflineBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('renders offline alert notice when navigator is offline', async () => {
    vi.spyOn(syncManager, 'isBrowserOnline').mockReturnValue(false);

    render(<OfflineBanner />);

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.getByText(/Offline Mode:/i)).toBeInTheDocument();
    });
  });

  it('renders queue pending counter and allows triggering syncNow', async () => {
    vi.spyOn(syncManager, 'isBrowserOnline').mockReturnValue(true);
    vi.spyOn(syncManager, 'initAutoSync').mockReturnValue(() => {});
    const syncSpy = vi.spyOn(syncManager, 'syncNow').mockResolvedValue();

    await enqueueSubmission({
      idempotencyKey: 'key-banner-test',
      sessionId: 'sess',
      status: 'pending',
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: '',
        location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
      }
    });

    render(<OfflineBanner />);

    await waitFor(() => {
      expect(screen.getByText(/Offline Queue:/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Synchronize offline submission queue now/i })).toBeInTheDocument();
    });

    const syncBtn = screen.getByRole('button', { name: /Synchronize offline submission queue now/i });
    fireEvent.click(syncBtn);
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineQueueModal Component', () => {
  beforeEach(async () => {
    await resetOfflineDbForTests();
    vi.restoreAllMocks();
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(<OfflineQueueModal isOpen={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal dialog with empty state when no items in queue', async () => {
    render(<OfflineQueueModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText(/Offline Queue is Empty/i)).toBeInTheDocument();
    });
  });

  it('renders queued items with observation type, severity, and status badges', async () => {
    await enqueueSubmission({
      queueId: 'modal-item-1',
      idempotencyKey: 'modal-k1',
      sessionId: 'sess',
      status: 'pending',
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'critical',
        description: 'Road impassable under bridge',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' }
      }
    });

    await enqueueSubmission({
      queueId: 'modal-item-2',
      idempotencyKey: 'modal-k2',
      sessionId: 'sess',
      status: 'synced',
      serverObservationId: 'obs-server-999',
      payload: {
        observationType: 'water_level',
        reportedSeverity: 'low',
        description: 'Minor water pooling',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.521, longitude: 73.858, method: 'pin_drop' }
      }
    });

    render(<OfflineQueueModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText(/Road impassable under bridge/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Pending/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Synced/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Server ID: #obs-serv/i)).toBeInTheDocument();
    });
  });

  it('renders reconciliation actions for needs_reconciliation item', async () => {
    const reconcileSpy = vi.spyOn(syncManager, 'reconcileQueueItem').mockResolvedValue();

    await enqueueSubmission({
      queueId: 'rec-test-modal',
      idempotencyKey: 'rec-key-modal',
      sessionId: 'old-session',
      status: 'needs_reconciliation',
      reconciliationReason: 'Session ID changed after unconfirmed attempt.',
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: '',
        location: { latitude: 18.5, longitude: 73.8, method: 'gps' }
      }
    });

    render(<OfflineQueueModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText(/Needs Review/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Session ID changed after unconfirmed attempt/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Confirm & Submit/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Mark as Already Synced/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));
    expect(reconcileSpy).toHaveBeenCalledWith('rec-test-modal', 'force_submit');
  });

  it('renders photo session expired state without retry button, offering complete without photo and discard', async () => {
    const reconcileSpy = vi.spyOn(syncManager, 'reconcileQueueItem').mockResolvedValue();

    await enqueueSubmission({
      queueId: 'photo-lockout-modal',
      idempotencyKey: 'rec-key-photo',
      sessionId: 'old-session',
      serverObservationId: 'srv-lockout-modal-99',
      photoAuthorizationFailed: true,
      status: 'needs_reconciliation',
      payload: {
        observationType: 'flood_report',
        reportedSeverity: 'high',
        observedAt: '',
        location: { latitude: 18.5, longitude: 73.8, method: 'gps' }
      }
    });

    render(<OfflineQueueModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText(/Photo Session Expired/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Observation Saved, Photo Session Expired:/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Complete Without Photo/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Retry Photo Upload/i })).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Complete Without Photo/i }));
    expect(reconcileSpy).toHaveBeenCalledWith('photo-lockout-modal', 'complete_without_photo');
  });
});

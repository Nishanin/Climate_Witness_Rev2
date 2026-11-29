import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AlertsPage } from '../pages/AlertsPage';
import { apiClient } from '../api/client';

describe('Alerts & Community Updates Page (AlertsPage.tsx)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('renders title, municipal notice, and empty state when no alerts exist', async () => {
    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: {
        time: '2026-11-06T12:00:00Z',
        precipitation: 0,
        wind_speed_10m: 10
      }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: []
    } as any);

    render(<AlertsPage />);

    expect(screen.getByRole('heading', { level: 2, name: /Alerts & Community Updates/i })).toBeInTheDocument();
    expect(screen.getByText(/Municipal Notice:/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/No Active Alerts for This Area \(0\)/i)).toBeInTheDocument();
    });
  });

  it('renders synthesized weather and high-severity community incident alerts', async () => {
    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: {
        time: '2026-11-06T12:00:00Z',
        precipitation: 8.5,
        wind_speed_10m: 20
      }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [
        {
          id: 'obs-101',
          observationType: 'flood_report',
          reportedSeverity: 'high',
          description: 'Severe waterlogging at Alka Talkies Chowk',
          observedAt: '2026-11-06T11:45:00Z',
          location: { latitude: 18.5135, longitude: 73.8475 }
        }
      ]
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('Active Rainfall Advisory')).toBeInTheDocument();
      expect(screen.getByText('Reported FLOOD REPORT')).toBeInTheDocument();
      expect(screen.getByText(/Severe waterlogging at Alka Talkies Chowk/i)).toBeInTheDocument();
    });
  });

  it('does not expose a client-side admin toggle and only renders delete/edit for observations with canManage: true', async () => {
    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: { precipitation: 0, wind_speed_10m: 10 }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [
        {
          id: 'obs-101',
          observationType: 'flood_report',
          reportedSeverity: 'critical',
          description: 'Deccan Gymkhana underpass submerged',
          observedAt: '2026-11-06T11:45:00Z',
          location: { latitude: 18.5185, longitude: 73.8402 },
          canManage: true
        },
        {
          id: 'obs-102',
          observationType: 'water_level',
          reportedSeverity: 'critical',
          description: 'Another citizen report at Shivajinagar',
          observedAt: '2026-11-06T11:50:00Z',
          location: { latitude: 18.5308, longitude: 73.8475 },
          canManage: false
        }
      ]
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText(/Deccan Gymkhana underpass submerged/i)).toBeInTheDocument();
      expect(screen.getByText(/Another citizen report at Shivajinagar/i)).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /Enable Admin Mode/i })).not.toBeInTheDocument();

    // Only the owned observation (canManage: true) exposes Delete/Edit actions; the other citizen's report does not
    const deleteButtons = screen.getAllByRole('button', { name: /Delete or dismiss/i });
    expect(deleteButtons).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Edit description for/i })).toHaveLength(1);
  });

  it('prompts confirmation modal and invokes apiClient.deleteObservation on confirm', async () => {
    const deleteSpy = vi.spyOn(apiClient, 'deleteObservation').mockResolvedValueOnce({
      data: { id: 'obs-101', deleted: true }
    });

    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: { precipitation: 0, wind_speed_10m: 10 }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [
        {
          id: 'obs-101',
          observationType: 'flood_report',
          reportedSeverity: 'high',
          description: 'Waterlogging at Sangam bridge',
          observedAt: '2026-11-06T11:45:00Z',
          location: { latitude: 18.5284, longitude: 73.8643 },
          canManage: true
        }
      ]
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('Reported FLOOD REPORT')).toBeInTheDocument();
    });

    // Enable admin mode
    // Backend enforces session ownership without client-side admin toggle

    // Click delete
    fireEvent.click(screen.getByRole('button', { name: /Delete or dismiss Reported FLOOD REPORT/i }));

    // Confirmation dialog appears
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Confirm Report Soft-Deletion/i })).toBeInTheDocument();
    expect(screen.getByText(/Audit preservation policy/i)).toBeInTheDocument();

    // Confirm deletion
    const confirmBtn = screen.getByRole('button', { name: /Confirm Delete/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('obs-101', expect.not.objectContaining({ isAdmin: true }));
      expect(screen.getByText(/Observation #obs-101 successfully redacted/i)).toBeInTheDocument();
      expect(screen.queryByText('Reported FLOOD REPORT')).not.toBeInTheDocument();
    });
  });
  it('allows updating an observation note and invokes apiClient.updateObservation', async () => {
    const updateSpy = vi.spyOn(apiClient, 'updateObservation').mockResolvedValueOnce({
      data: { id: 'obs-101', description: 'Updated waterlogging description' }
    });

    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: { precipitation: 0, wind_speed_10m: 10 }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [
        {
          id: 'obs-101',
          observationType: 'flood_report',
          reportedSeverity: 'high',
          description: 'Original description',
          observedAt: '2026-11-06T11:45:00Z',
          location: { latitude: 18.5284, longitude: 73.8643 },
          canManage: true
        }
      ]
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('Original description')).toBeInTheDocument();
    });

    // Enable admin mode
    // Backend enforces session ownership without client-side admin toggle

    // Click edit
    fireEvent.click(screen.getByRole('button', { name: /Edit description for Reported FLOOD REPORT/i }));

    // Edit modal appears
    expect(screen.getByRole('heading', { name: /Update Ground Observation Note/i })).toBeInTheDocument();
    const textarea = screen.getByDisplayValue('Original description');
    fireEvent.change(textarea, { target: { value: 'Updated waterlogging description' } });

    // Save
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('obs-101', { description: 'Updated waterlogging description' }, expect.not.objectContaining({ isAdmin: true }));
      expect(screen.getByText(/Observation #obs-101 updated successfully/i)).toBeInTheDocument();
      expect(screen.getByText('Updated waterlogging description')).toBeInTheDocument();
    });
  });

  it('displays "(N displayed / M active total)" when total exceeds displayed non-emergency reports', async () => {
    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: { precipitation: 0, wind_speed_10m: 10 }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [
        {
          id: 'obs-201',
          observationType: 'water_level',
          reportedSeverity: 'low',
          description: 'Minor curb puddle',
          observedAt: '2026-11-07T12:00:00Z',
          location: { latitude: 18.5204, longitude: 73.8567 }
        },
        {
          id: 'obs-202',
          observationType: 'water_level',
          reportedSeverity: 'moderate',
          description: 'Street puddle near bus stop',
          observedAt: '2026-11-07T12:05:00Z',
          location: { latitude: 18.5204, longitude: 73.8567 }
        }
      ],
      meta: {
        pagination: { total: 108, limit: 20, hasMore: true }
      }
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('(2 displayed / 108 active total)')).toBeInTheDocument();
      expect(screen.getByText('Minor curb puddle')).toBeInTheDocument();
      expect(screen.getByText('Street puddle near bus stop')).toBeInTheDocument();
    });
  });

  it('falls back safely to "(N on file)" when pagination metadata is absent', async () => {
    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: { precipitation: 0, wind_speed_10m: 10 }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [
        {
          id: 'obs-201',
          observationType: 'water_level',
          reportedSeverity: 'low',
          description: 'Minor curb puddle',
          observedAt: '2026-11-07T12:00:00Z',
          location: { latitude: 18.5204, longitude: 73.8567 }
        }
      ]
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('(1 on file)')).toBeInTheDocument();
      expect(screen.getByText('Minor curb puddle')).toBeInTheDocument();
    });
  });

  it('displays "(0 on file)" and empty state notice when zero community observations exist', async () => {
    vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce({
      current: { precipitation: 0, wind_speed_10m: 10 }
    } as any);

    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce({
      data: [],
      meta: { pagination: { total: 0 } }
    } as any);

    render(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('(0 on file)')).toBeInTheDocument();
      expect(screen.getByText('No recent community observations on file.')).toBeInTheDocument();
    });
  });

  it('keeps in-app alerts and Refresh working when Web Push is disabled without showing an actionable Enable button', async () => {
    const origNotification = globalThis.Notification;
    const origPushManager = (globalThis as any).PushManager;
    (globalThis as any).Notification = { permission: 'default' };
    (globalThis as any).PushManager = function PushManager() {};
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: vi.fn().mockResolvedValue(null) } }) }
    });

    try {
      vi.spyOn(apiClient, 'getVapidPublicKey').mockResolvedValue({
        data: { enabled: false, publicKey: null }
      });
      const weatherSpy = vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValue({
        current: { time: '2026-11-06T12:00:00Z', precipitation: 10.2, wind_speed_10m: 15 }
      } as any);
      vi.spyOn(apiClient, 'listObservations').mockResolvedValue({
        data: [],
        meta: { pagination: { total: 0 } }
      } as any);

      render(<AlertsPage />);

      await waitFor(() => {
        expect(screen.getByText('Active Rainfall Advisory')).toBeInTheDocument();
        expect(screen.getByText('Browser Push Unavailable')).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: /Toggle push notifications/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/Enable Push Alerts/i)).not.toBeInTheDocument();

      const refreshBtn = screen.getByRole('button', { name: /Refresh alerts/i });
      fireEvent.click(refreshBtn);

      await waitFor(() => {
        expect(weatherSpy).toHaveBeenCalledTimes(2);
      });
    } finally {
      (globalThis as any).Notification = origNotification;
      (globalThis as any).PushManager = origPushManager;
    }
  });
});

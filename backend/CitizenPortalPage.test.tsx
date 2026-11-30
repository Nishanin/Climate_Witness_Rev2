import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CitizenPortalPage } from '../pages/CitizenPortalPage';
import { apiClient } from '../api/client';

vi.mock('../api/client', () => ({
  apiClient: {
    getCurrentWeather: vi.fn(),
    getObservations: vi.fn()
  }
}));

vi.mock('../pwa/usePwaInstall', () => ({
  usePwaInstall: () => ({
    canInstall: false,
    isInstalled: false,
    isStandalone: false,
    promptInstall: vi.fn().mockResolvedValue('unsupported')
  })
}));

vi.mock('../hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({
    isOnline: true,
    isReachable: true,
    wasOffline: false,
    checkReachability: vi.fn().mockResolvedValue(true)
  })
}));

describe('CitizenPortalPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders citizen identity, primary links, live weather, and recent observations', async () => {
    (apiClient.getCurrentWeather as any).mockResolvedValue({
      current: {
        temperature_2m: 28.5,
        precipitation: 2.1,
        wind_speed_10m: 12.4,
        time: '2026-11-28T09:00:00Z'
      }
    });
    (apiClient.getObservations as any).mockResolvedValue({
      data: [
        {
          id: 'obs-1',
          observationType: 'flood_report',
          reportedSeverity: 'high',
          description: 'Waterlogging near Shivajinagar underpass'
        }
      ]
    });

    render(
      <MemoryRouter>
        <CitizenPortalPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: /CLIMORA Citizen Portal/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Submit an Observation/i })).toHaveAttribute('href', '/report');
    expect(screen.getByRole('link', { name: /Weather & Alerts/i })).toHaveAttribute('href', '/alerts');

    await waitFor(() => {
      expect(screen.getByText(/28.5/)).toBeInTheDocument();
      expect(screen.getByText(/Waterlogging near Shivajinagar underpass/i)).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /Install App/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Web Push notifications are not yet enabled/i)).toBeInTheDocument();
  });

  it('renders error states without fabricating data when APIs fail', async () => {
    (apiClient.getCurrentWeather as any).mockRejectedValue(new Error('Network down'));
    (apiClient.getObservations as any).mockRejectedValue(new Error('Network down'));

    render(
      <MemoryRouter>
        <CitizenPortalPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Live weather telemetry is currently unavailable/i)).toBeInTheDocument();
      expect(screen.getByText(/Recent community observations could not be loaded/i)).toBeInTheDocument();
    });
  });
});

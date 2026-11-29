import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../App';
import * as apiModule from '../api/client';
import {
  mockHealthResponse,
  mockReadinessReadyResponse,
  mockStudyAreaListResponse,
  mockStudyAreaGeoJsonResponse,
  mockSpatialUnitsGeoJsonResponse,
  mockRainfallResponse
} from './fixtures/mockApiData';

// Mock react-leaflet for navigation testing
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: any) => <div data-testid="mock-map-container">{children}</div>,
  TileLayer: () => <div data-testid="mock-tile-layer" />,
  GeoJSON: () => <div data-testid="mock-geojson" />,
  CircleMarker: ({ children }: any) => <div data-testid="mock-circle-marker">{children}</div>,
  Marker: ({ children }: any) => <div data-testid="mock-marker">{children}</div>,
  Popup: ({ children }: any) => <div data-testid="mock-popup">{children}</div>,
  useMap: () => ({ fitBounds: vi.fn(), flyTo: vi.fn(), setView: vi.fn(), invalidateSize: vi.fn() }),
  useMapEvents: () => ({})
}));

describe('Application Shell & Navigation (App)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();

    vi.spyOn(apiModule.apiClient, 'getHealth').mockResolvedValue(mockHealthResponse);
    vi.spyOn(apiModule.apiClient, 'getReadiness').mockResolvedValue(mockReadinessReadyResponse);
    vi.spyOn(apiModule.apiClient, 'getStudyAreas').mockResolvedValue(mockStudyAreaListResponse);
    vi.spyOn(apiModule.apiClient, 'getStudyAreasGeoJson').mockResolvedValue(mockStudyAreaGeoJsonResponse);
    vi.spyOn(apiModule.apiClient, 'getSpatialUnitsGeoJson').mockResolvedValue(mockSpatialUnitsGeoJsonResponse);
    vi.spyOn(apiModule.apiClient, 'getRainfall').mockResolvedValue(mockRainfallResponse);
    vi.spyOn(apiModule.apiClient, 'getRainfallGeoJson').mockResolvedValue({
      type: 'FeatureCollection',
      features: [],
      meta: { ...mockRainfallResponse.meta, crs: 'urn:ogc:def:crs:OGC:1.3:CRS84' }
    });
    vi.spyOn(apiModule.apiClient, 'getObservations').mockResolvedValue({
      data: [],
      meta: { count: 0 }
    });
    vi.spyOn(apiModule.apiClient, 'listObservations').mockResolvedValue({
      data: [],
      meta: { count: 0 }
    });
    vi.spyOn(apiModule.apiClient, 'getCurrentWeather').mockResolvedValue({
      latitude: 18.52,
      longitude: 73.85,
      elevation: 560,
      timezone: 'Asia/Kolkata',
      current: {
        time: '2026-11-05T12:00:00Z',
        temperature_2m: 31.0,
        relative_humidity_2m: 35,
        precipitation: 0,
        weather_code: 1,
        weather_description: 'Mainly clear',
        wind_speed_10m: 10
      },
      current_units: {},
      provenance: { provider: 'Open-Meteo', license: 'CC-BY 4.0', attribution: 'Open-Meteo.com', fetched_at: '', cached: false }
    });
  });

  it('renders application header, CLIMORA brand identity, and default situation overview', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: /CLIMORA/i })).toBeInTheDocument();
    });

    // Subtitle & descriptor
    expect(screen.getByText(/From uncertain observations to verified climate intelligence/i)).toBeInTheDocument();
    expect(screen.getByText(/Uncertainty-aware, spatio-temporal evidence fusion for urban climate extremes/i)).toBeInTheDocument();

    // Nav tabs
    expect(screen.getByRole('link', { name: /Situation Overview/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Geospatial Climate Map/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rainfall Timeline & Provenance/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Evidence & Scientific Disclosures/i })).toBeInTheDocument();

    // Refresh and Diagnostics buttons
    expect(screen.getByRole('button', { name: /Refresh application data/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View system infrastructure telemetry/i })).toBeInTheDocument();
  });

  it('navigates to Evidence & Scientific Disclosures page and renders all 5 disclosures', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Evidence & Scientific Disclosures/i })).toBeInTheDocument();
    });

    const disclosuresLink = screen.getByRole('link', { name: /Evidence & Scientific Disclosures/i });
    fireEvent.click(disclosuresLink);

    // Check presence of all 5 mandatory disclosures
    expect(await screen.findByText(/1\. Study Area Coverage: Provisional Historical Core/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Rainfall Provenance: Synthetic Test Fixture/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Spatial Resolution & Grid Decoupling/i)).toBeInTheDocument();
    expect(screen.getByText(/4\. Backend Capabilities Scope Boundary/i)).toBeInTheDocument();
    expect(screen.getByText(/5\. Evidence Quality: Citizen Reports Are Witnesses/i)).toBeInTheDocument();
  });

  it('renders responsive wrapping navigation and lazy-loads the /citizen portal route', async () => {
    const { container } = render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Citizen Portal/i })).toBeInTheDocument();
    });

    const navInner = container.querySelector('.nav-inner-container');
    expect(navInner).not.toBeNull();
    expect(container.querySelectorAll('.nav-link').length).toBe(6);

    fireEvent.click(screen.getByRole('link', { name: /Citizen Portal/i }));
    expect(await screen.findByRole('heading', { name: /CLIMORA Citizen Portal/i })).toBeInTheDocument();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InteractiveMap } from '../components/dashboard/InteractiveMap';
import { getRainfallColor } from '../utils/rainfallColors';
import {
  mockStudyAreaGeoJsonResponse,
  mockSpatialUnitsGeoJsonResponse,
  mockHistoricalRainfallGeoJsonResponse
} from './fixtures/mockApiData';

// Mock react-leaflet to prevent JSDOM dimension / canvas errors during testing
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: any) => <div data-testid="mock-map-container">{children}</div>,
  TileLayer: () => <div data-testid="mock-tile-layer" />,
  GeoJSON: ({ data }: any) => <div data-testid="mock-geojson" data-count={data?.features?.length} />,
  Marker: ({ children, position }: any) => (
    <div data-testid="mock-marker" data-position={JSON.stringify(position)}>
      {children}
    </div>
  ),
  Popup: ({ children }: any) => <div data-testid="mock-popup">{children}</div>,
  useMap: () => ({ fitBounds: vi.fn(), flyTo: vi.fn() }),
  useMapEvents: () => ({})
}));

describe('InteractiveMap Component', () => {
  it('correctly maps rain rates to calibrated cartographic color bands', () => {
    // 0 mm/hr (Dry)
    const dry = getRainfallColor(0);
    expect(dry.fillColor).toBe('#f1f5f9');
    expect(dry.color).toBe('#94a3b8');

    // Light rain (<= 2.5 mm/hr)
    const light = getRainfallColor(1.5);
    expect(light.fillColor).toBe('#38bdf8');
    expect(light.color).toBe('#0284c7');

    // Moderate rain (2.5 to 7.5 mm/hr)
    const mod = getRainfallColor(5.0);
    expect(mod.fillColor).toBe('#2563eb');
    expect(mod.color).toBe('#1d4ed8');

    // Heavy rain (7.5 to 15 mm/hr)
    const heavy = getRainfallColor(12.0);
    expect(heavy.fillColor).toBe('#6366f1');
    expect(heavy.color).toBe('#4338ca');

    // Extreme torrential (> 15 mm/hr)
    const extreme = getRainfallColor(22.5);
    expect(extreme.fillColor).toBe('#a855f7');
    expect(extreme.color).toBe('#7e22ce');

    // Null / Missing
    const missing = getRainfallColor(null);
    expect(missing.color).toBe('#64748b');
  });

  it('renders map container, layer controls, and calibrated legend items', () => {
    render(
      <InteractiveMap
        boundaryGeoJson={mockStudyAreaGeoJsonResponse}
        spatialUnitsGeoJson={mockSpatialUnitsGeoJsonResponse}
        rainfallGeoJson={mockHistoricalRainfallGeoJsonResponse}
        loading={false}
        error={null}
        selectedOrigin="historical"
        selectedDate="2024-07-25"
        selectedIntervalLabelUtc="10:00 – 10:30 UTC"
      />
    );

    // Map title
    expect(screen.getByText('Pune Municipal Corporation Geospatial Map')).toBeInTheDocument();

    // Layer checkboxes
    const boundaryCheckbox = screen.getByLabelText(/Toggle provisional PMC core boundary/i);
    const gridCheckbox = screen.getByLabelText(/Toggle 500m spatial indexing grid/i);
    const rainfallCheckbox = screen.getByLabelText(/Toggle regional rainfall footprints layer/i);

    expect(boundaryCheckbox).toBeChecked();
    expect(gridCheckbox).toBeChecked();
    expect(rainfallCheckbox).toBeChecked();

    // Toggle interaction
    fireEvent.click(gridCheckbox);
    expect(gridCheckbox).not.toBeChecked();

    // Rainfall intensity legend swatches
    expect(screen.getByText('0.0 (Dry)')).toBeInTheDocument();
    expect(screen.getByText('0.1–2.5 (Light)')).toBeInTheDocument();
    expect(screen.getByText('2.5–7.5 (Mod)')).toBeInTheDocument();
    expect(screen.getByText('7.5–15.0 (Heavy)')).toBeInTheDocument();
    expect(screen.getByText('>15.0 (Extreme)')).toBeInTheDocument();

    // Active Interval Tag in floating badge
    expect(screen.getByText(/2024-07-25 10:00 – 10:30 UTC/i)).toBeInTheDocument();

    // Data Attribution & Disclaimer
    expect(screen.getByText(/DataMeet Pune \(2017\)/i)).toBeInTheDocument();
    expect(screen.getByText(/NASA GES DISC \(IMERG V07B\)/i)).toBeInTheDocument();
    expect(screen.getByText(/OpenStreetMap/i)).toBeInTheDocument();
  });

  it('renders error state with retry button when map fails to load', () => {
    const retryFn = vi.fn();
    render(
      <InteractiveMap
        boundaryGeoJson={null}
        spatialUnitsGeoJson={null}
        rainfallGeoJson={null}
        loading={false}
        error="Failed to load PostGIS geometries"
        onRetry={retryFn}
      />
    );

    expect(screen.getByText('Failed to load geospatial data')).toBeInTheDocument();
    expect(screen.getByText('Failed to load PostGIS geometries')).toBeInTheDocument();

    const retryBtn = screen.getByRole('button', { name: /Retry Request/i });
    fireEvent.click(retryBtn);
    expect(retryFn).toHaveBeenCalledTimes(1);
  });

  it('renders citizen observation markers on the map and triggers report modal callback', () => {
    const handleOpenReport = vi.fn();
    const mockObs = [
      {
        id: 'obs-001',
        sourceId: '1',
        studyAreaId: '1',
        dataOrigin: 'live',
        observationType: 'flood_report' as const,
        description: 'Roadway waterlogged',
        reportedSeverity: 'moderate' as const,
        observedAt: '2026-10-25T10:00:00Z',
        location: {
          latitude: 18.5135,
          longitude: 73.8475,
          method: 'gps' as const
        }
      }
    ];

    render(
      <InteractiveMap
        boundaryGeoJson={mockStudyAreaGeoJsonResponse}
        spatialUnitsGeoJson={mockSpatialUnitsGeoJsonResponse}
        rainfallGeoJson={mockHistoricalRainfallGeoJsonResponse}
        observations={mockObs}
        loading={false}
        error={null}
        onOpenReport={handleOpenReport}
      />
    );

    // Citizen Reports layer control shows count
    expect(screen.getByText('Citizen Reports (1)')).toBeInTheDocument();
    expect(screen.getByText('Active Evidence')).toBeInTheDocument();

    // Report CTA button
    const reportBtn = screen.getByRole('button', { name: /Report citizen flood observation/i });
    expect(reportBtn).toBeInTheDocument();
    fireEvent.click(reportBtn);
    expect(handleOpenReport).toHaveBeenCalledTimes(1);

    // Marker rendered with position
    const markers = screen.getAllByTestId('mock-marker');
    expect(markers.length).toBeGreaterThan(0);
    expect(markers[0]).toHaveAttribute('data-position', JSON.stringify([18.5135, 73.8475]));
  });
});

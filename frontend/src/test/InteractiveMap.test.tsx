import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InteractiveMap } from '../components/dashboard/InteractiveMap';
import { getRainfallColor } from '../utils/rainfallColors';
import {
  mockStudyAreaGeoJsonResponse,
  mockSpatialUnitsGeoJsonResponse,
  mockHistoricalRainfallGeoJsonResponse
} from './fixtures/mockApiData';
import type { ObservationItem } from '../api/types';

const mockSetView = vi.fn();
const mockFlyTo = vi.fn();

// Mock react-leaflet to prevent JSDOM dimension / canvas errors during testing
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: any) => <div data-testid="mock-map-container">{children}</div>,
  TileLayer: () => <div data-testid="mock-tile-layer" />,
  GeoJSON: ({ data, style }: any) => (
    <div
      data-testid="mock-geojson"
      data-count={data?.features?.length}
      data-style={typeof style === 'function' ? 'dynamic' : 'static'}
    />
  ),
  CircleMarker: ({ children, center }: any) => (
    <div data-testid="mock-circle-marker" data-lat={center[0]} data-lon={center[1]}>
      {children}
    </div>
  ),
  Marker: ({ children, position }: any) => (
    <div data-testid="mock-marker" data-position={JSON.stringify(position)}>
      {children}
    </div>
  ),
  Popup: ({ children }: any) => <div data-testid="mock-popup">{children}</div>,
  useMap: () => ({
    fitBounds: vi.fn(),
    setView: mockSetView,
    flyTo: mockFlyTo,
    invalidateSize: vi.fn()
  }),
  useMapEvents: () => ({})
}));

const mockObservations: ObservationItem[] = [
  {
    id: 'obs-uuid-1',
    observationType: 'flood_report',
    reportedSeverity: 'high',
    description: 'Deccan Gymkhana underpass submerged',
    observedAt: '2024-07-25T10:15:00Z',
    location: {
      latitude: 18.5204,
      longitude: 73.8567,
      accuracyM: 10,
      method: 'gps'
    }
  }
];

describe('InteractiveMap Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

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

  it('renders map container, high-contrast layer controls, and calibrated legend items on light panel', () => {
    render(
      <InteractiveMap
        boundaryGeoJson={mockStudyAreaGeoJsonResponse}
        spatialUnitsGeoJson={mockSpatialUnitsGeoJsonResponse}
        rainfallGeoJson={mockHistoricalRainfallGeoJsonResponse}
        observations={mockObservations}
        loading={false}
        error={null}
        selectedOrigin="historical"
        selectedDate="2024-07-25"
        selectedIntervalLabelUtc="10:00 – 10:30 UTC"
      />
    );

    // Map title
    expect(screen.getByText('Pune Municipal Corporation Geospatial Map')).toBeInTheDocument();

    // Layer Controls header
    expect(screen.getByText('Layer Controls:')).toBeInTheDocument();

    // Layer checkboxes
    const boundaryCheckbox = screen.getByLabelText(/Toggle provisional PMC core boundary/i);
    const gridCheckbox = screen.getByLabelText(/Toggle 500m spatial indexing grid/i);
    const rainfallCheckbox = screen.getByLabelText(/Toggle regional rainfall footprints layer/i);
    const reportsCheckbox = screen.getByLabelText(/Toggle citizen witness reports layer/i);

    expect(boundaryCheckbox).toBeChecked();
    expect(gridCheckbox).toBeChecked();
    expect(rainfallCheckbox).toBeChecked();
    expect(reportsCheckbox).toBeChecked();

    // Visible text labels for all 4 layers
    expect(screen.getByText('Study Area (PMC Boundary)')).toBeInTheDocument();
    expect(screen.getByText('500m Spatial Grid')).toBeInTheDocument();
    expect(screen.getByText('Rainfall Information (NASA IMERG)')).toBeInTheDocument();
    expect(screen.getByText(/Community Reports \(1\)/i)).toBeInTheDocument();

    // Rainfall intensity legend swatches and titles
    expect(screen.getByText('Rainfall Rate Legend (mm/hr):')).toBeInTheDocument();
    expect(screen.getByText('0.0 (Dry)')).toBeInTheDocument();
    expect(screen.getByText('0.1–2.5 (Light)')).toBeInTheDocument();
    expect(screen.getByText('2.5–7.5 (Mod)')).toBeInTheDocument();
    expect(screen.getByText('7.5–15.0 (Heavy)')).toBeInTheDocument();
    expect(screen.getByText('>15.0 (Extreme)')).toBeInTheDocument();
    expect(screen.getByText('Community Report')).toBeInTheDocument();

    // Active Interval Tag in floating badge
    expect(screen.getByText(/2024-07-25 10:00 – 10:30 UTC/i)).toBeInTheDocument();

    // Reset to Pune button
    const resetBtn = screen.getByRole('button', { name: /Reset to Study Area/i });
    expect(resetBtn).toBeInTheDocument();
    fireEvent.click(resetBtn);
    expect(mockSetView).toHaveBeenCalledWith([18.5204, 73.8567], 11);

    // Data Attribution & Disclaimer
    expect(screen.getByText(/DataMeet Pune \(2017\)/i)).toBeInTheDocument();
    expect(screen.getByText(/NASA GES DISC \(IMERG V07B\)/i)).toBeInTheDocument();
    expect(screen.getByText(/OpenStreetMap/i)).toBeInTheDocument();
  });

  it('independently toggles each layer without affecting other active layers', () => {
    render(
      <InteractiveMap
        boundaryGeoJson={mockStudyAreaGeoJsonResponse}
        spatialUnitsGeoJson={mockSpatialUnitsGeoJsonResponse}
        rainfallGeoJson={mockHistoricalRainfallGeoJsonResponse}
        observations={mockObservations}
        loading={false}
        error={null}
        selectedOrigin="historical"
        selectedDate="2024-07-25"
        selectedIntervalLabelUtc="10:00 – 10:30 UTC"
      />
    );

    // Initially, 3 GeoJSON layers (boundary, grid, rainfall) and 1 CircleMarker are rendered
    expect(screen.getAllByTestId('mock-geojson')).toHaveLength(3);
    expect(screen.getAllByTestId('mock-circle-marker')).toHaveLength(1);

    const boundaryCheckbox = screen.getByLabelText(/Toggle provisional PMC core boundary/i);
    const gridCheckbox = screen.getByLabelText(/Toggle 500m spatial indexing grid/i);
    const rainfallCheckbox = screen.getByLabelText(/Toggle regional rainfall footprints layer/i);
    const reportsCheckbox = screen.getByLabelText(/Toggle citizen witness reports layer/i);

    // 1. Toggle Boundary OFF
    fireEvent.click(boundaryCheckbox);
    expect(boundaryCheckbox).not.toBeChecked();
    expect(gridCheckbox).toBeChecked();
    expect(rainfallCheckbox).toBeChecked();
    expect(reportsCheckbox).toBeChecked();
    // GeoJSON layer count drops to 2 (grid, rainfall)
    expect(screen.getAllByTestId('mock-geojson')).toHaveLength(2);

    // 2. Toggle Grid OFF
    fireEvent.click(gridCheckbox);
    expect(gridCheckbox).not.toBeChecked();
    // GeoJSON layer count drops to 1 (rainfall)
    expect(screen.getAllByTestId('mock-geojson')).toHaveLength(1);

    // 3. Toggle Rainfall OFF
    fireEvent.click(rainfallCheckbox);
    expect(rainfallCheckbox).not.toBeChecked();
    // 0 GeoJSON layers remain
    expect(screen.queryByTestId('mock-geojson')).not.toBeInTheDocument();
    // But observation marker remains active!
    expect(screen.getAllByTestId('mock-circle-marker')).toHaveLength(1);

    // 4. Toggle Community Reports OFF
    fireEvent.click(reportsCheckbox);
    expect(reportsCheckbox).not.toBeChecked();
    expect(screen.queryByTestId('mock-circle-marker')).not.toBeInTheDocument();

    // 5. Re-enable Boundary and Community Reports
    fireEvent.click(boundaryCheckbox);
    fireEvent.click(reportsCheckbox);
    expect(boundaryCheckbox).toBeChecked();
    expect(reportsCheckbox).toBeChecked();
    expect(screen.getAllByTestId('mock-geojson')).toHaveLength(1);
    expect(screen.getAllByTestId('mock-circle-marker')).toHaveLength(1);
  });

  it('renders explicit error banner with retry button while keeping the base map interactive when data fails', () => {
    const retryFn = vi.fn();
    render(
      <InteractiveMap
        boundaryGeoJson={null}
        spatialUnitsGeoJson={null}
        rainfallGeoJson={null}
        loading={false}
        error="connect ECONNREFUSED 127.0.0.1:5433"
        onRetry={retryFn}
      />
    );

    // Error banner renders with clear explanation and retry button
    expect(screen.getByText('Failed to load geospatial data')).toBeInTheDocument();
    expect(screen.getByText('connect ECONNREFUSED 127.0.0.1:5433')).toBeInTheDocument();
    expect(screen.getByText(/The base map of Pune remains interactive/i)).toBeInTheDocument();

    // Map canvas is preserved and rendered
    expect(screen.getByTestId('mock-map-container')).toBeInTheDocument();

    // Retry button triggers callback
    const retryBtn = screen.getByRole('button', { name: /Retry Request/i });
    fireEvent.click(retryBtn);
    expect(retryFn).toHaveBeenCalledTimes(1);
  });

  it('triggers report modal callback when report incident button is clicked', () => {
    const handleOpenReport = vi.fn();
    render(
      <InteractiveMap
        boundaryGeoJson={mockStudyAreaGeoJsonResponse}
        spatialUnitsGeoJson={mockSpatialUnitsGeoJsonResponse}
        rainfallGeoJson={mockHistoricalRainfallGeoJsonResponse}
        observations={mockObservations}
        loading={false}
        error={null}
        onOpenReport={handleOpenReport}
      />
    );

    const reportBtn = screen.getByRole('button', { name: /Report citizen flood observation/i });
    expect(reportBtn).toBeInTheDocument();
    fireEvent.click(reportBtn);
    expect(handleOpenReport).toHaveBeenCalledTimes(1);
  });
});

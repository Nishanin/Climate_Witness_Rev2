import { MapPage } from '../pages/MapPage';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InteractiveMap } from '../components/dashboard/InteractiveMap';
import { apiClient } from '../api/client';
import type { HazardAssessmentGeoJsonResponse } from '../api/types';

// Mock react-leaflet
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
  CircleMarker: ({ children }: any) => <div data-testid="mock-circle-marker">{children}</div>,
  Marker: ({ children }: any) => <div data-testid="mock-marker">{children}</div>,
  Popup: ({ children }: any) => <div data-testid="mock-popup">{children}</div>,
  useMap: () => ({
    fitBounds: vi.fn(),
    setView: vi.fn(),
    flyTo: vi.fn(),
    invalidateSize: vi.fn()
  }),
  useMapEvents: () => ({})
}));

const mockHazardGeoJson: HazardAssessmentGeoJsonResponse = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'unit-1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [73.85, 18.52],
            [73.86, 18.52],
            [73.86, 18.53],
            [73.85, 18.53],
            [73.85, 18.52]
          ]
        ]
      },
      properties: {
        spatialUnitId: 'unit-1',
        cellKey: 'cell_500m_01',
        studyAreaId: '1',
        state: 'corroborated',
        assessmentCategory: 'urgent_review',
        evidenceSupportScore: 0.90,
        scoreKind: 'uncalibrated_heuristic',
        explanation: 'Multi-witness flood confirmation with concurrent heavy rain.',
        uniqueWitnesses: 2,
        passedQcCount: 2,
        floodImageCount: 1,
        hasLiveWeather: true,
        hasHistoricalRain: true,
        validAt: '2026-11-06T12:00:00Z',
        computedAt: '2026-11-06T12:00:00Z',
        method: 'B2_qc_fusion',
        methodVersion: '1.0.0',
        configHash: '1bc45eb7b905470b',
        limitations: [
          'Assessment scores are uncalibrated deterministic heuristics, NOT calibrated flood probabilities.'
        ]
      }
    },
    {
      type: 'Feature',
      id: 'unit-2',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [73.86, 18.52],
            [73.87, 18.52],
            [73.87, 18.53],
            [73.86, 18.53],
            [73.86, 18.52]
          ]
        ]
      },
      properties: {
        spatialUnitId: 'unit-2',
        cellKey: 'cell_500m_02',
        studyAreaId: '1',
        state: 'insufficient_evidence',
        assessmentCategory: 'insufficient_evidence',
        evidenceSupportScore: null,
        scoreKind: 'none',
        explanation: 'Insufficient evidence available for spatial unit.',
        uniqueWitnesses: 0,
        passedQcCount: 0,
        floodImageCount: 0,
        hasLiveWeather: false,
        hasHistoricalRain: false,
        validAt: '2026-11-06T12:00:00Z',
        computedAt: '2026-11-06T12:00:00Z',
        method: 'B2_qc_fusion',
        methodVersion: '1.0.0',
        configHash: '1bc45eb7b905470b',
        limitations: [
          'Absence of citizen observations must never be interpreted as certified safety.'
        ]
      }
    }
  ],
  meta: {
    studyAreaId: '1',
    algorithmVersion: '1.0.0',
    method: 'B2_qc_fusion',
    referenceTime: '2026-11-06T12:00:00Z',
    pagination: {
      total: 2,
      limit: 100,
      offset: 0,
      returned: 2
    },
    scientificDisclaimers: [
      'Assessment scores are uncalibrated deterministic heuristics, NOT calibrated flood probabilities.'
    ]
  }
};

describe('Milestone 4 — Unsafe Area Assessment Map Layer & API Client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Unsafe Assessment Areas layer checkbox and legend categories', () => {
    render(
      <InteractiveMap
        boundaryGeoJson={null}
        spatialUnitsGeoJson={null}
        rainfallGeoJson={null}
        hazardAssessmentsGeoJson={mockHazardGeoJson}
        loading={false}
        error={null}
      />
    );

    // Checkbox presence
    const hazardCheckbox = screen.getByLabelText(/Toggle unsafe assessment areas layer/i);
    expect(hazardCheckbox).toBeInTheDocument();
    expect(hazardCheckbox).toBeChecked();

    // Legend elements
    expect(screen.getByText('Unsafe Area Assessment (500m):')).toBeInTheDocument();
    expect(screen.getByText('Insufficient Evidence')).toBeInTheDocument();
    expect(screen.getByText(/No Active Hazard Signal Detected/i)).toBeInTheDocument();
    expect(screen.getByText('Moderate')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Urgent Review')).toBeInTheDocument();
  });

  it('toggles unsafe area assessment layer visibility via checkbox', () => {
    render(
      <InteractiveMap
        boundaryGeoJson={null}
        spatialUnitsGeoJson={null}
        rainfallGeoJson={null}
        hazardAssessmentsGeoJson={mockHazardGeoJson}
        loading={false}
        error={null}
      />
    );

    const hazardCheckbox = screen.getByLabelText(/Toggle unsafe assessment areas layer/i);
    expect(screen.getByTestId('mock-geojson')).toBeInTheDocument();

    // Toggle off
    fireEvent.click(hazardCheckbox);
    expect(hazardCheckbox).not.toBeChecked();
    expect(screen.queryByTestId('mock-geojson')).not.toBeInTheDocument();

    // Toggle back on
    fireEvent.click(hazardCheckbox);
    expect(hazardCheckbox).toBeChecked();
    expect(screen.getByTestId('mock-geojson')).toBeInTheDocument();
  });

  it('apiClient provides typed getHazardAssessments and getHazardAssessmentsGeoJson methods', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [], meta: { count: 0 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-hazard-1' }
      })
    );

    await apiClient.getHazardAssessments('1', { limit: 50, asOf: '2026-11-06T12:00:00Z' });

    expect(fetchSpy).toHaveBeenCalled();
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/hazards/assessments');
    expect(calledUrl).toContain('format=json');
    expect(calledUrl).toContain('studyAreaId=1');
    expect(calledUrl).toContain('limit=50');
    expect(calledUrl).toContain('asOf=2026-11-06T12%3A00%3A00Z');
  });

  it('apiClient getHazardAssessmentsGeoJson requests format=geojson', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockHazardGeoJson), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-hazard-2' }
      })
    );

    const res = await apiClient.getHazardAssessmentsGeoJson('1');

    expect(fetchSpy).toHaveBeenCalled();
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/hazards/assessments');
    expect(calledUrl).toContain('format=geojson');
    expect(res.type).toBe('FeatureCollection');
  });
  it('renders accessible warning notice in MapPage when hazard layer encounters an error (AUD-08)', () => {
    const defaultState: any = {
      boundaryGeoJson: null,
      spatialUnitsGeoJson: null,
      rainfallRecords: [],
      rainfallMeta: null,
      rainfallGeoJson: null,
      loading: false,
      rainfallLoading: false,
      refresh: vi.fn(),
      selectedOrigin: 'historical',
      selectedDate: '2024-07-25',
      selectedSlotIndex: 0,
      selectedIntervalLabelUtc: '00:00 – 00:29 UTC',
      selectedIntervalLabelIst: '05:30 – 05:59 IST',
      isPlaying: false,
      studyAreaError: null,
      setSelectedOrigin: vi.fn(),
      setSelectedDate: vi.fn(),
      setSelectedSlotIndex: vi.fn(),
      nextSlot: vi.fn(),
      prevSlot: vi.fn(),
      togglePlay: vi.fn(),
      observations: [],
      hazardAssessmentsGeoJson: null,
      hazardError: 'Database connection offline',
      focusedLocation: null,
      openReportModal: vi.fn()
    };

    render(<MapPage {...defaultState} />);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText(/Unsafe-area assessment layer is currently unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Base map and community reports remain active/i)).toBeInTheDocument();
  });
});

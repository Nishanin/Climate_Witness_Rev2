import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EvidencePanel } from '../components/dashboard/EvidencePanel';
import { mockStudyAreaListResponse, mockRainfallResponse } from './fixtures/mockApiData';

describe('EvidencePanel Component', () => {
  it('renders source-specific evidence for satellite, boundary, 500m grid, and ground sensors', () => {
    render(
      <EvidencePanel
        studyArea={mockStudyAreaListResponse.data[0]}
        rainfallRecords={mockRainfallResponse.data}
        rainfallMeta={mockRainfallResponse.meta}
        spatialUnitsCount={1168}
      />
    );

    // Section title
    expect(screen.getByText('Multi-Source Climate Evidence & Provenance')).toBeInTheDocument();

    // Source 1: Satellite
    expect(screen.getByText('NASA GPM IMERG (Early Run)')).toBeInTheDocument();
    expect(screen.getByText(/3B-HHR\.MS\.MRG\.3IMERG/i)).toBeInTheDocument();
    expect(screen.getByText(/~0\.1° \(~10 km nominal cell size\)/i)).toBeInTheDocument();
    expect(screen.getByText('Synthetic Fixture')).toBeInTheDocument();

    // Source 2: Boundary
    expect(screen.getByText('PMC Pune Core (DataMeet 2017)')).toBeInTheDocument();
    expect(screen.getByText(/15 Administrative Wards/i)).toBeInTheDocument();
    expect(screen.getByText(/251\.13 km²/i)).toBeInTheDocument();

    // Source 3: Spatial Grid
    expect(screen.getByText('500 m Regular Spatial Cells')).toBeInTheDocument();
    expect(screen.getByText('1,168 Active Units')).toBeInTheDocument();

    // Source 4: In-Situ Ground
    expect(screen.getByText('Ground Sensors & Citizen Reports')).toBeInTheDocument();
    expect(screen.getByText('Milestone 3 Planned')).toBeInTheDocument();
  });
});

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SituationHeader } from '../components/dashboard/SituationHeader';
import { mockStudyAreaListResponse, mockRainfallResponse, mockHistoricalRainfallResponse } from './fixtures/mockApiData';

describe('SituationHeader Component', () => {
  it('renders the central 3-question situation framework with real metadata', () => {
    render(
      <SituationHeader
        studyArea={mockStudyAreaListResponse.data[0]}
        rainfallRecords={mockRainfallResponse.data}
        rainfallMeta={mockRainfallResponse.meta}
        loading={false}
      />
    );

    // Study area and provisional badge
    expect(screen.getByText('PMC_Pune')).toBeInTheDocument();
    expect(screen.getByText('Provisional 2017 Core')).toBeInTheDocument();

    // Central 3 questions
    expect(screen.getByText('1. What is happening?')).toBeInTheDocument();
    expect(screen.getByText('2. Where is it happening?')).toBeInTheDocument();
    expect(screen.getByText('3. How strong is the evidence?')).toBeInTheDocument();

    // Specific situation details
    expect(screen.getByText(/Precipitation Signal Detected/i)).toBeInTheDocument();
    expect(screen.getByText(/Pune Core Basin/i)).toBeInTheDocument();
    expect(screen.getByText(/Degraded \(Synthetic Fixture\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Synthetic Test Window/i)).toBeInTheDocument();
  });

  it('renders Satellite Estimate badge when real NASA historical data is provided', () => {
    render(
      <SituationHeader
        studyArea={mockStudyAreaListResponse.data[0]}
        rainfallRecords={mockHistoricalRainfallResponse.data}
        rainfallMeta={mockHistoricalRainfallResponse.meta}
        loading={false}
      />
    );

    expect(screen.getByText(/Satellite Estimate \(V07B\)/i)).toBeInTheDocument();
  });
});

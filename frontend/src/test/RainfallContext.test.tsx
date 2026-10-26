import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RainfallContext } from '../components/dashboard/RainfallContext';
import { mockRainfallResponse, mockHistoricalRainfallResponse } from './fixtures/mockApiData';

describe('RainfallContext Component', () => {
  it('renders synthetic test warning, decoupling note, and measurement records', () => {
    render(
      <RainfallContext
        records={mockRainfallResponse.data}
        meta={mockRainfallResponse.meta}
        loading={false}
        error={null}
      />
    );

    // Title and Synthetic badge
    expect(screen.getByText('Environmental Rainfall Context')).toBeInTheDocument();
    expect(screen.getByText('Synthetic / Illustrative Test Data')).toBeInTheDocument();

    // Mandatory Caveat Alert
    expect(screen.getByText('SYNTHETIC TEST FIXTURE WARNING')).toBeInTheDocument();
    expect(
      screen.getByText(/NOT authenticated NASA satellite observations/i)
    ).toBeInTheDocument();

    // Resolution decoupling explanation
    expect(
      screen.getByText(/Spatial Resolution Decoupling/i)
    ).toBeInTheDocument();

    // Table values
    expect(screen.getByText('18.4')).toBeInTheDocument();
    expect(screen.getByText('24.2')).toBeInTheDocument();
  });

  it('renders authentic satellite precipitation estimate badge without claiming verified ground observation', () => {
    render(
      <RainfallContext
        records={mockHistoricalRainfallResponse.data}
        meta={mockHistoricalRainfallResponse.meta}
        loading={false}
        error={null}
        selectedDate="2024-07-25"
        selectedIntervalLabelUtc="09:00 – 09:30 UTC"
      />
    );

    // Badge identifies as satellite precipitation estimate
    expect(screen.getByText(/Satellite Precipitation Estimate \(NASA V07B\)/i)).toBeInTheDocument();
    // No synthetic warning when real data is loaded
    expect(screen.queryByText('SYNTHETIC TEST FIXTURE WARNING')).not.toBeInTheDocument();
    // Authentic value displayed
    expect(screen.getByText('8.68')).toBeInTheDocument();
    expect(screen.getByText(/2024-07-25 09:00 – 09:30 UTC/i)).toBeInTheDocument();
  });

  it('renders empty state when zero rainfall observations are present', () => {
    render(
      <RainfallContext
        records={[]}
        meta={{
          ...mockRainfallResponse.meta,
          pagination: { total: 0, limit: 50, offset: 0, count: 0, hasMore: false }
        }}
        loading={false}
        error={null}
      />
    );

    expect(screen.getByText(/No rainfall observations found/i)).toBeInTheDocument();
  });
});

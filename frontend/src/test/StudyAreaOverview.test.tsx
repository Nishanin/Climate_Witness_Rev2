import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StudyAreaOverview } from '../components/dashboard/StudyAreaOverview';
import { mockPmcStudyArea } from './fixtures/mockApiData';

describe('StudyAreaOverview Component', () => {
  it('renders study area name, area, ward count, and provisional boundary badge', () => {
    render(
      <StudyAreaOverview
        studyArea={mockPmcStudyArea}
        spatialUnitsCount={1168}
        loading={false}
      />
    );

    // Title and machine slug
    expect(screen.getByText('Pune Municipal Corporation')).toBeInTheDocument();
    expect(screen.getByText('(PMC_Pune)')).toBeInTheDocument();

    // Prominent Provisional badge
    expect(screen.getByText('Provisional 2017 Core Boundary')).toBeInTheDocument();

    // Mandatory boundary limitation banner
    expect(
      screen.getByText(/Excludes 34 peripheral villages merged in late-2017 and June 2021/i)
    ).toBeInTheDocument();

    // Surface metrics
    expect(screen.getByText('251.13 km²')).toBeInTheDocument();
    expect(screen.getByText('15 Wards')).toBeInTheDocument();
    expect(screen.getByText('1,168 Cells')).toBeInTheDocument();
  });

  it('renders empty message when no study area is available', () => {
    render(
      <StudyAreaOverview
        studyArea={null}
        spatialUnitsCount={null}
        loading={false}
      />
    );

    expect(screen.getByText(/No active study area loaded/i)).toBeInTheDocument();
  });
});

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ServiceStatusDeck } from '../components/dashboard/ServiceStatusDeck';
import { mockHealthResponse, mockReadinessReadyResponse, mockReadinessDegradedResponse } from './fixtures/mockApiData';

describe('ServiceStatusDeck Component', () => {
  it('renders process liveness and dependency readiness in separate panels', () => {
    render(
      <ServiceStatusDeck
        health={mockHealthResponse}
        readiness={mockReadinessReadyResponse}
        healthError={null}
        readinessError={null}
        loading={false}
      />
    );

    // Both panels must be clearly labeled and present
    expect(screen.getByText('Process Liveness (HTTP API)')).toBeInTheDocument();
    expect(screen.getByText('Dependency Readiness (DB & PostGIS)')).toBeInTheDocument();

    // Liveness details
    expect(screen.getByText(/Online \(200 OK\)/i)).toBeInTheDocument();
    expect(screen.getByText(/120 seconds/i)).toBeInTheDocument();

    // Dependency readiness details
    expect(screen.getByText(/Dependencies Ready/i)).toBeInTheDocument();
    expect(screen.getByText(/v3.3.2/i)).toBeInTheDocument();
    expect(screen.getByText(/climate_witness_dev \(cw_app\)/i)).toBeInTheDocument();

    // Decoupling note
    expect(screen.getByText(/A healthy process liveness probe is not proof that the database is operational/i)).toBeInTheDocument();
  });

  it('renders degraded 503 status when dependencies are unhealthy', () => {
    render(
      <ServiceStatusDeck
        health={mockHealthResponse}
        readiness={mockReadinessDegradedResponse}
        healthError={null}
        readinessError="PostGIS extension unavailable"
        loading={false}
      />
    );

    // Liveness remains healthy
    expect(screen.getByText(/Online \(200 OK\)/i)).toBeInTheDocument();

    // Readiness shows degraded state
    expect(screen.getByText(/Degraded \(503\)/i)).toBeInTheDocument();
    expect(screen.getByText(/PostGIS extension unavailable/i)).toBeInTheDocument();
  });

  it('renders offline error when API is completely unreachable', () => {
    render(
      <ServiceStatusDeck
        health={null}
        readiness={null}
        healthError="Connection refused on port 3001"
        readinessError="Connection refused on port 3001"
        loading={false}
      />
    );

    expect(screen.getAllByText(/Unavailable/i)).toHaveLength(2);
    expect(screen.getAllByText(/Connection refused on port 3001/i)).toHaveLength(2);
  });
});

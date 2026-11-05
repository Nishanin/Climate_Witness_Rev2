import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ServiceStatusDeck } from '../components/dashboard/ServiceStatusDeck';
import { mockHealthResponse, mockReadinessReadyResponse, mockReadinessDegradedResponse } from './fixtures/mockApiData';
import type { ReadinessResponse } from '../api/types';

const mockReadinessWithMLReady: ReadinessResponse = {
  ...mockReadinessReadyResponse,
  dependencies: {
    ...mockReadinessReadyResponse.dependencies,
    mlService: {
      status: 'available',
      endpoint: 'http://127.0.0.1:5001/health',
      model: 'mobilenet_v3_large_augmented',
      version: '2.0.0',
      device: 'cpu'
    }
  }
};

const mockReadinessWithMLOffline: ReadinessResponse = {
  ...mockReadinessDegradedResponse,
  dependencies: {
    ...mockReadinessDegradedResponse.dependencies,
    mlService: {
      status: 'unavailable',
      endpoint: 'http://127.0.0.1:5001/health',
      message: 'ML HTTP inference server is offline on port 5001 (CLI fallback active)'
    }
  }
};

describe('ServiceStatusDeck Component', () => {
  it('renders process liveness, database readiness, and ML inference service in 3 separate panels', () => {
    render(
      <ServiceStatusDeck
        health={mockHealthResponse}
        readiness={mockReadinessWithMLReady}
        healthError={null}
        readinessError={null}
        loading={false}
      />
    );

    // All 3 panels must be clearly labeled and present
    expect(screen.getByText('Process Liveness (HTTP API)')).toBeInTheDocument();
    expect(screen.getByText('Dependency Readiness (DB & PostGIS)')).toBeInTheDocument();
    expect(screen.getByText('ML Vision Inference Service')).toBeInTheDocument();

    // Panel 1: Liveness details
    expect(screen.getByText(/Online \(200 OK\)/i)).toBeInTheDocument();
    expect(screen.getByText(/120 seconds/i)).toBeInTheDocument();

    // Panel 2: Dependency readiness details
    expect(screen.getByText(/Dependencies Ready/i)).toBeInTheDocument();
    expect(screen.getByText(/v3.3.2/i)).toBeInTheDocument();
    expect(screen.getByText(/climate_witness_dev \(cw_app\)/i)).toBeInTheDocument();

    // Panel 3: ML Service operational details
    expect(screen.getByText(/Online \(Port 5001\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Online \(CUDA \/ CPU\)/i)).toBeInTheDocument();
    expect(screen.getByText(/mobilenet_v3_large_augmented/i)).toBeInTheDocument();

    // Decoupling note
    expect(screen.getByText(/A healthy process liveness probe is not proof that the database is operational/i)).toBeInTheDocument();
  });

  it('renders degraded 503 status when DB is unhealthy and ML service is in fallback mode', () => {
    render(
      <ServiceStatusDeck
        health={mockHealthResponse}
        readiness={mockReadinessWithMLOffline}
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

    // ML service shows fallback state with friendly explanation
    expect(screen.getAllByText(/CLI Fallback Active/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Subprocess CLI Active/i)).toBeInTheDocument();
    expect(screen.getByText(/ML HTTP inference server is offline on port 5001/i)).toBeInTheDocument();
  });

  it('renders offline error when API is completely unreachable and handles retry', () => {
    const onRetryMock = vi.fn();
    render(
      <ServiceStatusDeck
        health={null}
        readiness={null}
        healthError="Connection refused on port 3001"
        readinessError="Connection refused on port 3001"
        loading={false}
        onRetry={onRetryMock}
      />
    );

    expect(screen.getAllByText(/Unavailable/i)).toHaveLength(2);
    expect(screen.getAllByText(/Connection refused on port 3001/i)).toHaveLength(2);

    const retryBtn = screen.getByRole('button', { name: /Check Again/i });
    expect(retryBtn).toBeInTheDocument();
    fireEvent.click(retryBtn);
    expect(onRetryMock).toHaveBeenCalledTimes(1);
  });
});

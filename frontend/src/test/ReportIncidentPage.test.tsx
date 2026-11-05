import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReportIncidentPage } from '../pages/ReportIncidentPage';
import { ObservationsFeed } from '../components/dashboard/ObservationsFeed';
import { apiClient, ApiClientError } from '../api/client';
import type { ObservationResponse, ObservationListResponse } from '../api/types';

const mockSuccessResponse: ObservationResponse = {
  data: {
    id: 'test-obs-1234',
    observationType: 'flood_report',
    reportedSeverity: 'high',
    description: 'Deccan Gymkhana underpass submerged',
    observedAt: '2026-11-05T12:00:00Z',
    location: {
      latitude: 18.5204,
      longitude: 73.8567,
      accuracyM: 10,
      method: 'gps'
    },
    structuralAssessment: {
      validityStatus: 'passed_structural_checks',
      confidenceScore: 0.95,
      flags: [],
      engineVersion: 'v1.0.0'
    }
  }
};

const defaultEmptyListResponse: ObservationListResponse = {
  data: [],
  meta: { count: 0 }
};

describe('ReportIncidentPage Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, 'listObservations').mockResolvedValue(defaultEmptyListResponse);
  });

  it('renders form inputs with default Pune coordinates', async () => {
    render(<ReportIncidentPage />);
    expect(screen.getByRole('heading', { name: /Report an Incident/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/What did you observe\?/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Observed Severity/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Description & Nearby Landmarks/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('18.5204')).toBeInTheDocument();
    expect(screen.getByDisplayValue('73.8567')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit Ground Observation/i })).toBeInTheDocument();
  });

  it('validates description input before submission', async () => {
    render(<ReportIncidentPage />);
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    const form = submitBtn.closest('form')!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/Please provide a short description of the incident/i)).toBeInTheDocument();
    });
  });

  it('preserves form inputs and retains idempotency key on failure for retry', async () => {
    let capturedKeys: string[] = [];

    const mockCreate = vi.spyOn(apiClient, 'createObservation').mockImplementation(async (_payload, options) => {
      if (options?.idempotencyKey) {
        capturedKeys.push(options.idempotencyKey);
      }
      throw new ApiClientError(503, 'DATABASE_ERROR', 'Connection refused on port 5433');
    });

    render(<ReportIncidentPage />);

    // Fill in description
    const descInput = screen.getByLabelText(/Description & Nearby Landmarks/i);
    fireEvent.change(descInput, { target: { value: 'Water level rising rapidly at JM Road' } });

    // Submit form (1st attempt)
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    // Expect friendly error banner and preserved inputs
    await waitFor(() => {
      expect(screen.getByText(/The reporting database is currently unavailable/i)).toBeInTheDocument();
      expect(screen.getByText(/Your entered description and coordinates have been safely preserved/i)).toBeInTheDocument();
    });

    // Inputs must remain in the input elements
    expect(screen.getByDisplayValue('Water level rising rapidly at JM Road')).toBeInTheDocument();
    expect(screen.getByDisplayValue('18.5204')).toBeInTheDocument();

    // Submit button transitions to "Retry Incident Submission"
    const retryBtn = screen.getByRole('button', { name: /Retry Incident Submission/i });
    expect(retryBtn).toBeInTheDocument();

    // Now mock success for the second attempt
    mockCreate.mockImplementationOnce(async (_payload, options) => {
      if (options?.idempotencyKey) {
        capturedKeys.push(options.idempotencyKey);
      }
      return mockSuccessResponse;
    });

    // Click retry
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText(/Report Submitted Successfully/i)).toBeInTheDocument();
    });

    // Verify idempotencyKey was retained across retry attempt!
    expect(capturedKeys.length).toBe(2);
    expect(capturedKeys[0]).toBe(capturedKeys[1]);
  });
});

describe('ObservationsFeed Component — Distinct States', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders unavailable state with retry when database is offline', async () => {
    vi.spyOn(apiClient, 'listObservations').mockRejectedValue(
      new ApiClientError(503, 'SERVICE_UNAVAILABLE', 'Database is not ready')
    );

    render(<ObservationsFeed />);

    await waitFor(() => {
      expect(screen.getByText(/Community reports are temporarily unavailable/i)).toBeInTheDocument();
      expect(screen.getByText(/The local observation database service could not be reached/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Retry Fetch/i })).toBeInTheDocument();
    });

    // Must NOT display misleading "0 on file"
    expect(screen.queryByText(/0 on file/i)).not.toBeInTheDocument();
  });

  it('renders loaded empty state when 0 observations exist', async () => {
    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce(defaultEmptyListResponse);

    render(<ObservationsFeed />);

    await waitFor(() => {
      expect(screen.getByText(/0 submitted/i)).toBeInTheDocument();
      expect(screen.getByText(/No community reports have been submitted yet/i)).toBeInTheDocument();
    });
  });

  it('renders populated state when observations exist', async () => {
    const populatedResponse: ObservationListResponse = {
      data: [mockSuccessResponse.data],
      meta: { count: 1 }
    };
    vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce(populatedResponse);

    render(<ObservationsFeed />);

    await waitFor(() => {
      expect(screen.getByText(/1 on file/i)).toBeInTheDocument();
      expect(screen.getByText(/Deccan Gymkhana underpass submerged/i)).toBeInTheDocument();
    });
  });
});

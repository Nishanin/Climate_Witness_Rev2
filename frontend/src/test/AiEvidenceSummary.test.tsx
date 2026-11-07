import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AiEvidenceSummary } from '../components/dashboard/AiEvidenceSummary';
import { apiClient, ApiClientError } from '../api/client';
import type { AiInterpretationResponse } from '../api/types';

describe('AiEvidenceSummary Component (PCCOE Indradhanu Hackathon 2026)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const mockInterpretationResponse: AiInterpretationResponse = {
    status: 'completed',
    modelId: 'climora-nugen-aligned-qwen',
    interpretation: {
      summary: 'Water accumulation observed outside building entrance.',
      reported_condition: 'water_accumulation',
      reported_impact: 'Vehicles experiencing difficulty passing through.',
      reported_time: 'After 30 minutes of rain',
      missing_information: ['Exact water depth in cm', 'Drainage blockage status'],
      requires_human_review: true
    },
    disclaimer: 'AI-assisted interpretation of citizen text. Uncalibrated natural language processing; not an official flood confirmation or physical hazard prediction.',
    latencyMs: 142,
    timestamp: '2026-11-06T18:00:00.000Z'
  };

  it('renders initial container with header, Nugen Intelligence badge, and analyze button', () => {
    render(
      <AiEvidenceSummary
        description="A lot of water is accumulating near our society entrance after heavy rain."
      />
    );

    expect(screen.getByText('AI Evidence Summary')).toBeInTheDocument();
    expect(screen.getByText('Nugen Intelligence')).toBeInTheDocument();
    expect(screen.getByText('Analyze with AI')).toBeInTheDocument();
  });

  it('renders pre-populated initial interpretation when provided', () => {
    render(
      <AiEvidenceSummary
        description="A lot of water is accumulating near our society entrance after heavy rain."
        initialInterpretation={mockInterpretationResponse}
      />
    );

    expect(screen.getByText('Reported Condition: Water Accumulation')).toBeInTheDocument();
    expect(screen.getByText('Water accumulation observed outside building entrance.')).toBeInTheDocument();
    expect(screen.getByText('Vehicles experiencing difficulty passing through.')).toBeInTheDocument();
    expect(screen.getByText('Timeframe: After 30 minutes of rain')).toBeInTheDocument();
    expect(screen.getByText('Human Review Recommended')).toBeInTheDocument();
    expect(screen.getByText(/Exact water depth in cm/)).toBeInTheDocument();
    expect(screen.getByText(/Drainage blockage status/)).toBeInTheDocument();
    expect(screen.getByText(/Epistemic Notice:/)).toBeInTheDocument();
  });

  it('triggers API call on button click, shows loading, and displays results', async () => {
    const interpretSpy = vi.spyOn(apiClient, 'interpretReport').mockResolvedValue({
      data: mockInterpretationResponse
    });

    render(
      <AiEvidenceSummary
        description="A lot of water is accumulating near our society entrance."
        observationId="obs-123"
      />
    );

    const analyzeBtn = screen.getByText('Analyze with AI');
    fireEvent.click(analyzeBtn);

    expect(interpretSpy).toHaveBeenCalledWith({
      description: 'A lot of water is accumulating near our society entrance.',
      observationId: 'obs-123'
    });

    await waitFor(() => {
      expect(screen.getByText('Reported Condition: Water Accumulation')).toBeInTheDocument();
    });

    expect(screen.getByText('142 ms • Model:')).toBeInTheDocument();
  });

  it('toggles visibility of original citizen text', () => {
    render(
      <AiEvidenceSummary
        description="Original citizen raw observation description."
        initialInterpretation={mockInterpretationResponse}
      />
    );

    const toggleBtn = screen.getByText('View original citizen text');
    fireEvent.click(toggleBtn);

    expect(screen.getByText('"Original citizen raw observation description."')).toBeInTheDocument();
    expect(screen.getByText('Hide original citizen text')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Hide original citizen text'));
    expect(screen.queryByText('"Original citizen raw observation description."')).not.toBeInTheDocument();
  });

  it('renders error state and allows retry on failure', async () => {
    const interpretSpy = vi.spyOn(apiClient, 'interpretReport')
      .mockRejectedValueOnce(new ApiClientError(503, 'NUGEN_DISABLED', 'Nugen service disabled'))
      .mockResolvedValueOnce({ data: mockInterpretationResponse });

    render(
      <AiEvidenceSummary
        description="A lot of water is accumulating near our society entrance."
      />
    );

    fireEvent.click(screen.getByText('Analyze with AI'));

    await waitFor(() => {
      expect(screen.getByText(/Nugen AI inference service is currently disabled/)).toBeInTheDocument();
    });

    // Retry action
    const retryBtn = screen.getByText('Retry');
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Reported Condition: Water Accumulation')).toBeInTheDocument();
    });

    expect(interpretSpy).toHaveBeenCalledTimes(2);
  });
});


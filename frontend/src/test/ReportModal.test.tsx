import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReportModal } from '../components/reporting/ReportModal';
import * as clientModule from '../api/client';
import { resetMockObservationState, setSimulatedFailureMode } from '../api/mockObservationAdapter';

// Mock react-leaflet
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: any) => <div data-testid="mock-map-container">{children}</div>,
  TileLayer: () => <div data-testid="mock-tile-layer" />,
  GeoJSON: () => <div data-testid="mock-geojson" />,
  Marker: ({ children }: any) => <div data-testid="mock-marker">{children}</div>,
  Popup: ({ children }: any) => <div data-testid="mock-popup">{children}</div>,
  useMap: () => ({ fitBounds: vi.fn(), flyTo: vi.fn() }),
  useMapEvents: () => ({})
}));

describe('Citizen Observation Reporting Workflow (ReportModal & ReportForm)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetMockObservationState();
    window.localStorage.clear();
    clientModule.setObservationMockMode(true);
  });

  it('renders modal dialog with accessible labels, restrained dev indicator, and all required form controls', () => {
    const handleClose = vi.fn();
    const handleSubmit = vi.fn();

    render(
      <ReportModal
        isOpen={true}
        onClose={handleClose}
        onObservationSubmitted={handleSubmit}
      />
    );

    // Modal Title & Dialog
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Submit Ground Observation/i })).toBeInTheDocument();

    // Restrained dev indicator in DEV mode; NO loud demo fixture branding
    expect(screen.getByText(/Development mode: Local mock observation adapter active/i)).toBeInTheDocument();
    expect(screen.queryByText(/DEMO FIXTURE MODE/i)).not.toBeInTheDocument();

    // Form inputs
    expect(screen.getByText('Observation Type')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Flood Report/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Water Level/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Road Issue/i })).toBeInTheDocument();

    expect(screen.getByText('Reported Severity')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Moderate/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Critical/i })).toBeInTheDocument();

    expect(screen.getByLabelText(/Observed Time/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Set to Now/i })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Use My GPS/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Latitude/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Longitude/i)).toBeInTheDocument();

    expect(screen.getByPlaceholderText(/Describe street landmarks/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit Ground Observation/i })).toBeInTheDocument();
  });

  it('handles GPS geolocation capture successfully with accuracy feedback', async () => {
    const mockGeolocation = {
      getCurrentPosition: vi.fn().mockImplementation((success) => {
        success({
          coords: {
            latitude: 18.5135,
            longitude: 73.8475,
            accuracy: 12
          }
        });
      })
    };
    // @ts-ignore
    global.navigator.geolocation = mockGeolocation;

    render(
      <ReportModal
        isOpen={true}
        onClose={vi.fn()}
        onObservationSubmitted={vi.fn()}
      />
    );

    const gpsBtn = screen.getByRole('button', { name: /Use My GPS/i });
    fireEvent.click(gpsBtn);

    await waitFor(() => {
      expect(screen.getByText(/Accuracy: ±12 m/i)).toBeInTheDocument();
      expect(screen.getByText(/GPS Device Sensor/i)).toBeInTheDocument();
    });

    const latInput = screen.getByLabelText(/Latitude/i) as HTMLInputElement;
    const lonInput = screen.getByLabelText(/Longitude/i) as HTMLInputElement;
    expect(latInput.value).toBe('18.5135');
    expect(lonInput.value).toBe('73.8475');
  });

  it('displays user-friendly error feedback when GPS permission is denied', async () => {
    const mockGeolocation = {
      getCurrentPosition: vi.fn().mockImplementation((_success, error) => {
        error({
          code: 1, // PERMISSION_DENIED
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3
        });
      })
    };
    // @ts-ignore
    global.navigator.geolocation = mockGeolocation;

    render(
      <ReportModal
        isOpen={true}
        onClose={vi.fn()}
        onObservationSubmitted={vi.fn()}
      />
    );

    const gpsBtn = screen.getByRole('button', { name: /Use My GPS/i });
    fireEvent.click(gpsBtn);

    await waitFor(() => {
      expect(screen.getByText(/Location permission was denied/i)).toBeInTheDocument();
    });
  });

  it('validates future timestamp and prevents submission', async () => {
    render(
      <ReportModal
        isOpen={true}
        onClose={vi.fn()}
        onObservationSubmitted={vi.fn()}
      />
    );

    const timeInput = screen.getByLabelText(/Observed Time/i);
    // Set well into the future
    fireEvent.change(timeInput, { target: { value: '2099-12-31T23:59' } });

    expect(screen.getByText(/Future timestamp violation/i)).toBeInTheDocument();
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    expect(submitBtn).toBeDisabled();
  });

  it('submits a valid report, displays confirmation card, and invokes callback', async () => {
    const handleSuccess = vi.fn();
    const handleClose = vi.fn();

    render(
      <ReportModal
        isOpen={true}
        onClose={handleClose}
        onObservationSubmitted={handleSuccess}
      />
    );

    // Enter description
    const descTextarea = screen.getByPlaceholderText(/Describe street landmarks/i);
    fireEvent.change(descTextarea, {
      target: { value: 'Water overflowing curb level near Alka Talkies' }
    });

    // Select severity High
    const highBtn = screen.getByRole('radio', { name: /High/i });
    fireEvent.click(highBtn);

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    // Confirmation screen should appear
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 3, name: /Citizen Observation Recorded/i })).toBeInTheDocument();
      expect(screen.getByText(/HIGH/i)).toBeInTheDocument();
      expect(screen.getByText(/Water overflowing curb level near Alka Talkies/i)).toBeInTheDocument();
    });

    // Click "View on Map"
    const viewMapBtn = screen.getByRole('button', { name: /View on Map/i });
    fireEvent.click(viewMapBtn);

    expect(handleSuccess).toHaveBeenCalledTimes(1);
    expect(handleSuccess.mock.calls[0][0].observationType).toBe('flood_report');
    expect(handleSuccess.mock.calls[0][0].reportedSeverity).toBe('high');
  });

  it('handles submission error and preserves idempotency key on retry', async () => {
    // Spy on createObservation
    const createSpy = vi.spyOn(clientModule.apiClient, 'createObservation');

    // Simulate failure first
    setSimulatedFailureMode('network');

    render(
      <ReportModal
        isOpen={true}
        onClose={vi.fn()}
        onObservationSubmitted={vi.fn()}
      />
    );

    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    // Wait for error notice
    await waitFor(() => {
      expect(screen.getByText(/Submission Error \(NETWORK_ERROR\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Safe to retry • Same key preserved/i)).toBeInTheDocument();
    });

    expect(createSpy).toHaveBeenCalledTimes(1);
    const firstCallKey = createSpy.mock.calls[0]![1]?.idempotencyKey;
    expect(firstCallKey).toBeDefined();

    // Reset failure mode for successful retry
    setSimulatedFailureMode(null);

    const retryBtn = screen.getByRole('button', { name: /Retry \(Reuses Same Idempotency Key\)/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText(/Citizen Observation Recorded/i)).toBeInTheDocument();
    });

    expect(createSpy).toHaveBeenCalledTimes(2);
    const secondCallKey = createSpy.mock.calls[1]![1]?.idempotencyKey;
    // CRITICAL: Idempotency key MUST be identical on retry
    expect(secondCallKey).toBe(firstCallKey);
  });

  it('resets form with a fresh idempotency key when submitting another report', async () => {
    const createSpy = vi.spyOn(clientModule.apiClient, 'createObservation');

    render(
      <ReportModal
        isOpen={true}
        onClose={vi.fn()}
        onObservationSubmitted={vi.fn()}
      />
    );

    // First submission
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Citizen Observation Recorded/i)).toBeInTheDocument();
    });

    const firstKey = createSpy.mock.calls[0]![1]?.idempotencyKey;

    // Click "Submit Another Report"
    const anotherBtn = screen.getByRole('button', { name: /Submit Another Report/i });
    fireEvent.click(anotherBtn);

    // Form is back
    expect(screen.getByRole('button', { name: /Submit Ground Observation/i })).toBeInTheDocument();

    // Submit second report
    const submitBtn2 = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn2);

    await waitFor(() => {
      expect(screen.getByText(/Citizen Observation Recorded/i)).toBeInTheDocument();
    });

    const secondKey = createSpy.mock.calls[1]![1]?.idempotencyKey;
    // Fresh idempotency key for new report
    expect(secondKey).not.toBe(firstKey);
  });

  it('409 IDEMPOTENCY_KEY_REUSED: shows Generate New Key button, preserves form data, does NOT auto-submit', async () => {
    const createSpy = vi.spyOn(clientModule.apiClient, 'createObservation');
    const { ApiClientError } = await import('../api/client');

    // Simulate 409 IDEMPOTENCY_KEY_REUSED on first call
    createSpy.mockRejectedValueOnce(
      new ApiClientError('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was previously used with a different payload.', 409)
    );

    render(
      <ReportModal
        isOpen={true}
        onClose={vi.fn()}
        onObservationSubmitted={vi.fn()}
      />
    );

    // Fill in a recognisable description so we can verify it is preserved
    const descTextarea = screen.getByPlaceholderText(/Describe street landmarks/i);
    fireEvent.change(descTextarea, {
      target: { value: 'Unique description that must survive the 409 error' }
    });

    // Submit the form — this will trigger the 409
    const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
    fireEvent.click(submitBtn);

    // Error notice with IDEMPOTENCY_KEY_REUSED code should appear
    await waitFor(() => {
      expect(screen.getByText(/IDEMPOTENCY_KEY_REUSED/i)).toBeInTheDocument();
    });

    // "Generate New Key" button must be visible
    const generateBtn = screen.getByRole('button', { name: /Generate New Key/i });
    expect(generateBtn).toBeInTheDocument();

    // Normal "Retry (Reuses Same Idempotency Key)" button must NOT be visible for 409
    expect(screen.queryByRole('button', { name: /Retry \(Reuses Same Idempotency Key\)/i })).not.toBeInTheDocument();

    // Form description text is preserved (no silent discard)
    expect(descTextarea).toBeInTheDocument();
    expect((descTextarea as HTMLTextAreaElement).value).toBe('Unique description that must survive the 409 error');

    // Clicking "Generate New Key" clears the error but does NOT auto-submit
    fireEvent.click(generateBtn);

    // Error notice is gone — form is ready for a fresh manual submission
    await waitFor(() => {
      expect(screen.queryByText(/IDEMPOTENCY_KEY_REUSED/i)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Submit Ground Observation/i })).toBeInTheDocument();
    });

    // createObservation was called only ONCE (the 409), NOT a second auto-submit
    expect(createSpy).toHaveBeenCalledTimes(1);
  });

  it('closes modal when close button or Escape key is pressed', () => {
    const handleClose = vi.fn();

    const { rerender } = render(
      <ReportModal
        isOpen={true}
        onClose={handleClose}
        onObservationSubmitted={vi.fn()}
      />
    );

    // Press Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(handleClose).toHaveBeenCalledTimes(1);

    // Click Close Button
    const closeBtn = screen.getByLabelText(/Close observation reporting modal/i);
    fireEvent.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(2);

    // Closed state
    rerender(
      <ReportModal
        isOpen={false}
        onClose={handleClose}
        onObservationSubmitted={vi.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

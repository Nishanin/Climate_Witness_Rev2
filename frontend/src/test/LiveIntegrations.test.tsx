import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { apiClient } from '../api/client';
import { LiveWeatherWidget } from '../components/dashboard/LiveWeatherWidget';
import { CitizenObservationPanel } from '../components/dashboard/CitizenObservationPanel';
import { ObservationsFeed } from '../components/dashboard/ObservationsFeed';
import type {
  WeatherCurrentResponse,
  ObservationResponse,
  ObservationListResponse,
  UploadImageResponse
} from '../api/types';

const mockCurrentWeather: WeatherCurrentResponse = {
  latitude: 18.52,
  longitude: 73.85,
  elevation: 560,
  timezone: 'Asia/Kolkata',
  current: {
    time: '2026-11-05T12:00:00Z',
    temperature_2m: 29.5,
    relative_humidity_2m: 68,
    precipitation: 3.2,
    weather_code: 61,
    weather_description: 'Slight rain',
    wind_speed_10m: 14.2
  },
  current_units: {
    temperature_2m: '°C',
    precipitation: 'mm',
    relative_humidity_2m: '%',
    wind_speed_10m: 'km/h'
  },
  provenance: {
    provider: 'Open-Meteo Weather API',
    license: 'CC-BY 4.0',
    attribution: 'Weather data provided by Open-Meteo.com',
    fetched_at: '2026-11-05T12:00:00Z',
    cached: true
  }
};

const mockObservationResponse: ObservationResponse = {
  data: {
    id: 'obs-uuid-1234',
    observationType: 'flood_report',
    reportedSeverity: 'high',
    description: 'Road submerged near riverside road',
    observedAt: '2026-11-05T11:45:00Z',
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

const mockObservationListResponse: ObservationListResponse = {
  data: [
    mockObservationResponse.data,
    {
      id: 'obs-uuid-5678',
      observationType: 'water_level',
      reportedSeverity: 'moderate',
      description: 'Water accumulation near market curb',
      observedAt: '2026-11-05T11:30:00Z',
      location: {
        latitude: 18.515,
        longitude: 73.85,
        accuracyM: 15,
        method: 'pin_drop'
      },
      structuralAssessment: {
        validityStatus: 'needs_review',
        confidenceScore: 0.7,
        flags: ['STALE_OBSERVATION_GT_24H'],
        engineVersion: 'v1.0.0'
      }
    }
  ],
  meta: {
    count: 2
  }
};

const mockUploadResponse: UploadImageResponse = {
  data: {
    id: 'img-uuid-999',
    observationId: 'obs-uuid-1234',
    mimeType: 'image/jpeg',
    byteSize: 45678,
    sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    width: 1920,
    height: 1080,
    uploadedAt: '2026-11-05T12:05:00Z',
    classification: {
      status: 'completed',
      predictedClass: 'flooded',
      decision: 'flood_detected',
      confidence: 0.9948,
      entropy: 0.0471,
      modelName: 'mobilenet_v3_large_augmented',
      modelVersion: '2.0.0'
    }
  }
};

describe('CLIMORA Live Integrations — Frontend Component & Client Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('API Client Extensions', () => {
    it('getCurrentWeather queries /weather/current and returns structured weather', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockCurrentWeather), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const res = await apiClient.getCurrentWeather(18.5204, 73.8567);
      expect(res.latitude).toBe(18.52);
      expect(res.current.temperature_2m).toBe(29.5);
      expect(res.current.weather_description).toBe('Slight rain');
      expect(res.provenance.provider).toBe('Open-Meteo Weather API');
    });

    it('createObservation submits payload with Idempotency-Key and X-Session-ID headers', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockObservationResponse), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const payload = {
        observationType: 'flood_report' as const,
        reportedSeverity: 'high' as const,
        description: 'Road submerged',
        observedAt: new Date().toISOString(),
        location: { latitude: 18.52, longitude: 73.85, method: 'gps' as const }
      };

      const res = await apiClient.createObservation(payload, { useMock: false });
      expect(res.data.id).toBe('obs-uuid-1234');
      expect(fetchSpy).toHaveBeenCalled();
      const calledHeaders = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
      expect(calledHeaders['X-Session-ID']).toBeDefined();
      expect(calledHeaders['Idempotency-Key']).toBeDefined();
    });

    it('uploadObservationImage sends multipart FormData and returns Model V2 classification', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockUploadResponse), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      const dummyFile = new File(['dummy bytes'], 'test.jpg', { type: 'image/jpeg' });
      const res = await apiClient.uploadObservationImage('obs-uuid-1234', dummyFile, 'test.jpg');
      expect(res.data.id).toBe('img-uuid-999');
      expect(res.data.classification.predictedClass).toBe('flooded');
      expect(res.data.classification.decision).toBe('flood_detected');
      expect(res.data.classification.confidence).toBe(0.9948);
    });
  });

  describe('LiveWeatherWidget Component', () => {
    it('renders real temperature, precipitation rate, WMO description, and spatial cache badge', async () => {
      vi.spyOn(apiClient, 'getCurrentWeather').mockResolvedValueOnce(mockCurrentWeather);
      vi.spyOn(apiClient, 'getWeatherForecast').mockResolvedValueOnce({
        latitude: 18.52,
        longitude: 73.85,
        timezone: 'Asia/Kolkata',
        daily: {
          time: ['2026-11-05'],
          weather_code: [61],
          temperature_2m_max: [31.0],
          temperature_2m_min: [22.0],
          precipitation_sum: [4.5]
        },
        daily_units: {},
        provenance: mockCurrentWeather.provenance
      });

      render(<LiveWeatherWidget latitude={18.5204} longitude={73.8567} />);

      await waitFor(() => {
        expect(screen.getByText('29.5°C')).toBeInTheDocument();
        expect(screen.getByText('Slight rain')).toBeInTheDocument();
        expect(screen.getByText('3.2 mm')).toBeInTheDocument();
        expect(screen.getByText('Spatial Cache Hit (~1km)')).toBeInTheDocument();
        expect(screen.getByText(/Open-Meteo Weather API/i)).toBeInTheDocument();
      });
    });
  });

  describe('CitizenObservationPanel Component', () => {
    it('submits observation and displays physical structural assessment score', async () => {
      vi.spyOn(apiClient, 'createObservation').mockResolvedValueOnce(mockObservationResponse);

      render(<CitizenObservationPanel />);

      const submitBtn = screen.getByRole('button', { name: /Submit Ground Observation/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText(/Observation Ingested Successfully/i)).toBeInTheDocument();
        expect(screen.getByText('Physical Structural Assessment')).toBeInTheDocument();
        expect(screen.getByText('passed_structural_checks')).toBeInTheDocument();
      });
    });
  });

  describe('ObservationsFeed Component', () => {
    it('renders list of observations with severity tags and structural status', async () => {
      vi.spyOn(apiClient, 'listObservations').mockResolvedValueOnce(mockObservationListResponse);

      render(<ObservationsFeed />);

      await waitFor(() => {
        expect(screen.getByText(/FLOOD REPORT/i)).toBeInTheDocument();
        expect(screen.getByText(/WATER LEVEL/i)).toBeInTheDocument();
        expect(screen.getByText(/Severity: high/i)).toBeInTheDocument();
        expect(screen.getByText(/Severity: moderate/i)).toBeInTheDocument();
        expect(screen.getByText(/Road submerged near riverside road/i)).toBeInTheDocument();
      });
    });
  });
});


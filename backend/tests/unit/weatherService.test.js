import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { weatherService, WeatherService, WMO_WEATHER_CODES } from '../../src/services/weatherService.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Live Weather Service & API Unit Tests (weatherService.test.js)', () => {
  const app = createApp();

  beforeEach(() => {
    weatherService.clearCache();
  });

  describe('Coordinate & Query Validation via Zod', () => {
    it('should reject missing lat/lon with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .get('/api/v1/weather/current')
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some(d => d.path === 'lat'));
      assert.ok(res.body.error.details.some(d => d.path === 'lon'));
    });

    it('should reject invalid latitude (> 90) with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .get('/api/v1/weather/current?lat=95.5&lon=73.85')
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some(d => d.path === 'lat'));
    });

    it('should reject invalid longitude (< -180) with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .get('/api/v1/weather/current?lat=18.52&lon=-185.0')
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.some(d => d.path === 'lon'));
    });

    it('should reject non-numeric coordinates with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .get('/api/v1/weather/current?lat=invalid&lon=73.85')
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    it('should reject unexpected unknown query parameters (strict schema)', async () => {
      const res = await request(app)
        .get('/api/v1/weather/current?lat=18.52&lon=73.85&hack=true')
        .expect(400);

      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  });

  describe('WeatherService Logic & Mock Upstream Interaction', () => {
    it('should map WMO weather codes correctly to human readable descriptions', () => {
      assert.equal(WMO_WEATHER_CODES[0], 'Clear sky');
      assert.equal(WMO_WEATHER_CODES[61], 'Slight rain');
      assert.equal(WMO_WEATHER_CODES[65], 'Heavy rain');
      assert.equal(WMO_WEATHER_CODES[95], 'Thunderstorm');
    });

    it('should correctly format response and cache subsequent queries', async () => {
      const mockService = new WeatherService({ cacheTtlMs: 5000 });
      let fetchCount = 0;

      // Mock fetchWithTimeout
      mockService.fetchWithTimeout = async () => {
        fetchCount++;
        return {
          latitude: 18.52,
          longitude: 73.85,
          elevation: 560,
          timezone: 'Asia/Kolkata',
          current: {
            time: '2026-11-05T12:00:00Z',
            temperature_2m: 28.5,
            relative_humidity_2m: 65,
            apparent_temperature: 30.2,
            precipitation: 0.0,
            rain: 0.0,
            weather_code: 2,
            wind_speed_10m: 12.4,
            wind_direction_10m: 240
          },
          current_units: {
            temperature_2m: '°C',
            precipitation: 'mm'
          }
        };
      };

      // Call 1: uncached
      const res1 = await mockService.getCurrentWeather({ lat: 18.5204, lon: 73.8567 });
      assert.equal(fetchCount, 1);
      assert.equal(res1.current.weather_description, 'Partly cloudy');
      assert.equal(res1.provenance.cached, false);
      assert.equal(res1.provenance.provider, 'Open-Meteo Weather API');
      assert.equal(res1.provenance.license, 'CC-BY 4.0');

      // Call 2: cached (same rounded coordinates)
      const res2 = await mockService.getCurrentWeather({ lat: 18.5209, lon: 73.8561 });
      assert.equal(fetchCount, 1); // Should NOT call fetch again!
      assert.equal(res2.provenance.cached, true);
      assert.equal(res2.current.temperature_2m, 28.5);

      // Invalidate cache
      mockService.clearCache();
      const res3 = await mockService.getCurrentWeather({ lat: 18.5204, lon: 73.8567 });
      assert.equal(fetchCount, 2); // Should fetch again
      assert.equal(res3.provenance.cached, false);
    });

    it('should handle timeout gracefully by throwing AppError with 504', async () => {
      const mockService = new WeatherService({ timeoutMs: 50 });
      mockService.baseUrl = 'http://10.255.255.1'; // Non-routable IP to simulate timeout

      await assert.rejects(
        async () => {
          await mockService.getCurrentWeather({ lat: 18.52, lon: 73.85 });
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.statusCode >= 500, true);
          return true;
        }
      );
    });

    it('should handle upstream HTTP errors with 502 Bad Gateway', async () => {
      const mockService = new WeatherService();
      mockService.fetchWithTimeout = async () => {
        throw new AppError('UPSTREAM_WEATHER_ERROR', 'Open-Meteo API returned status 500', 502);
      };

      await assert.rejects(
        async () => {
          await mockService.getCurrentWeather({ lat: 18.52, lon: 73.85 });
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'UPSTREAM_WEATHER_ERROR');
          assert.equal(err.statusCode, 502);
          return true;
        }
      );
    });
  });

  describe('HTTP Integration via Express App (mocked upstream)', () => {
    it('GET /api/v1/weather/current returns 200 with formatted weather payload', async () => {
      // Mock weatherService method for test determinism
      const originalFetch = weatherService.fetchWithTimeout;
      weatherService.fetchWithTimeout = async () => ({
        latitude: 18.52,
        longitude: 73.85,
        elevation: 560,
        timezone: 'Asia/Kolkata',
        current: {
          time: '2026-11-05T12:00:00Z',
          temperature_2m: 29.1,
          relative_humidity_2m: 70,
          apparent_temperature: 31.0,
          precipitation: 4.5,
          rain: 4.5,
          weather_code: 63, // Moderate rain
          wind_speed_10m: 15.0,
          wind_direction_10m: 180
        },
        current_units: {
          temperature_2m: '°C',
          precipitation: 'mm'
        }
      });

      try {
        const res = await request(app)
          .get('/api/v1/weather/current?lat=18.5204&lon=73.8567')
          .expect(200);

        assert.equal(res.body.latitude, 18.52);
        assert.equal(res.body.longitude, 73.85);
        assert.equal(res.body.current.temperature_2m, 29.1);
        assert.equal(res.body.current.precipitation, 4.5);
        assert.equal(res.body.current.weather_code, 63);
        assert.equal(res.body.current.weather_description, 'Moderate rain');
        assert.equal(res.body.provenance.provider, 'Open-Meteo Weather API');
        assert.equal(res.body.provenance.cached, false);

        // Next request should be cached
        const resCached = await request(app)
          .get('/api/v1/weather/current?lat=18.5204&lon=73.8567')
          .expect(200);

        assert.equal(resCached.body.provenance.cached, true);
      } finally {
        weatherService.fetchWithTimeout = originalFetch;
      }
    });

    it('GET /api/v1/weather/forecast returns 200 with daily forecast outlook', async () => {
      const originalFetch = weatherService.fetchWithTimeout;
      weatherService.fetchWithTimeout = async () => ({
        latitude: 18.52,
        longitude: 73.85,
        timezone: 'Asia/Kolkata',
        daily: {
          time: ['2026-11-05', '2026-11-06'],
          weather_code: [63, 2],
          temperature_2m_max: [30.5, 31.0],
          temperature_2m_min: [22.0, 21.5],
          precipitation_sum: [12.5, 0.0],
          precipitation_probability_max: [85, 10]
        },
        daily_units: {
          temperature_2m_max: '°C',
          precipitation_sum: 'mm'
        }
      });

      try {
        const res = await request(app)
          .get('/api/v1/weather/forecast?lat=18.5204&lon=73.8567')
          .expect(200);

        assert.equal(res.body.latitude, 18.52);
        assert.ok(Array.isArray(res.body.daily.time));
        assert.equal(res.body.daily.precipitation_sum[0], 12.5);
        assert.equal(res.body.provenance.provider, 'Open-Meteo Weather API');
      } finally {
        weatherService.fetchWithTimeout = originalFetch;
      }
    });
  });
});


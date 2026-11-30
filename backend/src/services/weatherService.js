import { AppError } from '../middleware/errorHandler.js';

/**
 * WMO Weather interpretation codes (WW) map
 * Reference: Open-Meteo / WMO 4501
 */
export const WMO_WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snow fall',
  73: 'Moderate snow fall',
  75: 'Heavy snow fall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail'
};

export class WeatherService {
  constructor(options = {}) {
    this.baseUrl = options.baseUrl || 'https://api.open-meteo.com/v1/forecast';
    this.timezone = options.timezone || 'Asia/Kolkata';
    this.timeoutMs = options.timeoutMs || 8000;
    this.cacheTtlMs = options.cacheTtlMs || 15 * 60 * 1000; // 15 minutes
    this.staleTtlMs = options.staleTtlMs || 6 * 60 * 60 * 1000; // 6 hours stale fallback on upstream outage/429
    this.cache = new Map();
    this.inFlight = new Map();
  }

  /**
   * Generates a spatial cache key rounded to 2 decimal places (~1.1 km).
   */
  getCacheKey(prefix, lat, lon, extra = '') {
    const rLat = Number(lat).toFixed(2);
    const rLon = Number(lon).toFixed(2);
    return `${prefix}:${rLat},${rLon}${extra ? `:${extra}` : ''}`;
  }

  /**
   * Retrieves an item from cache if not expired.
   */
  getFromCache(key, { allowStale = false } = {}) {
    const cached = this.cache.get(key);
    if (!cached) return null;
    const now = Date.now();
    if (now <= cached.expiresAt) {
      return { data: cached.data, stale: false };
    }
    if (allowStale && now <= cached.staleUntil) {
      return { data: cached.data, stale: true };
    }
    if (now > cached.staleUntil) {
      this.cache.delete(key);
    }
    return null;
  }

  /**
   * Sets an item in cache with TTL and stale-while-error window.
   */
  setInCache(key, data) {
    // Evict oldest entries if cache exceeds 500 items
    if (this.cache.size > 500) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    const now = Date.now();
    this.cache.set(key, {
      data,
      expiresAt: now + this.cacheTtlMs,
      staleUntil: now + Math.max(this.cacheTtlMs, this.staleTtlMs)
    });
  }

  /**
   * Clears in-memory cache (for test isolation).
   */
  clearCache() {
    this.cache.clear();
    this.inFlight.clear();
  }

  /**
   * Internal helper to execute HTTP requests with timeout.
   */
  async fetchWithTimeout(url) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'CLIMORA-Weather-Service/1.0'
        }
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        const statusCode = response.status === 429 ? 503 : (response.status >= 500 ? 502 : 400);
        throw new AppError(
          'UPSTREAM_WEATHER_ERROR',
          `Open-Meteo API returned status ${response.status}: ${errorText.slice(0, 100)}`,
          statusCode
        );
      }

      return await response.json();
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new AppError(
          'WEATHER_SERVICE_TIMEOUT',
          `Upstream weather service timed out after ${this.timeoutMs}ms`,
          504
        );
      }
      if (err instanceof AppError) throw err;
      throw new AppError(
        'WEATHER_SERVICE_UNAVAILABLE',
        `Failed to reach upstream weather service: ${err.message}`,
        503
      );
    }
  }

  /**
   * Validates Open-Meteo current weather payload before returning to clients.
   */
  validateCurrentPayload(rawData) {
    if (!rawData || typeof rawData !== 'object' || !rawData.current || typeof rawData.current !== 'object') {
      throw new AppError(
        'UPSTREAM_WEATHER_ERROR',
        'Open-Meteo API returned an invalid or incomplete current weather payload',
        502
      );
    }

    const { temperature_2m, relative_humidity_2m } = rawData.current;
    if (typeof temperature_2m !== 'number' || Number.isNaN(temperature_2m) ||
        typeof relative_humidity_2m !== 'number' || Number.isNaN(relative_humidity_2m)) {
      throw new AppError(
        'UPSTREAM_WEATHER_ERROR',
        'Open-Meteo API response is missing required numeric temperature or humidity fields',
        502
      );
    }
  }

  /**
   * Validates Open-Meteo forecast payload before returning to clients.
   */
  validateForecastPayload(rawData) {
    if (!rawData || typeof rawData !== 'object' || !rawData.daily || !Array.isArray(rawData.daily.time)) {
      throw new AppError(
        'UPSTREAM_WEATHER_ERROR',
        'Open-Meteo API returned an invalid or incomplete forecast payload',
        502
      );
    }
  }

  /**
   * Fetches current real-time atmospheric weather for given coordinates.
   */
  async getCurrentWeather({ lat, lon }) {
    const cacheKey = this.getCacheKey('current', lat, lon);
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      return {
        ...cached.data,
        provenance: {
          ...cached.data.provenance,
          cached: true,
          stale: false,
          served_at: new Date().toISOString()
        }
      };
    }

    if (this.inFlight.has(cacheKey)) {
      return this.inFlight.get(cacheKey);
    }

    const promise = (async () => {
      const params = new URLSearchParams({
        latitude: lat.toString(),
        longitude: lon.toString(),
        timezone: this.timezone,
        current: [
          'temperature_2m',
          'relative_humidity_2m',
          'apparent_temperature',
          'is_day',
          'precipitation',
          'rain',
          'showers',
          'weather_code',
          'cloud_cover',
          'wind_speed_10m',
          'wind_direction_10m'
        ].join(',')
      });

      const url = `${this.baseUrl}?${params.toString()}`;

      try {
        const rawData = await this.fetchWithTimeout(url);
        this.validateCurrentPayload(rawData);

        const currentData = rawData.current;
        const weatherCode = currentData.weather_code ?? 0;
        const weatherDescription = WMO_WEATHER_CODES[weatherCode] || 'Unknown';

        const result = {
          latitude: rawData.latitude,
          longitude: rawData.longitude,
          elevation: rawData.elevation,
          timezone: rawData.timezone || this.timezone,
          current: {
            time: currentData.time,
            temperature_2m: currentData.temperature_2m,
            relative_humidity_2m: currentData.relative_humidity_2m,
            apparent_temperature: currentData.apparent_temperature,
            is_day: currentData.is_day ?? null,
            precipitation: currentData.precipitation ?? 0,
            rain: currentData.rain ?? 0,
            showers: currentData.showers ?? 0,
            weather_code: weatherCode,
            weather_description: weatherDescription,
            cloud_cover: currentData.cloud_cover ?? null,
            wind_speed_10m: currentData.wind_speed_10m ?? 0,
            wind_direction_10m: currentData.wind_direction_10m ?? null
          },
          current_units: rawData.current_units || {},
          provenance: {
            provider: 'Open-Meteo Weather API',
            license: 'CC-BY 4.0',
            attribution: 'Weather data provided by Open-Meteo.com',
            fetched_at: new Date().toISOString(),
            cached: false
          }
        };

        this.setInCache(cacheKey, result);
        return result;
      } catch (err) {
        const stale = this.getFromCache(cacheKey, { allowStale: true });
        if (stale) {
          return {
            ...stale.data,
            provenance: {
              ...stale.data.provenance,
              cached: true,
              stale: true,
              served_at: new Date().toISOString()
            }
          };
        }
        throw err;
      }
    })();

    this.inFlight.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }

  /**
   * Fetches weather forecast and precipitation outlook.
   */
  async getWeatherForecast({ lat, lon, hourly = false }) {
    const cacheKey = this.getCacheKey('forecast', lat, lon, hourly ? 'hourly' : 'daily');
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      return {
        ...cached.data,
        provenance: {
          ...cached.data.provenance,
          cached: true,
          stale: false,
          served_at: new Date().toISOString()
        }
      };
    }

    if (this.inFlight.has(cacheKey)) {
      return this.inFlight.get(cacheKey);
    }

    const promise = (async () => {
      const params = new URLSearchParams({
        latitude: lat.toString(),
        longitude: lon.toString(),
        timezone: this.timezone,
        daily: [
          'weather_code',
          'temperature_2m_max',
          'temperature_2m_min',
          'precipitation_sum',
          'precipitation_probability_max'
        ].join(',')
      });

      if (hourly) {
        params.append(
          'hourly',
          ['temperature_2m', 'precipitation', 'precipitation_probability', 'weather_code'].join(',')
        );
      }

      const url = `${this.baseUrl}?${params.toString()}`;

      try {
        const rawData = await this.fetchWithTimeout(url);
        this.validateForecastPayload(rawData);

        const result = {
          latitude: rawData.latitude,
          longitude: rawData.longitude,
          timezone: rawData.timezone || this.timezone,
          daily: rawData.daily || {},
          daily_units: rawData.daily_units || {},
          ...(hourly ? { hourly: rawData.hourly || {}, hourly_units: rawData.hourly_units || {} } : {}),
          provenance: {
            provider: 'Open-Meteo Weather API',
            license: 'CC-BY 4.0',
            attribution: 'Weather data provided by Open-Meteo.com',
            fetched_at: new Date().toISOString(),
            cached: false
          }
        };

        this.setInCache(cacheKey, result);
        return result;
      } catch (err) {
        const stale = this.getFromCache(cacheKey, { allowStale: true });
        if (stale) {
          return {
            ...stale.data,
            provenance: {
              ...stale.data.provenance,
              cached: true,
              stale: true,
              served_at: new Date().toISOString()
            }
          };
        }
        throw err;
      }
    })();

    this.inFlight.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }
}

export const weatherService = new WeatherService();
export default weatherService;


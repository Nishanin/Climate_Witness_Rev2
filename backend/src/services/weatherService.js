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
    this.timeoutMs = options.timeoutMs || 8000;
    this.cacheTtlMs = options.cacheTtlMs || 10 * 60 * 1000; // 10 minutes
    this.cache = new Map();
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
  getFromCache(key) {
    const cached = this.cache.get(key);
    if (!cached) return null;
    if (Date.now() > cached.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return cached.data;
  }

  /**
   * Sets an item in cache with TTL.
   */
  setInCache(key, data) {
    // Evict oldest entries if cache exceeds 500 items
    if (this.cache.size > 500) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, {
      data,
      expiresAt: Date.now() + this.cacheTtlMs
    });
  }

  /**
   * Clears in-memory cache (for test isolation).
   */
  clearCache() {
    this.cache.clear();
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
        throw new AppError(
          'UPSTREAM_WEATHER_ERROR',
          `Open-Meteo API returned status ${response.status}: ${errorText.slice(0, 100)}`,
          response.status >= 500 ? 502 : 400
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
   * Fetches current real-time atmospheric weather for given coordinates.
   */
  async getCurrentWeather({ lat, lon }) {
    const cacheKey = this.getCacheKey('current', lat, lon);
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      return {
        ...cached,
        provenance: {
          ...cached.provenance,
          cached: true,
          served_at: new Date().toISOString()
        }
      };
    }

    const params = new URLSearchParams({
      latitude: lat.toString(),
      longitude: lon.toString(),
      current: [
        'temperature_2m',
        'relative_humidity_2m',
        'apparent_temperature',
        'precipitation',
        'rain',
        'weather_code',
        'wind_speed_10m',
        'wind_direction_10m'
      ].join(',')
    });

    const url = `${this.baseUrl}?${params.toString()}`;
    const rawData = await this.fetchWithTimeout(url);

    const currentData = rawData.current || {};
    const weatherCode = currentData.weather_code ?? 0;
    const weatherDescription = WMO_WEATHER_CODES[weatherCode] || 'Unknown';

    const result = {
      latitude: rawData.latitude,
      longitude: rawData.longitude,
      elevation: rawData.elevation,
      timezone: rawData.timezone,
      current: {
        time: currentData.time,
        temperature_2m: currentData.temperature_2m,
        relative_humidity_2m: currentData.relative_humidity_2m,
        apparent_temperature: currentData.apparent_temperature,
        precipitation: currentData.precipitation,
        rain: currentData.rain,
        weather_code: weatherCode,
        weather_description: weatherDescription,
        wind_speed_10m: currentData.wind_speed_10m,
        wind_direction_10m: currentData.wind_direction_10m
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
  }

  /**
   * Fetches weather forecast and precipitation outlook.
   */
  async getWeatherForecast({ lat, lon, hourly = false }) {
    const cacheKey = this.getCacheKey('forecast', lat, lon, hourly ? 'hourly' : 'daily');
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      return {
        ...cached,
        provenance: {
          ...cached.provenance,
          cached: true,
          served_at: new Date().toISOString()
        }
      };
    }

    const params = new URLSearchParams({
      latitude: lat.toString(),
      longitude: lon.toString(),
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
    const rawData = await this.fetchWithTimeout(url);

    const result = {
      latitude: rawData.latitude,
      longitude: rawData.longitude,
      timezone: rawData.timezone,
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
  }
}

export const weatherService = new WeatherService();
export default weatherService;


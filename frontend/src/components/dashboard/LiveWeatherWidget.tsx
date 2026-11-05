import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';
import { apiClient } from '../../api/client';
import type { WeatherCurrentResponse, WeatherForecastResponse } from '../../api/types';
import { CloudRain, Wind, Droplets, RefreshCw, AlertCircle, Sun, Cloud, CloudLightning } from 'lucide-react';

interface LiveWeatherWidgetProps {
  latitude?: number;
  longitude?: number;
  studyAreaName?: string;
}

export const LiveWeatherWidget: React.FC<LiveWeatherWidgetProps> = ({
  latitude = 18.5204,
  longitude = 73.8567,
  studyAreaName = 'Pune Municipal Corporation (PMC)'
}) => {
  const [currentWeather, setCurrentWeather] = useState<WeatherCurrentResponse | null>(null);
  const [forecast, setForecast] = useState<WeatherForecastResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [showForecast, setShowForecast] = useState<boolean>(false);

  const fetchWeather = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [curRes, foreRes] = await Promise.all([
        apiClient.getCurrentWeather(latitude, longitude),
        apiClient.getWeatherForecast(latitude, longitude, true).catch(() => null)
      ]);
      setCurrentWeather(curRes);
      setForecast(foreRes);
    } catch (err: any) {
      setError(err?.message || 'Failed to load live atmospheric weather');
    } finally {
      setLoading(false);
    }
  }, [latitude, longitude]);

  useEffect(() => {
    fetchWeather();
  }, [fetchWeather]);

  const getWeatherIcon = (code: number) => {
    if (code === 0 || code === 1) return <Sun size={24} style={{ color: '#d97706' }} />;
    if (code >= 61 && code <= 67) return <CloudRain size={24} style={{ color: '#0284c7' }} />;
    if (code >= 95) return <CloudLightning size={24} style={{ color: '#7c3aed' }} />;
    return <Cloud size={24} style={{ color: '#475569' }} />;
  };

  return (
    <Card
      id="live-weather-card"
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span>Live Atmospheric Weather</span>
          <StatusBadge variant="ready" label="Open-Meteo Live API" />
          {currentWeather?.provenance?.cached && (
            <span style={{ fontSize: '0.75rem', backgroundColor: '#e0f2fe', color: '#0369a1', padding: '0.15rem 0.4rem', borderRadius: '4px', fontWeight: 500 }}>
              Spatial Cache Hit (~1km)
            </span>
          )}
        </div>
      }
      subtitle={`Real-time atmospheric observations for ${studyAreaName} (${latitude.toFixed(4)}°N, ${longitude.toFixed(4)}°E)`}
      headerAction={
        <button
          onClick={fetchWeather}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.35rem 0.65rem',
            fontSize: '0.8rem',
            border: '1px solid var(--color-border)',
            borderRadius: '4px',
            backgroundColor: '#ffffff',
            cursor: loading ? 'not-allowed' : 'pointer'
          }}
          title="Refresh current weather"
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          {loading ? 'Fetching...' : 'Refresh'}
        </button>
      }
    >
      {error && (
        <div style={{ padding: '0.75rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '4px', color: '#991b1b', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertCircle size={16} />
          <span>{error}</span>
          <button onClick={fetchWeather} style={{ marginLeft: 'auto', textDecoration: 'underline', background: 'none', border: 'none', color: '#991b1b', cursor: 'pointer' }}>
            Retry
          </button>
        </div>
      )}

      {loading && !currentWeather ? (
        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
          <RefreshCw size={24} className="spin" style={{ margin: '0 auto 0.5rem auto' }} />
          <div>Querying live Open-Meteo meteorological API...</div>
        </div>
      ) : currentWeather ? (
        <div>
          {/* Main Weather Metrics Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
            {/* Condition & Temperature */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
              {getWeatherIcon(currentWeather.current.weather_code)}
              <div>
                <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
                  {currentWeather.current.temperature_2m}°C
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 500 }}>
                  {currentWeather.current.weather_description}
                </div>
              </div>
            </div>

            {/* Precipitation */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
              <CloudRain size={22} style={{ color: '#0284c7' }} />
              <div>
                <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
                  {currentWeather.current.precipitation} mm
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 500 }}>
                  Precipitation Rate
                </div>
              </div>
            </div>

            {/* Relative Humidity */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
              <Droplets size={22} style={{ color: '#0ea5e9' }} />
              <div>
                <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
                  {currentWeather.current.relative_humidity_2m}%
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 500 }}>
                  Relative Humidity
                </div>
              </div>
            </div>

            {/* Wind Speed */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
              <Wind size={22} style={{ color: '#64748b' }} />
              <div>
                <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
                  {currentWeather.current.wind_speed_10m} km/h
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', fontWeight: 500 }}>
                  Wind Speed (10m)
                </div>
              </div>
            </div>
          </div>

          {/* Toggle Forecast Outlook */}
          {forecast?.daily && (
            <div style={{ marginBottom: '1rem' }}>
              <button
                onClick={() => setShowForecast(!showForecast)}
                style={{
                  fontSize: '0.8rem',
                  color: '#2563eb',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 0,
                  textDecoration: 'underline'
                }}
              >
                {showForecast ? 'Hide 7-Day Precipitation Outlook' : 'View 7-Day Precipitation Outlook & Forecast'}
              </button>

              {showForecast && (
                <div style={{ marginTop: '0.75rem', overflowX: 'auto', padding: '0.5rem', backgroundColor: '#f1f5f9', borderRadius: '6px' }}>
                  <table style={{ width: '100%', fontSize: '0.75rem', borderCollapse: 'collapse', textAlign: 'center' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #cbd5e1' }}>
                        <th style={{ padding: '0.35rem' }}>Date</th>
                        <th style={{ padding: '0.35rem' }}>Max / Min Temp</th>
                        <th style={{ padding: '0.35rem' }}>Rainfall Sum</th>
                        <th style={{ padding: '0.35rem' }}>Rain Probability</th>
                      </tr>
                    </thead>
                    <tbody>
                      {forecast.daily.time.slice(0, 7).map((dStr, idx) => (
                        <tr key={dStr} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '0.35rem', fontWeight: 600 }}>{dStr}</td>
                          <td style={{ padding: '0.35rem' }}>{forecast.daily.temperature_2m_max[idx]}°C / {forecast.daily.temperature_2m_min[idx]}°C</td>
                          <td style={{ padding: '0.35rem', color: forecast.daily.precipitation_sum[idx] > 0 ? '#0284c7' : '#64748b', fontWeight: forecast.daily.precipitation_sum[idx] > 0 ? 600 : 400 }}>
                            {forecast.daily.precipitation_sum[idx]} mm
                          </td>
                          <td style={{ padding: '0.35rem' }}>
                            {forecast.daily.precipitation_probability_max ? `${forecast.daily.precipitation_probability_max[idx]}%` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Provenance & Scientific Decoupling Disclosure */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)', borderTop: '1px solid var(--color-border)', paddingTop: '0.5rem' }}>
            <div>
              <strong>Provider:</strong> Open-Meteo Weather API ({currentWeather.provenance.license}) &bull;{' '}
              <span>Fetched: {new Date(currentWeather.provenance.fetched_at).toLocaleTimeString()} UTC</span>
            </div>
            <div style={{ fontStyle: 'italic' }}>
              Decoupled real-time ground meteorological feed (distinct from retrospective satellite IMERG gridded records).
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
};

export default LiveWeatherWidget;

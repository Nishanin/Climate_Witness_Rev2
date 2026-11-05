import React, { useState, useEffect, useCallback } from 'react';
import {
  CloudRain,
  Sun,
  Cloud,
  CloudLightning,
  Droplets,
  Wind,
  Calendar,
  Compass,
  RefreshCw
} from 'lucide-react';
import { apiClient } from '../api/client';
import { HistoricalTimeSelector } from '../components/dashboard/HistoricalTimeSelector';
import { RainfallContext } from '../components/dashboard/RainfallContext';
import type { DashboardDataState } from '../hooks/useDashboardData';
import type { WeatherCurrentResponse, WeatherForecastResponse } from '../api/types';

export const WeatherRainfallPage: React.FC<DashboardDataState> = ({
  rainfallRecords,
  rainfallMeta,
  selectedOrigin,
  selectedDate,
  selectedSlotIndex,
  selectedIntervalLabelUtc,
  selectedIntervalLabelIst,
  isPlaying,
  rainfallLoading,
  setSelectedOrigin,
  setSelectedDate,
  setSelectedSlotIndex,
  nextSlot,
  prevSlot,
  togglePlay
}) => {
  // Live Weather Telemetry State (Open-Meteo)
  const [currentWeather, setCurrentWeather] = useState<WeatherCurrentResponse | null>(null);
  const [forecast, setForecast] = useState<WeatherForecastResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(true);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const fetchLiveWeather = useCallback(async () => {
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const [cur, fore] = await Promise.all([
        apiClient.getCurrentWeather(18.5204, 73.8567),
        apiClient.getWeatherForecast(18.5204, 73.8567, true).catch(() => null)
      ]);
      setCurrentWeather(cur);
      setForecast(fore);
    } catch (err: any) {
      setWeatherError('Live meteorological service is temporarily unreachable');
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveWeather();
  }, [fetchLiveWeather]);

  const getWeatherIcon = (code: number) => {
    if (code === 0 || code === 1) return <Sun size={28} color="#F59E0B" />;
    if (code >= 61 && code <= 67) return <CloudRain size={28} color="#0284C7" />;
    if (code >= 95) return <CloudLightning size={28} color="#A855F7" />;
    return <Cloud size={28} color="#94A3B8" />;
  };

  const getDayName = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  };

  return (
    <div className="weather-page-container">
      {/* Page Title */}
      <div className="page-header">
        <h2 style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
          Atmospheric Weather & Satellite Rainfall Archive
        </h2>
        <p style={{ fontSize: '0.825rem', color: 'var(--color-text-secondary)' }}>
          Live atmospheric conditions for Pune Municipal Corporation alongside retrospective satellite precipitation measurements
        </p>
      </div>

      {/* SECTION 1: Current Weather & 7-Day Forecast */}
      <section className="weather-section-card">
        <div className="section-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Sun size={20} color="#F59E0B" />
            <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              1. Current Conditions & 7-Day Forecast (Open-Meteo Live)
            </h3>
          </div>
          <button
            onClick={fetchLiveWeather}
            disabled={weatherLoading}
            className="btn btn-sm btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <RefreshCw size={13} className={weatherLoading ? 'spin' : ''} />
            <span>{weatherLoading ? 'Updating...' : 'Update Telemetry'}</span>
          </button>
        </div>

        {weatherError ? (
          <div style={{ padding: '1rem', backgroundColor: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', color: '#FCA5A5', fontSize: '0.85rem' }}>
            {weatherError}
          </div>
        ) : weatherLoading && !currentWeather ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            Retrieving live weather telemetry from Open-Meteo...
          </div>
        ) : currentWeather ? (
          <>
            {/* Live Weather Current Highlights */}
            <div className="current-weather-hero">
              <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
                {getWeatherIcon(currentWeather.current.weather_code)}
                <div>
                  <div style={{ fontSize: '2.5rem', fontWeight: 700, color: 'var(--color-text-primary)', lineHeight: 1 }}>
                    {Math.round(currentWeather.current.temperature_2m)}°C
                  </div>
                  <div style={{ fontSize: '1rem', color: '#38BDF8', fontWeight: 500, marginTop: '4px' }}>
                    {currentWeather.current.weather_description}
                  </div>
                </div>
              </div>

              <div className="current-stats-grid">
                <div className="stat-box">
                  <Droplets size={16} color="#38BDF8" />
                  <div>
                    <div className="stat-label">Relative Humidity</div>
                    <div className="stat-value">{currentWeather.current.relative_humidity_2m}%</div>
                  </div>
                </div>

                <div className="stat-box">
                  <Wind size={16} color="#10B981" />
                  <div>
                    <div className="stat-label">Wind Speed</div>
                    <div className="stat-value">{currentWeather.current.wind_speed_10m} km/h</div>
                  </div>
                </div>

                <div className="stat-box">
                  <CloudRain size={16} color="#6366F1" />
                  <div>
                    <div className="stat-label">Precipitation Rate</div>
                    <div className="stat-value">{currentWeather.current.precipitation} mm</div>
                  </div>
                </div>

                <div className="stat-box">
                  <Compass size={16} color="#F59E0B" />
                  <div>
                    <div className="stat-label">Wind Direction</div>
                    <div className="stat-value">{currentWeather.current.wind_direction_10m}°</div>
                  </div>
                </div>
              </div>
            </div>

            {/* 7-Day Forecast Horizon */}
            {forecast?.daily?.time && forecast.daily.time.length > 0 && (
              <div style={{ marginTop: '1.5rem' }}>
                <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
                  7-Day Meteorological Outlook for Pune
                </h4>

                <div className="forecast-scroll-row">
                  {forecast.daily.time.slice(0, 7).map((dayTime, idx) => {
                    const code = forecast.daily.weather_code?.[idx] ?? 0;
                    const maxT = Math.round(forecast.daily.temperature_2m_max?.[idx] ?? 0);
                    const minT = Math.round(forecast.daily.temperature_2m_min?.[idx] ?? 0);
                    const precip = forecast.daily.precipitation_sum?.[idx] ?? 0;

                    return (
                      <div key={dayTime} className="forecast-day-card">
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {idx === 0 ? 'Today' : getDayName(dayTime)}
                        </div>
                        <div style={{ margin: '0.5rem 0' }}>
                          {getWeatherIcon(code)}
                        </div>
                        <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {maxT}° <span style={{ fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-muted)' }}>/ {minT}°</span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: precip > 0 ? '#38BDF8' : 'var(--color-text-muted)', marginTop: '4px' }}>
                          {precip > 0 ? `${precip.toFixed(1)} mm` : 'Dry'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Attribution note */}
            <div style={{ marginTop: '1rem', fontSize: '0.72rem', color: 'var(--color-text-muted)', borderTop: '1px solid var(--color-border)', paddingTop: '0.5rem' }}>
              Data provided by Open-Meteo under CC-BY 4.0 license. Updated every 15 minutes.
            </div>
          </>
        ) : null}
      </section>

      {/* SECTION 2: Historical Satellite Rainfall Archive */}
      <section className="weather-section-card" style={{ marginTop: '1.5rem' }}>
        <div className="section-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Calendar size={20} color="#38BDF8" />
            <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              2. Historical Monsoon Event Archive (NASA GPM IMERG V07B)
            </h3>
          </div>
          <span
            style={{
              fontSize: '0.72rem',
              backgroundColor: 'rgba(56, 189, 248, 0.12)',
              color: '#38BDF8',
              padding: '2px 8px',
              borderRadius: '4px',
              fontWeight: 500
            }}
          >
            22–26 July 2024 Event
          </span>
        </div>

        {/* Scientific Context Box */}
        <div
          style={{
            padding: '0.875rem 1rem',
            backgroundColor: 'var(--color-surface-elevated)',
            border: '1px solid var(--color-border)',
            borderRadius: '6px',
            marginBottom: '1rem',
            fontSize: '0.8125rem',
            lineHeight: 1.5,
            color: 'var(--color-text-secondary)'
          }}
        >
          <strong style={{ color: 'var(--color-text-primary)' }}>Scientific Distinction: </strong>
          The data below represents calibrated retrospective satellite measurements from the intense monsoon episode of <strong>22–26 July 2024</strong> over the Pune district.
          It is strictly historical data and does not represent present-day rainfall. Satellite estimates have a spatial resolution of ~10 km (0.1 degree) and measure regional atmospheric precipitation rates, not street-level flood depth.
        </div>

        {/* Timeline Scrubber */}
        <HistoricalTimeSelector
          selectedOrigin={selectedOrigin}
          selectedDate={selectedDate}
          selectedSlotIndex={selectedSlotIndex}
          selectedIntervalLabelUtc={selectedIntervalLabelUtc}
          selectedIntervalLabelIst={selectedIntervalLabelIst}
          rainfallRecords={rainfallRecords}
          rainfallMeta={rainfallMeta}
          loading={rainfallLoading}
          isPlaying={isPlaying}
          onSelectOrigin={setSelectedOrigin}
          onSelectDate={setSelectedDate}
          onSelectSlotIndex={setSelectedSlotIndex}
          onNextSlot={nextSlot}
          onPrevSlot={prevSlot}
          onTogglePlay={togglePlay}
        />

        {/* Rainfall Details Chart / Context */}
        <div style={{ marginTop: '1rem' }}>
          <RainfallContext
            records={rainfallRecords}
            meta={rainfallMeta}
            selectedDate={selectedDate}
            selectedIntervalLabelUtc={selectedIntervalLabelUtc}
            loading={rainfallLoading}
            error={null}
          />
        </div>
      </section>
    </div>
  );
};

export default WeatherRainfallPage;

import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  CloudRain,
  Map,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Clock
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { DashboardDataState } from '../hooks/useDashboardData';
import type { WeatherCurrentResponse, ObservationItem } from '../api/types';

export interface OverviewPageProps extends Partial<DashboardDataState> {
  openReportModal?: () => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({ openReportModal }) => {
  // Live Weather Telemetry (Open-Meteo)
  const [currentWeather, setCurrentWeather] = useState<WeatherCurrentResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(true);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  // Latest community observations
  const [recentObservations, setRecentObservations] = useState<ObservationItem[]>([]);
  const [observationsLoading, setObservationsLoading] = useState<boolean>(true);
  const [observationsUnavailable, setObservationsUnavailable] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;

    // Fetch live weather for Pune (18.5204°N, 73.8567°E)
    apiClient
      .getCurrentWeather(18.5204, 73.8567)
      .then((data) => {
        if (isMounted) {
          setCurrentWeather(data);
          setWeatherError(null);
        }
      })
      .catch(() => {
        if (isMounted) {
          setWeatherError('Live weather information is temporarily unavailable');
        }
      })
      .finally(() => {
        if (isMounted) setWeatherLoading(false);
      });

    // Fetch recent citizen reports
    apiClient
      .listObservations({ limit: 4 })
      .then((res) => {
        if (isMounted) {
          setRecentObservations(res.data || []);
          setObservationsUnavailable(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setObservationsUnavailable(true);
        }
      })
      .finally(() => {
        if (isMounted) setObservationsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const formatWeatherTime = (timeStr?: string) => {
    if (!timeStr) return '';
    try {
      const d = new Date(timeStr);
      return `Weather updated at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    } catch {
      return 'Current weather';
    }
  };

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '1.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* 1. Clear Public Hero Section */}
      <section
        style={{
          padding: '2.5rem 2rem',
          borderRadius: '14px',
          background: 'linear-gradient(135deg, #1C2541 0%, #111D3B 100%)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem'
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 700, color: '#06B6D4', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          <MapPin size={14} />
          <span>Pune Municipal Corporation</span>
        </div>

        <div>
          <div style={{ fontSize: '2.25rem', fontWeight: 800, color: '#F8FAFC', lineHeight: 1.2, margin: 0, letterSpacing: '-0.02em' }}>
            CLIMORA
          </div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 600, color: '#38BDF8', marginTop: '0.35rem', margin: 0, lineHeight: 1.35 }}>
            Understand climate risks. Report what you see. Help build safer communities.
          </h2>
        </div>

        <p style={{ fontSize: '0.95rem', color: '#94A3B8', maxWidth: '680px', margin: 0, lineHeight: 1.6 }}>
          Explore local environmental information, view available risk evidence and report incidents in your area.
        </p>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
          <Link
            to="/map"
            className="btn btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.75rem 1.4rem',
              fontSize: '0.925rem',
              fontWeight: 600
            }}
          >
            <Map size={18} />
            <span>Explore Risk Map</span>
          </Link>

          {openReportModal ? (
            <button
              type="button"
              onClick={openReportModal}
              className="btn btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.75rem 1.4rem',
                fontSize: '0.925rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              <AlertTriangle size={18} color="#F59E0B" />
              <span>Report an Incident</span>
            </button>
          ) : (
            <Link
              to="/report"
              className="btn btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.75rem 1.4rem',
                fontSize: '0.925rem',
                fontWeight: 600
              }}
            >
              <AlertTriangle size={18} color="#F59E0B" />
              <span>Report an Incident</span>
            </Link>
          )}
        </div>
      </section>

      {/* 2. Four Useful Public Information Cards */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '1.25rem'
        }}
      >
        {/* Card 1: Current Weather */}
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '12px',
            backgroundColor: '#1C2541',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '1rem'
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 600, color: '#38BDF8' }}>
                <CloudRain size={16} />
                <span>Current Weather</span>
              </div>
              <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                <Clock size={11} />
                {currentWeather ? formatWeatherTime(currentWeather.current.time) : 'Pune'}
              </span>
            </div>

            {weatherLoading ? (
              <div style={{ padding: '1.5rem 0', color: '#64748B', fontSize: '0.85rem', textAlign: 'center' }}>
                Checking live conditions...
              </div>
            ) : weatherError ? (
              <div style={{ padding: '0.75rem', borderRadius: '6px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#FCA5A5', fontSize: '0.8rem' }}>
                {weatherError}
              </div>
            ) : currentWeather ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
                  <span style={{ fontSize: '2.4rem', fontWeight: 800, color: '#F8FAFC' }}>
                    {Math.round(currentWeather.current.temperature_2m)}°C
                  </span>
                  <span style={{ fontSize: '0.95rem', color: '#38BDF8', fontWeight: 500 }}>
                    {currentWeather.current.weather_description || 'Clear'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid rgba(255, 255, 255, 0.06)', fontSize: '0.75rem', color: '#94A3B8' }}>
                  <div>
                    <div style={{ color: '#64748B' }}>Humidity</div>
                    <div style={{ fontWeight: 600, color: '#F8FAFC' }}>{currentWeather.current.relative_humidity_2m}%</div>
                  </div>
                  <div>
                    <div style={{ color: '#64748B' }}>Precip</div>
                    <div style={{ fontWeight: 600, color: '#F8FAFC' }}>{currentWeather.current.precipitation} mm</div>
                  </div>
                  <div>
                    <div style={{ color: '#64748B' }}>Wind</div>
                    <div style={{ fontWeight: 600, color: '#F8FAFC' }}>{currentWeather.current.wind_speed_10m} km/h</div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255, 255, 255, 0.04)', paddingTop: '0.5rem' }}>
            <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
              Data provided by Open-Meteo &bull; Pune Core Basin
            </span>
            <Link
              to="/weather"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                fontSize: '0.75rem',
                color: '#38BDF8',
                fontWeight: 600,
                textDecoration: 'none'
              }}
            >
              <span>7-Day Forecast</span>
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>

        {/* Card 2: Rainfall Information */}
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '12px',
            backgroundColor: '#1C2541',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '1rem'
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 600, color: '#06B6D4' }}>
                <CloudRain size={16} />
                <span>Rainfall Information</span>
              </div>
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  padding: '2px 6px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(6, 182, 212, 0.15)',
                  color: '#38BDF8'
                }}
              >
                Historical rainfall data available
              </span>
            </div>

            <h3 style={{ fontSize: '1rem', fontWeight: 600, color: '#F8FAFC', margin: 0, marginBottom: '0.35rem' }}>
              Monsoon Archive: 22–26 July 2024
            </h3>

            <p style={{ fontSize: '0.8rem', color: '#94A3B8', lineHeight: 1.5, margin: 0 }}>
              NASA GPM IMERG satellite estimates (~10 km regional resolution). Reflects atmospheric precipitation patterns across Pune; does not measure street-level water depths.
            </p>
          </div>

          <Link
            to="/map"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.8rem',
              color: '#38BDF8',
              fontWeight: 600,
              textDecoration: 'none'
            }}
          >
            <span>View rainfall on Risk Map</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        {/* Card 3: Community Reports */}
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '12px',
            backgroundColor: '#1C2541',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '1rem'
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 600, color: '#F59E0B' }}>
                <AlertTriangle size={16} />
                <span>Community Reports</span>
              </div>
            </div>

            {observationsLoading ? (
              <div style={{ padding: '1rem 0', color: '#64748B', fontSize: '0.825rem', textAlign: 'center' }}>
                Checking community reports...
              </div>
            ) : observationsUnavailable ? (
              <div style={{ fontSize: '0.8rem', color: '#94A3B8', lineHeight: 1.5 }}>
                Community reports are temporarily unavailable. Local report database is in maintenance.
              </div>
            ) : recentObservations.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: '#94A3B8', lineHeight: 1.5 }}>
                No community reports have been submitted yet. If you notice roadway waterlogging or flooding, report what you see.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {recentObservations.slice(0, 2).map((obs) => (
                  <div
                    key={obs.id}
                    style={{
                      padding: '0.4rem 0.6rem',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.03)',
                      fontSize: '0.75rem',
                      display: 'flex',
                      justifyContent: 'space-between'
                    }}
                  >
                    <span style={{ color: '#F8FAFC', textTransform: 'capitalize' }}>
                      {obs.observationType.replace('_', ' ')}
                    </span>
                    <span style={{ color: '#F59E0B', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.7rem' }}>
                      {obs.reportedSeverity || 'Reported'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {openReportModal ? (
            <button
              type="button"
              onClick={openReportModal}
              style={{
                background: 'none',
                border: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.8rem',
                color: '#F59E0B',
                fontWeight: 600,
                cursor: 'pointer',
                padding: 0
              }}
            >
              <span>Report what you see</span>
              <ArrowRight size={14} />
            </button>
          ) : (
            <Link
              to="/report"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.8rem',
                color: '#F59E0B',
                fontWeight: 600,
                textDecoration: 'none'
              }}
            >
              <span>Report what you see</span>
              <ArrowRight size={14} />
            </Link>
          )}
        </div>

        {/* Card 4: Supported Area & Civic Notice */}
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '12px',
            backgroundColor: '#1C2541',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '1rem'
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 600, color: '#10B981' }}>
                <ShieldCheck size={16} />
                <span>Supported Study Area</span>
              </div>
            </div>

            <h3 style={{ fontSize: '1rem', fontWeight: 600, color: '#F8FAFC', margin: 0, marginBottom: '0.35rem' }}>
              Pune Municipal Corporation
            </h3>

            <p style={{ fontSize: '0.8rem', color: '#94A3B8', lineHeight: 1.5, margin: 0 }}>
              15 administrative wards covering ~251 km² core urban area. For official life-safety emergency rescue, dial <strong>112 (Emergency)</strong> or <strong>101 (Fire / Rescue)</strong>.
            </p>
          </div>

          <Link
            to="/about"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.8rem',
              color: '#10B981',
              fontWeight: 600,
              textDecoration: 'none'
            }}
          >
            <span>Learn about the platform</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>
    </div>
  );
};

export default OverviewPage;

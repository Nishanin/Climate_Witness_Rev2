import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CloudRain,
  Download,
  MapPin,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  Clock
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { ObservationRecord, WeatherCurrentResponse } from '../api/types';
import { usePwaInstall } from '../pwa/usePwaInstall';
import { useNetworkStatus } from '../hooks/useNetworkStatus';

export interface CitizenPortalPageProps {
  onOpenQueueModal?: () => void;
}

export const CitizenPortalPage: React.FC<CitizenPortalPageProps> = ({ onOpenQueueModal }) => {
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const { isOnline } = useNetworkStatus();

  const [weather, setWeather] = useState<WeatherCurrentResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(true);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [observations, setObservations] = useState<ObservationRecord[]>([]);
  const [obsLoading, setObsLoading] = useState<boolean>(true);
  const [obsError, setObsError] = useState<string | null>(null);

  const [installMessage, setInstallMessage] = useState<string | null>(null);

  const loadPortalData = useCallback(async () => {
    setWeatherLoading(true);
    setWeatherError(null);
    setObsLoading(true);
    setObsError(null);

    await Promise.all([
      apiClient
        .getCurrentWeather(18.5204, 73.8567)
        .then((res) => setWeather(res))
        .catch(() => setWeatherError('Live weather telemetry is currently unavailable.')),
      apiClient
        .getObservations({ limit: 5 })
        .then((res) => setObservations(Array.isArray(res?.data) ? res.data : []))
        .catch(() => setObsError('Recent community observations could not be loaded.'))
    ]);

    setWeatherLoading(false);
    setObsLoading(false);
  }, []);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  const handleInstall = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      setInstallMessage('CLIMORA has been installed on your device.');
    } else if (outcome === 'unsupported') {
      setInstallMessage('Use your browser menu ("Add to Home Screen") to install CLIMORA.');
    }
  };

  return (
    <div className="citizen-portal-page" style={{ maxWidth: 960, margin: '0 auto', padding: '1rem' }}>
      {/* Hero / Citizen Identity */}
      <section
        aria-labelledby="citizen-hero-title"
        style={{
          background: 'var(--color-surface-elevated, #111827)',
          border: '1px solid var(--color-border, #1f2937)',
          borderRadius: '0.75rem',
          padding: '1.25rem',
          marginBottom: '1rem'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h1 id="citizen-hero-title" style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0, color: 'var(--color-text-primary, #f8fafc)' }}>
              CLIMORA Citizen Portal
            </h1>
            <p style={{ marginTop: '0.4rem', fontSize: '0.9rem', color: 'var(--color-text-secondary, #cbd5e1)', maxWidth: '60ch' }}>
              Report local flooding, waterlogging, and urban climate conditions in Pune. Attach verified field photos, share location when permitted, and track local advisories.
            </p>
          </div>
          {!isOnline && (
            <span
              role="status"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.35rem 0.65rem',
                borderRadius: '9999px',
                background: 'rgba(245, 158, 11, 0.15)',
                color: '#fbbf24',
                fontSize: '0.8rem',
                fontWeight: 600
              }}
            >
              <WifiOff size={14} aria-hidden="true" />
              Offline Mode
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', flexWrap: 'wrap' }}>
          <Link
            to="/report"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.65rem 1.1rem',
              borderRadius: '0.5rem',
              background: '#0284c7',
              color: '#ffffff',
              fontWeight: 600,
              textDecoration: 'none',
              fontSize: '0.9rem'
            }}
          >
            <AlertTriangle size={16} aria-hidden="true" />
            Submit an Observation
          </Link>

          <Link
            to="/alerts"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.65rem 1rem',
              borderRadius: '0.5rem',
              border: '1px solid var(--color-border, #334155)',
              color: 'var(--color-text-primary, #f8fafc)',
              textDecoration: 'none',
              fontSize: '0.9rem'
            }}
          >
            <Bell size={16} aria-hidden="true" />
            Weather &amp; Alerts
          </Link>

          {onOpenQueueModal && (
            <button
              type="button"
              onClick={onOpenQueueModal}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.65rem 1rem',
                borderRadius: '0.5rem',
                border: '1px solid var(--color-border, #334155)',
                background: 'transparent',
                color: 'var(--color-text-primary, #f8fafc)',
                cursor: 'pointer',
                fontSize: '0.9rem'
              }}
            >
              <Clock size={16} aria-hidden="true" />
              Pending Uploads
            </button>
          )}
        </div>
      </section>

      {/* Installability Card (only shown when installable or standalone guidance applies) */}
      {!isInstalled && canInstall && (
        <section
          aria-label="Install CLIMORA App"
          style={{
            background: 'rgba(14, 165, 233, 0.1)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            borderRadius: '0.75rem',
            padding: '0.9rem 1.1rem',
            marginBottom: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ fontSize: '0.88rem', color: 'var(--color-text-primary, #f8fafc)' }}>
            <strong>Install CLIMORA PWA</strong> — Quick home-screen access and offline draft queueing.
          </div>
          <button
            type="button"
            onClick={handleInstall}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.5rem 0.9rem',
              borderRadius: '0.5rem',
              border: 'none',
              background: '#38bdf8',
              color: '#0b132b',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            <Download size={15} aria-hidden="true" />
            Install App
          </button>
        </section>
      )}
      {installMessage && (
        <p role="status" style={{ fontSize: '0.85rem', color: '#38bdf8', marginBottom: '0.75rem' }}>
          {installMessage}
        </p>
      )}

      {/* Grid: Live Weather Context + Recent Community Observations */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '1rem' }}>
        <section
          aria-labelledby="citizen-weather-heading"
          style={{
            background: 'var(--color-surface-elevated, #111827)',
            border: '1px solid var(--color-border, #1f2937)',
            borderRadius: '0.75rem',
            padding: '1rem'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
            <h2 id="citizen-weather-heading" style={{ fontSize: '1rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <CloudRain size={17} aria-hidden="true" />
              Regional Weather — Pune City Center
            </h2>
            <button
              type="button"
              onClick={loadPortalData}
              aria-label="Refresh weather and observations"
              style={{ background: 'none', border: 'none', color: '#38bdf8', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem' }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Refresh
            </button>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary, #94a3b8)', margin: '0 0 0.6rem 0' }}>
            Fixed regional reference (18.52°N, 73.86°E — does not track your device location).
          </p>

          {weatherLoading && <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary, #94a3b8)' }}>Loading current weather...</p>}
          {!weatherLoading && weatherError && <p role="alert" style={{ fontSize: '0.85rem', color: '#f87171' }}>{weatherError}</p>}
          {!weatherLoading && !weatherError && weather?.current && (
            <div style={{ fontSize: '0.9rem', display: 'grid', gap: '0.35rem' }}>
              <div>Temperature: <strong>{weather.current.temperature_2m ?? '—'} &deg;C</strong></div>
              <div>Precipitation: <strong>{weather.current.precipitation ?? 0} mm</strong></div>
              <div>Wind: <strong>{weather.current.wind_speed_10m ?? '—'} km/h</strong></div>
              {weather.current.time && (
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary, #94a3b8)' }}>
                  Observed: {weather.current.time} (Current telemetry — <Link to="/weather" style={{ color: '#38bdf8' }}>view forecast</Link>)
                </div>
              )}
            </div>
          )}
        </section>

        <section
          aria-labelledby="citizen-obs-heading"
          style={{
            background: 'var(--color-surface-elevated, #111827)',
            border: '1px solid var(--color-border, #1f2937)',
            borderRadius: '0.75rem',
            padding: '1rem'
          }}
        >
          <h2 id="citizen-obs-heading" style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 0.6rem 0', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <MapPin size={17} aria-hidden="true" />
            Recent Community Reports
          </h2>
          {obsLoading && <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary, #94a3b8)' }}>Loading recent observations...</p>}
          {!obsLoading && obsError && <p role="alert" style={{ fontSize: '0.85rem', color: '#f87171' }}>{obsError}</p>}
          {!obsLoading && !obsError && observations.length === 0 && (
            <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary, #94a3b8)' }}>No recent community observations reported yet.</p>
          )}
          {!obsLoading && !obsError && observations.length > 0 && (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
              {observations.map((obs) => (
                <li key={obs.id} style={{ fontSize: '0.85rem', borderBottom: '1px solid var(--color-border, #1f2937)', paddingBottom: '0.4rem' }}>
                  <div style={{ fontWeight: 600 }}>{obs.observationType || 'Observation'} ({obs.reportedSeverity || 'unknown'})</div>
                  <div style={{ color: 'var(--color-text-secondary, #94a3b8)' }}>
                    {obs.description ? obs.description.slice(0, 90) : 'No description'}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Explicit Web Push & Privacy Notice */}
      <section
        aria-label="Notifications and Privacy"
        style={{
          marginTop: '1rem',
          padding: '0.85rem 1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #1f2937)',
          fontSize: '0.8rem',
          color: 'var(--color-text-secondary, #94a3b8)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem'
        }}
      >
        <ShieldCheck size={16} aria-hidden="true" />
        <span>
          Web Push notifications are not yet enabled (backend subscription endpoint pending). Location is requested only when you invoke GPS on the report form.
        </span>
      </section>
    </div>
  );
};

export default CitizenPortalPage;

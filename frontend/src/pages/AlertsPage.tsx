import React, { useState, useEffect } from 'react';
import {
  Bell,
  AlertTriangle,
  ShieldCheck,
  MapPin,
  Calendar,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';
import { apiClient } from '../api/client';

interface AlertItem {
  id: string;
  title: string;
  location: string;
  timestamp: string;
  description: string;
  severity: 'low' | 'moderate' | 'high' | 'info';
  source: string;
}

export const AlertsPage: React.FC = () => {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAlerts = async () => {
    setLoading(true);
    setError(null);
    const alertList: AlertItem[] = [];

    try {
      // 1. Check live weather telemetry from Open-Meteo
      try {
        const weather = await apiClient.getCurrentWeather(18.5204, 73.8567);
        if (weather?.current) {
          const precip = weather.current.precipitation || 0;
          const wind = weather.current.wind_speed_10m || 0;

          if (precip > 5.0) {
            alertList.push({
              id: 'weather-precip-active',
              title: 'Active Rainfall Advisory',
              location: 'Pune Municipal Area',
              timestamp: weather.current.time || new Date().toISOString(),
              description: `Precipitation detected at ${precip} mm/h with winds at ${wind} km/h. Monitor low-lying intersections and river underpasses.`,
              severity: precip > 15 ? 'high' : 'moderate',
              source: 'Open-Meteo Atmospheric Telemetry'
            });
          } else if (wind > 35) {
            alertList.push({
              id: 'weather-wind-active',
              title: 'High Wind Advisory',
              location: 'Pune Municipal Area',
              timestamp: weather.current.time || new Date().toISOString(),
              description: `Elevated wind speeds recorded at ${wind} km/h. Watch for falling branches or dislodged street infrastructure.`,
              severity: 'moderate',
              source: 'Open-Meteo Atmospheric Telemetry'
            });
          }
        }
      } catch (weatherErr) {
        console.warn('Weather telemetry unavailable for alerts:', weatherErr);
      }

      // 2. Check verified community incident reports from database
      try {
        const obsRes = await apiClient.listObservations({ limit: 10 });
        if (obsRes?.data && obsRes.data.length > 0) {
          obsRes.data.forEach((obs) => {
            if (obs.reportedSeverity === 'high' || obs.reportedSeverity === 'critical') {
              alertList.push({
                id: `obs-${obs.id}`,
                title: `Reported ${obs.observationType.replace('_', ' ').toUpperCase()}`,
                location: `Pune (${obs.location.latitude.toFixed(3)}°N, ${obs.location.longitude.toFixed(3)}°E)`,
                timestamp: obs.observedAt,
                description: obs.description || 'Community member reported significant roadway waterlogging or hazard.',
                severity: obs.reportedSeverity === 'critical' ? 'high' : 'moderate',
                source: 'Community Witness Report'
              });
            }
          });
        }
      } catch (obsErr) {
        console.warn('Observations unavailable for alerts:', obsErr);
      }

      setAlerts(alertList);
    } catch (err: any) {
      setError('Alert information is temporarily unavailable. Please check official municipal channels for emergency announcements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAlerts();
  }, []);

  const getSeverityStyle = (severity: AlertItem['severity']) => {
    switch (severity) {
      case 'high':
        return {
          border: '1px solid rgba(239, 68, 68, 0.4)',
          bg: 'rgba(239, 68, 68, 0.08)',
          badgeBg: 'rgba(239, 68, 68, 0.2)',
          badgeColor: '#FCA5A5',
          label: 'High Priority'
        };
      case 'moderate':
        return {
          border: '1px solid rgba(245, 158, 11, 0.4)',
          bg: 'rgba(245, 158, 11, 0.08)',
          badgeBg: 'rgba(245, 158, 11, 0.2)',
          badgeColor: '#FCD34D',
          label: 'Advisory'
        };
      default:
        return {
          border: '1px solid rgba(56, 189, 248, 0.4)',
          bg: 'rgba(56, 189, 248, 0.08)',
          badgeBg: 'rgba(56, 189, 248, 0.2)',
          badgeColor: '#7DD3FC',
          label: 'Information'
        };
    }
  };

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', padding: '1.5rem 1rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', fontWeight: 600, color: '#38BDF8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
            <Bell size={14} />
            <span>Civic Environmental Awareness</span>
          </div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text-primary)', margin: 0 }}>
            Alerts & Community Updates
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginTop: '0.25rem', margin: 0 }}>
            Verified environmental advisories and community reports for the Pune Municipal Corporation area
          </p>
        </div>

        <button
          onClick={fetchAlerts}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.45rem 0.85rem',
            borderRadius: '6px',
            backgroundColor: 'var(--color-surface-elevated)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text-primary)',
            fontSize: '0.8rem',
            cursor: loading ? 'not-allowed' : 'pointer'
          }}
          aria-label="Refresh alerts"
        >
          <RefreshCw size={13} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Official Advisory Banner */}
      <div
        style={{
          padding: '0.875rem 1rem',
          borderRadius: '8px',
          backgroundColor: 'rgba(6, 182, 212, 0.08)',
          border: '1px solid rgba(6, 182, 212, 0.25)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem'
        }}
      >
        <ShieldCheck size={20} color="#06B6D4" style={{ flexShrink: 0 }} />
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
          <strong style={{ color: '#F8FAFC' }}>Municipal Notice:</strong> CLIMORA provides neighborhood situational awareness. For binding evacuation orders or life-safety emergencies, follow official directives from the <strong>Pune Municipal Corporation (PMC: 101 / 112)</strong> and the <strong>National Disaster Management Authority (NDMA)</strong>.
        </div>
      </div>

      {/* Alerts Content */}
      {loading ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.9rem' }}>
          Checking environmental telemetry and community reports...
        </div>
      ) : error ? (
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '8px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            textAlign: 'center',
            color: 'var(--color-text-secondary)'
          }}
        >
          <AlertTriangle size={28} color="#F59E0B" style={{ margin: '0 auto 0.75rem auto', display: 'block' }} />
          <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.35rem' }}>
            Alert Information Unavailable
          </h3>
          <p style={{ fontSize: '0.825rem', maxWidth: '500px', margin: '0 auto' }}>
            {error}
          </p>
        </div>
      ) : alerts.length === 0 ? (
        <div
          style={{
            padding: '3rem 1.5rem',
            borderRadius: '10px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              color: '#10B981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <CheckCircle2 size={24} />
          </div>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            No Active Alerts for This Area
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', maxWidth: '480px', margin: 0, lineHeight: 1.5 }}>
            Current meteorological conditions and community reports are within normal parameters across Pune Municipal Corporation. Check back during active weather events.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
          {alerts.map((alert) => {
            const style = getSeverityStyle(alert.severity);
            return (
              <div
                key={alert.id}
                style={{
                  padding: '1.25rem',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-surface)',
                  border: style.border,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.625rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <AlertTriangle size={18} color={alert.severity === 'high' ? '#EF4444' : '#F59E0B'} />
                    <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
                      {alert.title}
                    </h3>
                  </div>
                  <span
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '4px',
                      backgroundColor: style.badgeBg,
                      color: style.badgeColor,
                      textTransform: 'uppercase'
                    }}
                  >
                    {style.label}
                  </span>
                </div>

                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
                  {alert.description}
                </p>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1.25rem',
                    flexWrap: 'wrap',
                    fontSize: '0.75rem',
                    color: 'var(--color-text-muted)',
                    paddingTop: '0.5rem',
                    borderTop: '1px solid var(--color-border)'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <MapPin size={12} color="#06B6D4" />
                    <span>{alert.location}</span>
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Calendar size={12} />
                    <span>{new Date(alert.timestamp).toLocaleString()}</span>
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span>Source: {alert.source}</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Historical Reference Note */}
      <div
        style={{
          padding: '1.25rem',
          borderRadius: '8px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Calendar size={16} color="#38BDF8" />
          <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            Historical Extreme Weather Benchmark: July 2024 Monsoon
          </h4>
        </div>
        <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
          CLIMORA archives NASA GPM IMERG satellite precipitation records from the historic 22–26 July 2024 cloudburst over Pune. You can inspect this event on the <strong>Risk Map</strong> to understand spatial rainfall patterns across the 15 municipal wards.
        </p>
      </div>
    </div>
  );
};

export default AlertsPage;

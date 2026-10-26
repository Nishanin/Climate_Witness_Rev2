import React from 'react';
import { Server, Database, MapPin, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';
import type { HealthResponse, ReadinessResponse } from '../../api/types';

interface ServiceStatusDeckProps {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  healthError: string | null;
  readinessError: string | null;
  loading: boolean;
}

export const ServiceStatusDeck: React.FC<ServiceStatusDeckProps> = ({
  health,
  readiness,
  healthError,
  readinessError,
  loading
}) => {
  return (
    <Card
      title="Backend Service Health & Dependency Readiness"
      subtitle="Evaluates independent process liveness against PostgreSQL, PostGIS, and study area availability"
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
        {/* Liveness Panel */}
        <div
          style={{
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem',
            backgroundColor: '#ffffff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: 'var(--color-navy)' }}>
              <Server size={18} color="var(--color-primary-blue)" aria-hidden="true" />
              <span>Process Liveness (HTTP API)</span>
            </div>
            {health ? (
              <StatusBadge variant="healthy" label="Online (200 OK)" />
            ) : loading ? (
              <StatusBadge variant="loading" label="Probing..." />
            ) : (
              <StatusBadge variant="error" label="Unavailable" />
            )}
          </div>

          <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
            Probe endpoint: <code>GET /api/v1/health</code>. Evaluates process responsiveness independently of database connections.
          </p>

          {health && (
            <div style={{ fontSize: '0.8125rem', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>Service:</span>
                <code>{health.service} v{health.version}</code>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>Process Uptime:</span>
                <span>{health.uptimeSeconds} seconds</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>Probe Timestamp:</span>
                <span>{new Date(health.timestamp).toLocaleTimeString()}</span>
              </div>
            </div>
          )}

          {healthError && (
            <div style={{ fontSize: '0.8125rem', color: 'var(--color-error)', display: 'flex', alignItems: 'center', gap: '0.375rem', marginTop: '0.5rem' }}>
              <AlertCircle size={14} aria-hidden="true" />
              <span>{healthError}</span>
            </div>
          )}
        </div>

        {/* Readiness Panel */}
        <div
          style={{
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem',
            backgroundColor: '#ffffff'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: 'var(--color-navy)' }}>
              <Database size={18} color="var(--color-teal)" aria-hidden="true" />
              <span>Dependency Readiness (DB & PostGIS)</span>
            </div>
            {readiness?.status === 'ready' ? (
              <StatusBadge variant="ready" label="Dependencies Ready" />
            ) : readiness?.status === 'unhealthy' ? (
              <StatusBadge variant="unhealthy" label="Degraded (503)" />
            ) : loading ? (
              <StatusBadge variant="loading" label="Probing..." />
            ) : (
              <StatusBadge variant="error" label="Unavailable" />
            )}
          </div>

          <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
            Probe endpoint: <code>GET /api/v1/ready</code>. Enforces least-privilege role <code>cw_app</code> and spatial extension integrity.
          </p>

          {readiness && (
            <div style={{ fontSize: '0.8125rem', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>PostgreSQL Database:</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  {readiness.dependencies.database.status === 'connected' ? (
                    <CheckCircle2 size={13} color="var(--color-success)" aria-hidden="true" />
                  ) : (
                    <AlertCircle size={13} color="var(--color-error)" aria-hidden="true" />
                  )}
                  <code>{readiness.dependencies.database.database || 'disconnected'} ({readiness.dependencies.database.user || 'none'})</code>
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>PostGIS Extension:</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  {readiness.dependencies.postgis.status === 'available' ? (
                    <CheckCircle2 size={13} color="var(--color-success)" aria-hidden="true" />
                  ) : (
                    <AlertCircle size={13} color="var(--color-error)" aria-hidden="true" />
                  )}
                  <span>{readiness.dependencies.postgis.version ? `v${readiness.dependencies.postgis.version}` : 'unavailable'}</span>
                </span>
              </div>
              {readiness.dependencies.studyArea && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>Configured Study Area:</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <MapPin size={13} color="var(--color-teal)" aria-hidden="true" />
                    <span>{readiness.dependencies.studyArea.activeName || 'None'}</span>
                  </span>
                </div>
              )}
            </div>
          )}

          {readinessError && (
            <div style={{ fontSize: '0.8125rem', color: 'var(--color-error)', display: 'flex', alignItems: 'center', gap: '0.375rem', marginTop: '0.5rem' }}>
              <AlertCircle size={14} aria-hidden="true" />
              <span>{readinessError}</span>
            </div>
          )}
        </div>
      </div>

      <div style={{ marginTop: '0.875rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
        * Note: A healthy process liveness probe is not proof that the database is operational. Climate Witness rigorously distinguishes process status from data storage readiness.
      </div>
    </Card>
  );
};

export default ServiceStatusDeck;

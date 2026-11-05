import React from 'react';
import { Server, Database, MapPin, AlertCircle, CheckCircle2, RefreshCw, Cpu } from 'lucide-react';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';
import type { HealthResponse, ReadinessResponse } from '../../api/types';

interface ServiceStatusDeckProps {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  healthError: string | null;
  readinessError: string | null;
  loading: boolean;
  onRetry?: () => void;
}

export const ServiceStatusDeck: React.FC<ServiceStatusDeckProps> = ({
  health,
  readiness,
  healthError,
  readinessError,
  loading,
  onRetry
}) => {
  return (
    <Card
      title="Backend Service Health & Dependency Readiness"
      subtitle="Evaluates independent process liveness against PostgreSQL, PostGIS, and study area availability"
      headerAction={
        onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.35rem 0.65rem',
              fontSize: '0.8rem',
              fontWeight: 500,
              border: '1px solid var(--color-border)',
              borderRadius: '4px',
              backgroundColor: '#f8fafc',
              color: '#0f172a',
              cursor: loading ? 'not-allowed' : 'pointer'
            }}
            title="Re-check backend health and dependency readiness"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            <span>{loading ? 'Checking...' : 'Check Again'}</span>
          </button>
        )
      }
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

        {/* ML Inference Panel */}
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
              <Cpu size={18} color="#8B5CF6" aria-hidden="true" />
              <span>ML Vision Inference Service</span>
            </div>
            {readiness?.dependencies.mlService?.status === 'available' ? (
              <StatusBadge variant="healthy" label="Online (Port 5001)" />
            ) : loading ? (
              <StatusBadge variant="loading" label="Probing..." />
            ) : (
              <StatusBadge variant="uncertain" label="CLI Fallback Active" />
            )}
          </div>

          <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
            Probe endpoint: <code>http://127.0.0.1:5001/health</code>. MobileNetV3-Large ground flood classifier.
          </p>

          <div style={{ fontSize: '0.8125rem', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>HTTP Service Status:</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                {readiness?.dependencies.mlService?.status === 'available' ? (
                  <>
                    <CheckCircle2 size={13} color="var(--color-success)" aria-hidden="true" />
                    <span style={{ fontWeight: 600, color: '#16a34a' }}>Online (CUDA / CPU)</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={13} color="#d97706" aria-hidden="true" />
                    <span style={{ color: '#d97706' }}>Subprocess CLI Active</span>
                  </>
                )}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Vision Model:</span>
              <code>{readiness?.dependencies.mlService?.model || 'MobileNetV3-Large (Augmented)'}</code>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Acceleration Device:</span>
              <span>{readiness?.dependencies.mlService?.device ? String(readiness.dependencies.mlService.device).toUpperCase() : 'CUDA GPU (Auto)'}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Probe Timestamp:</span>
              <span>{readiness?.timestamp ? new Date(readiness.timestamp).toLocaleTimeString() : 'Pending probe'}</span>
            </div>

            {readiness?.dependencies.mlService?.status !== 'available' && (
              <div style={{ fontSize: '0.75rem', color: '#b45309', backgroundColor: '#fef3c7', padding: '0.4rem 0.6rem', borderRadius: '4px', marginTop: '0.35rem' }}>
                {readiness?.dependencies.mlService?.message || 'ML HTTP server is offline on port 5001. Backend automatically falls back to CLI subprocess execution.'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ marginTop: '0.875rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
        * Note: A healthy process liveness probe is not proof that the database is operational. Climate Witness rigorously distinguishes process status from data storage readiness.
      </div>
    </Card>
  );
};

export default ServiceStatusDeck;

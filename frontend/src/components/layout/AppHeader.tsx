import React, { useState } from 'react';
import { RefreshCw, Activity, X, Megaphone } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import { ServiceStatusDeck } from '../dashboard/ServiceStatusDeck';
import type { HealthResponse, ReadinessResponse } from '../../api/types';

interface AppHeaderProps {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenReportModal?: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  health,
  readiness,
  loading,
  onRefresh,
  onOpenReportModal
}) => {
  const [showTelemetry, setShowTelemetry] = useState(false);

  return (
    <>
      <header className="app-header" role="banner">
        <div className="brand-section">
          {/* Restrained climate/earth-inspired symbol */}
          <div className="climora-symbol" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" />
              <path d="M12 6C8.69 6 6 8.69 6 12C6 15.31 8.69 18 12 18" stroke="#34d399" strokeWidth="2" strokeLinecap="round" />
              <circle cx="12" cy="12" r="2.5" fill="#38bdf8" />
              <path d="M19 5L21 7M21 5L19 7" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>

          <div className="climora-tagline-container">
            <h1 className="climora-wordmark">
              <span>CLIMORA</span> <span className="wordmark-accent">REV 2</span>
            </h1>
            <div className="climora-subtitle">
              From uncertain observations to verified climate intelligence
            </div>
            <div className="climora-descriptor">
              Uncertainty-aware, spatio-temporal evidence fusion for urban climate extremes
            </div>
          </div>
        </div>

        <div className="header-actions">
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {health ? (
              <StatusBadge variant="healthy" label="API Connected" />
            ) : loading ? (
              <StatusBadge variant="loading" label="Connecting..." />
            ) : (
              <StatusBadge variant="unhealthy" label="API Offline" />
            )}

            {readiness?.status === 'ready' ? (
              <StatusBadge variant="ready" label="DB & PostGIS Ready" />
            ) : readiness?.status === 'unhealthy' ? (
              <StatusBadge variant="unhealthy" label="DB Degraded" />
            ) : (
              <StatusBadge variant="uncertain" label="DB Pending" />
            )}

            {onOpenReportModal && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  backgroundColor: 'var(--color-emerald)',
                  color: '#ffffff',
                  borderColor: '#0d9488',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem'
                }}
                onClick={onOpenReportModal}
                aria-label="Report citizen ground observation"
                title="Submit localized flood observation"
              >
                <Megaphone size={13} aria-hidden="true" />
                <span>+ Report Flood</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: '#e2e8f0',
                borderColor: 'rgba(255, 255, 255, 0.2)'
              }}
              onClick={() => setShowTelemetry(true)}
              aria-label="View system infrastructure telemetry"
              title="View developer diagnostic telemetry"
            >
              <Activity size={13} aria-hidden="true" />
              <span>Diagnostics</span>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.15)',
              color: '#ffffff',
              borderColor: 'rgba(255, 255, 255, 0.3)'
            }}
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh application data"
            title="Refresh application data from API"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* Developer Telemetry Drawer/Modal preserving ServiceStatusDeck without cluttering main dashboard */}
      {showTelemetry && (
        <div className="telemetry-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="telemetry-title">
          <div className="telemetry-modal-content">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div>
                <h3 id="telemetry-title" style={{ fontSize: '1.125rem', color: 'var(--color-navy)', margin: 0 }}>
                  System Telemetry & Diagnostics
                </h3>
                <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', margin: '0.25rem 0 0' }}>
                  Runtime process liveness and PostGIS dependency probe responses
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowTelemetry(false)}
                aria-label="Close telemetry view"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <ServiceStatusDeck
              health={health}
              readiness={readiness}
              healthError={null}
              readinessError={null}
              loading={loading}
            />

            <div style={{ marginTop: '1rem', textAlign: 'right' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowTelemetry(false)}
              >
                Close Diagnostics
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default AppHeader;

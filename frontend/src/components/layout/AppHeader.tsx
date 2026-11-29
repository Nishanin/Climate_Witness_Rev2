import React, { useState } from 'react';
import { RefreshCw, Activity, X, MapPin, HelpCircle, Megaphone, Download, Layers } from 'lucide-react';
import { ServiceStatusDeck } from '../dashboard/ServiceStatusDeck';
import { AboutDataModal } from '../common/AboutDataModal';
import { usePwaInstall } from '../../pwa/usePwaInstall';
import { useSyncQueue } from '../../hooks/useSyncQueue';
import type { HealthResponse, ReadinessResponse } from '../../api/types';

interface AppHeaderProps {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  healthError?: string | null;
  readinessError?: string | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenReportModal?: () => void;
  onOpenQueueModal?: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  health,
  readiness,
  healthError = null,
  readinessError = null,
  loading,
  onRefresh,
  onOpenReportModal,
  onOpenQueueModal
}) => {
  const [showTelemetry, setShowTelemetry] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const { canInstall, promptInstall } = usePwaInstall();
  const { isOnline, summary, pendingCount } = useSyncQueue();

  return (
    <>
      <header className="app-header" role="banner">
        <div className="brand-section">
          {/* Restrained climate/earth-inspired symbol */}
          <div className="climora-symbol" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12" stroke="#06B6D4" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M12 6C8.69 6 6 8.69 6 12C6 15.31 8.69 18 12 18" stroke="#10B981" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="12" cy="12" r="2.5" fill="#38BDF8" />
              <path d="M19 5L21 7M21 5L19 7" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>

          <div className="climora-tagline-container">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
              <h1 className="climora-wordmark">
                <span>CLIMORA</span> <span className="wordmark-accent">PUNE</span>
              </h1>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontSize: '0.72rem',
                  backgroundColor: 'rgba(6, 182, 212, 0.12)',
                  color: '#38BDF8',
                  border: '1px solid rgba(6, 182, 212, 0.25)',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  fontWeight: 500
                }}
              >
                <MapPin size={11} />
                <span>Pune Municipal Corporation</span>
              </div>
            </div>
            <div className="climora-subtitle">
              From uncertain observations to verified climate intelligence
            </div>
            <div className="climora-descriptor">
              Uncertainty-aware, spatio-temporal evidence fusion for urban climate extremes
            </div>
          </div>
        </div>

        <div className="header-actions">
          {/* Online/Offline Status Indicator */}
          <div
            className="network-status-pill"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              fontSize: '0.72rem',
              padding: '2px 8px',
              borderRadius: '9999px',
              backgroundColor: isOnline ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.15)',
              color: isOnline ? '#34D399' : '#F87171',
              border: `1px solid ${isOnline ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
              fontWeight: 500
            }}
            aria-label={`Network status: ${isOnline ? 'Online' : 'Offline'}`}
            title={isOnline ? 'Connected to internet' : 'Working offline — submissions will be queued'}
          >
            <span
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                backgroundColor: isOnline ? '#10B981' : '#EF4444'
              }}
            />
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </div>

          {/* Offline Queue trigger button if items exist */}
          {summary.total > 0 && onOpenQueueModal && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                backgroundColor: summary.needsReconciliation > 0 ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255, 255, 255, 0.06)',
                color: summary.needsReconciliation > 0 ? '#FCD34D' : '#94A3B8',
                borderColor: summary.needsReconciliation > 0 ? 'rgba(245, 158, 11, 0.3)' : 'rgba(255, 255, 255, 0.12)',
                fontSize: '0.75rem',
                padding: '0.35rem 0.65rem',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                cursor: 'pointer'
              }}
              onClick={onOpenQueueModal}
              aria-label="View offline submission queue"
              title="Open offline report queue"
            >
              <Layers size={13} aria-hidden="true" />
              <span>Queue ({pendingCount > 0 ? pendingCount : summary.total})</span>
            </button>
          )}

          {/* Quick Citizen Report CTA (Preserved from Surabhi's Milestone 3A integration) */}
          {onOpenReportModal && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                backgroundColor: '#10B981',
                color: '#ffffff',
                borderColor: '#059669',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.75rem',
                padding: '0.35rem 0.75rem',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
              onClick={onOpenReportModal}
              aria-label="Report citizen ground observation"
              title="Submit localized flood observation"
            >
              <Megaphone size={13} aria-hidden="true" />
              <span>+ Report Flood</span>
            </button>
          )}

          {/* PWA Install Trigger (only rendered when browser supports beforeinstallprompt) */}
          {canInstall && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                backgroundColor: 'rgba(56, 189, 248, 0.12)',
                color: '#38BDF8',
                borderColor: 'rgba(56, 189, 248, 0.3)',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.75rem',
                padding: '0.35rem 0.75rem',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
              onClick={promptInstall}
              aria-label="Install CLIMORA application"
              title="Install CLIMORA to home screen or desktop"
            >
              <Download size={13} aria-hidden="true" />
              <span>Install App</span>
            </button>
          )}

          {/* About the Data trigger */}
          <button
            type="button"
            className="btn btn-sm"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              color: '#94A3B8',
              borderColor: 'rgba(255, 255, 255, 0.12)'
            }}
            onClick={() => setShowAboutModal(true)}
            aria-label="About CLIMORA data sources and limitations"
            title="Learn about data sources, satellite scale, and system limitations"
          >
            <HelpCircle size={13} aria-hidden="true" />
            <span>About Data</span>
          </button>

          {/* Discreet diagnostics trigger for developer inspections */}
          <button
            type="button"
            className="btn btn-sm"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              color: '#64748B',
              borderColor: 'rgba(255, 255, 255, 0.08)',
              padding: '0.35rem 0.6rem'
            }}
            onClick={() => setShowTelemetry(true)}
            aria-label="View system infrastructure telemetry"
            title="View developer diagnostic telemetry"
          >
            <Activity size={13} aria-hidden="true" />
            <span>Diagnostics</span>
          </button>

          {/* Refresh Action */}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              backgroundColor: '#0284C7',
              color: '#FFFFFF',
              borderColor: '#0369A1'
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

      {/* About the Data Modal */}
      <AboutDataModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} />

      {/* Developer Diagnostic Telemetry Modal Drawer */}
      {showTelemetry && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(11, 19, 43, 0.8)',
            backdropFilter: 'blur(4px)',
            zIndex: 1500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="telemetry-modal-title"
        >
          <div
            style={{
              backgroundColor: '#1C2541',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: '8px',
              maxWidth: '900px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
            }}
          >
            <div
              style={{
                padding: '1rem 1.25rem',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Activity size={18} color="#06B6D4" />
                <h3 id="telemetry-modal-title" style={{ fontSize: '1rem', fontWeight: 600, margin: 0, color: '#F8FAFC' }}>
                  Developer Diagnostic Telemetry
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowTelemetry(false)}
                aria-label="Close telemetry overlay"
                style={{ padding: '0.25rem 0.5rem', background: 'none', border: 'none', color: '#94A3B8' }}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div style={{ padding: '1.25rem' }}>
              <ServiceStatusDeck
                health={health}
                readiness={readiness}
                healthError={healthError}
                readinessError={readinessError}
                loading={loading}
                onRetry={onRefresh}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default AppHeader;

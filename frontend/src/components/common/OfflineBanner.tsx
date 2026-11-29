/**
 * CLIMORA Offline Banner Component
 * Phase 3B.1 — Foreground Sync Status, Observability & Rate-Limit Notice
 */

import React, { useState } from 'react';
import { WifiOff, RefreshCw, Layers, AlertTriangle, X, ShieldAlert, Clock } from 'lucide-react';
import { useSyncQueue } from '../../hooks/useSyncQueue';

interface OfflineBannerProps {
  onOpenQueue?: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onOpenQueue }) => {
  const { isOnline, isSyncing, summary, pendingCount, syncPausedUntil, syncNow } = useSyncQueue();
  const [dismissed, setDismissed] = useState(false);

  // If user is online and no active queue items exist, no banner is needed
  const isRateLimited = Boolean(syncPausedUntil && Date.now() < syncPausedUntil);
  const hasActiveQueueItems =
    pendingCount > 0 || summary.needsReconciliation > 0 || summary.retryExhausted > 0;

  if (isOnline && !hasActiveQueueItems && !isSyncing && !isRateLimited) {
    return null;
  }

  if (dismissed && isOnline && !isSyncing && !isRateLimited) {
    return null;
  }

  const getBackgroundColor = () => {
    if (!isOnline) return '#7F1D1D'; // Red
    if (isSyncing) return '#1E3A8A'; // Blue
    if (summary.needsReconciliation > 0) return '#831843'; // Deep Rose/Amber attention
    if (isRateLimited) return '#78350F'; // Amber pause
    if (summary.retryExhausted > 0) return '#7C2D12'; // Rust retry limit
    return '#78350F';
  };

  return (
    <aside
      className="offline-banner"
      role="status"
      aria-live="polite"
      style={{
        backgroundColor: getBackgroundColor(),
        color: '#F8FAFC',
        borderBottom: '1px solid rgba(255, 255, 255, 0.15)',
        padding: '0.45rem 1rem',
        fontSize: '0.8rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.5rem',
        position: 'sticky',
        top: 0,
        zIndex: 900,
        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.25)'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        {!isOnline ? (
          <WifiOff size={16} aria-hidden="true" style={{ color: '#FCA5A5' }} />
        ) : isSyncing ? (
          <RefreshCw size={16} aria-hidden="true" className="spin-animation" style={{ color: '#93C5FD' }} />
        ) : summary.needsReconciliation > 0 ? (
          <ShieldAlert size={16} aria-hidden="true" style={{ color: '#FCD34D' }} />
        ) : isRateLimited ? (
          <Clock size={16} aria-hidden="true" style={{ color: '#FDE68A' }} />
        ) : summary.retryExhausted > 0 ? (
          <AlertTriangle size={16} aria-hidden="true" style={{ color: '#FCD34D' }} />
        ) : (
          <Layers size={16} aria-hidden="true" style={{ color: '#FDE68A' }} />
        )}

        <div>
          {!isOnline ? (
            <span>
              <strong>Offline Mode:</strong> No internet connection. You can continue submitting reports — they are safely queued on this device.
            </span>
          ) : isSyncing ? (
            <span>
              <strong>Syncing Reports:</strong> Submitting queued observations to CLIMORA server sequentially...
            </span>
          ) : summary.needsReconciliation > 0 ? (
            <span>
              <strong>Queue Attention Required:</strong> {summary.needsReconciliation} report(s) need review due to session renewal or photo authorization.
            </span>
          ) : isRateLimited ? (
            <span>
              <strong>Rate Limit Active:</strong> Submissions temporarily paused to respect server limits. Automatic retry resuming shortly.
            </span>
          ) : summary.retryExhausted > 0 ? (
            <span>
              <strong>Automatic Retry Limit Reached:</strong> {summary.retryExhausted} report(s) paused after 5 attempts. Open queue to review or retry.
            </span>
          ) : (
            <span>
              <strong>Offline Queue:</strong> {pendingCount} report{pendingCount === 1 ? '' : 's'} waiting to sync.
            </span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        {onOpenQueue && (
          <button
            type="button"
            onClick={onOpenQueue}
            style={{
              background: 'rgba(255, 255, 255, 0.15)',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              color: '#ffffff',
              padding: '0.2rem 0.55rem',
              borderRadius: '4px',
              fontSize: '0.75rem',
              cursor: 'pointer',
              fontWeight: 500
            }}
            aria-label="View offline submission queue"
          >
            View Queue ({summary.total})
          </button>
        )}

        {isOnline && hasActiveQueueItems && (
          <button
            type="button"
            onClick={() => syncNow()}
            disabled={isSyncing}
            style={{
              background: isSyncing ? 'rgba(255, 255, 255, 0.08)' : '#10B981',
              border: 'none',
              color: '#ffffff',
              padding: '0.2rem 0.6rem',
              borderRadius: '4px',
              fontSize: '0.75rem',
              cursor: isSyncing ? 'not-allowed' : 'pointer',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem'
            }}
            aria-label="Synchronize offline submission queue now"
          >
            <RefreshCw size={12} className={isSyncing ? 'spin-animation' : undefined} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
        )}

        {isOnline && !isSyncing && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            style={{
              background: 'none',
              border: 'none',
              color: 'rgba(255, 255, 255, 0.7)',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center'
            }}
            aria-label="Dismiss banner"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </aside>
  );
};

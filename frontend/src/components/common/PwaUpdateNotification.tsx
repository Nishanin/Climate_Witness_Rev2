import React, { useState, useEffect } from 'react';
import { RefreshCw, X, ArrowUpCircle } from 'lucide-react';
import { onServiceWorkerUpdate } from '../../pwa/registerServiceWorker';
import { isSyncInProgress } from '../../services/syncManager';

// Session-level tracking to avoid repeatedly nagging user if dismissed during same session
let isUpdateBannerDismissed = false;

function isDismissedInSession(): boolean {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem('climora_sw_update_dismissed') === 'true';
    }
  } catch {}
  return isUpdateBannerDismissed;
}

export const PwaUpdateNotification: React.FC = () => {
  const [updateAvailable, setUpdateAvailable] = useState<boolean>(false);
  const [applyUpdateFn, setApplyUpdateFn] = useState<(() => void) | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => isDismissedInSession());
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [syncWarning, setSyncWarning] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = onServiceWorkerUpdate((applyUpdate) => {
      setApplyUpdateFn(() => applyUpdate);
      setUpdateAvailable(true);
      if (!isDismissedInSession()) {
        setDismissed(false);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  if (!updateAvailable || dismissed || !applyUpdateFn) {
    return null;
  }

  const handleUpdate = () => {
    if (isSyncInProgress()) {
      setSyncWarning(true);
      return;
    }
    setSyncWarning(false);
    setIsUpdating(true);
    applyUpdateFn();
  };

  const handleDismiss = () => {
    isUpdateBannerDismissed = true;
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem('climora_sw_update_dismissed', 'true');
      }
    } catch {}
    setDismissed(true);
  };

  return (
    <aside
      className="pwa-update-banner"
      role="alert"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: '1.5rem',
        right: '1.5rem',
        zIndex: 9999,
        maxWidth: '420px',
        width: 'calc(100% - 3rem)',
        backgroundColor: '#1e293b',
        border: '1px solid rgba(56, 189, 248, 0.4)',
        borderRadius: '8px',
        padding: '0.875rem 1rem',
        boxShadow: '0 10px 25px -3px rgba(0, 0, 0, 0.5), 0 4px 6px -4px rgba(0, 0, 0, 0.3)',
        display: 'flex',
        alignItems: 'center',
        gap: '0.875rem',
        color: '#f8fafc',
        animation: 'slideUp 0.3s ease-out'
      }}
    >
      <div
        style={{
          width: '36px',
          height: '36px',
          borderRadius: '50%',
          backgroundColor: 'rgba(56, 189, 248, 0.15)',
          color: '#38bdf8',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0
        }}
      >
        <ArrowUpCircle size={20} aria-hidden="true" />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#f8fafc' }}>
          New Version Available
        </div>
        <div style={{ fontSize: '0.75rem', color: syncWarning ? '#FCD34D' : '#94a3b8', marginTop: '0.125rem' }}>
          {syncWarning
            ? 'Report sync in progress. Please wait for sync to finish.'
            : 'An update to CLIMORA is ready. Reload to apply.'}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
        <button
          onClick={handleUpdate}
          disabled={isUpdating}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            backgroundColor: '#0284c7',
            color: '#ffffff',
            border: 'none',
            borderRadius: '6px',
            padding: '0.4rem 0.75rem',
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: isUpdating ? 'wait' : 'pointer',
            transition: 'background-color 0.15s ease'
          }}
          aria-label="Apply application update"
        >
          <RefreshCw size={13} className={isUpdating ? 'animate-spin' : ''} aria-hidden="true" />
          {isUpdating ? 'Updating...' : 'Update'}
        </button>

        <button
          onClick={handleDismiss}
          style={{
            background: 'none',
            border: 'none',
            color: '#64748b',
            cursor: 'pointer',
            padding: '0.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '4px'
          }}
          aria-label="Dismiss update notification"
        >
          <X size={16} />
        </button>
      </div>
    </aside>
  );
};

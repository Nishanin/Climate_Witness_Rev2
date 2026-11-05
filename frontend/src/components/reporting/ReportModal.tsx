import React, { useEffect, useRef } from 'react';
import { X, Megaphone } from 'lucide-react';
import { ReportForm } from './ReportForm';
import { isObservationMockActive } from '../../api/client';
import type { ObservationRecord } from '../../api/types';

interface ReportModalProps {
  isOpen: boolean;
  boundaryGeoJson?: any | null;
  onClose: () => void;
  onObservationSubmitted: (observation: ObservationRecord) => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  boundaryGeoJson,
  onClose,
  onObservationSubmitted
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const isMock = isObservationMockActive();

  // Handle ESC key to dismiss modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Focus trap / auto-focus modal when opened
  useEffect(() => {
    if (isOpen && modalRef.current) {
      modalRef.current.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const handleSuccess = (obs: ObservationRecord) => {
    onObservationSubmitted(obs);
  };

  return (
    <div
      className="telemetry-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      onClick={handleBackdropClick}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(16, 42, 67, 0.72)',
        backdropFilter: 'blur(4px)',
        zIndex: 2000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        overflowY: 'auto'
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="report-modal-content"
        style={{
          backgroundColor: '#ffffff',
          borderRadius: 'var(--radius-xl)',
          boxShadow: 'var(--shadow-lg)',
          width: '100%',
          maxWidth: '640px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid var(--color-border)',
          outline: 'none',
          animation: 'modalSlideUp 0.2s ease-out'
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '1.125rem 1.5rem',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#f8fafc',
            borderTopLeftRadius: 'var(--radius-xl)',
            borderTopRightRadius: 'var(--radius-xl)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: '#f0fdfa',
                color: 'var(--color-emerald)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid #99f6e4'
              }}
            >
              <Megaphone size={18} aria-hidden="true" />
            </div>
            <div>
              <h2
                id="report-modal-title"
                style={{ fontSize: '1.125rem', color: 'var(--color-navy)', margin: 0, fontWeight: 700 }}
              >
                Submit Ground Observation
              </h2>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                Citizen Evidence Ingestion &bull; Pune Municipal Corporation
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="Close observation reporting modal"
            style={{
              padding: '0.375rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: '#ffffff'
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }}>
          <ReportForm
            boundaryGeoJson={boundaryGeoJson}
            onSuccess={handleSuccess}
            onCancel={onClose}
          />
        </div>

        {/* Restrained development-only indication (kept out of production interface) */}
        {import.meta.env.DEV && isMock && (
          <div
            style={{
              padding: '0.375rem 1.5rem',
              backgroundColor: '#f8fafc',
              borderTop: '1px solid var(--color-border)',
              fontSize: '0.7rem',
              color: 'var(--color-text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}
          >
            <span>Development mode: Local mock observation adapter active</span>
            <span style={{ fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#94a3b8' }}>dev only</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportModal;

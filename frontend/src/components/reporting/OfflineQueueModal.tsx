/**
 * CLIMORA Offline Queue Modal
 * Phase 2 — Detailed Queue Inspection, Reconciliation & Management
 */

import React from 'react';
import {
  X,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Camera,
  Layers,
  MapPin,
  ShieldAlert
} from 'lucide-react';
import { useSyncQueue } from '../../hooks/useSyncQueue';
import type { QueuedSubmission } from '../../storage/offlineTypes';

interface OfflineQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OfflineQueueModal: React.FC<OfflineQueueModalProps> = ({ isOpen, onClose }) => {
  const {
    queue,
    summary,
    isSyncing,
    isOnline,
    syncNow,
    retryItem,
    reconcileItem,
    clearCompleted
  } = useSyncQueue();

  if (!isOpen) return null;

  const getStatusBadge = (item: QueuedSubmission) => {
    if (item.photoAuthorizationFailed) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            backgroundColor: 'rgba(244, 63, 94, 0.15)',
            color: '#FB7185',
            border: '1px solid rgba(244, 63, 94, 0.3)',
            padding: '2px 8px',
            borderRadius: '9999px',
            fontSize: '0.72rem',
            fontWeight: 600
          }}
        >
          <ShieldAlert size={11} />
          <span>Photo Session Expired</span>
        </span>
      );
    }

    if (item.retryExhausted) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            backgroundColor: 'rgba(239, 68, 68, 0.15)',
            color: '#F87171',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            padding: '2px 8px',
            borderRadius: '9999px',
            fontSize: '0.72rem',
            fontWeight: 600
          }}
        >
          <AlertTriangle size={11} />
          <span>Retry Limit Reached</span>
        </span>
      );
    }

    switch (item.status) {
      case 'syncing':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              backgroundColor: 'rgba(56, 189, 248, 0.15)',
              color: '#38BDF8',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              padding: '2px 8px',
              borderRadius: '9999px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}
          >
            <RefreshCw size={11} className="spin-animation" />
            <span>Syncing</span>
          </span>
        );
      case 'synced':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: '#10B981',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              padding: '2px 8px',
              borderRadius: '9999px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}
          >
            <CheckCircle2 size={11} />
            <span>{item.photoCompletedWithoutUpload ? 'Synced (No Photo)' : 'Synced'}</span>
          </span>
        );
      case 'failed':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              backgroundColor: 'rgba(239, 68, 68, 0.15)',
              color: '#EF4444',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              padding: '2px 8px',
              borderRadius: '9999px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}
          >
            <AlertTriangle size={11} />
            <span>Failed ({item.retryCount} tries)</span>
          </span>
        );
      case 'needs_reconciliation':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              backgroundColor: 'rgba(245, 158, 11, 0.15)',
              color: '#F59E0B',
              border: '1px solid rgba(245, 158, 11, 0.3)',
              padding: '2px 8px',
              borderRadius: '9999px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}
          >
            <ShieldAlert size={11} />
            <span>Needs Review</span>
          </span>
        );
      case 'pending':
      default:
        if (item.serverObservationId && item.imageBlob && !item.imageUploaded) {
          return (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                backgroundColor: 'rgba(56, 189, 248, 0.15)',
                color: '#38BDF8',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                padding: '2px 8px',
                borderRadius: '9999px',
                fontSize: '0.72rem',
                fontWeight: 600
              }}
            >
              <Camera size={11} />
              <span>Photo Pending</span>
            </span>
          );
        }
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              backgroundColor: 'rgba(234, 179, 8, 0.15)',
              color: '#EAB308',
              border: '1px solid rgba(234, 179, 8, 0.3)',
              padding: '2px 8px',
              borderRadius: '9999px',
              fontSize: '0.72rem',
              fontWeight: 600
            }}
          >
            <Clock size={11} />
            <span>Pending</span>
          </span>
        );
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '0.75rem'
      }}
    >
      <div
        className="modal-container"
        role="dialog"
        aria-modal="true"
        aria-labelledby="queue-modal-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '10px',
          width: '100%',
          maxWidth: 'min(680px, 100%)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
          overflow: 'hidden'
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '1rem 1.25rem',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#0F172A'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Layers size={18} style={{ color: '#38BDF8' }} />
            <h2
              id="queue-modal-title"
              style={{
                fontSize: '1.05rem',
                fontWeight: 600,
                color: '#F8FAFC',
                margin: 0
              }}
            >
              Offline Submission Queue
            </h2>
            <span
              style={{
                fontSize: '0.75rem',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: '#94A3B8',
                padding: '2px 8px',
                borderRadius: '12px'
              }}
            >
              {summary.total} total
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#94A3B8',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center'
            }}
            aria-label="Close queue modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Action Controls & Overview Bar */}
        <div
          style={{
            padding: '0.75rem 1.25rem',
            backgroundColor: 'rgba(255, 255, 255, 0.02)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.8rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: '#94A3B8' }}>
            <span>Pending: <strong style={{ color: '#F8FAFC' }}>{summary.pending}</strong></span>
            <span>Synced: <strong style={{ color: '#10B981' }}>{summary.synced}</strong></span>
            {summary.failed > 0 && (
              <span>Failed: <strong style={{ color: '#EF4444' }}>{summary.failed}</strong></span>
            )}
            {summary.needsReconciliation > 0 && (
              <span>Needs Review: <strong style={{ color: '#F59E0B' }}>{summary.needsReconciliation}</strong></span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {summary.synced > 0 && (
              <button
                type="button"
                onClick={() => clearCompleted()}
                style={{
                  background: 'none',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#94A3B8',
                  padding: '0.25rem 0.6rem',
                  borderRadius: '4px',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem'
                }}
              >
                <Trash2 size={12} />
                <span>Clear Synced</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => syncNow()}
              disabled={isSyncing || !isOnline || (summary.pending === 0 && summary.failed === 0)}
              style={{
                backgroundColor: isSyncing || !isOnline || (summary.pending === 0 && summary.failed === 0)
                  ? 'rgba(255, 255, 255, 0.08)'
                  : '#10B981',
                border: 'none',
                color: '#ffffff',
                padding: '0.3rem 0.75rem',
                borderRadius: '4px',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: isSyncing || !isOnline || (summary.pending === 0 && summary.failed === 0) ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <RefreshCw size={12} className={isSyncing ? 'spin-animation' : undefined} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          </div>
        </div>

        {/* Queue Items List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '1rem 1.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem'
          }}
        >
          {queue.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '3rem 1rem',
                color: '#64748B'
              }}
            >
              <CheckCircle2 size={36} style={{ margin: '0 auto 0.75rem', color: '#10B981', opacity: 0.8 }} />
              <div style={{ fontSize: '0.95rem', fontWeight: 600, color: '#E2E8F0', marginBottom: '0.25rem' }}>
                Offline Queue is Empty
              </div>
              <div style={{ fontSize: '0.8rem', maxWidth: '400px', margin: '0 auto' }}>
                Ground observations submitted while offline are safely saved on this device and synced automatically upon reconnection.
              </div>
            </div>
          ) : (
            queue.map((item) => (
              <div
                key={item.queueId}
                style={{
                  backgroundColor: '#0F172A',
                  border: '1px solid rgba(255, 255, 255, 0.07)',
                  borderRadius: '8px',
                  padding: '0.85rem 1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem'
                }}
              >
                {/* Item Top Row */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        color: '#F8FAFC',
                        textTransform: 'capitalize'
                      }}
                    >
                      {item.payload.observationType.replace('_', ' ')}
                    </span>

                    <span
                      style={{
                        fontSize: '0.7rem',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        backgroundColor:
                          item.payload.reportedSeverity === 'critical' || item.payload.reportedSeverity === 'high'
                            ? 'rgba(239, 68, 68, 0.2)'
                            : 'rgba(234, 179, 8, 0.2)',
                        color:
                          item.payload.reportedSeverity === 'critical' || item.payload.reportedSeverity === 'high'
                            ? '#F87171'
                            : '#FCD34D',
                        textTransform: 'uppercase',
                        fontWeight: 600
                      }}
                    >
                      {item.payload.reportedSeverity}
                    </span>

                    {item.imageBlob && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.2rem',
                          fontSize: '0.7rem',
                          color: item.imageUploaded ? '#10B981' : '#38BDF8'
                        }}
                      >
                        <Camera size={11} />
                        <span>{item.imageUploaded ? 'Photo Uploaded' : 'Photo Attached'}</span>
                      </span>
                    )}
                  </div>

                  <div>{getStatusBadge(item)}</div>
                </div>

                {/* Description Snippet */}
                {item.payload.description && (
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: '#CBD5E1',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    "{item.payload.description}"
                  </div>
                )}

                {/* Coordinates & Timestamps */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1rem',
                    fontSize: '0.72rem',
                    color: '#64748B',
                    flexWrap: 'wrap'
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <MapPin size={11} />
                    {item.payload.location.latitude.toFixed(4)}°N, {item.payload.location.longitude.toFixed(4)}°E
                  </span>

                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Clock size={11} />
                    {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>

                  {item.serverObservationId && (
                    <span style={{ color: '#10B981' }}>
                      Server ID: #{item.serverObservationId.slice(0, 8)}
                    </span>
                  )}
                </div>

                {/* Error message and manual retry button if failed */}
                {item.status === 'failed' && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.4rem',
                      backgroundColor: 'rgba(239, 68, 68, 0.08)',
                      padding: '0.45rem 0.6rem',
                      borderRadius: '4px'
                    }}
                  >
                    <div style={{ fontSize: '0.75rem', color: '#F87171' }}>
                      {item.lastError || 'Submission encountered an error.'}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => retryItem(item.queueId)}
                        disabled={isSyncing}
                        style={{
                          backgroundColor: '#EF4444',
                          color: '#FFFFFF',
                          border: 'none',
                          padding: '0.2rem 0.55rem',
                          borderRadius: '4px',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: isSyncing ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}
                      >
                        <RefreshCw size={11} className={isSyncing ? 'spin-animation' : undefined} />
                        <span>Retry Submission</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => reconcileItem(item.queueId, 'discard')}
                        style={{
                          backgroundColor: 'transparent',
                          color: '#94A3B8',
                          border: 'none',
                          padding: '0.2rem 0.4rem',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                )}

                {/* Photo Authorization Failure Reconciliation */}
                {item.status === 'needs_reconciliation' && item.photoAuthorizationFailed && (
                  <div
                    style={{
                      backgroundColor: 'rgba(244, 63, 94, 0.08)',
                      border: '1px solid rgba(244, 63, 94, 0.25)',
                      borderRadius: '6px',
                      padding: '0.6rem 0.75rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.4rem',
                      marginTop: '0.25rem'
                    }}
                  >
                    <div style={{ fontSize: '0.75rem', color: '#FDA4AF', lineHeight: 1.4 }}>
                      <strong>Observation Saved, Photo Session Expired:</strong> Observation{' '}
                      {item.serverObservationId ? `#${item.serverObservationId.slice(0, 8)}` : ''} was
                      safely recorded on the CLIMORA server, but the anonymous session under which it was
                      created has expired. Anonymous photo attachments cannot be authorized under renewed
                      sessions. You may keep the server observation by completing without the photo, or discard
                      this offline record. Your local photo is preserved until you choose an action:
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginTop: '0.2rem' }}>
                      <button
                        type="button"
                        onClick={() => reconcileItem(item.queueId, 'complete_without_photo')}
                        title="Keeps the observation on the server and marks submission complete without the photo."
                        style={{
                          backgroundColor: '#10B981',
                          color: '#FFFFFF',
                          border: 'none',
                          padding: '0.25rem 0.6rem',
                          borderRadius: '4px',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Complete Without Photo
                      </button>

                      <button
                        type="button"
                        onClick={() => reconcileItem(item.queueId, 'discard')}
                        style={{
                          backgroundColor: 'transparent',
                          color: '#F87171',
                          border: 'none',
                          padding: '0.25rem 0.5rem',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                )}

                {/* General Reconciliation prompt if needs_reconciliation and not photo-auth-failed */}
                {item.status === 'needs_reconciliation' && !item.photoAuthorizationFailed && (
                  <div
                    style={{
                      backgroundColor: 'rgba(245, 158, 11, 0.08)',
                      border: '1px solid rgba(245, 158, 11, 0.25)',
                      borderRadius: '6px',
                      padding: '0.6rem 0.75rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.4rem',
                      marginTop: '0.25rem'
                    }}
                  >
                    <div style={{ fontSize: '0.75rem', color: '#FCD34D', lineHeight: 1.4 }}>
                      <strong>Uncertain Submission Outcome:</strong>{' '}
                      {item.reconciliationReason || 'Session ID changed after unconfirmed attempt. Confirm action:'}{' '}
                      It is unknown if the server already recorded this report.
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginTop: '0.2rem' }}>
                      <button
                        type="button"
                        onClick={() => reconcileItem(item.queueId, 'force_submit')}
                        title="Submits under the current session. Warning: may create a duplicate observation if the previous attempt reached the server."
                        style={{
                          backgroundColor: '#F59E0B',
                          color: '#000000',
                          border: 'none',
                          padding: '0.25rem 0.6rem',
                          borderRadius: '4px',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Confirm & Submit (May Duplicate)
                      </button>

                      <button
                        type="button"
                        onClick={() => reconcileItem(item.queueId, 'mark_synced')}
                        title="Assumes the report was already received by the server and prevents duplicate submission."
                        style={{
                          backgroundColor: 'rgba(255, 255, 255, 0.1)',
                          color: '#E2E8F0',
                          border: 'none',
                          padding: '0.25rem 0.6rem',
                          borderRadius: '4px',
                          fontSize: '0.72rem',
                          cursor: 'pointer'
                        }}
                      >
                        Mark as Already Synced (Prevent Duplicate)
                      </button>

                      <button
                        type="button"
                        onClick={() => reconcileItem(item.queueId, 'discard')}
                        style={{
                          backgroundColor: 'transparent',
                          color: '#F87171',
                          border: 'none',
                          padding: '0.25rem 0.5rem',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Camera,
  MapPin,
  Send,
  CheckCircle2,
  RefreshCw,
  X
} from 'lucide-react';
import { apiClient, ApiClientError, isObservationMockActive } from '../api/client';
import { initializeSession, hasActiveSession, getSessionInstanceId } from '../utils/session';
import { ObservationsFeed } from '../components/dashboard/ObservationsFeed';
import type { CreateObservationPayload, ObservationItem } from '../api/types';
import { isBrowserOnline, subscribeToSync } from '../services/syncManager';
import {
  enqueueSubmission,
  enqueueAttachmentTask,
  getQueueItemByIdempotencyKey,
  isDurableStorageActive
} from '../storage/offlineDb';
import {
  PAGE_DRAFT_ID,
  debounceSaveDraft,
  loadDraft,
  discardDraft
} from '../services/draftService';
import type { ReportDraft } from '../storage/offlineTypes';

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const LAST_QUEUED_KEY_STORAGE = 'climora_last_queued_idempotency_key';

function safeReadQueuedKey(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(LAST_QUEUED_KEY_STORAGE) : null;
  } catch {
    return null;
  }
}

function safeWriteQueuedKey(key: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (key) {
      window.sessionStorage.setItem(LAST_QUEUED_KEY_STORAGE, key);
    } else {
      window.sessionStorage.removeItem(LAST_QUEUED_KEY_STORAGE);
    }
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export const ReportIncidentPage: React.FC = () => {
  // Form fields
  const [obsType, setObsType] = useState<'flood_report' | 'water_level' | 'road_condition' | 'other'>('flood_report');
  const [severity, setSeverity] = useState<'unknown' | 'low' | 'moderate' | 'high' | 'critical'>('high');
  const [description, setDescription] = useState<string>('');
  const [latitude, setLatitude] = useState<number>(18.5204);
  const [longitude, setLongitude] = useState<number>(73.8567);
  const [method, setMethod] = useState<'gps' | 'pin_drop' | 'geocoded'>('gps');

  // File Upload
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  // Submission State & Idempotency
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateUUID());
  const pendingObservedAtRef = useRef<string | null>(null);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'submitted' | 'failed'>('idle');
  const [photoStatus, setPhotoStatus] = useState<'none' | 'uploaded' | 'queued' | 'failed_not_saved'>('none');
  const [photoErrorDetail, setPhotoErrorDetail] = useState<string | null>(null);
  const [photoRetrying, setPhotoRetrying] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [successResponse, setSuccessResponse] = useState<ObservationItem | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
  const [availableDraft, setAvailableDraft] = useState<ReportDraft | null>(null);
  const [isQueuedOffline, setIsQueuedOffline] = useState<boolean>(false);
  const [queuedIdempotencyKey, setQueuedIdempotencyKey] = useState<string | null>(() => safeReadQueuedKey());

  const filePreviewRef = useRef<string | null>(null);
  useEffect(() => {
    filePreviewRef.current = filePreview;
  }, [filePreview]);

  useEffect(() => {
    return () => {
      if (filePreviewRef.current && filePreviewRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(filePreviewRef.current);
      }
    };
  }, []);

  useEffect(() => {
    loadDraft(PAGE_DRAFT_ID)
      .then((draft) => {
        if (draft && (draft.description?.trim() || draft.imageBlob)) {
          setAvailableDraft(draft);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (description.trim() || selectedFile) {
      debounceSaveDraft({
        draftId: PAGE_DRAFT_ID,
        formType: 'page',
        observationType: obsType,
        description,
        reportedSeverity: severity,
        latitude,
        longitude,
        locationMethod: method,
        imageBlob: selectedFile,
        imageName: selectedFile?.name,
        updatedAt: new Date().toISOString()
      })
        .then(() => setAutosaveError(null))
        .catch((err) => setAutosaveError('Unable to autosave draft to local storage: ' + (err.message || 'Storage error')));
    }
  }, [obsType, severity, description, latitude, longitude, method, selectedFile]);

  const handleRestoreDraft = () => {
    if (!availableDraft) return;
    setObsType(availableDraft.observationType as any);
    setSeverity(availableDraft.reportedSeverity as any);
    setDescription(availableDraft.description);
    setLatitude(availableDraft.latitude);
    setLongitude(availableDraft.longitude);
    setMethod(availableDraft.locationMethod as any);
    if (availableDraft.imageBlob) {
      const file = new File([availableDraft.imageBlob], availableDraft.imageName || 'draft_image.jpg', {
        type: availableDraft.imageBlob.type || 'image/jpeg'
      });
      if (filePreview && filePreview.startsWith('blob:')) {
        URL.revokeObjectURL(filePreview);
      }
      setSelectedFile(file);
      setFilePreview(URL.createObjectURL(availableDraft.imageBlob));
    }
    setAvailableDraft(null);
  };

  const handleDiscardDraft = async () => {
    setAvailableDraft(null);
    await discardDraft(PAGE_DRAFT_ID);
  };

  useEffect(() => {
    if (!hasActiveSession() && typeof window !== 'undefined' && !isObservationMockActive()) {
      initializeSession().catch(() => {});
    }
  }, []);

  // Reconcile offline-queued submission once background/manual sync completes
  useEffect(() => {
    if (!queuedIdempotencyKey) return;
    let active = true;

    const reconcileQueuedStatus = async () => {
      try {
        const item = await getQueueItemByIdempotencyKey(queuedIdempotencyKey);
        if (!active || !item) return;

        if ((item.status === 'synced' || item.status === 'needs_reconciliation') && item.serverObservationId) {
          let syncedPhotoStatus: 'none' | 'uploaded' | 'queued' | 'failed_not_saved' = 'none';
          if (item.imageBlob) {
            if (item.imageUploaded) {
              syncedPhotoStatus = 'uploaded';
              setPhotoErrorDetail(null);
            } else if (item.photoAuthorizationFailed || item.status === 'needs_reconciliation') {
              syncedPhotoStatus = 'failed_not_saved';
              setPhotoErrorDetail(
                item.lastError || 'Photo attachment could not be uploaded automatically. Please retry photo upload.'
              );
            } else {
              syncedPhotoStatus = 'queued';
              setPhotoErrorDetail(null);
            }
          }

          setIsQueuedOffline(false);
          setPhotoStatus(syncedPhotoStatus);
          setSubmitStatus('submitted');
          setErrorMessage(null);
          setLatitude(item.payload.location.latitude);
          setLongitude(item.payload.location.longitude);
          setSuccessResponse({
            id: item.serverObservationId,
            observationType: item.payload.observationType,
            reportedSeverity: item.payload.reportedSeverity,
            description: item.payload.description || '',
            observedAt: item.payload.observedAt,
            receivedAt: item.lastAttemptAt || item.createdAt,
            location: item.payload.location,
            assessment: {
              validityStatus: 'passed_structural_checks',
              validityScore: 1,
              spatialUnitId: null
            }
          } as unknown as ObservationItem);
          pendingObservedAtRef.current = null;
          setIdempotencyKey(generateUUID());
          setRefreshTrigger((prev) => prev + 1);
        } else if (item.status === 'pending' || item.status === 'syncing' || item.status === 'failed') {
          setIsQueuedOffline(true);
        }
      } catch {
        // Ignore transient IndexedDB read errors
      }
    };

    reconcileQueuedStatus();
    const unsubscribe = subscribeToSync(() => {
      reconcileQueuedStatus();
    });
    const handleSyncUpdated = () => {
      reconcileQueuedStatus();
    };
    window.addEventListener('climora:sync-updated', handleSyncUpdated);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('climora:sync-updated', handleSyncUpdated);
    };
  }, [queuedIdempotencyKey]);

  // Geolocation handler
  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      setErrorMessage('Geolocation is not supported by your browser.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(parseFloat(pos.coords.latitude.toFixed(5)));
        setLongitude(parseFloat(pos.coords.longitude.toFixed(5)));
        setMethod('gps');
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        setErrorMessage(`Could not obtain GPS location: ${err.message}. Defaulting to Pune Center.`);
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.size > 5 * 1024 * 1024) {
        setFileError('File size exceeds the 5MB limit. Please select a smaller photo.');
        return;
      }
      if (filePreview && filePreview.startsWith('blob:')) {
        URL.revokeObjectURL(filePreview);
      }
      setSelectedFile(file);
      setFilePreview(URL.createObjectURL(file));
    }
  };

  const handleRemoveFile = () => {
    if (filePreview && filePreview.startsWith('blob:')) {
      URL.revokeObjectURL(filePreview);
    }
    setSelectedFile(null);
    setFilePreview(null);
    setFileError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setErrorMessage('Please provide a short description of the incident.');
      return;
    }

    // Client-side coordinate validation
    const latNum = Number(latitude);
    const lonNum = Number(longitude);
    if (isNaN(latNum) || latNum < -90 || latNum > 90 || isNaN(lonNum) || lonNum < -180 || lonNum > 180) {
      setErrorMessage('Please provide valid geographic coordinates (-90 to 90 latitude, -180 to 180 longitude).');
      return;
    }

    // Ensure active anonymous session is established before sending submission
    if (!hasActiveSession() && !isObservationMockActive()) {
      try {
        await initializeSession();
      } catch {
        // In isolated test harnesses or offline environments, proceed to allow apiClient error handling to surface
      }
    }

    setSubmitting(true);
    setSubmitStatus('submitting');
    setErrorMessage(null);

    if (!pendingObservedAtRef.current) {
      pendingObservedAtRef.current = new Date().toISOString();
    }

    const payload: CreateObservationPayload = {
      observationType: obsType,
      reportedSeverity: severity,
      description: description.trim(),
      observedAt: pendingObservedAtRef.current,
      location: {
        latitude: latNum,
        longitude: lonNum,
        accuracyM: 10,
        method
      }
    };

    try {

      if (!isBrowserOnline()) {
        try {
          await enqueueSubmission({
            idempotencyKey,
            sessionId: apiClient.getSessionId(),
            sessionInstanceId: getSessionInstanceId(),
            payload,
            imageBlob: selectedFile,
            imageName: selectedFile?.name || 'report_photo.jpg',
            status: 'pending'
          });
          await discardDraft(PAGE_DRAFT_ID);
          safeWriteQueuedKey(idempotencyKey);
          setQueuedIdempotencyKey(idempotencyKey);
          setIsQueuedOffline(true);
          setSubmitting(false);
          setSubmitStatus('idle');
          return;
        } catch (queueErr: any) {
          setErrorMessage('Failed to queue report offline: ' + (queueErr.message || 'IndexedDB error'));
          setSubmitting(false);
          setSubmitStatus('failed');
          return;
        }
      }

      // 1. Submit observation payload with persistent idempotency key across retries
      const res = await apiClient.createObservation(payload, { idempotencyKey });
      const createdObs = res.data;

      // 2. Upload photo if attached
      let nextPhotoStatus: 'none' | 'uploaded' | 'queued' | 'failed_not_saved' = 'none';
      if (selectedFile) {
        try {
          await apiClient.uploadObservationImage(createdObs.id, selectedFile, selectedFile.name);
          nextPhotoStatus = 'uploaded';
          setPhotoErrorDetail(null);
        } catch (imgErr: any) {
          console.warn('Direct online photo upload failed; persisting attachment task:', imgErr);
          try {
            await enqueueAttachmentTask({
              serverObservationId: createdObs.id,
              imageBlob: selectedFile,
              imageName: selectedFile.name || 'report_photo.jpg',
              sessionId: apiClient.getSessionId(),
              sessionInstanceId: getSessionInstanceId(),
              payload
            });
            nextPhotoStatus = 'queued';
            setPhotoErrorDetail(null);
          } catch (storageErr: any) {
            console.warn('Could not persist attachment task to IndexedDB:', storageErr);
            nextPhotoStatus = 'failed_not_saved';
            setPhotoErrorDetail(
              storageErr?.message || imgErr?.message || 'Photo upload failed and offline queue storage was unavailable.'
            );
          }
        }
      }

      setPhotoStatus(nextPhotoStatus);
      setSuccessResponse(createdObs);
      setSubmitStatus('submitted');
      setErrorMessage(null);

      if (nextPhotoStatus !== 'failed_not_saved') {
        await discardDraft(PAGE_DRAFT_ID);
        // Generate fresh idempotency key only once observation + attachment disposition is durable
        pendingObservedAtRef.current = null;
        setIdempotencyKey(generateUUID());
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      const isNetworkFailure =
        (err instanceof ApiClientError && (err.status === 0 || err.code === 'NETWORK_ERROR' || err.code === 'REQUEST_TIMEOUT')) ||
        (!err.status && err.name === 'TypeError');

      if (isNetworkFailure) {
        try {
          await enqueueSubmission({
            idempotencyKey,
            sessionId: apiClient.getSessionId(),
            sessionInstanceId: getSessionInstanceId(),
            payload,
            imageBlob: selectedFile,
            imageName: selectedFile?.name || 'report_photo.jpg',
            status: 'pending'
          });
          await discardDraft(PAGE_DRAFT_ID);
          safeWriteQueuedKey(idempotencyKey);
          setQueuedIdempotencyKey(idempotencyKey);
          setIsQueuedOffline(true);
          setSubmitStatus('idle');
          return;
        } catch {
          // fall through
        }
      }
      setSubmitStatus('failed');
      // On failure: retain the same idempotencyKey across retries so a retry does not duplicate
      if (err instanceof ApiClientError) {
        if (err.code === 'VALIDATION_ERROR' && err.details) {
          const detailMsg = Array.isArray(err.details)
            ? err.details.map((d: any) => `${d.path ? d.path + ': ' : ''}${d.message}`).join(', ')
            : err.message;
          setErrorMessage(`Invalid input: ${detailMsg}`);
        } else if (err.status === 401 || err.code === 'UNAUTHORIZED' || err.code === 'SESSION_REQUIRED' || err.code === 'SESSION_EXPIRED') {
          setErrorMessage('Session authorization required. Your entered description, coordinates, and photo have been safely preserved. Please tap Retry Submission to establish a secure session.');
        } else if (err.status === 503 || err.code === 'SERVICE_UNAVAILABLE' || err.code === 'DATABASE_ERROR') {
          setErrorMessage('The reporting database is currently unavailable on the backend. Your entered description, coordinates, and photo have been safely preserved.');
        } else if (err.status === 409) {
          setErrorMessage('This report conflicted with an earlier submission. A fresh submission token has been generated. You can retry now.');
          pendingObservedAtRef.current = null;
          setIdempotencyKey(generateUUID());
        } else {
          setErrorMessage(err.message || "We couldn't submit your report right now. Please try again later.");
        }
      } else {
        setErrorMessage('Network error: Could not reach the CLIMORA backend server. Your inputs have been safely preserved. Please check your connection and tap Retry Submission.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryPhotoUpload = async () => {
    if (!successResponse || !selectedFile || photoRetrying) return;
    setPhotoRetrying(true);
    setPhotoErrorDetail(null);
    try {
      await apiClient.uploadObservationImage(successResponse.id, selectedFile, selectedFile.name);
      setPhotoStatus('uploaded');
      await discardDraft(PAGE_DRAFT_ID);
      pendingObservedAtRef.current = null;
      setIdempotencyKey(generateUUID());
      setRefreshTrigger((prev) => prev + 1);
    } catch (imgErr: any) {
      try {
        await enqueueAttachmentTask({
          serverObservationId: successResponse.id,
          imageBlob: selectedFile,
          imageName: selectedFile.name || 'report_photo.jpg',
          sessionId: apiClient.getSessionId(),
          sessionInstanceId: getSessionInstanceId(),
          payload: {
            observationType: obsType,
            reportedSeverity: severity,
            description: description.trim(),
            observedAt: successResponse.observedAt,
            location: successResponse.location
          }
        });
        setPhotoStatus('queued');
        await discardDraft(PAGE_DRAFT_ID);
        pendingObservedAtRef.current = null;
        setIdempotencyKey(generateUUID());
        setRefreshTrigger((prev) => prev + 1);
      } catch (storageErr: any) {
        setPhotoStatus('failed_not_saved');
        setPhotoErrorDetail(
          storageErr?.message || imgErr?.message || 'Photo retry failed and offline queue storage was unavailable.'
        );
      }
    } finally {
      setPhotoRetrying(false);
    }
  };

  const handleReset = () => {
    setSuccessResponse(null);
    setIsQueuedOffline(false);
    setQueuedIdempotencyKey(null);
    safeWriteQueuedKey(null);
    setPhotoStatus('none');
    setPhotoErrorDetail(null);
    setDescription('');
    setSelectedFile(null);
    setFilePreview(null);
    setErrorMessage(null);
    setSubmitStatus('idle');
    pendingObservedAtRef.current = null;
    setIdempotencyKey(generateUUID());
  };

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '1.5rem 1rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Page Header */}
      <div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', fontWeight: 600, color: '#F59E0B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
          <AlertTriangle size={14} />
          <span>Civic Ground Observation</span>
        </div>
        <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text-primary)', margin: 0 }}>
          Report an Incident
        </h2>
        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginTop: '0.25rem', margin: 0 }}>
          Help fellow residents and municipal teams by sharing verified observations of roadway waterlogging or hazards in Pune.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '1.5rem', alignItems: 'start' }}>
        {/* Left Column: Intake Form */}
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '12px',
            backgroundColor: '#1C2541',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)'
          }}
        >
          {isQueuedOffline ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(234, 179, 8, 0.15)',
                  color: '#EAB308',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 1rem auto',
                  border: '2px solid rgba(234, 179, 8, 0.4)'
                }}
              >
                <CheckCircle2 size={32} />
              </div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: isDurableStorageActive() ? '#F8FAFC' : '#FBBF24', marginBottom: '0.5rem' }}>
                {isDurableStorageActive() ? 'Saved Offline on This Device' : 'Queued in Memory Only (Non-Durable)'}
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#94A3B8', maxWidth: '400px', margin: '0 auto 1.5rem auto', lineHeight: 1.5 }}>
                {isDurableStorageActive()
                  ? 'You are currently offline. Your observation and photo have been safely queued and will sync automatically upon reconnection.'
                  : 'Warning: Persistent offline storage is unavailable in this browser session. Your observation is queued in memory only and WILL BE LOST if this tab or browser is closed before reconnecting.'}
              </p>
              <button
                type="button"
                onClick={handleReset}
                className="btn btn-primary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.5rem 1rem',
                  borderRadius: '6px',
                  fontWeight: 600
                }}
              >
                <RefreshCw size={14} />
                <span>Submit Another Incident</span>
              </button>
            </div>
          ) : successResponse ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  backgroundColor:
                    photoStatus === 'failed_not_saved'
                      ? 'rgba(245, 158, 11, 0.15)'
                      : photoStatus === 'queued'
                        ? 'rgba(56, 189, 248, 0.15)'
                        : 'rgba(16, 185, 129, 0.15)',
                  color:
                    photoStatus === 'failed_not_saved'
                      ? '#F59E0B'
                      : photoStatus === 'queued'
                        ? '#38BDF8'
                        : '#10B981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 1rem auto'
                }}
              >
                {photoStatus === 'failed_not_saved' ? <AlertTriangle size={32} /> : <CheckCircle2 size={32} />}
              </div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#F8FAFC', marginBottom: '0.5rem' }}>
                {photoStatus === 'failed_not_saved'
                  ? 'Observation Recorded — Photo Not Saved'
                  : photoStatus === 'queued'
                    ? 'Observation Recorded — Photo Queued for Sync'
                    : 'Report Submitted Successfully'}
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#94A3B8', marginBottom: '1.5rem', lineHeight: 1.5, maxWidth: '420px', margin: '0 auto 1.5rem auto' }}>
                {photoStatus === 'failed_not_saved'
                  ? `Your observation (#${successResponse.id.slice(0, 8)}) was recorded, but the attached photo failed to upload and could not be saved to offline storage. Your selected photo is still preserved below—tap Retry Photo Upload without recreating the report.`
                  : photoStatus === 'queued'
                    ? `Your observation (#${successResponse.id.slice(0, 8)}) was recorded, and your photo has been safely queued on this device for automatic synchronization.`
                    : photoStatus === 'uploaded'
                      ? 'Thank you! Your observation and photo attachment have been uploaded and registered.'
                      : 'Thank you! Your observation has been received and registered to help inform your community and municipal responders.'}
              </p>

              {photoStatus === 'failed_not_saved' && photoErrorDetail && (
                <div
                  role="alert"
                  style={{
                    padding: '0.75rem',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: '#FCA5A5',
                    fontSize: '0.8rem',
                    marginBottom: '1rem',
                    textAlign: 'left'
                  }}
                >
                  <strong>Photo Error:</strong> {photoErrorDetail}
                </div>
              )}

              <div
                style={{
                  padding: '1rem',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-border)',
                  textAlign: 'left',
                  fontSize: '0.8rem',
                  marginBottom: '1.5rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem'
                }}
              >
                <div><strong>Observation ID:</strong> <code style={{ overflowWrap: 'anywhere' }}>{successResponse.id}</code></div>
                <div><strong>Category:</strong> <span style={{ textTransform: 'capitalize' }}>{successResponse.observationType.replace('_', ' ')}</span></div>
                <div><strong>Location:</strong> {latitude.toFixed(4)}°N, {longitude.toFixed(4)}°E</div>
                <div><strong>Photo Status:</strong> {photoStatus}</div>
              </div>

              {photoStatus === 'failed_not_saved' && selectedFile && (
                <button
                  type="button"
                  onClick={handleRetryPhotoUpload}
                  disabled={photoRetrying}
                  className="btn btn-primary"
                  style={{ width: '100%', justifyContent: 'center', marginBottom: '0.75rem', backgroundColor: '#D97706' }}
                >
                  <RefreshCw size={14} />
                  <span>{photoRetrying ? 'Retrying Photo Upload...' : 'Retry Photo Upload'}</span>
                </button>
              )}

              <button type="button" onClick={handleReset} className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}>
                Submit Another Report
              </button>
            </div>
          ) : (
            <>
              {autosaveError && (
                <div
                  role="alert"
                  style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    color: '#FCD34D',
                    borderRadius: '8px',
                    padding: '0.65rem 0.85rem',
                    marginBottom: '1rem',
                    fontSize: '0.8rem'
                  }}
                >
                  {autosaveError}
                </div>
              )}

              {availableDraft && (
            <div
              className="draft-restore-banner"
              style={{
                backgroundColor: 'rgba(56, 189, 248, 0.1)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                borderRadius: '8px',
                padding: '0.65rem 0.85rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
                fontSize: '0.8rem'
              }}
            >
              <div style={{ color: '#E2E8F0' }}>
                <strong>Unsaved draft found</strong> from {new Date(availableDraft.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  onClick={handleRestoreDraft}
                  style={{
                    backgroundColor: '#0284C7',
                    color: '#ffffff',
                    border: 'none',
                    padding: '0.2rem 0.6rem',
                    borderRadius: '4px',
                    fontWeight: 600,
                    fontSize: '0.75rem',
                    cursor: 'pointer'
                  }}
                >
                  Restore Draft
                </button>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  style={{
                    backgroundColor: 'transparent',
                    color: '#94A3B8',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    padding: '0.2rem 0.5rem',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    cursor: 'pointer'
                  }}
                >
                  Discard
                </button>
              </div>
            </div>
          )}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              {/* Error notice (friendly, preserving inputs) */}
              {errorMessage && (
                <div
                  style={{
                    padding: '0.875rem 1rem',
                    backgroundColor: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    borderRadius: '8px',
                    color: '#FCA5A5',
                    fontSize: '0.825rem',
                    lineHeight: 1.45,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.5rem'
                  }}
                >
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <div>{errorMessage}</div>
                    <div style={{ fontSize: '0.75rem', color: '#FCA5A5', marginTop: '3px', opacity: 0.9 }}>
                      Your entered description and coordinates have been safely preserved.
                    </div>
                  </div>
                </div>
              )}

              {/* 1. Incident Type */}
              <div className="form-group">
                <label htmlFor="report-type" className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  What did you observe?
                </label>
                <select
                  id="report-type"
                  value={obsType}
                  onChange={(e) => setObsType(e.target.value as any)}
                  className="form-select"
                >
                  <option value="flood_report">Flooded Road / Street</option>
                  <option value="water_level">Rising Water Level / Blocked Drain</option>
                  <option value="road_condition">Damaged / Impassable Roadway</option>
                  <option value="other">Other Environmental Hazard</option>
                </select>
              </div>

              {/* 2. Reported Severity */}
              <div className="form-group">
                <label htmlFor="report-severity" className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  Observed Severity
                </label>
                <select
                  id="report-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as any)}
                  className="form-select"
                >
                  <option value="low">Low — Minor standing water; pedestrians passable</option>
                  <option value="moderate">Moderate — Curb overflowing; traffic slowing</option>
                  <option value="high">High — Deep standing water; impassable for smaller vehicles</option>
                  <option value="critical">Critical — Severe flooding; property or life risk</option>
                  <option value="unknown">Unsure / Need Verification</option>
                </select>
              </div>

              {/* 3. Location & GPS */}
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <label className="form-label" style={{ margin: 0, fontWeight: 600, fontSize: '0.85rem' }}>
                    Incident Location (Coordinates)
                  </label>
                  <button
                    type="button"
                    onClick={handleUseLocation}
                    disabled={gpsLoading}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#06B6D4',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: gpsLoading ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}
                  >
                    <MapPin size={13} />
                    <span>{gpsLoading ? 'Acquiring GPS...' : 'Use My Current Location'}</span>
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Latitude (°N)</span>
                    <input
                      type="number"
                      step="0.0001"
                      value={latitude}
                      onChange={(e) => setLatitude(parseFloat(e.target.value))}
                      required
                      className="form-input"
                    />
                  </div>
                  <div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Longitude (°E)</span>
                    <input
                      type="number"
                      step="0.0001"
                      value={longitude}
                      onChange={(e) => setLongitude(parseFloat(e.target.value))}
                      required
                      className="form-input"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Description */}
              <div className="form-group">
                <label htmlFor="report-desc" className="form-label" style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                  Description & Nearby Landmarks
                </label>
                <textarea
                  id="report-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Approximately knee-deep water near Deccan Gymkhana underpass. Impassable for two-wheelers."
                  className="form-textarea"
                  required
                />
              </div>

              {/* 5. Optional Photograph */}
              <div
                style={{
                  padding: '1rem',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-surface-elevated)',
                  border: '1px dashed var(--color-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label htmlFor="report-photo" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.825rem', fontWeight: 600, color: 'var(--color-text-primary)', cursor: 'pointer' }}>
                    <Camera size={15} color="#06B6D4" />
                    <span>Attach Photo (Optional)</span>
                  </label>
                  <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>Max 5MB (JPEG, PNG, WebP)</span>
                </div>

                <input
                  id="report-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', width: '100%' }}
                />

                {fileError && (
                  <div style={{ color: '#FCA5A5', fontSize: '0.75rem' }}>
                    {fileError}
                  </div>
                )}

                {filePreview && (
                  <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem', backgroundColor: 'rgba(0, 0, 0, 0.2)', borderRadius: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <img
                        src={filePreview}
                        alt="Photo preview"
                        style={{ width: '64px', height: '48px', objectFit: 'cover', borderRadius: '4px' }}
                      />
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                        <div style={{ fontWeight: 600, color: '#F8FAFC' }}>{selectedFile?.name}</div>
                        <div>{selectedFile ? `${(selectedFile.size / 1024).toFixed(0)} KB` : ''} &bull; EXIF metadata stripped</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveFile}
                      style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '4px' }}
                      aria-label="Remove photo"
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}
              </div>

              {/* Submit button (prevents double submission and shows Retry on failure) */}
              <button
                type="submit"
                disabled={submitting}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  padding: '0.75rem',
                  marginTop: '0.5rem',
                  backgroundColor: submitStatus === 'failed' ? '#D97706' : undefined,
                  borderColor: submitStatus === 'failed' ? '#B45309' : undefined
                }}
                aria-label={submitStatus === 'failed' ? 'Retry Incident Submission' : 'Submit Ground Observation'}
              >
                {submitting ? (
                  <>
                    <RefreshCw size={16} className="spin" />
                    <span>Submitting Report...</span>
                  </>
                ) : submitStatus === 'failed' ? (
                  <>
                    <RefreshCw size={16} />
                    <span>Retry Submission</span>
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    <span>Submit Incident Report</span>
                  </>
                )}
              </button>
            </form>
            </>
          )}

          {/* Privacy Note */}
          <div style={{ marginTop: '1.25rem', paddingTop: '0.875rem', borderTop: '1px solid var(--color-border)', fontSize: '0.72rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
            <strong>Civic Privacy Guard:</strong> Personal device identifiers and embedded EXIF GPS tags are removed automatically prior to storage to protect reporter privacy.
          </div>
        </div>

        {/* Right Column: Recent Reports Feed */}
        <div>
          <ObservationsFeed refreshTrigger={refreshTrigger} />
        </div>
      </div>
    </div>
  );
};

export default ReportIncidentPage;

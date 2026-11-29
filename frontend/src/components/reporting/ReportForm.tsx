import React, { useState, useEffect, useCallback, useId, useRef } from 'react';
import {
  MapPin,
  Navigation,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  FileText,
  ShieldAlert,
  Check,
  Camera,
  Upload,
  X,
  Droplets,
  Waves,
  Car,
  AlertOctagon,
} from 'lucide-react';
import { apiClient, ApiClientError, isObservationMockActive } from '../../api/client';
import type {
  ObservationType,
  ReportedSeverity,
  LocationMethod,
  ObservationRecord,
  CreateObservationPayload
} from '../../api/types';
import { generateIdempotencyKey, getReporterSessionId, hasActiveSession, initializeSession, getSessionInstanceId } from '../../utils/session';
import { checkStudyAreaContainment } from '../../utils/geo';
import { LocationPickerMap } from './LocationPickerMap';
import { isBrowserOnline } from '../../services/syncManager';
import { enqueueSubmission, enqueueAttachmentTask, isDurableStorageActive } from '../../storage/offlineDb';
import {
  MODAL_DRAFT_ID,
  debounceSaveDraft,
  loadDraft,
  discardDraft
} from '../../services/draftService';
import type { ReportDraft } from '../../storage/offlineTypes';

// Center of Pune (PMC core default)
const DEFAULT_PUNE_LAT = 18.5204;
const DEFAULT_PUNE_LON = 73.8567;
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface ReportFormProps {
  boundaryGeoJson?: any | null;
  onSuccess: (observation: ObservationRecord) => void;
  onCancel: () => void;
}

export const ReportForm: React.FC<ReportFormProps> = ({
  boundaryGeoJson,
  onSuccess,
  onCancel
}) => {
  // Unique accessible IDs
  const formId = useId();
  const typeId = `${formId}-type`;
  const descId = `${formId}-desc`;
  const severityId = `${formId}-severity`;
  const timeId = `${formId}-time`;
  const latId = `${formId}-lat`;
  const lonId = `${formId}-lon`;
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form Fields
  const [observationType, setObservationType] = useState<ObservationType>('flood_report');
  const [description, setDescription] = useState<string>('');
  const [reportedSeverity, setReportedSeverity] = useState<ReportedSeverity>('moderate');

  // Format local ISO datetime string for datetime-local input (YYYY-MM-DDTHH:mm)
  const getNowLocalDateTime = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 16);
  };
  const [observedAt, setObservedAt] = useState<string>(getNowLocalDateTime);

  // Location State
  const [latitude, setLatitude] = useState<number>(DEFAULT_PUNE_LAT);
  const [longitude, setLongitude] = useState<number>(DEFAULT_PUNE_LON);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [locationMethod, setLocationMethod] = useState<LocationMethod>('pin_drop');
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [showPickerMap] = useState<boolean>(true);

  // Photo Upload State
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false);

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submissionError, setSubmissionError] = useState<{
    code: string;
    message: string;
    details?: string;
  } | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<ObservationRecord | null>(null);
  const [isReplay, setIsReplay] = useState<boolean>(false);

  // Frozen Session & Idempotency Key Handling
  const [sessionId] = useState<string>(() => getReporterSessionId());
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const [availableDraft, setAvailableDraft] = useState<ReportDraft | null>(null);
  const [isQueuedOffline, setIsQueuedOffline] = useState<boolean>(false);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);

  const imagePreviewRef = useRef<string | null>(null);
  useEffect(() => {
    imagePreviewRef.current = imagePreview;
  }, [imagePreview]);

  useEffect(() => {
    return () => {
      if (imagePreviewRef.current && imagePreviewRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreviewRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!hasActiveSession() && typeof window !== 'undefined' && !isObservationMockActive()) {
      initializeSession().catch(() => {});
    }
  }, []);

  // Check for unsaved draft on mount
  useEffect(() => {
    loadDraft(MODAL_DRAFT_ID)
      .then((draft) => {
        if (draft && (draft.description?.trim() || draft.imageBlob)) {
          setAvailableDraft(draft);
        }
      })
      .catch(() => {});
  }, []);

  // Debounced auto-save on field changes
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (description.trim() || selectedImage) {
      debounceSaveDraft({
        draftId: MODAL_DRAFT_ID,
        formType: 'modal',
        observationType,
        description,
        reportedSeverity,
        observedAt,
        latitude,
        longitude,
        accuracyM,
        locationMethod,
        imageBlob: selectedImage,
        imageName: selectedImage?.name,
        updatedAt: new Date().toISOString()
      })
        .then(() => setAutosaveError(null))
        .catch((err) => setAutosaveError('Unable to autosave draft to local storage: ' + (err.message || 'Storage error')));
    }
  }, [
    observationType,
    description,
    reportedSeverity,
    observedAt,
    latitude,
    longitude,
    accuracyM,
    locationMethod,
    selectedImage
  ]);

  const handleRestoreDraft = () => {
    if (!availableDraft) return;
    setObservationType(availableDraft.observationType);
    setDescription(availableDraft.description);
    setReportedSeverity(availableDraft.reportedSeverity);
    if (availableDraft.observedAt) setObservedAt(availableDraft.observedAt);
    setLatitude(availableDraft.latitude);
    setLongitude(availableDraft.longitude);
    setAccuracyM(availableDraft.accuracyM ?? null);
    setLocationMethod(availableDraft.locationMethod);
    if (availableDraft.imageBlob) {
      const file = new File([availableDraft.imageBlob], availableDraft.imageName || 'draft_image.jpg', {
        type: availableDraft.imageBlob.type || 'image/jpeg'
      });
      if (imagePreview && imagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreview);
      }
      setSelectedImage(file);
      setImagePreview(URL.createObjectURL(availableDraft.imageBlob));
    }
    setAvailableDraft(null);
  };

  const handleDiscardDraft = async () => {
    setAvailableDraft(null);
    await discardDraft(MODAL_DRAFT_ID);
  };

  // Check if current location is within PMC study area
  const containmentResult = checkStudyAreaContainment(latitude, longitude, boundaryGeoJson);

  // Real-time validation for timestamps (rejects >5 minutes in future OR >48 hours in past)
  const getTimestampValidationError = useCallback((): string | null => {
    if (!observedAt) return null;
    const selected = new Date(observedAt).getTime();
    if (isNaN(selected)) return 'Invalid date format.';
    const now = Date.now();
    if (selected > now + 5 * 60 * 1000) {
      return 'Future timestamp violation: Time cannot be more than 5 minutes in the future.';
    }
    if (selected < now - 48 * 60 * 60 * 1000) {
      return 'Stale timestamp violation: Ground observation cannot be more than 48 hours old.';
    }
    return null;
  }, [observedAt]);

  const timestampError = getTimestampValidationError();
  const isTimestampInvalid = Boolean(timestampError);

  // GPS Location Handler with explicit feedback
  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by your browser. Please adjust the map pin directly.');
      return;
    }

    setGpsLoading(true);
    setLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGpsLoading(false);
        const lat = Number(position.coords.latitude.toFixed(6));
        const lon = Number(position.coords.longitude.toFixed(6));
        const acc = Math.round(position.coords.accuracy);

        setLatitude(lat);
        setLongitude(lon);
        setAccuracyM(acc);
        setLocationMethod('gps');
        setLocationError(null);
      },
      (error) => {
        setGpsLoading(false);
        switch (error.code) {
          case error.PERMISSION_DENIED:
            setLocationError(
              'Location permission was denied. Please allow location access in your browser settings or adjust the map pin manually.'
            );
            break;
          case error.POSITION_UNAVAILABLE:
            setLocationError(
              'GPS location information is currently unavailable. Please adjust the map pin directly.'
            );
            break;
          case error.TIMEOUT:
            setLocationError(
              'Location request timed out. Please retry or adjust the map pin directly.'
            );
            break;
          default:
            setLocationError('Failed to acquire GPS position. Please adjust the map pin directly.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000
      }
    );
  };

  // Location update from map pin
  const handleMapPinChange = (newLat: number, newLon: number) => {
    setLatitude(newLat);
    setLongitude(newLon);
    setLocationMethod('pin_drop');
    setAccuracyM(null);
    setLocationError(null);
  };

  // Handle Photo Selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImageError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setImageError('Unsupported image format. Please select a JPEG, PNG, or WebP photo.');
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setImageError(`File exceeds maximum size limit (5 MB). Selected file: ${(file.size / (1024 * 1024)).toFixed(1)} MB.`);
      return;
    }

    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }

    setSelectedImage(file);
    const reader = new FileReader();
    reader.onload = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setSelectedImage(null);
    setImagePreview(null);
    setImageError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmissionError(null);

    // 1. Client-Side Validations consistent with API contract
    if (timestampError) {
      setSubmissionError({
        code: 'TIME_POLICY_VIOLATION',
        message: timestampError
      });
      return;
    }

    if (isNaN(latitude) || isNaN(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      setSubmissionError({
        code: 'INVALID_COORDINATES',
        message: 'Please provide valid latitude (-90 to 90) and longitude (-180 to 180) coordinates.'
      });
      return;
    }

    if (description.length > 2000) {
      setSubmissionError({
        code: 'DESCRIPTION_TOO_LONG',
        message: `Description exceeds 2000 characters (${description.length}/2000).`
      });
      return;
    }

    // 2. Prepare Payload
    const payload: CreateObservationPayload = {
      observationType,
      description: description.trim() || null,
      reportedSeverity,
      observedAt: new Date(observedAt).toISOString(),
      location: {
        latitude,
        longitude,
        accuracyM: accuracyM ?? null,
        method: locationMethod
      }
    };

    // Check if browser is offline: enqueue directly
    if (!isBrowserOnline()) {
      setIsSubmitting(true);
      try {
        await enqueueSubmission({
          idempotencyKey,
          sessionId,
          sessionInstanceId: getSessionInstanceId(),
          payload,
          imageBlob: selectedImage,
          imageName: selectedImage?.name || 'report_photo.jpg',
          status: 'pending'
        });
        await discardDraft(MODAL_DRAFT_ID);
        setIsSubmitting(false);
        setIsQueuedOffline(true);
        return;
      } catch (err: any) {
        setIsSubmitting(false);
        setSubmissionError({
          code: 'OFFLINE_STORAGE_ERROR',
          message: 'Failed to queue report offline: ' + (err.message || 'IndexedDB error')
        });
        return;
      }
    }

    setIsSubmitting(true);

    try {
      // Create observation record with idempotency
      const res = await apiClient.createObservation(payload, {
        idempotencyKey,
        sessionId
      });

      const observation = res.data;

      // If photo was attached, upload it linked to the observation
      if (selectedImage && observation?.id) {
        setIsUploadingImage(true);
        try {
          await apiClient.uploadObservationImage(observation.id, selectedImage);
        } catch (imgErr) {
          console.warn('Image upload error (observation was created); persisting attachment task:', imgErr);
          try {
            await enqueueAttachmentTask({
              serverObservationId: observation.id,
              imageBlob: selectedImage,
              imageName: selectedImage.name || 'report_photo.jpg',
              sessionId,
              sessionInstanceId: getSessionInstanceId(),
              payload
            });
          } catch (storageErr) {
            console.warn('Could not persist attachment task to IndexedDB:', storageErr);
          }
        } finally {
          setIsUploadingImage(false);
        }
      }

      setIsSubmitting(false);
      setSubmittedRecord(observation);
      setIsReplay(Boolean(res.idempotentReplay));
      await discardDraft(MODAL_DRAFT_ID);
    } catch (err: any) {
      setIsSubmitting(false);
      setIsUploadingImage(false);

      if (err instanceof ApiClientError) {
        setSubmissionError({
          code: err.code,
          message: err.message,
          details: typeof err.details === 'string' ? err.details : undefined
        });
      } else {
        setSubmissionError({
          code: 'NETWORK_ERROR',
          message: err.message || 'Network connection failed while submitting observation. Safe to retry • Same key preserved'
        });
      }
    }
  };

  // Reset for another report (generates a FRESH idempotency key)
  const handleResetForNewReport = () => {
    setSubmittedRecord(null);
    setIsReplay(false);
    setSubmissionError(null);
    setDescription('');
    setSelectedImage(null);
    setImagePreview(null);
    setImageError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setObservedAt(getNowLocalDateTime());
    setIdempotencyKey(generateIdempotencyKey());
    setIsQueuedOffline(false);
    discardDraft(MODAL_DRAFT_ID).catch(() => {});
  };

  // Offline Saved Confirmation Screen
  if (isQueuedOffline) {
    return (
      <div className="report-success-panel" role="region" aria-label="Offline Queue Confirmation" style={{ padding: '0.5rem 0' }}>
        <div style={{ textAlign: 'center', padding: '1rem 0' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'rgba(234, 179, 8, 0.15)',
              color: '#EAB308',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
              border: '2px solid rgba(234, 179, 8, 0.4)'
            }}
          >
            <CheckCircle size={32} aria-hidden="true" />
          </div>

          <h3 style={{ fontSize: '1.25rem', color: isDurableStorageActive() ? '#F8FAFC' : '#FBBF24', marginBottom: '0.5rem', fontWeight: 700 }}>
            {isDurableStorageActive() ? 'Saved Offline on This Device' : 'Queued in Memory Only (Non-Durable)'}
          </h3>

          <p style={{ color: '#94A3B8', fontSize: '0.85rem', maxWidth: '480px', margin: '0 auto 1.25rem', lineHeight: 1.5 }}>
            {isDurableStorageActive()
              ? "You are currently offline or experiencing network difficulty. Your observation and attached photo have been safely saved to your browser's local queue. It will automatically synchronize as soon as internet connection is restored."
              : "Warning: Persistent offline storage is unavailable in this browser session. Your observation is queued in memory only and WILL BE LOST if this tab or browser is closed before internet connection is restored."}
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onCancel}
              style={{
                backgroundColor: '#0891B2',
                borderColor: '#06B6D4',
                color: '#FFFFFF',
                padding: '0.5rem 1.25rem',
                fontWeight: 600,
                borderRadius: '6px'
              }}
            >
              Close
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setIsQueuedOffline(false);
                handleResetForNewReport();
              }}
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                borderColor: 'rgba(255, 255, 255, 0.15)',
                color: '#CBD5E1',
                padding: '0.5rem 1.25rem',
                borderRadius: '6px'
              }}
            >
              Submit Another Report
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Success Confirmation Screen
  if (submittedRecord) {
    return (
      <div className="report-success-panel" role="region" aria-label="Submission Confirmation" style={{ padding: '0.5rem 0' }}>
        <div style={{ textAlign: 'center', padding: '1rem 0' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: '#10B981',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
              border: '2px solid rgba(16, 185, 129, 0.4)'
            }}
          >
            <CheckCircle size={32} aria-hidden="true" />
          </div>

          <h3 style={{ fontSize: '1.25rem', color: '#F8FAFC', marginBottom: '0.5rem', fontWeight: 700 }}>
            {isReplay ? 'Observation Verified (Idempotent Replay)' : 'Citizen Observation Recorded'}
          </h3>

          <p style={{ color: '#94A3B8', fontSize: '0.85rem', maxWidth: '480px', margin: '0 auto 1.25rem', lineHeight: 1.5 }}>
            {isReplay
              ? 'Your report was previously received and verified with this idempotency key. No duplicate record was created.'
              : 'Thank you for providing ground evidence. Your report has been added to the spatio-temporal validation engine.'}
          </p>

          {/* Record Details Card */}
          <div
            style={{
              backgroundColor: '#0F172A',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '10px',
              padding: '1.25rem',
              textAlign: 'left',
              fontSize: '0.8125rem',
              marginBottom: '1.5rem',
              boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.3)'
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.875rem' }}>
              <div>
                <span style={{ color: '#64748B', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Observation ID
                </span>
                <code style={{ fontWeight: 600, color: '#38BDF8', fontSize: '0.85rem' }}>{submittedRecord.id}</code>
              </div>

              <div>
                <span style={{ color: '#64748B', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Reported Severity
                </span>
                <span style={{ fontWeight: 700, color: submittedRecord.reportedSeverity === 'critical' ? '#EF4444' : '#F59E0B' }}>
                  {(submittedRecord.reportedSeverity || 'moderate').toUpperCase()}
                </span>
              </div>

              <div>
                <span style={{ color: '#64748B', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Observation Type
                </span>
                <span style={{ color: '#F8FAFC', fontWeight: 600 }}>
                  {submittedRecord.observationType.replace('_', ' ').toUpperCase()}
                </span>
              </div>

              <div>
                <span style={{ color: '#64748B', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Coordinates & Accuracy
                </span>
                <span style={{ color: '#CBD5E1' }}>
                  {submittedRecord.location?.latitude?.toFixed(4)}°N, {submittedRecord.location?.longitude?.toFixed(4)}°E
                  {submittedRecord.location?.accuracyM ? ` (±${submittedRecord.location.accuracyM}m)` : ''}
                </span>
              </div>
            </div>

            {submittedRecord.description && (
              <div style={{ marginTop: '0.875rem', paddingTop: '0.75rem', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <span style={{ color: '#64748B', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                  Description
                </span>
                <span style={{ color: '#E2E8F0', fontStyle: 'italic', fontSize: '0.8rem' }}>
                  "{submittedRecord.description}"
                </span>
              </div>
            )}

            {selectedImage && (
              <div style={{ marginTop: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#34D399', fontSize: '0.75rem' }}>
                <Check size={14} />
                <span>Photo evidence attached and transmitted</span>
              </div>
            )}

            {/* Epistemic Notice */}
            <div
              style={{
                marginTop: '0.875rem',
                paddingTop: '0.625rem',
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                fontSize: '0.72rem',
                color: '#64748B',
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem'
              }}
            >
              <ShieldAlert size={14} color="#06B6D4" aria-hidden="true" style={{ flexShrink: 0 }} />
              <span>
                <strong>Epistemic Notice:</strong> Citizen reports represent uncorroborated evidence signals until validated by multi-witness clustering or gauge sensor convergence.
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onSuccess(submittedRecord)}
              aria-label="View on Map"
              style={{
                backgroundColor: '#0891B2',
                borderColor: '#06B6D4',
                color: '#FFFFFF',
                padding: '0.5rem 1.25rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                borderRadius: '6px'
              }}
            >
              <MapPin size={16} aria-hidden="true" />
              <span>View on Map</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleResetForNewReport}
              aria-label="Submit Another Report"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                borderColor: 'rgba(255, 255, 255, 0.15)',
                color: '#CBD5E1',
                padding: '0.5rem 1.25rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                borderRadius: '6px'
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Submit Another Report</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="report-form" aria-label="Citizen observation report form">
      {/* Autosave Error Banner */}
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

      {/* Draft Restoration Banner */}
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
      {/* 1. Global / Network Error Notice with Retry */}
      {submissionError && (
        <div
          className="alert alert-error"
          role="alert"
          style={{
            marginBottom: '1.25rem',
            padding: '0.875rem 1rem',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#FCA5A5',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.75rem'
          }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <div style={{ flex: 1 }}>
            <strong style={{ display: 'block', fontSize: '0.875rem', color: '#F87171' }}>
              Submission Error ({submissionError.code})
            </strong>
            <span style={{ fontSize: '0.8125rem' }}>{submissionError.message}</span>
            {submissionError.details && (
              <div style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: '#FCA5A5' }}>
                {submissionError.details}
              </div>
            )}
            <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {submissionError.code === 'IDEMPOTENCY_KEY_REUSED' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.25)', color: '#FCA5A5', borderColor: 'rgba(239, 68, 68, 0.5)' }}
                    disabled={isSubmitting}
                    onClick={() => {
                      setIdempotencyKey(generateIdempotencyKey());
                      setSubmissionError(null);
                    }}
                    aria-label="Generate New Key & Resubmit"
                  >
                    <RefreshCw size={12} className={isSubmitting ? 'spin' : ''} aria-hidden="true" />
                    <span>Generate New Key</span>
                  </button>
                  <span style={{ fontSize: '0.72rem', color: '#FCA5A5' }}>
                    Fresh key will be assigned for this report
                  </span>
                </>
              ) : (
                <>
                  <button
                    type="submit"
                    className="btn btn-sm"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.25)', color: '#FCA5A5', borderColor: 'rgba(239, 68, 68, 0.5)' }}
                    disabled={isSubmitting}
                    aria-label="Retry (Reuses Same Idempotency Key)"
                  >
                    <RefreshCw size={12} className={isSubmitting ? 'spin' : ''} aria-hidden="true" />
                    <span>Retry (Reuses Same Idempotency Key)</span>
                  </button>
                  <span style={{ fontSize: '0.72rem', color: '#CBD5E1' }}>
                    Safe to retry • Same key preserved
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Observation Type Selector */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <label htmlFor={typeId} style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', color: '#F8FAFC', marginBottom: '0.45rem' }}>
          Observation Type <span style={{ color: '#EF4444' }}>*</span>
        </label>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
            gap: '0.5rem'
          }}
          role="radiogroup"
          aria-labelledby={typeId}
        >
          {[
            { value: 'flood_report', label: 'Flood Report', sub: 'Localized Inundation', desc: 'Street waterlogging, overflowing gutters', icon: Droplets },
            { value: 'water_level', label: 'Water Level', sub: 'Drain / River Height', desc: 'River marker or drain gauge level', icon: Waves },
            { value: 'road_condition', label: 'Road Issue', sub: 'Road Hazard', desc: 'Submerged underpass, stalled traffic', icon: Car },
            { value: 'other', label: 'Other Hazard', sub: 'Other Hazard', desc: 'Drainage debris, manhole hazard', icon: AlertOctagon }
          ].map((item) => {
            const isSelected = observationType === item.value;
            const Icon = item.icon;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setObservationType(item.value as ObservationType)}
                style={{
                  textAlign: 'left',
                  padding: '0.625rem 0.75rem',
                  borderRadius: '8px',
                  border: isSelected ? '2px solid #06B6D4' : '1px solid rgba(255, 255, 255, 0.12)',
                  backgroundColor: isSelected ? 'rgba(6, 182, 212, 0.12)' : 'rgba(15, 23, 42, 0.6)',
                  color: isSelected ? '#F8FAFC' : '#94A3B8',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  position: 'relative'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Icon size={14} color={isSelected ? '#06B6D4' : '#64748B'} />
                    <strong style={{ fontSize: '0.8125rem', color: isSelected ? '#F8FAFC' : '#CBD5E1' }}>{item.label}</strong>
                  </div>
                  {isSelected && <Check size={14} color="#06B6D4" />}
                </div>
                <div style={{ fontSize: '0.7rem', color: isSelected ? '#38BDF8' : '#64748B', lineHeight: 1.3 }}>
                  {item.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Reported Severity Selector */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <label htmlFor={severityId} style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', color: '#F8FAFC', marginBottom: '0.45rem' }}>
          Reported Severity <span style={{ color: '#EF4444' }}>*</span>
        </label>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }} role="radiogroup" aria-labelledby={severityId}>
          {[
            { value: 'low', label: 'Low', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.15)', tip: 'Curb / ankle deep' },
            { value: 'moderate', label: 'Moderate', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)', tip: 'Slow traffic / shin deep' },
            { value: 'high', label: 'High', color: '#F97316', bg: 'rgba(249, 115, 22, 0.15)', tip: 'Knee deep / impassable' },
            { value: 'critical', label: 'Critical', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.15)', tip: 'Waist deep / building risk' },
            { value: 'unknown', label: 'Unknown', color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.15)', tip: 'Unassessed depth' }
          ].map((sev) => {
            const isSelected = reportedSeverity === sev.value;
            return (
              <button
                key={sev.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setReportedSeverity(sev.value as ReportedSeverity)}
                style={{
                  flex: 1,
                  minWidth: '65px',
                  padding: '0.45rem 0.5rem',
                  borderRadius: '6px',
                  border: isSelected ? `2px solid ${sev.color}` : '1px solid rgba(255, 255, 255, 0.12)',
                  backgroundColor: isSelected ? sev.bg : 'rgba(15, 23, 42, 0.6)',
                  color: isSelected ? sev.color : '#94A3B8',
                  fontWeight: isSelected ? 700 : 500,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.15s ease'
                }}
                title={sev.tip}
              >
                <div>{sev.label}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Observed Timestamp with Validation */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
          <label htmlFor={timeId} style={{ fontWeight: 600, fontSize: '0.85rem', color: '#F8FAFC' }}>
            Observed Time <span style={{ fontSize: '0.75rem', color: '#94A3B8', fontWeight: 400 }}>(IST / Local)</span> <span style={{ color: '#EF4444' }}>*</span>
          </label>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setObservedAt(getNowLocalDateTime())}
            style={{
              fontSize: '0.72rem',
              color: '#06B6D4',
              backgroundColor: 'rgba(6, 182, 212, 0.1)',
              border: '1px solid rgba(6, 182, 212, 0.3)',
              borderRadius: '4px',
              padding: '2px 8px',
              cursor: 'pointer'
            }}
          >
            Set to Now
          </button>
        </div>
        <input
          id={timeId}
          type="datetime-local"
          value={observedAt}
          onChange={(e) => setObservedAt(e.target.value)}
          aria-invalid={isTimestampInvalid}
          style={{
            width: '100%',
            padding: '0.45rem 0.65rem',
            borderRadius: '6px',
            border: isTimestampInvalid ? '1px solid #EF4444' : '1px solid rgba(255, 255, 255, 0.15)',
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            colorScheme: 'dark',
            fontSize: '0.8125rem'
          }}
        />
        {timestampError && (
          <div style={{ marginTop: '0.35rem', color: '#F87171', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            <AlertTriangle size={13} />
            <span>{timestampError}</span>
          </div>
        )}
      </div>

      {/* 5. Location Controls */}
      <div
        className="form-group"
        style={{
          marginBottom: '1.25rem',
          backgroundColor: 'rgba(15, 23, 42, 0.4)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '8px',
          padding: '0.875rem'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <MapPin size={16} color="#06B6D4" />
            <strong style={{ fontSize: '0.85rem', color: '#F8FAFC' }}>Observation Location</strong>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={handleCaptureGps}
            disabled={gpsLoading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              borderColor: 'rgba(16, 185, 129, 0.35)',
              color: '#34D399',
              fontSize: '0.75rem',
              padding: '3px 8px',
              borderRadius: '4px',
              cursor: gpsLoading ? 'not-allowed' : 'pointer'
            }}
          >
            <Navigation size={12} className={gpsLoading ? 'spin' : ''} />
            <span>{gpsLoading ? 'Acquiring GPS...' : 'Use My GPS'}</span>
          </button>
        </div>

        {/* Location Status Badges */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', fontSize: '0.72rem' }}>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: '4px',
              fontWeight: 600,
              backgroundColor: locationMethod === 'gps' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.08)',
              color: locationMethod === 'gps' ? '#34D399' : '#CBD5E1',
              border: locationMethod === 'gps' ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(255, 255, 255, 0.1)'
            }}
          >
            {locationMethod === 'gps' ? 'GPS Device Sensor' : 'Interactive Map Pin Drop'}
          </span>

          {accuracyM !== null && (
            <span
              style={{
                padding: '2px 8px',
                borderRadius: '4px',
                backgroundColor: accuracyM <= 15 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                color: accuracyM <= 15 ? '#34D399' : '#FCD34D',
                fontWeight: 600
              }}
            >
              Accuracy: ±{accuracyM} m
            </span>
          )}
        </div>

        {locationError && (
          <div style={{ marginBottom: '0.5rem', fontSize: '0.75rem', color: '#FCD34D', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <AlertTriangle size={13} />
            <span>{locationError}</span>
          </div>
        )}

        {/* Location Picker Map */}
        {showPickerMap && (
          <div style={{ marginBottom: '0.75rem', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(255, 255, 255, 0.1)' }}>
            <LocationPickerMap
              latitude={latitude}
              longitude={longitude}
              accuracyM={accuracyM}
              boundaryGeoJson={boundaryGeoJson}
              onChangeLocation={handleMapPinChange}
            />
          </div>
        )}

        {/* Coordinates Inputs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
          <div>
            <label htmlFor={latId} style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '2px' }}>
              Latitude (WGS84)
            </label>
            <input
              id={latId}
              type="number"
              step="0.0001"
              value={latitude}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                setLatitude(isNaN(val) ? 0 : val);
                setLocationMethod('pin_drop');
              }}
              style={{
                width: '100%',
                padding: '0.35rem 0.6rem',
                borderRadius: '6px',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                backgroundColor: '#0F172A',
                color: '#F8FAFC',
                fontSize: '0.8rem'
              }}
            />
          </div>
          <div>
            <label htmlFor={lonId} style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '2px' }}>
              Longitude (WGS84)
            </label>
            <input
              id={lonId}
              type="number"
              step="0.0001"
              value={longitude}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                setLongitude(isNaN(val) ? 0 : val);
                setLocationMethod('pin_drop');
              }}
              style={{
                width: '100%',
                padding: '0.35rem 0.6rem',
                borderRadius: '6px',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                backgroundColor: '#0F172A',
                color: '#F8FAFC',
                fontSize: '0.8rem'
              }}
            />
          </div>
        </div>

        {/* Study Area Boundary Check */}
        {!containmentResult.isInside ? (
          <div style={{ marginTop: '0.5rem', color: '#FCD34D', fontSize: '0.73rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <AlertTriangle size={13} aria-hidden="true" />
            <span>
              <strong>Study Area Notice:</strong> {containmentResult.reason}
            </span>
          </div>
        ) : (
          <div style={{ marginTop: '0.5rem', color: '#34D399', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Check size={12} color="#34D399" aria-hidden="true" />
            <span>
              <strong>Study Area:</strong> {containmentResult.reason}
            </span>
          </div>
        )}
      </div>

      {/* 6. Description Textarea */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
          <label htmlFor={descId} style={{ fontWeight: 600, fontSize: '0.85rem', color: '#F8FAFC' }}>
            Observation Description <span style={{ fontSize: '0.75rem', color: '#94A3B8', fontWeight: 400 }}>(Optional)</span>
          </label>
          <span style={{ fontSize: '0.72rem', color: description.length > 1900 ? '#EF4444' : '#64748B' }}>
            {description.length} / 2000
          </span>
        </div>
        <textarea
          id={descId}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe street landmarks, estimated water depth (e.g. curb level, knee-deep), drainage blockage, or flow direction..."
          rows={3}
          maxLength={2000}
          style={{
            width: '100%',
            padding: '0.5rem 0.75rem',
            borderRadius: '6px',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            fontSize: '0.8125rem',
            fontFamily: 'inherit',
            resize: 'vertical'
          }}
        />
      </div>

      {/* 7. Photo Evidence Upload (Section D / F) */}
      <div
        className="form-group"
        style={{
          marginBottom: '1.25rem',
          backgroundColor: 'rgba(15, 23, 42, 0.4)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '8px',
          padding: '0.875rem'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Camera size={16} color="#06B6D4" />
            <strong style={{ fontSize: '0.85rem', color: '#F8FAFC' }}>Photo Evidence</strong>
            <span style={{ fontSize: '0.75rem', color: '#94A3B8' }}>(Optional)</span>
          </div>
          <span style={{ fontSize: '0.7rem', color: '#64748B' }}>JPEG, PNG, WebP • Max 5 MB</span>
        </div>

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          style={{ display: 'none' }}
          id={`${formId}-photo-input`}
        />

        {/* Upload Drop Area or Thumbnail Preview */}
        {!imagePreview ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            style={{
              width: '100%',
              padding: '1rem',
              borderRadius: '6px',
              border: '1.5px dashed rgba(255, 255, 255, 0.2)',
              backgroundColor: 'rgba(15, 23, 42, 0.6)',
              color: '#94A3B8',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35rem',
              cursor: 'pointer',
              transition: 'border-color 0.15s ease'
            }}
          >
            <Upload size={20} color="#06B6D4" />
            <span style={{ fontSize: '0.8rem', color: '#CBD5E1', fontWeight: 500 }}>
              Click to select ground photo
            </span>
            <span style={{ fontSize: '0.7rem', color: '#64748B' }}>
              Visual evidence assists computer-vision validation and ML models
            </span>
          </button>
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.5rem',
              backgroundColor: '#0F172A',
              borderRadius: '6px',
              border: '1px solid rgba(255, 255, 255, 0.12)'
            }}
          >
            <img
              src={imagePreview}
              alt="Evidence preview"
              style={{
                width: '54px',
                height: '54px',
                objectFit: 'cover',
                borderRadius: '4px',
                border: '1px solid rgba(255, 255, 255, 0.15)'
              }}
            />
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div style={{ fontSize: '0.78rem', color: '#F8FAFC', fontWeight: 600, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {selectedImage?.name}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
                {selectedImage ? `${(selectedImage.size / 1024).toFixed(0)} KB` : ''} • Ready for upload
              </div>
            </div>
            <button
              type="button"
              onClick={handleRemoveImage}
              style={{
                padding: '4px',
                borderRadius: '4px',
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#FCA5A5',
                cursor: 'pointer'
              }}
              title="Remove attached photo"
              aria-label="Remove photo"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {imageError && (
          <div style={{ marginTop: '0.35rem', color: '#F87171', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            <AlertTriangle size={13} />
            <span>{imageError}</span>
          </div>
        )}
      </div>

      {/* 8. Security & Idempotency Metadata Banner */}
      <div
        style={{
          backgroundColor: 'rgba(15, 23, 42, 0.6)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '6px',
          padding: '0.5rem 0.75rem',
          fontSize: '0.72rem',
          color: '#94A3B8',
          marginBottom: '1.25rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.375rem'
        }}
      >
        <div>
          <span>Session: <code style={{ color: '#06B6D4' }}>{sessionId ? `${sessionId.slice(0, 8)}...` : 'Generating...'}</code></span> &bull;{' '}
          <span>Idempotency: <code style={{ color: '#06B6D4' }}>{idempotencyKey ? `${idempotencyKey.slice(0, 8)}...` : 'Generating...'}</code></span>
        </div>
        <div style={{ color: '#34D399', fontSize: '0.7rem' }}>
          ✓ Privacy guaranteed: Pseudonymous HMAC derivation
        </div>
      </div>

      {/* 9. Form Actions */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
          disabled={isSubmitting}
          style={{
            padding: '0.45rem 1rem',
            borderRadius: '6px',
            backgroundColor: 'transparent',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            color: '#CBD5E1',
            fontSize: '0.8125rem',
            cursor: isSubmitting ? 'not-allowed' : 'pointer'
          }}
        >
          Cancel
        </button>

        <button
          type="submit"
          className="btn btn-primary"
          disabled={isSubmitting || isTimestampInvalid}
          aria-busy={isSubmitting}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.5rem 1.25rem',
            borderRadius: '6px',
            background: 'linear-gradient(135deg, #06B6D4 0%, #0891B2 100%)',
            border: '1px solid #22D3EE',
            color: '#FFFFFF',
            fontSize: '0.8125rem',
            fontWeight: 700,
            cursor: isSubmitting || isTimestampInvalid ? 'not-allowed' : 'pointer',
            boxShadow: '0 4px 12px rgba(6, 182, 212, 0.25)'
          }}
        >
          {isSubmitting ? (
            <>
              <RefreshCw size={14} className="spin" aria-hidden="true" />
              <span>{isUploadingImage ? 'Uploading Image Evidence...' : 'Submitting Evidence...'}</span>
            </>
          ) : (
            <>
              <FileText size={14} aria-hidden="true" />
              <span>Submit Ground Observation</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
};

export default ReportForm;

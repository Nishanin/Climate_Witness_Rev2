import React, { useState, useCallback, useId } from 'react';
import {
  MapPin,
  Navigation,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  Clock,
  FileText,
  ShieldAlert,
  Check
} from 'lucide-react';
import { apiClient, ApiClientError } from '../../api/client';
import type {
  ObservationType,
  ReportedSeverity,
  LocationMethod,
  ObservationRecord,
  CreateObservationPayload
} from '../../api/types';
import { generateIdempotencyKey, getReporterSessionId } from '../../utils/session';
import { checkStudyAreaContainment } from '../../utils/geo';
import { LocationPickerMap } from './LocationPickerMap';

// Center of Pune (PMC core default)
const DEFAULT_PUNE_LAT = 18.5204;
const DEFAULT_PUNE_LON = 73.8567;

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
  const [showPickerMap, setShowPickerMap] = useState<boolean>(true);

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

  // Check if current location is within PMC study area (exact polygon when loaded, else bounding box)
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

    // 2. Prepare Payload (Client does NOT set sourceId, reporterRef, or spatialUnitId)
    const payload: CreateObservationPayload = {
      observationType,
      description: description.trim(),
      reportedSeverity,
      observedAt: new Date(observedAt).toISOString(),
      location: {
        latitude,
        longitude,
        accuracyM: accuracyM ?? null,
        method: locationMethod
      }
    };

    setIsSubmitting(true);

    try {
      // NOTE: We reuse the exact same idempotencyKey if retrying the same report!
      const res = await apiClient.createObservation(payload, {
        idempotencyKey,
        sessionId
      });

      setIsSubmitting(false);
      setSubmittedRecord(res.data);
      setIsReplay(Boolean(res.idempotentReplay));
    } catch (err: any) {
      setIsSubmitting(false);
      if (err instanceof ApiClientError) {
        setSubmissionError({
          code: err.code,
          message: err.message,
          details: typeof err.details === 'string' ? err.details : undefined
        });
      } else {
        setSubmissionError({
          code: 'NETWORK_ERROR',
          message: err.message || 'Network connection failed while submitting observation. You can retry with the same key.'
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
    setObservedAt(getNowLocalDateTime());
    setIdempotencyKey(generateIdempotencyKey()); // Fresh idempotency key for new report
  };

  // Success view
  if (submittedRecord) {
    return (
      <div className="report-success-panel" role="region" aria-label="Submission Confirmation">
        <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-success-bg)',
              color: 'var(--color-success)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
              border: '2px solid var(--color-success-border)'
            }}
          >
            <CheckCircle size={32} aria-hidden="true" />
          </div>

          <h3 style={{ fontSize: '1.25rem', color: 'var(--color-navy)', marginBottom: '0.5rem' }}>
            {isReplay ? 'Observation Verified (Idempotent Replay)' : 'Citizen Observation Recorded'}
          </h3>

          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem', maxWidth: '480px', margin: '0 auto 1.25rem' }}>
            {isReplay
              ? 'Your report was previously received and verified with this idempotency key. No duplicate record was created.'
              : 'Thank you for providing ground evidence. Your report has been added to the spatio-temporal validation engine.'}
          </p>

          {/* Record Details Card */}
          <div
            style={{
              backgroundColor: '#f8fafc',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
              textAlign: 'left',
              fontSize: '0.8125rem',
              marginBottom: '1.5rem'
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
              <div>
                <span style={{ color: 'var(--color-text-muted)', display: 'block', fontSize: '0.75rem' }}>
                  Observation ID
                </span>
                <code style={{ fontWeight: 600, color: 'var(--color-navy)' }}>{submittedRecord.id}</code>
              </div>
              <div>
                <span style={{ color: 'var(--color-text-muted)', display: 'block', fontSize: '0.75rem' }}>
                  Observation Type
                </span>
                <strong style={{ textTransform: 'capitalize' }}>
                  {submittedRecord.observationType.replace('_', ' ')}
                </strong>
              </div>
              <div>
                <span style={{ color: 'var(--color-text-muted)', display: 'block', fontSize: '0.75rem' }}>
                  Reported Severity
                </span>
                <span
                  style={{
                    display: 'inline-block',
                    padding: '1px 6px',
                    borderRadius: 'var(--radius-sm)',
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    fontSize: '0.7rem',
                    backgroundColor:
                      submittedRecord.reportedSeverity === 'critical'
                        ? '#fee2e2'
                        : submittedRecord.reportedSeverity === 'high'
                        ? '#ffedd5'
                        : '#fef3c7',
                    color:
                      submittedRecord.reportedSeverity === 'critical'
                        ? '#991b1b'
                        : submittedRecord.reportedSeverity === 'high'
                        ? '#9a3412'
                        : '#92400e'
                  }}
                >
                  {submittedRecord.reportedSeverity}
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--color-text-muted)', display: 'block', fontSize: '0.75rem' }}>
                  Coordinates
                </span>
                <span>
                  {submittedRecord.location.latitude.toFixed(4)}, {submittedRecord.location.longitude.toFixed(4)}
                  {submittedRecord.location.accuracyM && ` (±${submittedRecord.location.accuracyM}m)`}
                </span>
              </div>
            </div>

            {submittedRecord.description && (
              <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--color-border)' }}>
                <span style={{ color: 'var(--color-text-muted)', display: 'block', fontSize: '0.75rem' }}>
                  Description
                </span>
                <span style={{ color: 'var(--color-text-primary)' }}>{submittedRecord.description}</span>
              </div>
            )}

            {submittedRecord.assessment && (
              <div
                style={{
                  marginTop: '0.75rem',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid var(--color-border)',
                  fontSize: '0.75rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>Structural Quality:</span>
                  <span
                    style={{
                      fontWeight: 700,
                      fontSize: '0.7rem',
                      padding: '1px 6px',
                      borderRadius: 'var(--radius-sm)',
                      textTransform: 'uppercase',
                      backgroundColor:
                        submittedRecord.assessment.validityStatus === 'passed_structural_checks'
                          ? '#dcfce7'
                          : submittedRecord.assessment.validityStatus === 'needs_review'
                          ? '#fef3c7'
                          : '#fee2e2',
                      color:
                        submittedRecord.assessment.validityStatus === 'passed_structural_checks'
                          ? '#166534'
                          : submittedRecord.assessment.validityStatus === 'needs_review'
                          ? '#92400e'
                          : '#991b1b'
                    }}
                  >
                    {submittedRecord.assessment.validityStatus === 'passed_structural_checks'
                      ? 'Passed Structural Checks'
                      : submittedRecord.assessment.validityStatus === 'needs_review'
                      ? 'Needs Review'
                      : 'Rejected'}
                  </span>
                </div>
                <div style={{ color: 'var(--color-text-secondary)', fontSize: '0.72rem' }}>
                  Structural Data-Quality Score: <strong>{Math.round((submittedRecord.assessment.qualityScore ?? 1) * 100)}%</strong>
                  <span style={{ display: 'block', color: 'var(--color-text-muted)', fontStyle: 'italic', marginTop: '1px' }}>
                    Metric evaluates format and syntactic integrity; never flood probability or predicted hazard severity.
                  </span>
                </div>
              </div>
            )}
            <div
              style={{
                marginTop: '0.75rem',
                paddingTop: '0.5rem',
                borderTop: '1px solid var(--color-border)',
                fontSize: '0.72rem',
                color: 'var(--color-text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem'
              }}
            >
              <ShieldAlert size={14} color="var(--color-emerald)" aria-hidden="true" />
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
            >
              <MapPin size={16} aria-hidden="true" />
              <span>View on Map</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleResetForNewReport}
              aria-label="Submit Another Report"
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
      {/* 1. Global / Network Error Notice with Retry */}
      {submissionError && (
        <div
          className="alert alert-error"
          role="alert"
          style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <div style={{ flex: 1 }}>
            <strong style={{ display: 'block', fontSize: '0.875rem' }}>
              Submission Error ({submissionError.code})
            </strong>
            <span style={{ fontSize: '0.8125rem' }}>{submissionError.message}</span>
            {submissionError.details && (
              <div style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: '#7f1d1d' }}>
                {submissionError.details}
              </div>
            )}
            <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {submissionError.code === 'IDEMPOTENCY_KEY_REUSED' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5', borderColor: 'rgba(239, 68, 68, 0.4)' }}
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
                  <span style={{ fontSize: '0.72rem', color: '#991b1b' }}>
                    Fresh key will be assigned for this report
                  </span>
                </>
              ) : (
                <>
                  <button
                    type="submit"
                    className="btn btn-sm"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5', borderColor: 'rgba(239, 68, 68, 0.4)' }}
                    disabled={isSubmitting}
                    aria-label="Retry (Reuses Same Idempotency Key)"
                  >
                    <RefreshCw size={12} className={isSubmitting ? 'spin' : ''} aria-hidden="true" />
                    <span>Retry (Reuses Same Idempotency Key)</span>
                  </button>
                  <span style={{ fontSize: '0.72rem', color: '#991b1b' }}>
                    Safe to retry &bull; Same key preserved
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Observation Type Selector */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <label htmlFor={typeId} style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.375rem' }}>
          Observation Type <span style={{ color: 'var(--color-error)' }}>*</span>
        </label>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: '0.5rem'
          }}
          role="radiogroup"
          aria-labelledby={typeId}
        >
          {[
            { value: 'flood_report', label: 'Flood Report', desc: 'Localized inundation' },
            { value: 'water_level', label: 'Water Level', desc: 'River or drain height' },
            { value: 'road_condition', label: 'Road Issue', desc: 'Impassable roadway' },
            { value: 'other', label: 'Other Hazard', desc: 'Drainage debris/backup' }
          ].map((item) => {
            const isSelected = observationType === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setObservationType(item.value as ObservationType)}
                style={{
                  textAlign: 'left',
                  padding: '0.5rem 0.625rem',
                  borderRadius: 'var(--radius-md)',
                  border: isSelected ? '2px solid var(--color-emerald)' : '1px solid var(--color-border)',
                  backgroundColor: isSelected ? '#f0fdfa' : '#ffffff',
                  color: isSelected ? 'var(--color-navy)' : 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.8125rem' }}>{item.label}</strong>
                  {isSelected && <Check size={14} color="var(--color-emerald)" />}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                  {item.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Reported Severity Selector */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <label htmlFor={severityId} style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.375rem' }}>
          Reported Severity <span style={{ color: 'var(--color-error)' }}>*</span>
        </label>
        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }} role="radiogroup" aria-labelledby={severityId}>
          {[
            { value: 'low', label: 'Low', color: '#0F766E', bg: '#f0fdfa', border: '#99f6e4', tip: 'Curb / ankle deep' },
            { value: 'moderate', label: 'Moderate', color: '#D97706', bg: '#fffbeb', border: '#fde68a', tip: 'Slow traffic / shin deep' },
            { value: 'high', label: 'High', color: '#EA580C', bg: '#fff7ed', border: '#fed7aa', tip: 'Knee deep / impassable' },
            { value: 'critical', label: 'Critical', color: '#DC2626', bg: '#fef2f2', border: '#fecaca', tip: 'Waist deep / building risk' },
            { value: 'unknown', label: 'Unknown', color: '#475569', bg: '#f8fafc', border: '#cbd5e1', tip: 'Unassessed depth' }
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
                  minWidth: '70px',
                  padding: '0.375rem 0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  border: isSelected ? `2px solid ${sev.color}` : '1px solid var(--color-border)',
                  backgroundColor: isSelected ? sev.bg : 'var(--color-surface-elevated, #1e293b)',
                  color: isSelected ? sev.color : 'var(--color-text-secondary)',
                  fontWeight: isSelected ? 700 : 500,
                  fontSize: '0.75rem',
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

      {/* 4. Observed Timestamp with Future Check */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
          <label htmlFor={timeId} style={{ fontWeight: 600, fontSize: '0.875rem' }}>
            Observed Time <span style={{ color: 'var(--color-error)' }}>*</span>
          </label>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setObservedAt(getNowLocalDateTime())}
            style={{ fontSize: '0.72rem', padding: '2px 8px' }}
          >
            <Clock size={12} aria-hidden="true" />
            <span>Set to Now</span>
          </button>
        </div>
        <input
          id={timeId}
          type="datetime-local"
          value={observedAt}
          onChange={(e) => setObservedAt(e.target.value)}
          aria-invalid={isTimestampInvalid}
          aria-describedby={`${timeId}-help`}
          style={{
            width: '100%',
            padding: '0.5rem 0.75rem',
            borderRadius: 'var(--radius-md)',
            border: isTimestampInvalid ? '1px solid var(--color-error)' : '1px solid var(--color-border)',
            fontSize: '0.875rem',
            backgroundColor: '#ffffff'
          }}
          required
        />
        {isTimestampInvalid ? (
          <div id={`${timeId}-help`} style={{ color: 'var(--color-error)', fontSize: '0.75rem', marginTop: '4px' }}>
            ⚠ {timestampError}
          </div>
        ) : (
          <div id={`${timeId}-help`} style={{ color: 'var(--color-text-muted)', fontSize: '0.72rem', marginTop: '4px' }}>
            Event time when flood condition was physically observed (IST). Must be within the last 48 hours.
          </div>
        )}
      </div>

      {/* 5. Location Selection Section */}
      <div className="form-group" style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span style={{ fontWeight: 600, fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <MapPin size={16} color="var(--color-emerald)" aria-hidden="true" />
            <span>Observation Location</span> <span style={{ color: 'var(--color-error)' }}>*</span>
          </span>

          <div style={{ display: 'flex', gap: '0.375rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleCaptureGps}
              disabled={gpsLoading}
              aria-label="Use My GPS"
              style={{
                backgroundColor: locationMethod === 'gps' ? '#f0fdfa' : '#ffffff',
                borderColor: locationMethod === 'gps' ? 'var(--color-emerald)' : 'var(--color-border)',
                color: locationMethod === 'gps' ? 'var(--color-emerald)' : 'var(--color-navy)',
                fontWeight: 600,
                fontSize: '0.75rem'
              }}
            >
              <Navigation size={13} className={gpsLoading ? 'spin' : ''} aria-hidden="true" />
              <span>{gpsLoading ? 'Locating...' : 'Use My GPS'}</span>
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowPickerMap(!showPickerMap)}
              aria-expanded={showPickerMap}
              style={{ fontSize: '0.75rem' }}
            >
              <span>{showPickerMap ? 'Hide Map' : 'Show Map Pin'}</span>
            </button>
          </div>
        </div>

        {/* Location Accuracy / Method Feedback Pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', fontSize: '0.75rem' }}>
          <span style={{ color: 'var(--color-text-muted)' }}>Capture Method:</span>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 'var(--radius-sm)',
              fontWeight: 600,
              backgroundColor: locationMethod === 'gps' ? '#ecfdf5' : '#f1f5f9',
              color: locationMethod === 'gps' ? '#047857' : '#334155'
            }}
          >
            {locationMethod === 'gps' ? 'GPS Device Sensor' : 'Interactive Map Pin Drop'}
          </span>

          {accuracyM !== null && (
            <span
              style={{
                padding: '2px 8px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: accuracyM <= 15 ? '#f0fdf4' : '#fffbeb',
                color: accuracyM <= 15 ? '#15803d' : '#b45309',
                fontWeight: 600
              }}
            >
              Accuracy: ±{accuracyM} m
            </span>
          )}
        </div>

        {/* GPS Permission / Service Error Banner */}
        {locationError && (
          <div className="alert alert-warning" style={{ marginBottom: '0.5rem', fontSize: '0.78rem', padding: '0.5rem 0.75rem' }}>
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{locationError}</span>
          </div>
        )}

        {/* Interactive Mini Map for Pin Drop */}
        {showPickerMap && (
          <div style={{ marginBottom: '0.75rem' }}>
            <LocationPickerMap
              latitude={latitude}
              longitude={longitude}
              accuracyM={accuracyM}
              boundaryGeoJson={boundaryGeoJson}
              onChangeLocation={handleMapPinChange}
            />
          </div>
        )}

        {/* Manual Latitude & Longitude Coordinate Inputs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
          <div>
            <label htmlFor={latId} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>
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
                padding: '0.375rem 0.625rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                fontSize: '0.8125rem'
              }}
            />
          </div>
          <div>
            <label htmlFor={lonId} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>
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
                padding: '0.375rem 0.625rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                fontSize: '0.8125rem'
              }}
            />
          </div>
        </div>

        {/* PMC Core Boundary Check Feedback */}
        {!containmentResult.isInside ? (
          <div style={{ marginTop: '0.5rem', color: 'var(--color-warning)', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <AlertTriangle size={13} aria-hidden="true" />
            <span>
              <strong>Study Area Notice:</strong> {containmentResult.reason}
            </span>
          </div>
        ) : (
          <div style={{ marginTop: '0.5rem', color: '#0f766e', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <Check size={12} color="#0f766e" aria-hidden="true" />
            <span>
              <strong>Study Area:</strong> {containmentResult.reason}
            </span>
          </div>
        )}
      </div>

      {/* 6. Description Textarea */}
      <div className="form-group" style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
          <label htmlFor={descId} style={{ fontWeight: 600, fontSize: '0.875rem' }}>
            Observation Description <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 400 }}>(Optional)</span>
          </label>
          <span style={{ fontSize: '0.72rem', color: description.length > 1900 ? 'var(--color-error)' : 'var(--color-text-muted)' }}>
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
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            fontSize: '0.8125rem',
            fontFamily: 'inherit',
            resize: 'vertical'
          }}
        />
      </div>

      {/* 7. Client Security & Idempotency Header Metadata Notice */}
      <div
        style={{
          backgroundColor: '#f8fafc',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '0.5rem 0.75rem',
          fontSize: '0.72rem',
          color: 'var(--color-text-muted)',
          marginBottom: '1.25rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.375rem'
        }}
      >
        <div>
          <span>Session: <code>{sessionId ? `${sessionId.slice(0, 8)}...` : 'Generating...'}</code></span> &bull;{' '}
          <span>Idempotency: <code>{idempotencyKey ? `${idempotencyKey.slice(0, 8)}...` : 'Generating...'}</code></span>
        </div>
        <div style={{ color: 'var(--color-forest)' }}>
          ✓ No personal credentials or client sourceId transmitted
        </div>
      </div>

      {/* 8. Form Actions */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </button>

        <button
          type="submit"
          className="btn btn-primary"
          disabled={isSubmitting || isTimestampInvalid}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <RefreshCw size={14} className="spin" aria-hidden="true" />
              <span>Submitting Evidence...</span>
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

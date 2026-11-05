import React, { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  MapPin,
  Send,
  CheckCircle2,
  RefreshCw,
  X
} from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { ObservationsFeed } from '../components/dashboard/ObservationsFeed';
import type { CreateObservationPayload, ObservationItem } from '../api/types';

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
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'submitted' | 'failed'>('idle');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [successResponse, setSuccessResponse] = useState<ObservationItem | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);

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
      setSelectedFile(file);
      setFilePreview(URL.createObjectURL(file));
    }
  };

  const handleRemoveFile = () => {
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

    setSubmitting(true);
    setSubmitStatus('submitting');
    setErrorMessage(null);

    try {
      const payload: CreateObservationPayload = {
        observationType: obsType,
        reportedSeverity: severity,
        description: description.trim(),
        observedAt: new Date().toISOString(),
        location: {
          latitude: latNum,
          longitude: lonNum,
          accuracyM: 10,
          method
        }
      };

      // 1. Submit observation payload with persistent idempotency key across retries
      const res = await apiClient.createObservation(payload, { idempotencyKey });
      const createdObs = res.data;

      // 2. Upload photo if attached
      if (selectedFile) {
        try {
          await apiClient.uploadObservationImage(createdObs.id, selectedFile, selectedFile.name);
        } catch (imgErr: any) {
          console.warn('Photo upload failed:', imgErr);
        }
      }

      setSuccessResponse(createdObs);
      setSubmitStatus('submitted');
      // Generate fresh idempotency key only after successful submission
      setIdempotencyKey(generateUUID());
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      setSubmitStatus('failed');
      // On failure: retain the same idempotencyKey across retries so a retry does not duplicate
      if (err instanceof ApiClientError) {
        if (err.code === 'VALIDATION_ERROR' && err.details) {
          const detailMsg = Array.isArray(err.details)
            ? err.details.map((d: any) => `${d.path ? d.path + ': ' : ''}${d.message}`).join(', ')
            : err.message;
          setErrorMessage(`Invalid input: ${detailMsg}`);
        } else if (err.status === 503 || err.code === 'SERVICE_UNAVAILABLE' || err.code === 'DATABASE_ERROR') {
          setErrorMessage('The reporting database is currently unavailable on the backend. Your entered description, coordinates, and photo have been safely preserved.');
        } else if (err.status === 409) {
          setErrorMessage('This report conflicted with an earlier submission. A fresh submission token has been generated. You can retry now.');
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

  const handleReset = () => {
    setSuccessResponse(null);
    setDescription('');
    setSelectedFile(null);
    setFilePreview(null);
    setErrorMessage(null);
    setSubmitStatus('idle');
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', alignItems: 'start' }}>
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
          {successResponse ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(16, 185, 129, 0.15)',
                  color: '#10B981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 1rem auto'
                }}
              >
                <CheckCircle2 size={32} />
              </div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#F8FAFC', marginBottom: '0.5rem' }}>
                Report Submitted Successfully
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#94A3B8', marginBottom: '1.5rem', lineHeight: 1.5, maxWidth: '400px', margin: '0 auto 1.5rem auto' }}>
                Thank you! Your observation has been received and registered to help inform your community and municipal responders.
              </p>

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
                <div><strong>Category:</strong> <span style={{ textTransform: 'capitalize' }}>{successResponse.observationType.replace('_', ' ')}</span></div>
                <div><strong>Location:</strong> {latitude.toFixed(4)}°N, {longitude.toFixed(4)}°E</div>
                <div><strong>Submitted:</strong> {new Date().toLocaleTimeString()}</div>
              </div>

              <button onClick={handleReset} className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}>
                Submit Another Report
              </button>
            </div>
          ) : (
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

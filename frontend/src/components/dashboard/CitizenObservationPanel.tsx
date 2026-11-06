import React, { useState } from 'react';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';
import { AiEvidenceSummary } from './AiEvidenceSummary';
import { apiClient, ApiClientError } from '../../api/client';
import type {
  CreateObservationPayload,
  ObservationItem,
  ObservationImageRecord
} from '../../api/types';
import {
  Send,
  CheckCircle,
  ShieldCheck,
  Cpu,
  RefreshCw,
  Info
} from 'lucide-react';

interface CitizenObservationPanelProps {
  onObservationCreated?: (obs: ObservationItem) => void;
  defaultLat?: number;
  defaultLon?: number;
}

export const CitizenObservationPanel: React.FC<CitizenObservationPanelProps> = ({
  onObservationCreated,
  defaultLat = 18.5204,
  defaultLon = 73.8567
}) => {
  // Form State
  const [obsType, setObsType] = useState<'flood_report' | 'water_level' | 'road_condition' | 'other'>('flood_report');
  const [severity, setSeverity] = useState<'unknown' | 'low' | 'moderate' | 'high' | 'critical'>('high');
  const [description, setDescription] = useState<string>('Roadway inundation with standing water impeding traffic');
  const [latitude, setLatitude] = useState<number>(defaultLat);
  const [longitude, setLongitude] = useState<number>(defaultLon);
  const [method, setMethod] = useState<'gps' | 'pin_drop' | 'geocoded'>('gps');

  // File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

  // Status & Progress State
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Completed Results
  const [createdObservation, setCreatedObservation] = useState<ObservationItem | null>(null);
  const [uploadedImage, setUploadedImage] = useState<ObservationImageRecord | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      setFilePreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setCreatedObservation(null);
    setUploadedImage(null);

    try {
      const payload: CreateObservationPayload = {
        observationType: obsType,
        reportedSeverity: severity,
        description: description.trim() || null,
        observedAt: new Date().toISOString(),
        location: {
          latitude: Number(latitude),
          longitude: Number(longitude),
          accuracyM: 10,
          method
        }
      };

      // 1. Submit Citizen Observation
      const res = await apiClient.createObservation(payload);
      const obs = res.data;
      setCreatedObservation(obs);
      if (onObservationCreated) {
        onObservationCreated(obs);
      }

      // 2. If image attached, trigger upload & Model V2 inference pipeline
      if (selectedFile) {
        setUploadingImage(true);
        try {
          const imgRes = await apiClient.uploadObservationImage(obs.id, selectedFile, selectedFile.name);
          setUploadedImage(imgRes.data);
        } catch (imgErr: any) {
          console.warn('Image upload error:', imgErr);
          setErrorMessage(`Observation created, but image upload failed: ${imgErr.message}`);
        } finally {
          setUploadingImage(false);
        }
      }
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        setErrorMessage(`Submission rejected [${err.code}]: ${err.message}`);
      } else {
        setErrorMessage(err.message || 'An unexpected error occurred during submission.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setCreatedObservation(null);
    setUploadedImage(null);
    setSelectedFile(null);
    setFilePreview(null);
    setErrorMessage(null);
  };

  return (
    <Card
      id="citizen-intake-card"
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span>Citizen Observation & Ground Intelligence Intake</span>
          <StatusBadge variant="ready" label="REST API Active" />
        </div>
      }
      subtitle="Submit ground-level flood reports with structural validation and automated computer vision scoring"
    >
      {errorMessage && (
        <div style={{ padding: '0.75rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '4px', color: '#991b1b', marginBottom: '1rem', fontSize: '0.85rem' }}>
          <strong>Submission Error:</strong> {errorMessage}
        </div>
      )}

      {!createdObservation ? (
        <form onSubmit={handleSubmit}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
            {/* Observation Type */}
            <div>
              <label htmlFor="obs-type" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Observation Type
              </label>
              <select
                id="obs-type"
                value={obsType}
                onChange={(e) => setObsType(e.target.value as any)}
                style={{ width: '100%', padding: '0.45rem', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.85rem' }}
              >
                <option value="flood_report">Flood Report (Roadway / Street Inundation)</option>
                <option value="water_level">Water Level Observation</option>
                <option value="road_condition">Road Condition / Drainage Blockage</option>
                <option value="other">Other Meteorological Incident</option>
              </select>
            </div>

            {/* Severity */}
            <div>
              <label htmlFor="obs-severity" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Reported Severity
              </label>
              <select
                id="obs-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as any)}
                style={{ width: '100%', padding: '0.45rem', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.85rem' }}
              >
                <option value="low">Low (Puddles, minor splash)</option>
                <option value="moderate">Moderate (Curb overflowing, traffic slowed)</option>
                <option value="high">High (Deep roadway water, vehicle hazard)</option>
                <option value="critical">Critical (Severe flooding, life / property risk)</option>
                <option value="unknown">Unknown</option>
              </select>
            </div>

            {/* Latitude */}
            <div>
              <label htmlFor="obs-lat" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Latitude (°N)
              </label>
              <input
                id="obs-lat"
                type="number"
                step="0.0001"
                value={latitude}
                onChange={(e) => setLatitude(parseFloat(e.target.value))}
                required
                style={{ width: '100%', padding: '0.45rem', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.85rem' }}
              />
            </div>

            {/* Longitude */}
            <div>
              <label htmlFor="obs-lon" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Longitude (°E)
              </label>
              <input
                id="obs-lon"
                type="number"
                step="0.0001"
                value={longitude}
                onChange={(e) => setLongitude(parseFloat(e.target.value))}
                required
                style={{ width: '100%', padding: '0.45rem', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.85rem' }}
              />
            </div>

            {/* Location Method */}
            <div>
              <label htmlFor="obs-method" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Capture Method
              </label>
              <select
                id="obs-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as any)}
                style={{ width: '100%', padding: '0.45rem', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.85rem' }}
              >
                <option value="gps">GPS Device Sensor</option>
                <option value="pin_drop">Map Pin Drop</option>
                <option value="geocoded">Geocoded Address</option>
              </select>
            </div>
          </div>

          {/* Description */}
          <div style={{ marginBottom: '1rem' }}>
            <label htmlFor="obs-desc" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
              Field Description / Context
            </label>
            <textarea
              id="obs-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe street location, observed water depth, landmarks..."
              style={{ width: '100%', padding: '0.5rem', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.85rem', resize: 'vertical' }}
            />
          </div>

          {/* Image Upload Picker */}
          <div style={{ marginBottom: '1.25rem', padding: '0.75rem', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '6px' }}>
            <label htmlFor="obs-image" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Attach Field Photo (Optional — Automated Model V2 Flood Detection)
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <input
                id="obs-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                style={{ fontSize: '0.8rem' }}
              />
              {selectedFile && (
                <span style={{ fontSize: '0.75rem', color: '#0369a1', fontWeight: 500 }}>
                  Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                </span>
              )}
            </div>
            {filePreview && (
              <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <img
                  src={filePreview}
                  alt="Preview"
                  style={{ width: '80px', height: '60px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #cbd5e1' }}
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                  Client preview &bull; EXIF metadata will be stripped automatically on ingestion
                </span>
              </div>
            )}
          </div>

          {/* Submit Action */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              type="submit"
              disabled={submitting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 1rem',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: '4px',
                fontWeight: 600,
                fontSize: '0.85rem',
                cursor: submitting ? 'not-allowed' : 'pointer'
              }}
            >
              {submitting ? (
                <>
                  <RefreshCw size={14} className="spin" />
                  <span>Submitting Observation...</span>
                </>
              ) : (
                <>
                  <Send size={14} />
                  <span>Submit Ground Observation</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        /* Results View */
        <div style={{ backgroundColor: '#f8fafc', padding: '1rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <CheckCircle size={20} style={{ color: '#16a34a' }} />
            <span style={{ fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>
              Observation Ingested Successfully (ID: {createdObservation.id})
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
            {/* Structural Assessment Card */}
            <div style={{ backgroundColor: '#ffffff', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                <ShieldCheck size={16} style={{ color: '#2563eb' }} />
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Physical Structural Assessment</span>
                <span style={{ fontSize: '0.7rem', color: '#64748b', marginLeft: 'auto' }}>
                  {createdObservation.structuralAssessment?.engineVersion || 'v1.0.0'}
                </span>
              </div>
              <div style={{ fontSize: '0.8rem', marginBottom: '0.4rem' }}>
                <strong>Validity Status:</strong>{' '}
                <span style={{
                  fontWeight: 600,
                  color: createdObservation.structuralAssessment?.validityStatus === 'passed_structural_checks' ? '#16a34a' : '#d97706'
                }}>
                  {createdObservation.structuralAssessment?.validityStatus || 'passed_structural_checks'}
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                <strong>Flags:</strong>{' '}
                {createdObservation.structuralAssessment?.flags?.length
                  ? createdObservation.structuralAssessment.flags.join(', ')
                  : 'Zero structural anomaly flags'}
              </div>
            </div>

            {/* ML Classification Card */}
            {uploadingImage ? (
              <div style={{ backgroundColor: '#ffffff', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--color-border)', textAlign: 'center' }}>
                <RefreshCw size={20} className="spin" style={{ margin: '0.5rem auto' }} />
                <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                  Uploading & running MobileNetV3-Large Augmented inference...
                </div>
              </div>
            ) : uploadedImage ? (
              <div style={{ backgroundColor: '#ffffff', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                  <Cpu size={16} style={{ color: '#0284c7' }} />
                  <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Image Intelligence (Model V2)</span>
                  <span style={{ fontSize: '0.7rem', color: '#64748b', marginLeft: 'auto' }}>
                    {uploadedImage.classification.modelName} ({uploadedImage.classification.modelVersion})
                  </span>
                </div>
                <div style={{ fontSize: '0.8rem', marginBottom: '0.25rem' }}>
                  <strong>Decision:</strong>{' '}
                  <span style={{
                    fontWeight: 700,
                    color: uploadedImage.classification.decision === 'flood_detected' ? '#dc2626' : uploadedImage.classification.decision === 'no_flood_detected' ? '#16a34a' : '#d97706'
                  }}>
                    {uploadedImage.classification.decision?.toUpperCase() || 'COMPLETED'}
                  </span>
                </div>
                <div style={{ fontSize: '0.75rem', color: '#475569', marginBottom: '0.25rem' }}>
                  <strong>Predicted Class:</strong> {uploadedImage.classification.predictedClass} &bull;{' '}
                  <strong>Certainty:</strong> {uploadedImage.classification.confidence !== null ? `${(uploadedImage.classification.confidence! * 100).toFixed(1)}%` : '—'} &bull;{' '}
                  <strong>Entropy:</strong> {uploadedImage.classification.entropy !== null ? uploadedImage.classification.entropy : '—'}
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                  Image SHA-256: {uploadedImage.sha256.slice(0, 16)}... (EXIF stripped)
                </div>
              </div>
            ) : (
              <div style={{ backgroundColor: '#ffffff', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#64748b', fontSize: '0.8rem' }}>
                <Info size={16} />
                <span>No photo attached to this observation submission.</span>
              </div>
            )}
          </div>

          {/* AI Evidence Summary (Nugen Intelligence) */}
          {createdObservation.description && createdObservation.description.trim().length >= 3 && (
            <div style={{ marginBottom: '0.75rem' }}>
              <AiEvidenceSummary
                description={createdObservation.description}
                observationId={createdObservation.id}
                autoAnalyze={false}
              />
            </div>
          )}

          {/* Scientific Separation Note */}
          <div style={{ fontSize: '0.75rem', color: '#475569', backgroundColor: '#e2e8f0', padding: '0.5rem', borderRadius: '4px', marginBottom: '0.75rem' }}>
            <strong>Scientific Boundary:</strong> Physical structural validation (bounding box, timeliness, reporter reputation) is strictly decoupled from automated deep learning image classification. Neither model output alone proves statutory urban flood occurrence.
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              onClick={handleReset}
              style={{
                padding: '0.4rem 0.8rem',
                backgroundColor: '#ffffff',
                border: '1px solid var(--color-border)',
                borderRadius: '4px',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Submit Another Report
            </button>
          </div>
        </div>
      )}
    </Card>
  );
};

export default CitizenObservationPanel;

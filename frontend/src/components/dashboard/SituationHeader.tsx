import React from 'react';
import { Compass, Clock, MapPin, AlertCircle, CloudRain, ShieldCheck } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import type { StudyArea, RainfallRecord, RainfallMeta } from '../../api/types';

interface SituationHeaderProps {
  studyArea: StudyArea | null;
  rainfallRecords: RainfallRecord[];
  rainfallMeta: RainfallMeta | null;
  loading: boolean;
}

export const SituationHeader: React.FC<SituationHeaderProps> = ({
  studyArea,
  rainfallRecords,
  rainfallMeta,
  loading
}) => {
  // Derive latest observation timestamp from real records
  const latestRecord = rainfallRecords.length > 0 ? rainfallRecords[rainfallRecords.length - 1] : null;
  const latestObsTime = latestRecord?.validEnd || latestRecord?.validStart || '2024-07-25T12:00:00Z';
  const retrievalTime = latestRecord?.availableAt || '2024-07-26T02:00:00Z';

  // Calculate max rain rate if available
  const maxRainRate = rainfallRecords.reduce((max, r) => {
    const val = typeof r.value === 'number' ? r.value : 0;
    return val > max ? val : max;
  }, 0);

  const isSynthetic = rainfallMeta?.provenanceStatus === 'unverified_synthetic_fixture' ||
    rainfallRecords.some((r) => r.dataOrigin === 'synthetic' || r.dataOrigin === 'fixture');

  return (
    <section className="situation-hero" aria-labelledby="situation-heading">
      <div className="situation-hero-meta">
        <div className="situation-location-badge">
          <MapPin size={18} color="var(--color-emerald)" aria-hidden="true" />
          <div>
            <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--color-navy)' }}>
              {studyArea?.name || 'PMC_Pune'}
            </span>
            <span style={{ marginLeft: '0.5rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)', fontWeight: 400 }}>
              (Historical 15-Ward Core)
            </span>
          </div>
          <StatusBadge variant="provisional" label="Provisional 2017 Core" />
        </div>

        <div className="situation-meta-pills">
          <div className="meta-pill" title="Observation valid end timestamp">
            <Clock size={13} aria-hidden="true" />
            <span>Latest Observation: <strong>{loading ? 'Loading...' : latestObsTime}</strong></span>
          </div>

          <div className="meta-pill" title="Pipeline availability / retrieval timestamp">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>Pipeline Retrieved: <strong>{loading ? 'Loading...' : retrievalTime}</strong></span>
          </div>

          <StatusBadge
            variant={isSynthetic ? 'synthetic' : 'uncertain'}
            label={isSynthetic ? 'Synthetic Test Window' : 'Satellite Estimate (V07B)'}
          />
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <h2 id="situation-heading" style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-navy)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Compass size={20} color="var(--color-primary-blue)" aria-hidden="true" />
          <span>Operational Situation & Evidence Assessment</span>
        </h2>
        <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', margin: 0 }}>
          Central inquiry: <em>What is happening, where is it happening, and how strong is the evidence?</em>
        </p>
      </div>

      <div className="situation-tripartite-grid">
        {/* 1. What is happening? */}
        <div className="tripartite-card">
          <div className="tripartite-header">
            <CloudRain size={16} aria-hidden="true" />
            <span>1. What is happening?</span>
          </div>
          <div className="tripartite-title">
            {rainfallRecords.length > 0
              ? `Precipitation Signal Detected (${maxRainRate.toFixed(1)} mm/h peak)`
              : 'Awaiting Meteorological Ingestion'}
          </div>
          <p className="tripartite-desc">
            Regional satellite rain rate reflects satellite-estimated precipitation. This measurement represents
            an instantaneous rate (<strong>mm/h</strong>), not accumulated street-level flood depth.
          </p>
          <div className="tripartite-tag" style={{ backgroundColor: '#eff6ff', color: '#1d4ed8' }}>
            Variable: rain_rate (mm/h)
          </div>
        </div>

        {/* 2. Where is it happening? */}
        <div className="tripartite-card">
          <div className="tripartite-header">
            <MapPin size={16} aria-hidden="true" />
            <span>2. Where is it happening?</span>
          </div>
          <div className="tripartite-title">
            Pune Core Basin (~251.13 km²)
          </div>
          <p className="tripartite-desc">
            Observation footprint encompasses 15 historical municipal administrative wards indexed into 1,168
            cells (500m × 500m). Peripheral merged villages (~265 km²) are outside current boundary scope.
          </p>
          <div className="tripartite-tag" style={{ backgroundColor: '#f0fdfa', color: '#0f766e' }}>
            Scope: 15 Historical Wards
          </div>
        </div>

        {/* 3. How strong is the evidence? */}
        <div className="tripartite-card">
          <div className="tripartite-header" style={{ color: '#b45309' }}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>3. How strong is the evidence?</span>
          </div>
          <div className="tripartite-title" style={{ color: '#92400e' }}>
            Degraded (Synthetic Fixture)
          </div>
          <p className="tripartite-desc">
            NASA GPM IMERG operates at ~0.1° (~10 km) nominal resolution. The active record is an unverified test
            fixture (<code>nasa_imerg_sample_20240725.json</code>). Insufficient for street-level flood confirmation.
          </p>
          <div className="tripartite-tag" style={{ backgroundColor: '#fffbeb', color: '#b45309' }}>
            Status: Synthetic / Uncorroborated
          </div>
        </div>
      </div>
    </section>
  );
};

export default SituationHeader;

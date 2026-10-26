import React from 'react';
import { AlertTriangle, ShieldAlert, FlaskConical, Layers, AlertCircle } from 'lucide-react';
import { Card } from '../common/Card';

export const LimitationsPanel: React.FC = () => {
  return (
    <Card
      title="Mandatory Scientific & Operational Disclosures"
      subtitle="Climate Witness Rev 2 is an uncertainty-aware research prototype. Transparent disclosure of data limitations is mandatory."
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* 1. Study Area Coverage Disclosure */}
        <div style={{ borderLeft: '4px solid var(--color-teal)', padding: '0.75rem 1rem', backgroundColor: '#f0fdfa', borderRadius: '0 6px 6px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: 'var(--color-teal)', marginBottom: '0.25rem' }}>
            <ShieldAlert size={16} aria-hidden="true" />
            <span>1. Study Area Coverage: Provisional Historical Core (15 Wards)</span>
          </div>
          <p style={{ fontSize: '0.8125rem', color: '#134e4a', lineHeight: 1.5 }}>
            The current study area represents the 15 administrative wards of Pune Municipal Corporation from the 2017 DataMeet boundary dataset (~251.13 km²). It does <strong>NOT</strong> cover the 34 peripheral villages merged into PMC between late 2017 and June 2021 that expanded the statutory jurisdiction to ~516.18 km². The current boundary is strictly a provisional historical core.
          </p>
        </div>

        {/* 2. Synthetic Rainfall Provenance */}
        <div style={{ borderLeft: '4px solid var(--color-warning)', padding: '0.75rem 1rem', backgroundColor: '#fffbeb', borderRadius: '0 6px 6px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: '#b45309', marginBottom: '0.25rem' }}>
            <FlaskConical size={16} aria-hidden="true" />
            <span>2. Rainfall Provenance: Synthetic Test Fixture</span>
          </div>
          <p style={{ fontSize: '0.8125rem', color: '#78350f', lineHeight: 1.5 }}>
            All environmental rainfall measurements currently displayed originate from an illustrative synthetic test JSON fixture loosely modeled after the NASA GPM IMERG specification. They are <strong>NOT authenticated NASA satellite observations</strong> and serve solely to verify data ingestion pipelines, relational schemas, and frontend rendering.
          </p>
        </div>

        {/* 3. Spatial Resolution & Grid Decoupling */}
        <div style={{ borderLeft: '4px solid var(--color-primary-blue)', padding: '0.75rem 1rem', backgroundColor: '#eff6ff', borderRadius: '0 6px 6px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: '#1d4ed8', marginBottom: '0.25rem' }}>
            <Layers size={16} aria-hidden="true" />
            <span>3. Spatial Resolution & Grid Decoupling (~10 km vs 500 m)</span>
          </div>
          <p style={{ fontSize: '0.8125rem', color: '#1e3a8a', lineHeight: 1.5 }}>
            NASA GPM IMERG precipitation data provides regional environmental context at a nominal resolution of 0.1° (~10 km). The regular ~500 m grid generated across PMC is strictly an indexing and evidence aggregation structure. The 500 m grid does <strong>NOT</strong> downscale rainfall or imply localized street-level stormwater flood depths.
          </p>
        </div>

        {/* 4. Backend Capabilities & Boundary Integrity */}
        <div style={{ borderLeft: '4px solid #64748b', padding: '0.75rem 1rem', backgroundColor: '#f8fafc', borderRadius: '0 6px 6px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: '#334155', marginBottom: '0.25rem' }}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>4. Backend Capabilities Scope Boundary</span>
          </div>
          <p style={{ fontSize: '0.8125rem', color: '#475569', lineHeight: 1.5 }}>
            Citizen ground observation reporting (<code>POST /api/v1/observations</code>), multi-source evidence fusion algorithms, hazard state scoring (<code>GET /api/v1/hazards</code>), and availability-aware historical replay are planned for subsequent milestones and are <strong>not yet active API behavior</strong>.
          </p>
        </div>

        {/* 5. Evidence Quality & Ground Truth Reality */}
        <div style={{ borderLeft: '4px solid #b91c1c', padding: '0.75rem 1rem', backgroundColor: '#fef2f2', borderRadius: '0 6px 6px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, color: '#b91c1c', marginBottom: '0.25rem' }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>5. Evidence Quality: Citizen Reports Are Witnesses, Not Ground Truth</span>
          </div>
          <p style={{ fontSize: '0.8125rem', color: '#991b1b', lineHeight: 1.5 }}>
            Citizen submissions reflect witness presence, digital connectivity, and social interest—not physical water depth. Under no circumstances are citizen reports treated as ground truth or capable of producing a <code>corroborated</code> hazard state without independent, authenticated confirmation. Climate Witness makes <strong>no claims of validated model precision, recall, or F1 prediction accuracy</strong>.
          </p>
        </div>
      </div>
    </Card>
  );
};

export default LimitationsPanel;

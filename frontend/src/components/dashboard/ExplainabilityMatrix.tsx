import React from 'react';
import { HelpCircle, CheckCircle, AlertTriangle, ShieldCheck } from 'lucide-react';

export const ExplainabilityMatrix: React.FC = () => {
  return (
    <section className="explainability-card" aria-labelledby="explainability-heading">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
        <HelpCircle size={18} color="var(--color-emerald)" aria-hidden="true" />
        <h2 id="explainability-heading" style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--color-navy)', margin: 0 }}>
          Explainability & Epistemic Uncertainty Matrix
        </h2>
      </div>
      <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', margin: 0 }}>
        Transparent reasoning: identifying supporting evidence, source gaps, active uncertainties, and decision boundaries.
      </p>

      <div className="explainability-grid">
        {/* Column 1: Source Support & Availability */}
        <div className="explain-column">
          <div className="explain-column-title" style={{ color: 'var(--color-navy)' }}>
            <CheckCircle size={15} color="var(--color-emerald)" aria-hidden="true" />
            <span>1. Supporting vs Unavailable</span>
          </div>

          <div className="explain-item">
            <strong style={{ color: 'var(--color-emerald)', display: 'block', fontSize: '0.75rem' }}>&bull; Supporting (Active):</strong>
            <span>PMC Core Boundary (DataMeet 2017) &bull; 500m Spatial Index Grid &bull; IMERG Rainfall Test Fixture</span>
          </div>

          <div className="explain-item">
            <strong style={{ color: '#b91c1c', display: 'block', fontSize: '0.75rem' }}>&bull; Unavailable / Stale:</strong>
            <span>Live NASA Earthdata FTP stream (pending authentic ingestion) &bull; IMD Pune Automatic Weather Stations</span>
          </div>

          <div className="explain-item">
            <strong style={{ color: '#64748b', display: 'block', fontSize: '0.75rem' }}>&bull; Planned (M3):</strong>
            <span>Citizen flood ground reports &bull; Municipal culvert level telemetry</span>
          </div>
        </div>

        {/* Column 2: Conflict & Active Uncertainties */}
        <div className="explain-column">
          <div className="explain-column-title" style={{ color: 'var(--color-navy)' }}>
            <AlertTriangle size={15} color="var(--color-warning)" aria-hidden="true" />
            <span>2. Conflicts & Uncertainties</span>
          </div>

          <div className="explain-item">
            <strong style={{ color: 'var(--color-navy)', display: 'block', fontSize: '0.75rem' }}>&bull; Conflict Status:</strong>
            <span>No conflicting signals detected. Current view is driven by a single illustrative satellite fixture.</span>
          </div>

          <div className="explain-item">
            <strong style={{ color: 'var(--color-navy)', display: 'block', fontSize: '0.75rem' }}>&bull; Spatial Decoupling Gap:</strong>
            <span>~10 km satellite rainfall footprint cannot resolve street-level drainage surges within a 500 m grid cell.</span>
          </div>

          <div className="explain-item">
            <strong style={{ color: 'var(--color-navy)', display: 'block', fontSize: '0.75rem' }}>&bull; Boundary Coverage Gap:</strong>
            <span>15 historical core wards (~251 km²) omit 34 peripheral merged villages (~265 km²).</span>
          </div>
        </div>

        {/* Column 3: Epistemic Decision Boundary */}
        <div className="explain-column" style={{ backgroundColor: '#fffbeb', borderColor: '#fde68a' }}>
          <div className="explain-column-title" style={{ color: '#92400e' }}>
            <ShieldCheck size={15} color="#b45309" aria-hidden="true" />
            <span>3. Assessment Decision Rule</span>
          </div>

          <div className="explain-item" style={{ borderBottomColor: '#fde68a' }}>
            <strong style={{ color: '#92400e', display: 'block', fontSize: '0.75rem' }}>&bull; Current Assessment:</strong>
            <span style={{ fontWeight: 600, color: '#92400e' }}>Insufficient Evidence for Flood Ground Truth</span>
          </div>

          <div className="explain-item" style={{ borderBottomColor: '#fde68a' }}>
            <strong style={{ color: '#92400e', display: 'block', fontSize: '0.75rem' }}>&bull; Why an assessment cannot be made:</strong>
            <span>
              Under CLIMORA's epistemic integrity policy, satellite rain rate alone does NOT prove street-level flood depth without ground sensors or citizen witnesses.
            </span>
          </div>

          <div className="explain-item">
            <strong style={{ color: '#92400e', display: 'block', fontSize: '0.75rem' }}>&bull; System Action:</strong>
            <span>Suppress false positive flood alarms; display meteorological context with explicit synthetic disclosure.</span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ExplainabilityMatrix;

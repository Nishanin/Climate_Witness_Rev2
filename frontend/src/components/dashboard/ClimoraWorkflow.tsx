import React from 'react';
import { ArrowRight, Layers, CheckCircle, Database, GitMerge, RefreshCw, TrendingUp } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';

export const ClimoraWorkflow: React.FC = () => {
  return (
    <section className="climora-workflow-card" aria-labelledby="workflow-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Layers size={18} color="var(--color-primary-blue)" aria-hidden="true" />
            <h2 id="workflow-heading" style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--color-navy)', margin: 0 }}>
              CLIMORA Evidence-Fusion Architecture
            </h2>
          </div>
          <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', margin: '0.25rem 0 0' }}>
            End-to-end evidence processing pipeline: <em>Collect &rarr; Verify &rarr; Fuse &rarr; Update &rarr; Predict</em>
          </p>
        </div>
        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          <span>Roadmap Status:</span>
          <StatusBadge variant="provisional" label="Stage 1 Active &bull; Stages 2–5 Planned" />
        </div>
      </div>

      <div className="workflow-track">
        {/* Stage 1: Collect */}
        <div className="workflow-node active-stage">
          <div className="workflow-step-badge">
            <span>Stage 01</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color: '#0f766e', fontWeight: 700 }}>
              <CheckCircle size={12} aria-hidden="true" />
              Active M2
            </span>
          </div>
          <div className="workflow-step-title" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <Database size={15} color="#0f766e" aria-hidden="true" />
            <span>COLLECT</span>
          </div>
          <p className="workflow-step-desc">
            Ingests heterogeneous evidence: NASA GPM IMERG satellite precipitation, 15-ward boundary, and 500m grid units.
          </p>
          <div style={{ marginTop: 'auto', paddingTop: '0.5rem', fontSize: '0.7rem', color: '#0f766e', fontWeight: 600 }}>
            &bull; Operational in current API
          </div>
        </div>

        {/* Stage 2: Verify */}
        <div className="workflow-node planned-stage">
          <div className="workflow-step-badge">
            <span>Stage 02</span>
            <span>Planned M3</span>
          </div>
          <div className="workflow-step-title" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <CheckCircle size={15} color="#475569" aria-hidden="true" />
            <span>VERIFY</span>
          </div>
          <p className="workflow-step-desc">
            Strict spatio-temporal validation: coordinate bounding, timestamp monotonicity (<code>valid_end &gt; valid_start</code>), and SHA-256 provenance audit.
          </p>
          <div style={{ marginTop: 'auto', paddingTop: '0.5rem', fontSize: '0.7rem', color: '#64748b' }}>
            &bull; Milestone 3 Integration
          </div>
        </div>

        {/* Stage 3: Fuse */}
        <div className="workflow-node planned-stage">
          <div className="workflow-step-badge">
            <span>Stage 03</span>
            <span>Planned M3/M4</span>
          </div>
          <div className="workflow-step-title" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <GitMerge size={15} color="#475569" aria-hidden="true" />
            <span>FUSE</span>
          </div>
          <p className="workflow-step-desc">
            Bayesian belief network & Dempster-Shafer evidence fusion combining coarse satellite rain with ground witnesses without false certainty.
          </p>
          <div style={{ marginTop: 'auto', paddingTop: '0.5rem', fontSize: '0.7rem', color: '#64748b' }}>
            &bull; Multi-source reasoning
          </div>
        </div>

        {/* Stage 4: Update */}
        <div className="workflow-node planned-stage">
          <div className="workflow-step-badge">
            <span>Stage 04</span>
            <span>Planned M4</span>
          </div>
          <div className="workflow-step-title" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <RefreshCw size={15} color="#475569" aria-hidden="true" />
            <span>UPDATE</span>
          </div>
          <p className="workflow-step-desc">
            Temporal replay engine (<code>asOf</code> cutoff) ensuring situational awareness strictly reflects information available at decision time.
          </p>
          <div style={{ marginTop: 'auto', paddingTop: '0.5rem', fontSize: '0.7rem', color: '#64748b' }}>
            &bull; Availability-aware replay
          </div>
        </div>

        {/* Stage 5: Predict */}
        <div className="workflow-node planned-stage">
          <div className="workflow-step-badge">
            <span>Stage 05</span>
            <span>Planned Future</span>
          </div>
          <div className="workflow-step-title" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <TrendingUp size={15} color="#475569" aria-hidden="true" />
            <span>PREDICT</span>
          </div>
          <p className="workflow-step-desc">
            Hydrodynamic surface runoff modeling predicting localized culvert chokes and street inundation progression.
          </p>
          <div style={{ marginTop: 'auto', paddingTop: '0.5rem', fontSize: '0.7rem', color: '#64748b' }}>
            &bull; Physical hazard modeling
          </div>
        </div>
      </div>

      <div style={{ marginTop: '1rem', padding: '0.625rem 0.875rem', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '0.75rem', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <ArrowRight size={14} color="var(--color-primary-blue)" aria-hidden="true" />
        <span>
          <strong>Scientific Integrity Disclosure:</strong> Stages 2 through 5 represent the planned platform roadmap.
          The current frontend strictly integrates implemented Milestone 2 endpoints without fabricating model accuracy (precision/recall/F1) or automated predictions.
        </span>
      </div>
    </section>
  );
};

export default ClimoraWorkflow;

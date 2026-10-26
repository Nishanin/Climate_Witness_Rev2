import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';

export const CapabilitiesDeck: React.FC = () => {
  return (
    <Card
      title="Backend Capabilities & Integration Status"
      subtitle="Transparent accounting of operational endpoints versus planned future architecture milestones"
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
        {/* Active & Verified Endpoints */}
        <div style={{ border: '1px solid #a7f3d0', borderRadius: 'var(--radius-md)', padding: '1rem', backgroundColor: '#f0fdf4' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', color: '#065f46', fontWeight: 600 }}>
            <CheckCircle2 size={18} color="var(--color-success)" aria-hidden="true" />
            <span>Implemented & Verified (Milestone 2 Vertical Slice)</span>
          </div>

          <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.625rem', fontSize: '0.8125rem' }}>
            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Process Liveness Probe</strong>
                <div style={{ color: '#047857' }}><code>GET /api/v1/health</code></div>
              </div>
              <StatusBadge variant="ready" label="Active" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Dependency Readiness Probe</strong>
                <div style={{ color: '#047857' }}><code>GET /api/v1/ready</code></div>
              </div>
              <StatusBadge variant="ready" label="Active" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Study Area & Boundary Metadata</strong>
                <div style={{ color: '#047857' }}><code>GET /api/v1/study-areas[/:id]</code></div>
              </div>
              <StatusBadge variant="ready" label="Active" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>500m Spatial Grid Indexing</strong>
                <div style={{ color: '#047857' }}><code>GET .../spatial-units</code></div>
              </div>
              <StatusBadge variant="ready" label="Active" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Environmental Rainfall Feed</strong>
                <div style={{ color: '#047857' }}><code>GET /api/v1/rainfall</code></div>
              </div>
              <StatusBadge variant="ready" label="Active" />
            </li>
          </ul>
        </div>

        {/* Planned Future Endpoints */}
        <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '1rem', backgroundColor: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', color: 'var(--color-navy)', fontWeight: 600 }}>
            <Clock size={18} color="var(--color-text-muted)" aria-hidden="true" />
            <span>Planned Future Contracts (Milestones 3 & 4)</span>
          </div>

          <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.625rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Citizen Ground Observation Intake</strong>
                <div style={{ color: 'var(--color-text-muted)' }}><code>POST /api/v1/observations</code></div>
              </div>
              <StatusBadge variant="neutral" label="Milestone 3" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Observation Inspection & Assessments</strong>
                <div style={{ color: 'var(--color-text-muted)' }}><code>GET /api/v1/observations[/:id]</code></div>
              </div>
              <StatusBadge variant="neutral" label="Milestone 3" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Multi-Source Evidence Fusion</strong>
                <div style={{ color: 'var(--color-text-muted)' }}><code>GET /api/v1/hazards</code></div>
              </div>
              <StatusBadge variant="neutral" label="Milestone 4" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Evidence Audit & Provenance Links</strong>
                <div style={{ color: 'var(--color-text-muted)' }}><code>GET /api/v1/hazards/:id/evidence</code></div>
              </div>
              <StatusBadge variant="neutral" label="Milestone 4" />
            </li>

            <li style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Feed Freshness & Stale Monitoring</strong>
                <div style={{ color: 'var(--color-text-muted)' }}><code>GET /api/v1/system/data-status</code></div>
              </div>
              <StatusBadge variant="neutral" label="Milestone 4" />
            </li>
          </ul>
        </div>
      </div>
    </Card>
  );
};

export default CapabilitiesDeck;

import React from 'react';
import { MapPin, ShieldAlert, Layers, Globe } from 'lucide-react';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';
import { AlertBanner } from '../common/AlertBanner';
import type { StudyArea } from '../../api/types';

interface StudyAreaOverviewProps {
  studyArea: StudyArea | null;
  spatialUnitsCount: number | null;
  loading: boolean;
}

export const StudyAreaOverview: React.FC<StudyAreaOverviewProps> = ({
  studyArea,
  spatialUnitsCount,
  loading
}) => {
  if (loading && !studyArea) {
    return (
      <Card title="Study Area Overview">
        <div className="skeleton" style={{ height: '140px', width: '100%' }} />
      </Card>
    );
  }

  if (!studyArea) {
    return (
      <Card title="Study Area Overview">
        <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
          No active study area loaded from <code>/api/v1/study-areas</code>.
        </p>
      </Card>
    );
  }

  const { configuration } = studyArea;
  const isProvisional = configuration?.boundaryStatus === 'provisional_historical_core';

  return (
    <Card
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
          <span>{studyArea.displayName}</span>
          <code>({studyArea.name})</code>
          {isProvisional && (
            <StatusBadge
              variant="provisional"
              label="Provisional 2017 Core Boundary"
            />
          )}
        </div>
      }
      subtitle={`Study Area ID: ${studyArea.id} | Country: ${studyArea.country} | Timezone: ${studyArea.timezone}`}
      headerAction={
        <StatusBadge
          variant={studyArea.active ? 'ready' : 'neutral'}
          label={studyArea.active ? 'Active Study Area' : 'Inactive'}
        />
      }
    >
      {/* Mandatory Boundary Scope Disclosure Banner */}
      <AlertBanner
        type="warning"
        title="Provisional Study Area Boundary Disclosure"
      >
        {configuration?.coverageLimitation || (
          <span>
            This boundary represents the historical 15 administrative wards of Pune Municipal Corporation
            (2017 delimitation, ~251.13 km²). It <strong>does NOT</strong> include the 34 peripheral villages merged
            between late 2017 and 2021 that expanded statutory PMC jurisdiction to ~516.18 km².
          </span>
        )}
      </AlertBanner>

      {/* Metrics Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '1rem',
          marginTop: '1rem'
        }}
      >
        <div style={{ padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--color-text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>
            <Globe size={14} aria-hidden="true" />
            <span>CORE SURFACE AREA</span>
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-navy)', marginTop: '0.25rem' }}>
            {studyArea.areaSqKm ? `${studyArea.areaSqKm.toFixed(2)} km²` : '251.13 km²'}
          </div>
          <div style={{ fontSize: '0.6875rem', color: 'var(--color-text-muted)', marginTop: '0.125rem' }}>
            Historical 15-ward boundary
          </div>
        </div>

        <div style={{ padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--color-text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>
            <MapPin size={14} aria-hidden="true" />
            <span>ADMINISTRATIVE WARDS</span>
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-navy)', marginTop: '0.25rem' }}>
            {configuration?.wardCount ?? 15} Wards
          </div>
          <div style={{ fontSize: '0.6875rem', color: 'var(--color-text-muted)', marginTop: '0.125rem' }}>
            Source: DataMeet PMC 2017
          </div>
        </div>

        <div style={{ padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--color-text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>
            <Layers size={14} aria-hidden="true" />
            <span>500M SPATIAL UNITS</span>
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-navy)', marginTop: '0.25rem' }}>
            {spatialUnitsCount !== null ? `${spatialUnitsCount.toLocaleString()} Cells` : '1,168 Cells'}
          </div>
          <div style={{ fontSize: '0.6875rem', color: 'var(--color-text-muted)', marginTop: '0.125rem' }}>
            UTM Zone 43N indexing grid
          </div>
        </div>

        <div style={{ padding: '0.75rem', backgroundColor: '#f8fafc', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--color-text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>
            <ShieldAlert size={14} aria-hidden="true" />
            <span>STATUTORY STATUS</span>
          </div>
          <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-teal)', marginTop: '0.375rem' }}>
            Partial Historical Core
          </div>
          <div style={{ fontSize: '0.6875rem', color: 'var(--color-text-muted)', marginTop: '0.125rem' }}>
            Full ~516 km² boundary deferred
          </div>
        </div>
      </div>
    </Card>
  );
};

export default StudyAreaOverview;

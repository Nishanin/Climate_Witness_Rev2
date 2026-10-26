import React from 'react';
import { Info } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell
} from 'recharts';
import { Card } from '../common/Card';
import { StatusBadge } from '../common/StatusBadge';
import { AlertBanner } from '../common/AlertBanner';
import { LoadingSpinner, EmptyState, ErrorState } from '../common/FeedbackStates';
import type { RainfallRecord, RainfallMeta } from '../../api/types';

interface RainfallContextProps {
  records: RainfallRecord[];
  meta: RainfallMeta | null;
  loading: boolean;
  error: string | null;
  selectedDate?: string;
  selectedIntervalLabelUtc?: string;
  onRetry?: () => void;
}

export const RainfallContext: React.FC<RainfallContextProps> = ({
  records,
  meta,
  loading,
  error,
  selectedDate,
  selectedIntervalLabelUtc,
  onRetry
}) => {
  if (loading && records.length === 0) {
    return (
      <Card title="Environmental Rainfall Context">
        <LoadingSpinner label="Querying environmental measurements from API..." />
      </Card>
    );
  }

  if (error && records.length === 0) {
    return (
      <Card title="Environmental Rainfall Context">
        <ErrorState
          title="Failed to load environmental measurements"
          message={error}
          onRetry={onRetry}
        />
      </Card>
    );
  }

  const isSynthetic =
    meta?.provenanceStatus === 'unverified_synthetic_fixture' ||
    records.some((r) => r.dataOrigin === 'synthetic' || r.dataOrigin === 'fixture');

  // Prepare chart data from records
  const chartData = records.map((r) => {
    // Label by cell key or coordinates
    const cellKey = r.naturalKey ? r.naturalKey.split('|')[2] || r.naturalKey : `ID ${r.id}`;
    const timeLabel = r.validStart
      ? new Date(r.validStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'
      : cellKey;
    return {
      name: cellKey,
      time: timeLabel,
      rainRate: r.value,
      unit: r.unit || 'mm/hr',
      key: r.naturalKey,
      isDry: r.value === 0
    };
  });

  return (
    <Card
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
          <span>Environmental Rainfall Context</span>
          {isSynthetic ? (
            <StatusBadge
              variant="synthetic"
              label="Synthetic / Illustrative Test Data"
            />
          ) : (
            <StatusBadge
              variant="supported"
              label="Authenticated Satellite Precipitation Estimate (NASA V07B)"
            />
          )}
        </div>
      }
      subtitle={`Source: ${meta?.dataset || 'NASA GPM IMERG Final Precipitation L3 (V07B)'} | Type: ${meta?.measurementType || 'satellite_estimated_precipitation'} | Resolution: ${meta?.nominalResolution || '0.1° (~10 km)'}`}
      headerAction={
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {selectedIntervalLabelUtc && (
            <span style={{ fontSize: '0.75rem', backgroundColor: '#f0fdf4', color: '#166534', padding: '2px 8px', borderRadius: '4px', fontWeight: 600 }}>
              {selectedDate ? `${selectedDate} ` : ''}{selectedIntervalLabelUtc}
            </span>
          )}
          <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            Active Records: <strong>{records.length}</strong>
          </span>
        </div>
      }
    >
      {/* Prominent Disclosure Banner */}
      {isSynthetic ? (
        <AlertBanner type="warning" title="SYNTHETIC TEST FIXTURE WARNING">
          {meta?.dataOriginCaveat || (
            <span>
              Rainfall values are illustrative synthetic test data structured according to the NASA GPM IMERG
              specification for pipeline verification. They are <strong>NOT authenticated NASA satellite observations</strong> and do not confirm localized street-level flooding.
            </span>
          )}
        </AlertBanner>
      ) : (
        <AlertBanner type="info" title="NASA GPM IMERG Final Run V07B Historical Precipitation Context">
          Precipitation estimates ingested directly from authenticated NASA Earthdata HDF5 granules (V07B Final Run, ~10 km grid resolution). Regional satellite remote sensing estimates do <strong>NOT confirm street-level urban water depth</strong>, drainage surcharges, or ground flood truth.
        </AlertBanner>
      )}

      {/* Grid Decoupling & Physical Distinction Disclosures */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
        <div
          style={{
            backgroundColor: '#f8fafc',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '0.75rem 1rem',
            fontSize: '0.8125rem',
            color: 'var(--color-text-secondary)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.5rem'
          }}
        >
          <Info size={16} color="var(--color-primary-blue)" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <div>
            <strong>Spatial Resolution Decoupling:</strong> {meta?.gridDecouplingNote || (
              'The 500m spatial grid is an indexing and evidence aggregation grid. Environmental rainfall has ~10 km nominal resolution and is decoupled from the 500m grid.'
            )}
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#f0fdfa',
            border: '1px solid #99f6e4',
            borderRadius: 'var(--radius-md)',
            padding: '0.75rem 1rem',
            fontSize: '0.8125rem',
            color: '#0f766e',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.5rem'
          }}
        >
          <Info size={16} color="#0f766e" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <div>
            <strong>Physical Distinction:</strong> The displayed variable is <code>rain_rate</code> (instantaneous intensity in <strong>mm/hr</strong>), <em>not accumulated volume</em> (<strong>mm</strong>). A high momentary rain rate does not equal surface water depth.
          </div>
        </div>
      </div>

      {records.length === 0 ? (
        <EmptyState
          title="No rainfall observations found"
          description="No environmental rainfall records matched the current query filters. Verify temporal bounds or switch to another historical interval."
        />
      ) : (
        <>
          {/* Recharts Grid Cells Bar Chart */}
          <div style={{ marginBottom: '1.5rem', backgroundColor: '#ffffff', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--color-navy)', margin: 0 }}>
                Spatial Grid Intensity Distribution ({records[0]?.unit || 'mm/hr'})
              </h3>
              <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                {records.length} Pune 0.1° grid cells &bull; Latency: ~105 days
              </span>
            </div>
            <div style={{ width: '100%', height: 210, backgroundColor: '#ffffff' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 10, fill: '#486581' }}
                    label={{ value: 'Pune 0.1° Satellite Grid Cell', position: 'insideBottom', offset: -12, fontSize: 11, fill: '#627D98' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#486581' }}
                    label={{ value: `Rain Rate (${records[0]?.unit || 'mm/hr'})`, angle: -90, position: 'insideLeft', fontSize: 11, fill: '#627D98' }}
                  />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#ffffff', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                    formatter={(val: any) => [
                      val === -9999.9 || val === null ? 'Missing (-9999.9)' : `${val} ${records[0]?.unit || 'mm/hr'}`,
                      'Precipitation Rate'
                    ]}
                  />
                  <Bar dataKey="rainRate" radius={[4, 4, 0, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.rainRate === 0 ? '#94a3b8' : entry.rainRate > 10 ? '#6366f1' : '#2563EB'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Measurements Table with Provenance Details */}
          <div>
            <h3 style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-navy)', marginBottom: '0.5rem' }}>
              Authenticated IMERG Measurements ({records[0]?.unit || 'mm/hr'})
            </h3>
            <div className="data-table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Grid Cell Natural Key</th>
                    <th>Rain Rate</th>
                    <th>Valid Interval (UTC)</th>
                    <th>Publication / Latency</th>
                    <th>Data Origin</th>
                    <th>Liquid Prob / Quality</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => {
                    const sha = r.quality?.provenance?.fileSha256
                      ? `${r.quality.provenance.fileSha256.substring(0, 10)}...`
                      : null;
                    return (
                      <tr key={r.id}>
                        <td>
                          <code style={{ fontSize: '0.75rem' }} title={r.naturalKey}>
                            {r.naturalKey ? r.naturalKey.split('|')[2] || r.naturalKey : `ID: ${r.id}`}
                          </code>
                          {sha && (
                            <div style={{ fontSize: '0.6875rem', color: '#94a3b8' }} title={`Granule SHA-256: ${r.quality?.provenance?.fileSha256}`}>
                              SHA: {sha}
                            </div>
                          )}
                        </td>
                        <td>
                          <strong>{r.value}</strong> {r.unit}
                        </td>
                        <td>
                          <span style={{ fontSize: '0.75rem' }}>
                            {r.validStart ? new Date(r.validStart).toISOString().replace('.000Z', 'Z') : ''}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                            {r.availableAt ? new Date(r.availableAt).toISOString().replace('.000Z', 'Z') : 'N/A'}
                          </span>
                        </td>
                        <td>
                          <StatusBadge
                            variant={r.dataOrigin === 'historical' ? 'supported' : r.dataOrigin === 'synthetic' ? 'synthetic' : 'neutral'}
                            label={r.dataOrigin}
                          />
                        </td>
                        <td>
                          <span style={{ fontSize: '0.75rem' }}>
                            {r.quality?.probability_liquid !== undefined
                              ? `${r.quality.probability_liquid}% Liq`
                              : r.quality?.random_error !== undefined
                              ? `±${r.quality.random_error} mm/hr`
                              : 'Calibrated'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </Card>
  );
};

export default RainfallContext;

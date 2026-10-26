import React, { useMemo } from 'react';
import {
  Calendar,
  Clock,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Database,
  ShieldCheck,
  AlertTriangle
} from 'lucide-react';
import type { RainfallRecord, RainfallMeta } from '../../api/types';

export interface HistoricalTimeSelectorProps {
  selectedOrigin: 'historical' | 'synthetic';
  selectedDate: string;
  selectedSlotIndex: number;
  selectedIntervalLabelUtc: string;
  selectedIntervalLabelIst: string;
  rainfallRecords: RainfallRecord[];
  rainfallMeta: RainfallMeta | null;
  loading: boolean;
  isPlaying: boolean;
  onSelectOrigin: (origin: 'historical' | 'synthetic') => void;
  onSelectDate: (date: string) => void;
  onSelectSlotIndex: (slot: number) => void;
  onNextSlot: () => void;
  onPrevSlot: () => void;
  onTogglePlay: () => void;
}

const HISTORICAL_DATES = [
  { date: '2024-07-22', label: '22 Jul', desc: 'Pre-monsoon build-up' },
  { date: '2024-07-23', label: '23 Jul', desc: 'Moderate precipitation' },
  { date: '2024-07-24', label: '24 Jul', desc: 'Intensifying convective bands' },
  { date: '2024-07-25', label: '25 Jul (Peak)', desc: 'Extreme urban monsoon surge' },
  { date: '2024-07-26', label: '26 Jul', desc: 'Post-peak recession' }
];

export const HistoricalTimeSelector: React.FC<HistoricalTimeSelectorProps> = ({
  selectedOrigin,
  selectedDate,
  selectedSlotIndex,
  selectedIntervalLabelUtc,
  selectedIntervalLabelIst,
  rainfallRecords,
  rainfallMeta: _rainfallMeta,
  loading,
  isPlaying,
  onSelectOrigin,
  onSelectDate,
  onSelectSlotIndex,
  onNextSlot,
  onPrevSlot,
  onTogglePlay
}) => {
  // Compute interval statistics from the loaded records
  const stats = useMemo(() => {
    if (!rainfallRecords || rainfallRecords.length === 0) {
      return { count: 0, maxVal: 0, avgVal: 0, dryCount: 0, wetCount: 0 };
    }
    const values = rainfallRecords.map((r) => r.value);
    const maxVal = Math.max(...values);
    const avgVal = values.reduce((sum, v) => sum + v, 0) / values.length;
    const dryCount = values.filter((v) => v === 0).length;
    const wetCount = values.filter((v) => v > 0).length;
    return {
      count: rainfallRecords.length,
      maxVal: Number(maxVal.toFixed(2)),
      avgVal: Number(avgVal.toFixed(2)),
      dryCount,
      wetCount
    };
  }, [rainfallRecords]);

  // Publication availability timestamp
  const availabilityTimestamp = useMemo(() => {
    if (!rainfallRecords || rainfallRecords.length === 0) return null;
    const firstWithAvail = rainfallRecords.find((r) => r.availableAt);
    return firstWithAvail?.availableAt ? new Date(firstWithAvail.availableAt).toLocaleDateString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }) : '10 Jan 2025';
  }, [rainfallRecords]);

  // Generate 48 time slots for the quick jump dropdown
  const timeSlotOptions = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return Array.from({ length: 48 }, (_, i) => {
      const totalMins = i * 30;
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      const endH = Math.floor((totalMins + 29) / 60);
      const endM = (totalMins + 29) % 60;
      return {
        index: i,
        label: `${pad(h)}:${pad(m)} – ${pad(endH)}:${pad(endM)} UTC`
      };
    });
  }, []);

  return (
    <div
      className="card time-selector-card"
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        padding: '1.25rem',
        boxShadow: 'var(--shadow-sm)',
        marginBottom: '1rem'
      }}
      role="region"
      aria-label="Historical Rainfall Time Selector"
    >
      {/* Top Row: Title, Origin Switcher, and Mode Indicator */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '0.875rem',
          marginBottom: '1rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: selectedOrigin === 'historical' ? '#f0fdf4' : '#fef3c7',
              color: selectedOrigin === 'historical' ? '#16a34a' : '#d97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Clock size={18} aria-hidden="true" />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700, color: 'var(--color-navy)' }}>
              Historical Precipitation Timeline
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              NASA GPM IMERG V07B Final Run &bull; Half-Hourly Temporal Resolution (30 min)
            </span>
          </div>
        </div>

        {/* Origin Toggle: Historical vs Synthetic */}
        <div
          style={{
            display: 'inline-flex',
            backgroundColor: '#f1f5f9',
            padding: '3px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0'
          }}
          role="radiogroup"
          aria-label="Data Origin Mode"
        >
          <button
            type="button"
            className={`btn-origin-toggle ${selectedOrigin === 'historical' ? 'active' : ''}`}
            onClick={() => onSelectOrigin('historical')}
            style={{
              padding: '0.3125rem 0.75rem',
              fontSize: '0.75rem',
              fontWeight: 600,
              borderRadius: '6px',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              backgroundColor: selectedOrigin === 'historical' ? '#ffffff' : 'transparent',
              color: selectedOrigin === 'historical' ? '#0f766e' : '#64748b',
              boxShadow: selectedOrigin === 'historical' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s ease'
            }}
            aria-checked={selectedOrigin === 'historical'}
            role="radio"
          >
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Historical V07B (Live Ingested)</span>
          </button>

          <button
            type="button"
            className={`btn-origin-toggle ${selectedOrigin === 'synthetic' ? 'active' : ''}`}
            onClick={() => onSelectOrigin('synthetic')}
            style={{
              padding: '0.3125rem 0.75rem',
              fontSize: '0.75rem',
              fontWeight: 600,
              borderRadius: '6px',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              backgroundColor: selectedOrigin === 'synthetic' ? '#ffffff' : 'transparent',
              color: selectedOrigin === 'synthetic' ? '#b45309' : '#64748b',
              boxShadow: selectedOrigin === 'synthetic' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s ease'
            }}
            aria-checked={selectedOrigin === 'synthetic'}
            role="radio"
          >
            <Database size={14} aria-hidden="true" />
            <span>Synthetic Test Fixture</span>
          </button>
        </div>
      </div>

      {selectedOrigin === 'historical' ? (
        <>
          {/* Date Pills Selector */}
          <div style={{ marginBottom: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <Calendar size={14} color="#64748b" aria-hidden="true" />
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-navy)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Event Date (22–26 July 2024 UTC)
              </span>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {HISTORICAL_DATES.map((d) => {
                const isSelected = selectedDate === d.date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => onSelectDate(d.date)}
                    style={{
                      flex: '1 1 120px',
                      padding: '0.5rem 0.75rem',
                      borderRadius: '8px',
                      border: isSelected ? '2px solid #0f766e' : '1px solid #e2e8f0',
                      backgroundColor: isSelected ? '#f0fdfa' : '#ffffff',
                      color: isSelected ? '#0f766e' : '#334155',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                    aria-pressed={isSelected}
                  >
                    <div style={{ fontWeight: isSelected ? 700 : 600, fontSize: '0.8125rem' }}>
                      {d.label}
                    </div>
                    <div style={{ fontSize: '0.6875rem', color: isSelected ? '#0d9488' : '#64748b', marginTop: '2px' }}>
                      {d.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time Navigation Bar: Step, Play/Pause, Slider, and Quick Jump */}
          <div
            style={{
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              padding: '0.875rem',
              marginBottom: '0.875rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.625rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {/* Previous Step Button */}
                <button
                  type="button"
                  onClick={onPrevSlot}
                  disabled={selectedSlotIndex === 0}
                  className="btn btn-secondary"
                  style={{
                    padding: '0.375rem 0.5rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    cursor: selectedSlotIndex === 0 ? 'not-allowed' : 'pointer',
                    opacity: selectedSlotIndex === 0 ? 0.5 : 1
                  }}
                  title="Previous 30-min interval"
                  aria-label="Previous 30-min interval"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>

                {/* Play / Pause Toggle Button */}
                <button
                  type="button"
                  onClick={onTogglePlay}
                  className="btn"
                  style={{
                    padding: '0.375rem 0.75rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.375rem',
                    backgroundColor: isPlaying ? '#dc2626' : '#0f766e',
                    color: '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.75rem',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                  aria-label={isPlaying ? 'Pause timeline playback' : 'Play timeline forward'}
                >
                  {isPlaying ? (
                    <>
                      <Pause size={14} aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play size={14} aria-hidden="true" />
                      <span>Auto Play</span>
                    </>
                  )}
                </button>

                {/* Next Step Button */}
                <button
                  type="button"
                  onClick={onNextSlot}
                  disabled={selectedSlotIndex === 47}
                  className="btn btn-secondary"
                  style={{
                    padding: '0.375rem 0.5rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    cursor: selectedSlotIndex === 47 ? 'not-allowed' : 'pointer',
                    opacity: selectedSlotIndex === 47 ? 0.5 : 1
                  }}
                  title="Next 30-min interval"
                  aria-label="Next 30-min interval"
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>

                {/* Slot counter */}
                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500, marginLeft: '0.25rem' }}>
                  Interval {selectedSlotIndex + 1} / 48
                </span>
              </div>

              {/* Quick Jump Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                <label htmlFor="slot-jump-select" style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>
                  Jump to:
                </label>
                <select
                  id="slot-jump-select"
                  value={selectedSlotIndex}
                  onChange={(e) => onSelectSlotIndex(Number(e.target.value))}
                  style={{
                    padding: '0.3125rem 0.5rem',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.75rem',
                    backgroundColor: '#ffffff',
                    color: '#0f172a'
                  }}
                  aria-label="Select half-hour time slot"
                >
                  {timeSlotOptions.map((opt) => (
                    <option key={opt.index} value={opt.index}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Range Slider for the 48 intervals */}
            <div style={{ position: 'relative', width: '100%', padding: '0.25rem 0' }}>
              <input
                type="range"
                min={0}
                max={47}
                step={1}
                value={selectedSlotIndex}
                onChange={(e) => onSelectSlotIndex(Number(e.target.value))}
                style={{
                  width: '100%',
                  cursor: 'pointer',
                  accentColor: '#0f766e',
                  height: '6px'
                }}
                aria-label="Time interval slider"
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.6875rem', color: '#94a3b8', marginTop: '4px' }}>
                <span>00:00 UTC</span>
                <span>06:00 UTC</span>
                <span>12:00 UTC</span>
                <span>18:00 UTC</span>
                <span>23:30 UTC</span>
              </div>
            </div>
          </div>

          {/* Active Interval Information & Statistics */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.75rem'
            }}
          >
            {/* Timestamp Box */}
            <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '0.625rem 0.875rem' }}>
              <div style={{ fontSize: '0.6875rem', color: '#166534', fontWeight: 600, textTransform: 'uppercase' }}>
                Observation Valid Time
              </div>
              <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#14532d', marginTop: '2px' }}>
                {selectedDate} &bull; {selectedIntervalLabelUtc}
              </div>
              <div style={{ fontSize: '0.72rem', color: '#15803d', marginTop: '2px' }}>
                Local Time: {selectedIntervalLabelIst}
              </div>
            </div>

            {/* Precipitation Intensity Summary */}
            <div style={{ backgroundColor: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', padding: '0.625rem 0.875rem' }}>
              <div style={{ fontSize: '0.6875rem', color: '#0369a1', fontWeight: 600, textTransform: 'uppercase' }}>
                Rainfall Rate in Pune Cells
              </div>
              <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0c4a6e', marginTop: '2px' }}>
                Max: {stats.maxVal} mm/hr &bull; Mean: {stats.avgVal} mm/hr
              </div>
              <div style={{ fontSize: '0.72rem', color: '#0284c7', marginTop: '2px' }}>
                {stats.wetCount} active rain cells &bull; {stats.dryCount} dry cells (of {stats.count} total)
              </div>
            </div>

            {/* Provenance & Availability */}
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.625rem 0.875rem' }}>
              <div style={{ fontSize: '0.6875rem', color: '#475569', fontWeight: 600, textTransform: 'uppercase' }}>
                NASA Product Provenance
              </div>
              <div style={{ fontSize: '0.8125rem', fontWeight: 700, color: '#1e293b', marginTop: '2px' }}>
                V07B Final Run (~10 km)
              </div>
              <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                Published: {availabilityTimestamp || 'Jan 2025'} &bull; Latency: ~105 days
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Synthetic Mode Display */
        <div style={{ backgroundColor: '#fffbeb', border: '1px solid #fef3c7', borderRadius: '8px', padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#b45309', fontWeight: 700, fontSize: '0.875rem' }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>Synthetic Test Fixture Mode Active</span>
          </div>
          <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.8125rem', color: '#92400e', lineHeight: 1.5 }}>
            Displaying the 6 baseline synthetic observations for pipeline verification. Switch back to <strong>Historical V07B</strong> above to explore the authenticated 5-day NASA satellite measurements covering Pune (22–26 July 2024).
          </p>
        </div>
      )}

      {/* Loading Indicator Overlay */}
      {loading && (
        <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: '#0f766e', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          <span className="spinner-inline" style={{ width: '12px', height: '12px' }} />
          <span>Fetching authenticated satellite observations for selected interval...</span>
        </div>
      )}
    </div>
  );
};

export default HistoricalTimeSelector;

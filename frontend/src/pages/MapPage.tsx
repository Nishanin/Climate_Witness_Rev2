import React, { useState, useEffect } from 'react';
import { HistoricalTimeSelector } from '../components/dashboard/HistoricalTimeSelector';
import { InteractiveMap } from '../components/dashboard/InteractiveMap';
import { apiClient } from '../api/client';
import type { DashboardDataState } from '../hooks/useDashboardData';
import type { ObservationRecord } from '../api/types';
import { MapPin, Info, AlertTriangle } from 'lucide-react';

export const MapPage: React.FC<DashboardDataState> = ({
  boundaryGeoJson,
  spatialUnitsGeoJson,
  rainfallRecords,
  rainfallMeta,
  rainfallGeoJson,
  loading,
  rainfallLoading,
  refresh,
  selectedOrigin,
  selectedDate,
  selectedSlotIndex,
  selectedIntervalLabelUtc,
  selectedIntervalLabelIst,
  isPlaying,
  studyAreaError,
  setSelectedOrigin,
  setSelectedDate,
  setSelectedSlotIndex,
  nextSlot,
  prevSlot,
  togglePlay,
  observations: propObservations,
  totalObservationsCount: propTotalCount,
  hazardAssessmentsGeoJson,
  hazardError,
  focusedLocation,
  openReportModal
}) => {
  const [fetchedObservations, setFetchedObservations] = useState<ObservationRecord[]>([]);
  const [fetchedTotalCount, setFetchedTotalCount] = useState<number | null>(null);

  useEffect(() => {
    let isMounted = true;
    apiClient
      .listObservations({ limit: 50 })
      .then((res) => {
        if (isMounted && res.data) {
          setFetchedObservations(res.data);
          setFetchedTotalCount(res.meta?.pagination?.total ?? res.data.length);
        }
      })
      .catch((err) => {
        console.warn('Could not load observations on map:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const activeObservations = propObservations && propObservations.length > 0 ? propObservations : fetchedObservations;
  const activeTotalCount = propTotalCount ?? fetchedTotalCount ?? (activeObservations ? activeObservations.length : 0);

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '1.25rem 1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Map Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600, color: '#38BDF8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            <MapPin size={13} />
            <span>Geospatial Evidence Dashboard</span>
          </div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--color-text-primary)', margin: 0 }}>
            Pune Climate Risk Map
          </h2>
          <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
            Pune Municipal Corporation &bull; 15 Administrative Wards &bull; NASA GPM IMERG Precipitation Archive
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              padding: '0.3rem 0.75rem',
              borderRadius: '9999px',
              backgroundColor: 'rgba(6, 182, 212, 0.12)',
              color: '#38BDF8',
              border: '1px solid rgba(6, 182, 212, 0.3)'
            }}
          >
            Historical Archive: 22–26 July 2024
          </span>
        </div>
      </div>

      {/* Hazard layer warning banner (AUD-08) */}
      {hazardError && (
        <div
          role="status"
          aria-live="polite"
          style={{
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid #F59E0B',
            borderRadius: '8px',
            padding: '0.65rem 1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            fontSize: '0.8rem',
            color: '#F59E0B'
          }}
        >
          <AlertTriangle size={16} color="#F59E0B" style={{ flexShrink: 0 }} />
          <span>
            <strong>Hazard Layer Unavailable:</strong> Unsafe-area assessment layer is currently unavailable. Base map and community reports remain active.
          </span>
        </div>
      )}

      {/* Primary Dominant Map Canvas occupying majority of viewport */}
      <div style={{ width: '100%' }}>
        <InteractiveMap
          boundaryGeoJson={boundaryGeoJson}
          spatialUnitsGeoJson={spatialUnitsGeoJson}
          rainfallGeoJson={rainfallGeoJson}
          hazardAssessmentsGeoJson={hazardAssessmentsGeoJson}
          observations={activeObservations}
          totalObservationsCount={activeTotalCount}
          focusedLocation={focusedLocation}
          loading={loading}
          error={boundaryGeoJson ? null : (studyAreaError || null)}
          selectedOrigin={selectedOrigin}
          selectedDate={selectedDate}
          selectedIntervalLabelUtc={selectedIntervalLabelUtc}
          onRetry={refresh}
          onOpenReport={openReportModal}
          height="580px"
        />
      </div>

      {/* Historical Time Selector / Timeline Scrubber */}
      <div>
        <HistoricalTimeSelector
          selectedOrigin={selectedOrigin}
          selectedDate={selectedDate}
          selectedSlotIndex={selectedSlotIndex}
          selectedIntervalLabelUtc={selectedIntervalLabelUtc}
          selectedIntervalLabelIst={selectedIntervalLabelIst}
          rainfallRecords={rainfallRecords}
          rainfallMeta={rainfallMeta}
          loading={rainfallLoading}
          isPlaying={isPlaying}
          onSelectOrigin={setSelectedOrigin}
          onSelectDate={setSelectedDate}
          onSelectSlotIndex={setSelectedSlotIndex}
          onNextSlot={nextSlot}
          onPrevSlot={prevSlot}
          onTogglePlay={togglePlay}
        />
      </div>

      {/* Scientific Disclosure & Governance Banner */}
      <div
        style={{
          padding: '0.85rem 1rem',
          borderRadius: '8px',
          backgroundColor: '#1C2541',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.75rem',
          fontSize: '0.78rem',
          color: 'var(--color-text-secondary)',
          lineHeight: 1.5
        }}
      >
        <Info size={16} color="#06B6D4" style={{ marginTop: '2px', flexShrink: 0 }} />
        <div>
          <strong style={{ color: '#F8FAFC' }}>Scientific Measurement Scale Notice:</strong> NASA GPM IMERG satellite precipitation estimates operate at approximately 10 km nominal resolution. The 500m cells are spatial indexing units for municipal analysis, not street-level water depth measurements. Historical rainfall records represent the 22–26 July 2024 Pune monsoon cloudburst.
        </div>
      </div>
    </div>
  );
};

export default MapPage;

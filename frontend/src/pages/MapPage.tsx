import React from 'react';
import { HistoricalTimeSelector } from '../components/dashboard/HistoricalTimeSelector';
import { InteractiveMap } from '../components/dashboard/InteractiveMap';
import { AlertBanner } from '../components/common/AlertBanner';
import type { DashboardDataState } from '../hooks/useDashboardData';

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
  setSelectedOrigin,
  setSelectedDate,
  setSelectedSlotIndex,
  nextSlot,
  prevSlot,
  togglePlay,
  observations,
  focusedLocation,
  openReportModal
}) => {
  return (
    <div className="dashboard-grid">
      <AlertBanner type="disclosure" title="Geospatial Representation Guidelines">
        This interactive explorer renders the 15-ward Pune Municipal Corporation core boundary, regular 500m
        spatial units (UTM Zone 43N), and regional rainfall footprints (~10 km). Use the historical timeline below to scrub through all half-hour intervals across 22–26 July 2024.
      </AlertBanner>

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

      <InteractiveMap
        boundaryGeoJson={boundaryGeoJson}
        spatialUnitsGeoJson={spatialUnitsGeoJson}
        rainfallGeoJson={rainfallGeoJson}
        observations={observations}
        focusedLocation={focusedLocation}
        loading={loading}
        error={null}
        selectedOrigin={selectedOrigin}
        selectedDate={selectedDate}
        selectedIntervalLabelUtc={selectedIntervalLabelUtc}
        onRetry={refresh}
        onOpenReport={openReportModal}
      />
    </div>
  );
};

export default MapPage;

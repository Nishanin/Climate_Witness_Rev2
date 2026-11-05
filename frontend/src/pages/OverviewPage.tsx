import React from 'react';
import { SituationHeader } from '../components/dashboard/SituationHeader';
import { HistoricalTimeSelector } from '../components/dashboard/HistoricalTimeSelector';
import { InteractiveMap } from '../components/dashboard/InteractiveMap';
import { EvidencePanel } from '../components/dashboard/EvidencePanel';
import { RainfallContext } from '../components/dashboard/RainfallContext';
import { ClimoraWorkflow } from '../components/dashboard/ClimoraWorkflow';
import { ExplainabilityMatrix } from '../components/dashboard/ExplainabilityMatrix';
import { LimitationsPanel } from '../components/dashboard/LimitationsPanel';
import type { DashboardDataState } from '../hooks/useDashboardData';

export const OverviewPage: React.FC<DashboardDataState> = ({
  studyArea,
  boundaryGeoJson,
  spatialUnitsGeoJson,
  rainfallRecords,
  rainfallMeta,
  rainfallGeoJson,
  loading,
  rainfallLoading,
  rainfallError,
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
  const spatialUnitsCount =
    spatialUnitsGeoJson?.meta?.pagination?.total ?? (spatialUnitsGeoJson?.features?.length || null);

  return (
    <div className="dashboard-grid">
      {/* 1. Situation Header (Hero): What is happening, where is it happening, and how strong is the evidence? */}
      <SituationHeader
        studyArea={studyArea}
        rainfallRecords={rainfallRecords}
        rainfallMeta={rainfallMeta}
        loading={loading}
      />

      {/* 2. Historical Timeline & 30-Min Interval Selector */}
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

      {/* 3. Primary Geospatial Climate Map (Dominant Visual Anchor) */}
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

      {/* 4. Multi-Source Evidence & Provenance Panel */}
      <EvidencePanel
        studyArea={studyArea}
        rainfallRecords={rainfallRecords}
        rainfallMeta={rainfallMeta}
        spatialUnitsCount={spatialUnitsCount}
      />

      {/* 5. Rainfall Timeline & Meteorological Measurements Table */}
      <RainfallContext
        records={rainfallRecords}
        meta={rainfallMeta}
        loading={loading}
        error={rainfallError}
        selectedDate={selectedDate}
        selectedIntervalLabelUtc={selectedIntervalLabelUtc}
        onRetry={refresh}
      />

      {/* 6. CLIMORA Evidence Workflow: Collect -> Verify -> Fuse -> Update -> Predict */}
      <ClimoraWorkflow />

      {/* 7. Explainability & Epistemic Uncertainty Matrix */}
      <ExplainabilityMatrix />

      {/* 8. Persistent Scientific Disclosures */}
      <LimitationsPanel />
    </div>
  );
};

export default OverviewPage;

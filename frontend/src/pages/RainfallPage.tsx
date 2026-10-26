import React from 'react';
import { HistoricalTimeSelector } from '../components/dashboard/HistoricalTimeSelector';
import { RainfallContext } from '../components/dashboard/RainfallContext';
import { AlertBanner } from '../components/common/AlertBanner';
import type { DashboardDataState } from '../hooks/useDashboardData';

export const RainfallPage: React.FC<DashboardDataState> = ({
  rainfallRecords,
  rainfallMeta,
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
  togglePlay
}) => {
  const isSynthetic =
    selectedOrigin === 'synthetic' ||
    rainfallMeta?.provenanceStatus === 'unverified_synthetic_fixture' ||
    rainfallRecords.some((r) => r.dataOrigin === 'synthetic' || r.dataOrigin === 'fixture');

  return (
    <div className="dashboard-grid">
      {isSynthetic ? (
        <AlertBanner type="warning" title="Illustrative Test Data Notice">
          Environmental rainfall data displayed on this page is derived from a synthetic test fixture modeled after
          the NASA GPM IMERG specification. It is intended strictly for pipeline verification and must not be used for operational decision-making.
        </AlertBanner>
      ) : (
        <AlertBanner type="info" title="NASA GPM IMERG Final Run (V07B) Satellite Precipitation Estimates">
          Precipitation estimates ingested directly from authentic NASA Earthdata HDF5 granules (V07B Final Run) for 22–26 July 2024. Represents regional meteorological background context (~10 km resolution). It is satellite-estimated precipitation, NOT independently verified ground observation, and does NOT confirm localized street-level flooding or ground-truth runoff.
        </AlertBanner>
      )}

      {/* Historical Time Selector */}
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

      <RainfallContext
        records={rainfallRecords}
        meta={rainfallMeta}
        loading={loading}
        error={rainfallError}
        selectedDate={selectedDate}
        selectedIntervalLabelUtc={selectedIntervalLabelUtc}
        onRetry={refresh}
      />
    </div>
  );
};

export default RainfallPage;

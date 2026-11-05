import React, { useState } from 'react';
import { CitizenObservationPanel } from '../components/dashboard/CitizenObservationPanel';
import { ObservationsFeed } from '../components/dashboard/ObservationsFeed';
import { LiveWeatherWidget } from '../components/dashboard/LiveWeatherWidget';
import type { ObservationItem } from '../api/types';

export const ObservationsPage: React.FC = () => {
  const [refreshCounter, setRefreshCounter] = useState<number>(0);

  const handleObservationCreated = (_obs: ObservationItem) => {
    setRefreshCounter((prev) => prev + 1);
  };

  return (
    <div className="dashboard-grid">
      {/* 1. Live Weather Context for Field Reporters */}
      <LiveWeatherWidget />

      {/* 2. Interactive Citizen Observation & Photo Upload Intake */}
      <CitizenObservationPanel onObservationCreated={handleObservationCreated} />

      {/* 3. Live Verified Ground Observations Feed */}
      <ObservationsFeed refreshTrigger={refreshCounter} />
    </div>
  );
};

export default ObservationsPage;


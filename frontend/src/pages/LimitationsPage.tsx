import React from 'react';
import { LimitationsPanel } from '../components/dashboard/LimitationsPanel';
import { CapabilitiesDeck } from '../components/dashboard/CapabilitiesDeck';

export const LimitationsPage: React.FC = () => {
  return (
    <div className="dashboard-grid">
      <LimitationsPanel />
      <CapabilitiesDeck />
    </div>
  );
};

export default LimitationsPage;

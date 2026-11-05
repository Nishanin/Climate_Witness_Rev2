import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppHeader } from './components/layout/AppHeader';
import { AppNav } from './components/layout/AppNav';
import { OverviewPage } from './pages/OverviewPage';
import { MapPage } from './pages/MapPage';
import { RainfallPage } from './pages/RainfallPage';
import { LimitationsPage } from './pages/LimitationsPage';
import { ReportModal } from './components/reporting/ReportModal';
import { useDashboardData } from './hooks/useDashboardData';

export const AppContent: React.FC = () => {
  const dashboardData = useDashboardData();

  return (
    <div className="app-container">
      {/* 1. Header with Global Status Pill, Refresh, and Citizen Report CTA */}
      <AppHeader
        health={dashboardData.health}
        readiness={dashboardData.readiness}
        loading={dashboardData.loading}
        onRefresh={dashboardData.refresh}
        onOpenReportModal={dashboardData.openReportModal}
      />

      {/* 2. Primary Navigation */}
      <AppNav />

      {/* 3. Main Content Region */}
      <main className="main-content" id="main-content">
        <Routes>
          <Route path="/" element={<OverviewPage {...dashboardData} />} />
          <Route path="/map" element={<MapPage {...dashboardData} />} />
          <Route path="/rainfall" element={<RainfallPage {...dashboardData} />} />
          <Route path="/limitations" element={<LimitationsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* 4. Citizen Observation Reporting Modal (Milestone 3A) */}
      <ReportModal
        isOpen={dashboardData.isReportModalOpen}
        boundaryGeoJson={dashboardData.boundaryGeoJson}
        onClose={dashboardData.closeReportModal}
        onObservationSubmitted={(obs) => {
          dashboardData.addObservation(obs);
          dashboardData.closeReportModal();
        }}
      />

      {/* 4. Footer */}
      <footer
        style={{
          backgroundColor: '#ffffff',
          borderTop: '1px solid var(--color-border)',
          padding: '1rem 1.5rem',
          textAlign: 'center',
          fontSize: '0.75rem',
          color: 'var(--color-text-muted)'
        }}
        role="contentinfo"
      >
        <div style={{ maxWidth: '1440px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <strong>Climate Witness (Rev 2)</strong> &bull; Uncertainty-Aware Urban Flood Situational Awareness (Pune Municipal Corporation)
          </div>
          <div>
            Research prototype &bull; Historical 15-ward provisional core scope &bull; No predictive flood depth claims
          </div>
        </div>
      </footer>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
};

export default App;

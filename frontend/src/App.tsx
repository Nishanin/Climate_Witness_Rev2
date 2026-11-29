import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { AppHeader } from './components/layout/AppHeader';
import { AppNav } from './components/layout/AppNav';
import { AboutDataModal } from './components/common/AboutDataModal';
import { PwaUpdateNotification } from './components/common/PwaUpdateNotification';
import { OfflineBanner } from './components/common/OfflineBanner';
import { useDashboardData } from './hooks/useDashboardData';

const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const CitizenPortalPage = lazy(() => import('./pages/CitizenPortalPage').then((m) => ({ default: m.CitizenPortalPage })));
const MapPage = lazy(() => import('./pages/MapPage').then((m) => ({ default: m.MapPage })));
const ReportIncidentPage = lazy(() => import('./pages/ReportIncidentPage').then((m) => ({ default: m.ReportIncidentPage })));
const WeatherRainfallPage = lazy(() => import('./pages/WeatherRainfallPage').then((m) => ({ default: m.WeatherRainfallPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ReportModal = lazy(() => import('./components/reporting/ReportModal').then((m) => ({ default: m.ReportModal })));
const OfflineQueueModal = lazy(() => import('./components/reporting/OfflineQueueModal').then((m) => ({ default: m.OfflineQueueModal })));

export const AppContent: React.FC = () => {
  const dashboardData = useDashboardData();
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showQueueModal, setShowQueueModal] = useState(false);

  return (
    <div className="app-container">
      {/* 0. Offline / Foreground Synchronization Banner */}
      <OfflineBanner onOpenQueue={() => setShowQueueModal(true)} />

      {/* 1. Sleek Public Header with Navigation, Quick Report, and Diagnostics */}
      <AppHeader
        health={dashboardData.health}
        readiness={dashboardData.readiness}
        healthError={dashboardData.healthError}
        readinessError={dashboardData.readinessError}
        loading={dashboardData.loading}
        onRefresh={dashboardData.refresh}
        onOpenReportModal={dashboardData.openReportModal}
        onOpenQueueModal={() => setShowQueueModal(true)}
      />

      {/* 2. Primary 5-Tab Navigation */}
      <AppNav />

      {/* 3. Main Content Viewport */}
      <main className="main-content" id="main-content">
        <Suspense
          fallback={
            <div
              role="status"
              style={{
                padding: '2rem 1rem',
                textAlign: 'center',
                color: 'var(--color-text-secondary)',
                fontSize: '0.9rem'
              }}
            >
              Loading CLIMORA view...
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<OverviewPage {...dashboardData} />} />
            <Route path="/citizen" element={<CitizenPortalPage onOpenQueueModal={() => setShowQueueModal(true)} />} />
            <Route path="/map" element={<MapPage {...dashboardData} />} />
            <Route path="/report" element={<ReportIncidentPage />} />
            <Route path="/observations" element={<ReportIncidentPage />} />
            <Route path="/weather" element={<WeatherRainfallPage {...dashboardData} />} />
            <Route path="/rainfall" element={<WeatherRainfallPage {...dashboardData} />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/limitations" element={<AboutPage />} />
          </Routes>
        </Suspense>
      </main>

      {/* 4. Citizen Observation Reporting Modal (Preserved from Surabhi's Milestone 3A Integration) */}
      {dashboardData.isReportModalOpen && (
        <Suspense fallback={null}>
          <ReportModal
            isOpen={dashboardData.isReportModalOpen}
            boundaryGeoJson={dashboardData.boundaryGeoJson}
            onClose={dashboardData.closeReportModal}
            onObservationSubmitted={(obs) => {
              dashboardData.addObservation(obs);
              dashboardData.closeReportModal();
            }}
          />
        </Suspense>
      )}

      {/* 5. About Data & Limitations Modal */}
      <AboutDataModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} />

      {/* 6. PWA Update Notification Banner */}
      <PwaUpdateNotification />

      {/* 7. Offline Queue Modal */}
      {showQueueModal && (
        <Suspense fallback={null}>
          <OfflineQueueModal isOpen={showQueueModal} onClose={() => setShowQueueModal(false)} />
        </Suspense>
      )}

      {/* 8. Sleek Dark Footer */}
      <footer className="app-footer" role="contentinfo">
        <div className="footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span>
              <strong>CLIMORA</strong> &bull; Pune Municipal Corporation Climate Intelligence
            </span>
            <span style={{ color: 'var(--color-text-muted)' }}>&bull;</span>
            <button
              onClick={() => setShowAboutModal(true)}
              style={{
                background: 'none',
                border: 'none',
                color: '#38BDF8',
                cursor: 'pointer',
                fontSize: '0.75rem',
                padding: 0,
                textDecoration: 'underline'
              }}
            >
              Data Sources & Boundaries
            </button>
            <span style={{ color: 'var(--color-text-muted)' }}>&bull;</span>
            <Link to="/about" style={{ color: '#94A3B8', fontSize: '0.75rem', textDecoration: 'none' }}>
              About Platform
            </Link>
          </div>
          <div style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }}>
            Civic Climate Platform &bull; NASA GPM IMERG &bull; Open-Meteo &bull; OpenStreetMap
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

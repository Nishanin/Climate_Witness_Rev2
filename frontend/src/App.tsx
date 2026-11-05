import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import { AppHeader } from './components/layout/AppHeader';
import { AppNav } from './components/layout/AppNav';
import { OverviewPage } from './pages/OverviewPage';
import { MapPage } from './pages/MapPage';
import { ReportIncidentPage } from './pages/ReportIncidentPage';
import { AlertsPage } from './pages/AlertsPage';
import { AboutPage } from './pages/AboutPage';
import { WeatherRainfallPage } from './pages/WeatherRainfallPage';
import { AboutDataModal } from './components/common/AboutDataModal';
import { useDashboardData } from './hooks/useDashboardData';

export const AppContent: React.FC = () => {
  const dashboardData = useDashboardData();
  const [showAboutModal, setShowAboutModal] = useState(false);

  return (
    <div className="app-container">
      {/* 1. Sleek Public Header without internal diagnostic noise */}
      <AppHeader
        health={dashboardData.health}
        readiness={dashboardData.readiness}
        healthError={dashboardData.healthError}
        readinessError={dashboardData.readinessError}
        loading={dashboardData.loading}
        onRefresh={dashboardData.refresh}
      />

      {/* 2. Primary 5-Tab Navigation */}
      <AppNav />

      {/* 3. Main Content Viewport */}
      <main className="main-content" id="main-content">
        <Routes>
          <Route path="/" element={<OverviewPage {...dashboardData} />} />
          <Route path="/map" element={<MapPage {...dashboardData} />} />
          <Route path="/report" element={<ReportIncidentPage />} />
          <Route path="/observations" element={<ReportIncidentPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/limitations" element={<AboutPage />} />
          <Route path="/weather" element={<WeatherRainfallPage {...dashboardData} />} />
          <Route path="/rainfall" element={<WeatherRainfallPage {...dashboardData} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* About Data & Limitations Modal */}
      <AboutDataModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} />

      {/* 4. Sleek Dark Footer */}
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

import React from 'react';
import { NavLink } from 'react-router-dom';
import { Home, Map, AlertTriangle, Bell, Info, Smartphone } from 'lucide-react';

export const AppNav: React.FC = () => {
  return (
    <nav className="app-nav" aria-label="Main application navigation">
      <div className="nav-inner-container">
        <NavLink
          to="/"
          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          end
          aria-label="Home — Situation Overview"
          title="CLIMORA Home Overview"
        >
          <Home size={16} aria-hidden="true" />
          <span>Home</span>
        </NavLink>

        <NavLink
          to="/citizen"
          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          aria-label="Citizen Portal — Mobile PWA Hub"
          title="CLIMORA Citizen Portal"
        >
          <Smartphone size={16} aria-hidden="true" />
          <span>Citizen PWA</span>
        </NavLink>

        <NavLink
          to="/map"
          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          aria-label="Risk Map — Geospatial Climate Map"
          title="CLIMORA Risk Map"
        >
          <Map size={16} aria-hidden="true" />
          <span>Risk Map</span>
        </NavLink>

        <NavLink
          to="/report"
          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          aria-label="Report an Incident — Citizen Field Intake"
          title="Report an Incident"
        >
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Report an Incident</span>
        </NavLink>

        <NavLink
          to="/alerts"
          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          aria-label="Alerts & Updates — Rainfall Timeline & Provenance"
          title="Climate Alerts and Community Updates"
        >
          <Bell size={16} aria-hidden="true" />
          <span>Alerts & Updates</span>
        </NavLink>

        <NavLink
          to="/about"
          className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          aria-label="About CLIMORA — Evidence & Scientific Disclosures"
          title="About the Platform and Data Limitations"
        >
          <Info size={16} aria-hidden="true" />
          <span>About CLIMORA</span>
        </NavLink>
      </div>
    </nav>
  );
};

export default AppNav;

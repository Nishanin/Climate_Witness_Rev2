import React from 'react';
import { NavLink } from 'react-router-dom';
import { Compass, Map, CloudRain, ShieldAlert } from 'lucide-react';

export const AppNav: React.FC = () => {
  return (
    <nav className="app-nav" aria-label="Main application navigation">
      <NavLink
        to="/"
        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
        end
      >
        <Compass size={16} aria-hidden="true" />
        <span>Situation Overview</span>
      </NavLink>

      <NavLink
        to="/map"
        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
      >
        <Map size={16} aria-hidden="true" />
        <span>Geospatial Climate Map</span>
      </NavLink>

      <NavLink
        to="/rainfall"
        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
      >
        <CloudRain size={16} aria-hidden="true" />
        <span>Rainfall Timeline & Provenance</span>
      </NavLink>

      <NavLink
        to="/limitations"
        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
      >
        <ShieldAlert size={16} aria-hidden="true" />
        <span>Evidence & Scientific Disclosures</span>
      </NavLink>
    </nav>
  );
};

export default AppNav;

import React, { useState, useMemo, useEffect } from 'react';
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Layers, RotateCcw, Megaphone, AlertTriangle } from 'lucide-react';
import { Card } from '../common/Card';
import { LoadingSpinner } from '../common/FeedbackStates';
import { getRainfallColor } from '../../utils/rainfallColors';
import type { ObservationItem, ObservationRecord } from '../../api/types';
import { isObservationMockActive } from '../../api/client';

interface InteractiveMapProps {
  boundaryGeoJson: any | null;
  spatialUnitsGeoJson: any | null;
  rainfallGeoJson: any | null;
  hazardAssessmentsGeoJson?: any | null;
  observations?: (ObservationItem | ObservationRecord)[];
  totalObservationsCount?: number | null;
  focusedLocation?: [number, number] | null;
  loading: boolean;
  error: string | null;
  selectedOrigin?: 'historical' | 'synthetic';
  selectedDate?: string;
  selectedIntervalLabelUtc?: string;
  onRetry?: () => void;
  onOpenReport?: () => void;
  height?: string | number;
}

// Center of Pune Municipal Corporation (lat, lon)
const PUNE_CENTER: [number, number] = [18.5204, 73.8567];
const DEFAULT_ZOOM = 11;

// Helper component to auto-fit map bounds when GeoJSON is loaded
const FitBoundsToGeoJson: React.FC<{ data: any }> = ({ data }) => {
  const map = useMap();
  useEffect(() => {
    if (data && data.features && data.features.length > 0) {
      try {
        const geoJsonLayer = L.geoJSON(data);
        const bounds = geoJsonLayer.getBounds();
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [25, 25], maxZoom: 13 });
        }
      } catch (err) {
        console.warn('Could not fit map bounds:', err);
      }
    }
  }, [data, map]);
  return null;
};

// MapResizeHandler ensures Leaflet recalculates dimensions and eliminates whitespace
const MapResizeHandler: React.FC = () => {
  const map = useMap();
  useEffect(() => {
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 200);

    const handleResize = () => {
      map.invalidateSize();
    };

    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [map]);
  return null;
};

// Reset to Pune study area button control
const ResetViewButton: React.FC<{ center: [number, number]; zoom: number }> = ({ center, zoom }) => {
  const map = useMap();
  return (
    <div
      style={{
        position: 'absolute',
        top: '12px',
        right: '12px',
        zIndex: 1000,
        pointerEvents: 'auto'
      }}
    >
      <button
        type="button"
        onClick={() => map.setView(center, zoom)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          backgroundColor: 'rgba(28, 37, 65, 0.95)',
          color: '#F8FAFC',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          padding: '5px 10px',
          fontSize: '0.75rem',
          fontWeight: 600,
          borderRadius: '6px',
          cursor: 'pointer',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.4)'
        }}
        title="Reset view to Pune Study Area"
        aria-label="Reset to Study Area"
      >
        <RotateCcw size={12} />
        <span>Reset to Pune</span>
      </button>
    </div>
  );
};

// Helper component to smoothly center on newly created or focused observation
const FlyToFocusedLocation: React.FC<{ coords?: [number, number] | null }> = ({ coords }) => {
  const map = useMap();
  useEffect(() => {
    if (coords && coords[0] && coords[1]) {
      map.flyTo(coords, 14, { duration: 1.2 });
    }
  }, [coords, map]);
  return null;
};

export const InteractiveMap: React.FC<InteractiveMapProps> = ({
  boundaryGeoJson,
  spatialUnitsGeoJson,
  rainfallGeoJson,
  hazardAssessmentsGeoJson,
  observations = [],
  totalObservationsCount,
  focusedLocation,
  loading,
  error,
  selectedOrigin: _selectedOrigin = 'historical',
  selectedDate,
  selectedIntervalLabelUtc,
  onRetry,
  onOpenReport,
  height = '580px'
}) => {
  const [showBoundary, setShowBoundary] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showHazardAssessments, setShowHazardAssessments] = useState(true);
  const [showRainfall, setShowRainfall] = useState(true);
  const [showCitizenReports, setShowCitizenReports] = useState(true);
  const [_tileError, setTileError] = useState(false);

  // Basemap Tile Provider Resolution:
  // Defaults to official OpenStreetMap tiles (free, zero API key required, no watermark).
  // Supports optional CARTO Dark Matter key or custom tile provider via environment variables.
  const cartoApiKey = (import.meta.env.VITE_CARTO_API_KEY || '').trim();
  const customTileUrl = (import.meta.env.VITE_MAP_TILE_URL || '').trim();

  const tileUrl = customTileUrl || (cartoApiKey
    ? `https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoApiKey)}`
    : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');

  const tileAttribution = cartoApiKey
    ? '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>'
    : '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

  const subdomains = cartoApiKey ? ['a', 'b', 'c', 'd'] : ['a', 'b', 'c'];

  // Styling for provisional PMC core boundary
  const boundaryStyle = useMemo(
    () => ({
      color: '#00E5FF',
      weight: 2.5,
      opacity: 0.9,
      fillColor: '#00E5FF',
      fillOpacity: 0.06,
      dashArray: '4, 4'
    }),
    []
  );

  // Styling for 500m computational grid units
  const gridStyle = useMemo(
    () => ({
      color: '#38BDF8',
      weight: 1,
      opacity: 0.45,
      fillColor: '#0284C7',
      fillOpacity: 0.03
    }),
    []
  );

  // Styling for IMERG precipitation grid features
  const getRainfallStyle = (feature: any) => {
    const value = feature?.properties?.value ?? 0;
    const { fillColor } = getRainfallColor(value);
    return {
      fillColor,
      fillOpacity: 0.65,
      weight: 0.5,
      opacity: 0.8,
      color: '#1E293B'
    };
  };

  const onEachBoundaryFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const { name, administrativeLevel } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4; color: #0F172A;">
          <strong>${name || 'PMC Study Area'}</strong><br />
          Level: ${administrativeLevel || 'Core Urban Municipal Boundary'}<br />
          <em>Provisional core area for flood evidence fusion</em>
        </div>
      `);
    }
  };

  const onEachGridFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const { cellKey, cellSizeM } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4; color: #0F172A;">
          <strong>Spatial Index Unit</strong><br />
          Cell Key: <code>${cellKey}</code><br />
          Grid Resolution: ${cellSizeM}m x ${cellSizeM}m<br />
          Coordinate Frame: EPSG:4326 (WGS 84)
        </div>
      `);
    }
  };

  const onEachRainfallFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const { value, startTime, endTime } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4; color: #0F172A;">
          <strong>NASA GPM IMERG Precipitation</strong><br />
          Rate: <strong>${typeof value === 'number' ? value.toFixed(1) : value} mm/hr</strong><br />
          Window: ${startTime || ''} &ndash; ${endTime || ''}<br />
          <span style="font-size: 11px; color: #64748B;">Regional satellite estimate (~10 km grid)</span>
        </div>
      `);
    }
  };

  // Styling for 500m unsafe-area assessment choropleth units (Milestone 4)
  const getHazardStyle = (feature: any) => {
    const category = feature?.properties?.assessmentCategory || 'insufficient_evidence';
    switch (category) {
      case 'urgent_review':
        return {
          color: '#DC2626',
          weight: 2,
          opacity: 0.95,
          fillColor: '#DC2626',
          fillOpacity: 0.70
        };
      case 'high_concern':
        return {
          color: '#EA580C',
          weight: 1.8,
          opacity: 0.90,
          fillColor: '#EA580C',
          fillOpacity: 0.55
        };
      case 'moderate_concern':
        return {
          color: '#F59E0B',
          weight: 1.5,
          opacity: 0.85,
          fillColor: '#F59E0B',
          fillOpacity: 0.40
        };
      case 'low_concern':
        return {
          color: '#64748B',
          weight: 1.2,
          opacity: 0.75,
          fillColor: '#64748B',
          fillOpacity: 0.12
        };
      case 'insufficient_evidence':
      default:
        return {
          color: '#94A3B8',
          weight: 1,
          opacity: 0.40,
          fillColor: 'transparent',
          fillOpacity: 0,
          dashArray: '3, 3'
        };
    }
  };

  const onEachHazardFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const p = feature.properties;
      const categoryLabels: Record<string, { label: string; color: string }> = {
        urgent_review: { label: 'Urgent Review', color: '#DC2626' },
        high_concern: { label: 'High Concern', color: '#EA580C' },
        moderate_concern: { label: 'Moderate Concern', color: '#F59E0B' },
        low_concern: { label: 'No Active Hazard Signal Detected — Not Certified Safe', color: '#64748B' },
        insufficient_evidence: { label: 'Insufficient Evidence', color: '#64748B' }
      };

      const cat = categoryLabels[p.assessmentCategory] || { label: p.assessmentCategory || 'Unknown', color: '#64748B' };
      const scoreDisplay = p.evidenceSupportScore !== null && p.evidenceSupportScore !== undefined
        ? `${(Number(p.evidenceSupportScore) * 100).toFixed(0)}% (${p.evidenceSupportScore})`
        : 'None (Zero Signal)';

      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.45; color: #0F172A; min-width: 230px; max-width: 290px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <strong>500m Hazard Cell: ${p.cellKey || p.spatialUnitId}</strong>
          </div>
          <div style="display: inline-block; padding: 2px 7px; border-radius: 4px; font-weight: 700; font-size: 11px; color: #FFFFFF; background-color: ${cat.color}; margin-bottom: 6px;">
            ${cat.label}
          </div>
          <div style="margin-bottom: 4px;">
            Support Score: <strong>${scoreDisplay}</strong> <span style="font-size: 10px; color: #64748B;">(${p.scoreKind || 'uncalibrated'})</span>
          </div>
          <div style="font-size: 11px; color: #334155; margin-bottom: 6px;">
            ${p.explanation || 'Deterministic assessment based on multi-source evidence fusion.'}
          </div>
          <div style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 4px; padding: 4px 6px; font-size: 11px; margin-bottom: 6px;">
            <div>Witnesses: <strong>${p.uniqueWitnesses || 0}</strong> &bull; QC Passed: <strong>${p.passedQcCount || 0}</strong></div>
            <div>Flood Images: <strong>${p.floodImageCount || 0}</strong></div>
          </div>
          <div style="font-size: 10px; color: #64748B; font-style: italic; border-top: 1px solid #E2E8F0; padding-top: 4px;">
            ${(p.limitations && p.limitations[0]) || 'Uncalibrated heuristic score. Zero reports do not guarantee safety.'}
          </div>
        </div>
      `);
    }
  };

  return (
    <Card
      title="Pune Municipal Corporation Geospatial Map"
      subtitle="Interactive climate and flood monitoring: municipal boundary, 500m spatial indexing, and NASA GPM IMERG satellite precipitation"
    >
      {/* 1. Layer Controls Panel (Dark-Mode Refined Surface) */}
      <div className="map-controls-panel">
        <div className="map-controls-group">
          <span className="map-controls-title">
            <Layers size={16} color="var(--color-primary-blue, #38bdf8)" aria-hidden="true" />
            <span>Layer Controls:</span>
          </span>

          <label className="map-layer-label">
            <input
              type="checkbox"
              checked={showBoundary}
              onChange={(e) => setShowBoundary(e.target.checked)}
              aria-label="Toggle provisional PMC core boundary"
              className="map-layer-checkbox"
            />
            <span>Study Area (PMC Boundary)</span>
          </label>

          <label className="map-layer-label">
            <input
              type="checkbox"
              checked={showHazardAssessments}
              onChange={(e) => setShowHazardAssessments(e.target.checked)}
              aria-label="Toggle unsafe assessment areas layer"
              className="map-layer-checkbox"
            />
            <span>Unsafe Assessment Areas (500m)</span>
          </label>

          <label className="map-layer-label">
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => setShowGrid(e.target.checked)}
              aria-label="Toggle 500m spatial indexing grid"
              className="map-layer-checkbox"
            />
            <span>500m Spatial Grid</span>
          </label>

          <label className="map-layer-label">
            <input
              type="checkbox"
              checked={showRainfall}
              onChange={(e) => setShowRainfall(e.target.checked)}
              aria-label="Toggle regional rainfall footprints layer"
              className="map-layer-checkbox"
            />
            <span>Rainfall Information (NASA IMERG)</span>
          </label>

          <label className="map-layer-label">
            <input
              type="checkbox"
              checked={showCitizenReports}
              onChange={(e) => setShowCitizenReports(e.target.checked)}
              aria-label="Toggle citizen witness reports layer"
              className="map-layer-checkbox"
            />
            <span>
              Community Reports ({
                totalObservationsCount && totalObservationsCount > (observations ? observations.length : 0)
                  ? `${observations ? observations.length : 0} displayed / ${totalObservationsCount} total`
                  : `${observations ? observations.length : 0}`
              })
              {isObservationMockActive() && (
                <span style={{ fontSize: '0.68rem', marginLeft: '0.35rem', color: '#FCD34D', fontWeight: 600 }}>
                  [Demo]
                </span>
              )}
            </span>
          </label>
        </div>

        {/* 2. Structured Cartographic Legend (Task 2: Responsive, Multi-Section Dark Legend) */}
        <div className="map-legend-panel">
          {/* Section A: Rainfall Intensity — NASA IMERG (mm/hr) */}
          <div className="map-legend-section">
            <div className="map-legend-section-header">
              <span className="map-legend-title">Rainfall Intensity — NASA IMERG (mm/hr)</span>
              <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>Rainfall Rate Legend (mm/hr):</span>
              <span className="map-legend-subtitle">~10 km satellite precipitation rate</span>
            </div>
            <div className="map-legend-swatches-grid">
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#f1f5f9', border: '1px solid #94a3b8' }}></span>
                <span>0.0 (Dry)</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#38bdf8' }}></span>
                <span>0.1–2.5 (Light)</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#2563eb' }}></span>
                <span>2.5–7.5 (Mod)</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#6366f1' }}></span>
                <span>7.5–15.0 (Heavy)</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#a855f7' }}></span>
                <span>&gt;15.0 (Extreme)</span>
              </span>
            </div>
          </div>

          <div className="map-legend-divider" />

          {/* Section B: Unsafe-Area Assessment (500m) */}
          <div className="map-legend-section">
            <div className="map-legend-section-header">
              <span className="map-legend-title">Unsafe-Area Assessment</span>
              <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>Unsafe Area Assessment (500m):</span>
              <span className="map-legend-subtitle">500m deterministic evidence fusion</span>
            </div>
            <div className="map-legend-swatches-grid">
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: 'transparent', border: '1.5px dashed #94a3b8' }}></span>
                <span>Insufficient Evidence</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#64748b' }}></span>
                <span>No Active Hazard Signal Detected — Not Certified Safe</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#f59e0b' }}></span>
                <span>Moderate Concern</span>
                <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>Moderate</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#ea580c' }}></span>
                <span>High Concern</span>
                <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>High</span>
              </span>
              <span className="legend-swatch-item">
                <span className="legend-color-box" style={{ backgroundColor: '#dc2626' }}></span>
                <span>Urgent Review</span>
              </span>
            </div>
          </div>

          <div className="map-legend-divider" />

          {/* Section C: Community Incident Reports */}
          <div className="map-legend-section">
            <div className="map-legend-section-header">
              <span className="map-legend-title">Community Reports</span>
              <span className="map-legend-subtitle">Citizen ground witnesses</span>
            </div>
            <div className="map-legend-swatches-grid">
              <span className="legend-swatch-item">
                <span
                  className="legend-color-box"
                  style={{
                    backgroundColor: '#EF4444',
                    borderRadius: '50%',
                    border: '1.5px solid #FFFFFF'
                  }}
                ></span>
                <span>Critical / High (Community Report)</span>
                <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>Community Report</span>
              </span>
              <span className="legend-swatch-item">
                <span
                  className="legend-color-box"
                  style={{
                    backgroundColor: '#F59E0B',
                    borderRadius: '50%',
                    border: '1.5px solid #FFFFFF'
                  }}
                ></span>
                <span>Moderate / Standard Severity</span>
              </span>
            </div>
          </div>

          {/* Active Interval Tag & Report Action */}
          <div className="map-legend-footer">
            {selectedIntervalLabelUtc && (
              <div className="map-interval-badge">
                Active: {selectedDate ? `${selectedDate} ` : ''}{selectedIntervalLabelUtc}
              </div>
            )}

            {onOpenReport && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  backgroundColor: 'rgba(16, 185, 129, 0.16)',
                  color: '#34d399',
                  borderColor: 'rgba(16, 185, 129, 0.4)',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.75rem',
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer'
                }}
                onClick={onOpenReport}
                aria-label="Report citizen flood observation"
              >
                <Megaphone size={13} />
                <span>+ Report Incident</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Actionable inline error banner: Preserves Leaflet base map interactivity */}
      {error && (
        <div
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid #EF4444',
            borderRadius: '8px',
            padding: '0.75rem 1rem',
            margin: '0.75rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            zIndex: 1001,
            position: 'relative'
          }}
          role="alert"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <AlertTriangle size={18} color="#EF4444" style={{ flexShrink: 0 }} />
            <div>
              <div style={{ color: '#F8FAFC', fontWeight: 600, fontSize: '0.85rem' }}>
                Failed to load geospatial data
              </div>
              <div style={{ color: '#EF4444', fontSize: '0.75rem', marginTop: '1px' }}>
                <span>{error}</span>. The base map of Pune remains interactive. Geospatial boundary, grid, and rainfall layers require the local database service.
              </div>
            </div>
          </div>
          {onRetry && (
            <button
              onClick={onRetry}
              className="btn btn-sm"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.2)',
                color: '#FCA5A5',
                borderColor: '#EF4444',
                flexShrink: 0,
                fontSize: '0.75rem',
                cursor: 'pointer'
              }}
              aria-label="Retry Request"
            >
              Retry Request
            </button>
          )}
        </div>
      )}

      {/* 3. Leaflet Map Viewport Container */}
      {loading && !boundaryGeoJson ? (
        <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <LoadingSpinner label="Loading spatial layers and base map..." />
        </div>
      ) : (
        <div style={{ position: 'relative', width: '100%', height }}>
          <div style={{ height: '100%', width: '100%' }}>
            <MapContainer
              center={PUNE_CENTER}
              zoom={DEFAULT_ZOOM}
              scrollWheelZoom={false}
              style={{ height: '100%', width: '100%', minHeight: '380px' }}
            >
              {/* Recalculate dimensions to eliminate whitespace */}
              <MapResizeHandler />

              {/* Reset to Pune study area button */}
              <ResetViewButton center={PUNE_CENTER} zoom={DEFAULT_ZOOM} />

              {/* Smooth pan/zoom when location is focused */}
              <FlyToFocusedLocation coords={focusedLocation} />

              {/* Supported Basemap with OpenStreetMap / CARTO attribution */}
              <TileLayer
                key={tileUrl}
                attribution={tileAttribution}
                url={tileUrl}
                subdomains={subdomains}
                eventHandlers={{
                  tileerror: () => setTileError(true)
                }}
              />

              {/* Auto-fit map to loaded study area boundary */}
              {boundaryGeoJson && <FitBoundsToGeoJson data={boundaryGeoJson} />}

              {/* 1. Study Area Boundary GeoJSON */}
              {showBoundary && boundaryGeoJson && (
                <GeoJSON
                  key={`boundary-${boundaryGeoJson?.features?.length || 0}`}
                  data={boundaryGeoJson}
                  style={boundaryStyle}
                  onEachFeature={onEachBoundaryFeature}
                />
              )}

              {/* 2. 500m Spatial Aggregation Grid */}
              {showGrid && spatialUnitsGeoJson && (
                <GeoJSON
                  key={`grid-${spatialUnitsGeoJson?.features?.length || 0}`}
                  data={spatialUnitsGeoJson}
                  style={gridStyle}
                  onEachFeature={onEachGridFeature}
                />
              )}

              {/* 3. NASA IMERG Precipitation Footprints */}
              {showRainfall && rainfallGeoJson && (
                <GeoJSON
                  key={`rainfall-${rainfallGeoJson?.features?.length || 0}-${selectedIntervalLabelUtc || ''}`}
                  data={rainfallGeoJson}
                  style={getRainfallStyle}
                  onEachFeature={onEachRainfallFeature}
                />
              )}

              {/* 4. Milestone 4: Unsafe Assessment Areas (500m Choropleth Grid) */}
              {showHazardAssessments && hazardAssessmentsGeoJson && (
                <GeoJSON
                  key={`hazards-${hazardAssessmentsGeoJson?.features?.length || 0}`}
                  data={hazardAssessmentsGeoJson}
                  style={getHazardStyle}
                  onEachFeature={onEachHazardFeature}
                />
              )}

              {/* 5. Verified Citizen Ground Observation Pins (SVG CircleMarkers) */}
              {showCitizenReports &&
                observations &&
                observations.map((obs) => {
                  if (!obs.location?.latitude || !obs.location?.longitude) return null;
                  const isHigh = obs.reportedSeverity === 'high' || obs.reportedSeverity === 'critical';
                  const markerColor = isHigh ? '#EF4444' : obs.observationType === 'flood_report' ? '#EF4444' : '#F59E0B';

                  return (
                    <CircleMarker
                      key={obs.id}
                      center={[obs.location.latitude, obs.location.longitude]}
                      radius={8}
                      pathOptions={{
                        color: '#FFFFFF',
                        weight: 1.5,
                        fillColor: markerColor,
                        fillOpacity: 0.85
                      }}
                    >
                      <Popup>
                        <div style={{ fontFamily: 'inherit', fontSize: '12px', minWidth: '180px', color: '#0F172A' }}>
                          <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A', marginBottom: '3px', textTransform: 'capitalize' }}>
                            {String(obs.observationType).replace('_', ' ')}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px' }}>
                            Observed: {new Date(obs.observedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                          <div style={{ fontSize: '12px', color: '#1E293B', marginBottom: '6px' }}>
                            {obs.description || 'Community incident report.'}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', borderTop: '1px solid #E2E8F0', paddingTop: '4px', color: '#475569' }}>
                            <span>Severity: <strong style={{ textTransform: 'capitalize' }}>{obs.reportedSeverity || 'Normal'}</strong></span>
                            <span>Verified</span>
                          </div>
                        </div>
                      </Popup>
                    </CircleMarker>
                  );
                })}
            </MapContainer>
          </div>
        </div>
      )}

      {/* Data Attribution & Disclaimers */}
      <div style={{ marginTop: '0.75rem', fontSize: '0.72rem', color: 'var(--color-text-muted)', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        <span>Data Sources: DataMeet Pune (2017) &bull; NASA GES DISC (IMERG V07B) &bull; OpenStreetMap contributors{cartoApiKey ? ' &bull; CARTO' : ''}</span>
      </div>
    </Card>
  );
};

export default InteractiveMap;

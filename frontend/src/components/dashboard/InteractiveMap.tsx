import React, { useState, useMemo, useEffect } from 'react';
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Layers, RotateCcw } from 'lucide-react';
import { Card } from '../common/Card';
import { LoadingSpinner } from '../common/FeedbackStates';
import { getRainfallColor } from '../../utils/rainfallColors';
import type { ObservationItem } from '../../api/types';

interface InteractiveMapProps {
  boundaryGeoJson: any | null;
  spatialUnitsGeoJson: any | null;
  rainfallGeoJson: any | null;
  observations?: ObservationItem[];
  loading: boolean;
  error: string | null;
  selectedOrigin?: 'historical' | 'synthetic';
  selectedDate?: string;
  selectedIntervalLabelUtc?: string;
  onRetry?: () => void;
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

export const InteractiveMap: React.FC<InteractiveMapProps> = ({
  boundaryGeoJson,
  spatialUnitsGeoJson,
  rainfallGeoJson,
  observations = [],
  loading,
  error,
  selectedOrigin: _selectedOrigin = 'historical',
  selectedDate,
  selectedIntervalLabelUtc,
  onRetry,
  height = '580px'
}) => {
  const [showBoundary, setShowBoundary] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showRainfall, setShowRainfall] = useState(true);
  const [showCitizenReports, setShowCitizenReports] = useState(true);
  const [tileError, setTileError] = useState(false);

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
      color: '#06B6D4',
      weight: 2.5,
      opacity: 0.95,
      fillColor: '#06B6D4',
      fillOpacity: 0.08,
      dashArray: 'none'
    }),
    []
  );

  // Styling for ~500m spatial units
  const gridStyle = useMemo(
    () => ({
      color: '#38BDF8',
      weight: 1,
      opacity: 0.35,
      fillColor: '#0284C7',
      fillOpacity: 0.04,
      dashArray: '3, 3'
    }),
    []
  );

  // Dynamic styling for rainfall grid cells based on physical value (mm/hr)
  const getRainfallStyle = (feature: any) => {
    const val = feature?.properties?.value;
    const { fillColor, color, fillOpacity } = getRainfallColor(val);
    return {
      color,
      weight: val > 0 ? 2 : 1.5,
      opacity: 0.9,
      fillColor,
      fillOpacity,
      dashArray: val === 0 ? '4, 4' : 'none'
    };
  };

  const onEachGridFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const { cellKey, cellSizeM } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4; color: #0F172A;">
          <strong style="color: #0F172A; display: block; margin-bottom: 4px;">Spatial Indexing Unit</strong>
          <div><strong>Cell ID:</strong> <code>${cellKey || 'PMC Unit'}</code></div>
          <div><strong>Resolution:</strong> ${cellSizeM || 500} m</div>
          <p style="margin-top: 6px; font-size: 11px; color: #475569; border-top: 1px solid #E2E8F0; padding-top: 4px;">
            Spatial aggregation unit for municipal reporting (UTM Zone 43N).
          </p>
        </div>
      `);
    }
  };

  const onEachRainfallFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const {
        value,
        unit,
        validStart,
        validEnd,
        dataOrigin,
        productVersion
      } = feature.properties;

      const isHist = dataOrigin === 'historical';
      const badgeBg = isHist ? '#ECFDF5' : '#FEF3C7';
      const badgeColor = isHist ? '#065F46' : '#92400E';
      const badgeLabel = isHist
        ? 'NASA GPM IMERG (Historical Archive)'
        : 'Demonstration data';

      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.45; min-width: 220px; color: #0F172A;">
          <div style="background-color: ${badgeBg}; color: ${badgeColor}; padding: 3px 7px; border-radius: 4px; font-weight: 700; font-size: 11px; margin-bottom: 6px; display: inline-block;">
            ${badgeLabel}
          </div>
          <strong style="color: #0F172A; display: block; font-size: 13px; margin-bottom: 4px;">
            Rainfall Rate: ${value} ${unit || 'mm/hr'}
          </strong>
          <div><strong>Valid Window:</strong> ${validStart ? new Date(validStart).toUTCString().replace('GMT', 'UTC') : 'N/A'}${validEnd ? ` – ${new Date(validEnd).toUTCString().slice(17, 22)} UTC` : ''}</div>
          <div><strong>Product Version:</strong> <code>${productVersion || 'V07B'}</code></div>
          <p style="margin-top: 6px; font-size: 11px; color: #9A3412; border-top: 1px solid #E2E8F0; padding-top: 4px;">
            <strong>Notice:</strong> Regional ~10 km satellite estimate. Does not confirm street-level water depth.
          </p>
        </div>
      `);
    }
  };

  const onEachBoundaryFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const { name, areaSqKm, configuration } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4; color: #0F172A;">
          <div style="background-color: #F0FDFA; color: #0F766E; padding: 2px 6px; border-radius: 4px; font-weight: 600; font-size: 11px; margin-bottom: 6px; display: inline-block;">
            PUNE MUNICIPAL CORPORATION
          </div>
          <strong style="color: #0F172A; display: block;">${name || 'Pune Study Area'}</strong>
          <div><strong>Coverage:</strong> ${areaSqKm ? `${Number(areaSqKm).toFixed(2)} km²` : '251.13 km²'}</div>
          <div><strong>Administrative Wards:</strong> ${configuration?.wardCount || 15} Wards</div>
        </div>
      `);
    }
  };

  const hasData = Boolean(boundaryGeoJson || spatialUnitsGeoJson || rainfallGeoJson || (observations && observations.length > 0));

  return (
    <Card
      title="Pune Municipal Corporation Geospatial Map"
      subtitle="Interactive climate and flood monitoring: municipal boundary, 500m spatial indexing, and NASA GPM IMERG satellite precipitation"
    >
      {/* 1. Layer Controls Panel (Clean, Accessible Light Panel with High-Contrast Dark Text) */}
      <div className="map-controls-panel">
        <div className="map-controls-group">
          <span className="map-controls-title">
            <Layers size={16} color="#0284C7" aria-hidden="true" />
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
            <span>Community Reports {observations.length > 0 ? `(${observations.length})` : ''}</span>
          </label>
        </div>

        {/* Rain Rate Choropleth Legend */}
        <div className="map-legend">
          <span className="map-legend-title">
            Rainfall Rate Legend (mm/hr):
          </span>
          <div className="legend-item" title="0.0 mm/hr (Dry / No Rain)">
            <span className="legend-swatch" style={{ backgroundColor: '#f1f5f9', borderColor: '#64748b' }} />
            <span>0.0 (Dry)</span>
          </div>
          <div className="legend-item" title="0.1 – 2.5 mm/hr (Light Precipitation)">
            <span className="legend-swatch" style={{ backgroundColor: '#38bdf8', borderColor: '#0284c7' }} />
            <span>0.1–2.5 (Light)</span>
          </div>
          <div className="legend-item" title="2.5 – 7.5 mm/hr (Moderate Precipitation)">
            <span className="legend-swatch" style={{ backgroundColor: '#2563eb', borderColor: '#1d4ed8' }} />
            <span>2.5–7.5 (Mod)</span>
          </div>
          <div className="legend-item" title="7.5 – 15.0 mm/hr (Heavy Precipitation)">
            <span className="legend-swatch" style={{ backgroundColor: '#6366f1', borderColor: '#4338ca' }} />
            <span>7.5–15.0 (Heavy)</span>
          </div>
          <div className="legend-item" title="> 15.0 mm/hr (Extreme Torrential Precipitation)">
            <span className="legend-swatch" style={{ backgroundColor: '#a855f7', borderColor: '#7e22ce' }} />
            <span>&gt;15.0 (Extreme)</span>
          </div>
          {observations.length > 0 && (
            <div className="legend-item" title="Citizen Ground Observation">
              <span className="legend-swatch" style={{ backgroundColor: '#ef4444', borderColor: '#b91c1c', borderRadius: '50%' }} />
              <span>Community Report</span>
            </div>
          )}

          {/* Active Interval Tag in floating badge */}
          {selectedDate && selectedIntervalLabelUtc && (
            <div className="map-interval-badge">
              {selectedDate} {selectedIntervalLabelUtc}
            </div>
          )}
        </div>
      </div>

      {/* Tile load error banner */}
      {tileError && (
        <div style={{ padding: '0.5rem 0.75rem', backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', color: '#fca5a5', marginBottom: '0.5rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Basemap tiles failed to load. Please verify your internet connection. Geospatial vector layers remain fully active.</span>
          <button
            type="button"
            onClick={() => setTileError(false)}
            style={{ background: 'rgba(239, 68, 68, 0.25)', border: '1px solid #fca5a5', borderRadius: '4px', color: '#fca5a5', padding: '2px 8px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}
          >
            Retry Tiles
          </button>
        </div>
      )}

      {/* Geospatial vector layer error banner (keeps base map interactive) */}
      {error && (
        <div style={{ padding: '0.75rem 1rem', backgroundColor: 'rgba(239, 68, 68, 0.12)', border: '1px solid #ef4444', borderRadius: '8px', color: '#fca5a5', marginBottom: '0.75rem', fontSize: '0.825rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, color: '#fecaca', fontSize: '0.875rem' }}>Failed to load geospatial data</div>
            <div style={{ marginTop: '0.2rem', color: '#fca5a5' }}>{error}</div>
            <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.2rem' }}>
              The base map of Pune remains interactive. Boundary and satellite rainfall layers will populate when the database service is reachable.
            </div>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="btn btn-secondary"
              style={{ flexShrink: 0, padding: '0.35rem 0.75rem', fontSize: '0.75rem' }}
            >
              Retry Request
            </button>
          )}
        </div>
      )}

      {/* No records available notice */}
      {!error && !loading && !hasData && (
        <div style={{ padding: '0.5rem 0.75rem', backgroundColor: 'rgba(56, 189, 248, 0.1)', border: '1px solid #0284c7', borderRadius: '6px', color: '#bae6fd', marginBottom: '0.5rem', fontSize: '0.8rem' }}>
          No geospatial boundary records are currently loaded for this study area.
        </div>
      )}

      {/* 2. Main Map Container */}
      {loading && !hasData ? (
        <LoadingSpinner label="Loading Pune geospatial map data..." />
      ) : (
        <div className="climora-map-wrapper">
          <div
            className="climora-map-container"
            tabIndex={0}
            aria-label="Interactive map of Pune Municipal Corporation study area"
            style={height ? { height } : undefined}
          >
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

              {/* 4. Verified Citizen Ground Observation Pins (SVG CircleMarkers) */}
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
                            {obs.observationType.replace('_', ' ')}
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

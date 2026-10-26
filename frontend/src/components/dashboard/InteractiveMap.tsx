import React, { useState, useMemo } from 'react';
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Layers, AlertTriangle, Info, ShieldCheck, Database } from 'lucide-react';
import { Card } from '../common/Card';
import { LoadingSpinner, ErrorState } from '../common/FeedbackStates';
import { getRainfallColor } from '../../utils/rainfallColors';

interface InteractiveMapProps {
  boundaryGeoJson: any | null;
  spatialUnitsGeoJson: any | null;
  rainfallGeoJson: any | null;
  loading: boolean;
  error: string | null;
  selectedOrigin?: 'historical' | 'synthetic';
  selectedDate?: string;
  selectedIntervalLabelUtc?: string;
  onRetry?: () => void;
}

// Center of Pune Municipal Corporation (lat, lon)
const PUNE_CENTER: [number, number] = [18.5204, 73.8567];
const DEFAULT_ZOOM = 11;

// Helper component to auto-fit map bounds when GeoJSON is loaded
const FitBoundsToGeoJson: React.FC<{ data: any }> = ({ data }) => {
  const map = useMap();
  React.useEffect(() => {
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



export const InteractiveMap: React.FC<InteractiveMapProps> = ({
  boundaryGeoJson,
  spatialUnitsGeoJson,
  rainfallGeoJson,
  loading,
  error,
  selectedOrigin = 'historical',
  selectedDate,
  selectedIntervalLabelUtc,
  onRetry
}) => {
  const [showBoundary, setShowBoundary] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showRainfall, setShowRainfall] = useState(true);
  const [showIncidents, setShowIncidents] = useState(false);
  const [showCitizenReports, setShowCitizenReports] = useState(false);

  // Styling for provisional PMC core boundary
  const boundaryStyle = useMemo(
    () => ({
      color: '#0F766E',
      weight: 3,
      opacity: 0.95,
      fillColor: '#0F766E',
      fillOpacity: 0.06,
      dashArray: 'none'
    }),
    []
  );

  // Styling for ~500m spatial units
  const gridStyle = useMemo(
    () => ({
      color: '#102A43',
      weight: 1,
      opacity: 0.55,
      fillColor: '#2563EB',
      fillOpacity: 0.08,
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
      const { cellKey, cellSizeM, studyAreaId } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: var(--font-sans); font-size: 12px; line-height: 1.4;">
          <strong style="color: #102A43; display: block; margin-bottom: 4px;">Spatial Indexing Unit (500m)</strong>
          <div><strong>Cell Key:</strong> <code>${cellKey || 'N/A'}</code></div>
          <div><strong>Cell Resolution:</strong> ${cellSizeM || 500} m</div>
          <div><strong>Study Area ID:</strong> ${studyAreaId || '1'}</div>
          <p style="margin-top: 6px; font-size: 11px; color: #627D98; border-top: 1px solid #E2E8F0; padding-top: 4px;">
            Deterministic indexing cell (UTM Zone 43N). Decoupled from regional satellite resolution (~10 km).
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
        variable,
        validStart,
        validEnd,
        availableAt,
        dataOrigin,
        productVersion,
        naturalKey: _naturalKey,
        quality
      } = feature.properties;

      const isHist = dataOrigin === 'historical';
      const badgeBg = isHist ? '#ECFDF5' : '#FEF3C7';
      const badgeColor = isHist ? '#065F46' : '#92400E';
      const badgeLabel = isHist
        ? 'NASA GPM IMERG Final Run V07B (Historical)'
        : 'SYNTHETIC TEST FIXTURE';

      const sha = quality?.provenance?.fileSha256
        ? `${quality.provenance.fileSha256.substring(0, 16)}...`
        : 'N/A';
      const doi = quality?.provenance?.doi || '10.5067/GPM/IMERG/3B-HH/07';

      layer.bindPopup(`
        <div style="font-family: var(--font-sans); font-size: 12px; line-height: 1.45; min-width: 220px;">
          <div style="background-color: ${badgeBg}; color: ${badgeColor}; padding: 3px 7px; border-radius: 4px; font-weight: 700; font-size: 11px; margin-bottom: 6px; display: inline-block;">
            ${badgeLabel}
          </div>
          <strong style="color: #102A43; display: block; font-size: 13px; margin-bottom: 4px;">
            Rain Rate: ${value} ${unit || 'mm/hr'}
          </strong>
          <div><strong>Variable:</strong> <code>${variable || 'rain_rate'}</code></div>
          <div><strong>Valid UTC:</strong> ${validStart ? new Date(validStart).toUTCString().replace('GMT', 'UTC') : 'N/A'}${validEnd ? ` – ${new Date(validEnd).toUTCString().slice(17, 22)} UTC` : ''}</div>
          <div><strong>Available At:</strong> ${availableAt ? new Date(availableAt).toLocaleDateString() : 'Jan 2025'} (Product Gen)</div>
          <div><strong>Product Version:</strong> <code>${productVersion || 'V07B'}</code></div>
          <div><strong>Granule SHA-256:</strong> <code>${sha}</code></div>
          <div><strong>DOI:</strong> <a href="https://doi.org/${doi}" target="_blank" rel="noopener noreferrer">${doi}</a></div>
          <p style="margin-top: 6px; font-size: 11px; color: #B45309; border-top: 1px solid #E2E8F0; padding-top: 4px;">
            <strong>Scientific Caveat:</strong> Regional ~10 km satellite remote-sensing estimate. Decoupled from 500m urban grid. Does NOT confirm localized street-level flood depth.
          </p>
        </div>
      `);
    }
  };

  const onEachBoundaryFeature = (feature: any, layer: L.Layer) => {
    if (feature.properties) {
      const { name, areaSqKm, configuration } = feature.properties;
      layer.bindPopup(`
        <div style="font-family: var(--font-sans); font-size: 12px; line-height: 1.4;">
          <div style="background-color: #F0FDFA; color: #0F766E; padding: 2px 6px; border-radius: 4px; font-weight: 600; font-size: 11px; margin-bottom: 6px; display: inline-block;">
            PROVISIONAL CORE BOUNDARY (2017)
          </div>
          <strong style="color: #102A43; display: block;">${name || 'PMC Pune'}</strong>
          <div><strong>Core Area:</strong> ${areaSqKm ? `${Number(areaSqKm).toFixed(2)} km²` : '251.13 km²'}</div>
          <div><strong>Wards:</strong> ${configuration?.wardCount || 15} administrative wards</div>
          <p style="margin-top: 6px; font-size: 11px; color: #B45309; border-top: 1px solid #E2E8F0; padding-top: 4px;">
            Excludes 34 peripheral villages merged in late-2017 and 2021 (~516 km² current statutory PMC).
          </p>
        </div>
      `);
    }
  };

  const hasData = Boolean(boundaryGeoJson || spatialUnitsGeoJson || rainfallGeoJson);

  return (
    <Card
      title="Pune Municipal Corporation Geospatial Map"
      subtitle="Interactive geospatial explorer: municipal boundary, 500m spatial indexing grid, and authenticated NASA GPM IMERG satellite precipitation footprints"
    >
      {/* Top Floating/Inline Layer Controls Panel */}
      <div className="map-controls-panel">
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--color-navy)', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <Layers size={16} aria-hidden="true" />
            <span>Layer Controls:</span>
          </span>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showBoundary}
              onChange={(e) => setShowBoundary(e.target.checked)}
              aria-label="Toggle provisional PMC core boundary"
            />
            <span>PMC Core Boundary</span>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => setShowGrid(e.target.checked)}
              aria-label="Toggle 500m spatial indexing grid"
            />
            <span>500m Spatial Grid</span>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showRainfall}
              onChange={(e) => setShowRainfall(e.target.checked)}
              aria-label="Toggle regional rainfall footprints layer"
            />
            <span>NASA IMERG Precipitation (~10 km)</span>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', cursor: 'pointer', opacity: 0.85 }}>
            <input
              type="checkbox"
              checked={showIncidents}
              onChange={(e) => setShowIncidents(e.target.checked)}
              aria-label="Toggle historical flood incidents layer"
            />
            <span style={{ color: 'var(--color-text-secondary)' }}>Historical Incidents</span>
            <span style={{ fontSize: '0.68rem', backgroundColor: '#e2e8f0', color: '#475569', padding: '1px 5px', borderRadius: '4px' }}>M3 Planned</span>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', cursor: 'pointer', opacity: 0.85 }}>
            <input
              type="checkbox"
              checked={showCitizenReports}
              onChange={(e) => setShowCitizenReports(e.target.checked)}
              aria-label="Toggle citizen witness reports layer"
            />
            <span style={{ color: 'var(--color-text-secondary)' }}>Citizen Reports</span>
            <span style={{ fontSize: '0.68rem', backgroundColor: '#e2e8f0', color: '#475569', padding: '1px 5px', borderRadius: '4px' }}>M3 Planned</span>
          </label>
        </div>

        {/* Rain Rate Choropleth Legend */}
        <div className="map-legend" style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid #e2e8f0', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>
            Rainfall Rate Legend (mm/hr):
          </span>
          <div className="legend-item" title="0.0 mm/hr (Dry / No Rain)">
            <span className="legend-swatch" style={{ backgroundColor: '#f1f5f9', borderColor: '#94a3b8' }} />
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
        </div>
      </div>

      {/* Informational Alerts for Planned Layers */}
      {showIncidents && (
        <div className="alert alert-info" style={{ marginBottom: '0.75rem', padding: '0.625rem 0.875rem' }}>
          <Info size={16} aria-hidden="true" />
          <span style={{ fontSize: '0.8125rem' }}>
            <strong>Historical Incident Layer:</strong> No historical municipal incident records are loaded in Milestone 2.
            Pune Municipal Corporation disaster cell logs are scheduled for ingestion in Milestone 3.
          </span>
        </div>
      )}

      {showCitizenReports && (
        <div className="alert alert-warning" style={{ marginBottom: '0.75rem', padding: '0.625rem 0.875rem' }}>
          <AlertTriangle size={16} aria-hidden="true" />
          <span style={{ fontSize: '0.8125rem' }}>
            <strong>Planned Citizen Reports (Milestone 3):</strong> Ground witness observations are unverified evidence signals.
            They will require multi-witness spatio-temporal clustering and independent sensor corroboration before being treated as flood ground truth.
          </span>
        </div>
      )}

      {/* Dominant Map Container */}
      {loading && !hasData ? (
        <LoadingSpinner label="Loading spatial geometries and grid units from PostGIS..." />
      ) : error && !hasData ? (
        <ErrorState
          title="Failed to load geospatial data"
          message={error}
          onRetry={onRetry}
        />
      ) : (
        <div className="climora-map-wrapper">
          <div className="climora-map-container" tabIndex={0} aria-label="Interactive map of Pune Municipal Corporation study area">
            <MapContainer
              center={PUNE_CENTER}
              zoom={DEFAULT_ZOOM}
              scrollWheelZoom={false}
              style={{ height: '100%', width: '100%' }}
            >
              {/* OpenStreetMap Basemap TileLayer */}
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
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

              {/* 2. 500m Spatial Grid Units GeoJSON */}
              {showGrid && spatialUnitsGeoJson && (
                <GeoJSON
                  key={`grid-${spatialUnitsGeoJson?.features?.length || 0}`}
                  data={spatialUnitsGeoJson}
                  style={gridStyle}
                  onEachFeature={onEachGridFeature}
                />
              )}

              {/* 3. Regional Rainfall (~10km) GeoJSON with authentic values */}
              {showRainfall && rainfallGeoJson && (
                <GeoJSON
                  key={`rainfall-${rainfallGeoJson?.features?.[0]?.id || 0}-${rainfallGeoJson?.features?.length || 0}`}
                  data={rainfallGeoJson}
                  style={getRainfallStyle}
                  onEachFeature={onEachRainfallFeature}
                />
              )}
            </MapContainer>
          </div>

          {/* Floating Glassmorphic Quick Status Overlay */}
          <div className="map-floating-legend">
            <div style={{ fontWeight: 700, color: 'var(--color-navy)', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              <span>PMC Historical Core</span>
              <span style={{ fontSize: '0.68rem', backgroundColor: '#f0fdfa', color: '#0f766e', border: '1px solid #99f6e4', padding: '1px 5px', borderRadius: '4px' }}>
                Provisional
              </span>
            </div>
            <div style={{ color: 'var(--color-text-secondary)', fontSize: '0.72rem' }}>
              15 Wards &bull; 1,168 Units (500m) &bull; EPSG:4326
            </div>
            {selectedIntervalLabelUtc && (
              <div style={{ marginTop: '4px', paddingTop: '4px', borderTop: '1px solid rgba(0,0,0,0.06)', fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: '4px', color: '#0f766e' }}>
                {selectedOrigin === 'historical' ? (
                  <ShieldCheck size={12} color="#0f766e" aria-hidden="true" />
                ) : (
                  <Database size={12} color="#b45309" aria-hidden="true" />
                )}
                <span>
                  {selectedDate ? `${selectedDate} ` : ''}{selectedIntervalLabelUtc}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Map Disclaimers and Attribution */}
      <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          <AlertTriangle size={13} color="var(--color-warning)" aria-hidden="true" />
          <span>
            <strong>Resolution Notice:</strong> Spatial grid cells are ~500 m. Satellite rainfall observations are regional (~10 km) and must not be interpreted as street-level downscaled rain.
          </span>
        </div>
        <div>
          Data Sources: <span>DataMeet Pune (2017)</span> &bull; <span>NASA GES DISC (IMERG V07B)</span> &bull; <span>OpenStreetMap</span>
        </div>
      </div>
    </Card>
  );
};

export default InteractiveMap;

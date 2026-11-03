import React, { useMemo } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, GeoJSON } from 'react-leaflet';
import L from 'leaflet';
import { isInsideBoundingBox } from '../../utils/geo';

interface LocationPickerMapProps {
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  boundaryGeoJson?: any | null;
  onChangeLocation: (lat: number, lon: number, method: 'pin_drop') => void;
}

// Custom Leaflet divIcon to prevent missing asset 404s
const createPinIcon = (isInside: boolean) => {
  const pinColor = isInside ? '#0F766E' : '#DC2626';
  return L.divIcon({
    className: 'climora-picker-pin',
    html: `
      <div style="
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        background-color: ${pinColor};
        color: white;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        box-shadow: 0 3px 8px rgba(0,0,0,0.3);
        border: 2px solid white;
        cursor: grab;
      ">
        <div style="
          width: 10px;
          height: 10px;
          background-color: white;
          border-radius: 50%;
          transform: rotate(45deg);
        "></div>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 32]
  });
};

// Map click listener component
const MapClickHandler: React.FC<{
  onLocationChange: (lat: number, lon: number, method: 'pin_drop') => void;
}> = ({ onLocationChange }) => {
  useMapEvents({
    click(e) {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      onLocationChange(lat, lng, 'pin_drop');
    }
  });
  return null;
};

export const LocationPickerMap: React.FC<LocationPickerMapProps> = ({
  latitude,
  longitude,
  boundaryGeoJson,
  onChangeLocation
}) => {
  const isInside = isInsideBoundingBox(latitude, longitude);

  // Styling for PMC core boundary outline
  const boundaryStyle = useMemo(
    () => ({
      color: '#0F766E',
      weight: 2,
      opacity: 0.8,
      fillColor: '#0F766E',
      fillOpacity: 0.05,
      dashArray: '3, 3'
    }),
    []
  );

  const markerPosition: [number, number] = [latitude, longitude];
  const pinIcon = useMemo(() => createPinIcon(isInside), [isInside]);

  const eventHandlers = useMemo(
    () => ({
      dragend(e: any) {
        const marker = e.target;
        if (marker) {
          const pos = marker.getLatLng();
          const lat = Number(pos.lat.toFixed(6));
          const lng = Number(pos.lng.toFixed(6));
          onChangeLocation(lat, lng, 'pin_drop');
        }
      }
    }),
    [onChangeLocation]
  );

  return (
    <div className="location-picker-map-container" style={{ position: 'relative', height: '220px', width: '100%', borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '1px solid var(--color-border)' }}>
      <MapContainer
        center={markerPosition}
        zoom={12}
        scrollWheelZoom={true}
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {boundaryGeoJson && (
          <GeoJSON
            key="picker-boundary"
            data={boundaryGeoJson}
            style={boundaryStyle}
          />
        )}

        <MapClickHandler onLocationChange={onChangeLocation} />

        <Marker
          position={markerPosition}
          icon={pinIcon}
          draggable={true}
          eventHandlers={eventHandlers}
        />
      </MapContainer>

      {/* Helper instruction overlay */}
      <div
        style={{
          position: 'absolute',
          bottom: '8px',
          left: '8px',
          right: '8px',
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          backdropFilter: 'blur(4px)',
          padding: '4px 8px',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.72rem',
          color: isInside ? 'var(--color-navy)' : 'var(--color-error)',
          zIndex: 1000,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          boxShadow: 'var(--shadow-sm)'
        }}
      >
        <span>
          <strong>Click or drag pin</strong> to adjust exact report coordinates.
        </span>
        <span style={{ fontWeight: 600 }}>
          {isInside ? '✓ Inside PMC Core' : '⚠ Outside Study Area'}
        </span>
      </div>
    </div>
  );
};

export default LocationPickerMap;

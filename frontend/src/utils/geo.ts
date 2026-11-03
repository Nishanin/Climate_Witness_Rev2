/**
 * CLIMORA Spatial Boundary Utilities
 * Provides point-in-polygon containment checking against RFC 7946 GeoJSON
 * to ensure client-side location validation does not conflate rectangular bounding boxes
 * with authoritative municipal polygon boundaries.
 */

// Bounding box for PMC core (15-ward provisional 2017 boundary)
export const PMC_CORE_BOUNDS = {
  minLat: 18.428,
  maxLat: 18.620,
  minLon: 73.751,
  maxLon: 73.978
};

/**
 * Fast rectangular bounding box check.
 * Note: A bounding box is NOT equivalent to the official PMC irregular polygon boundary.
 */
export function isInsideBoundingBox(lat: number, lon: number): boolean {
  return (
    lat >= PMC_CORE_BOUNDS.minLat &&
    lat <= PMC_CORE_BOUNDS.maxLat &&
    lon >= PMC_CORE_BOUNDS.minLon &&
    lon <= PMC_CORE_BOUNDS.maxLon
  );
}

/**
 * Standard ray-casting algorithm to test if a point (lon, lat) is inside a polygon ring.
 * Coordinates in GeoJSON RFC 7946 are [longitude, latitude].
 */
export function isPointInRing(lon: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Tests if point (lon, lat) is within a Polygon coordinates array (outer ring + optional holes).
 */
export function isPointInPolygonCoords(lon: number, lat: number, rings: [number, number][][]): boolean {
  if (!rings || rings.length === 0) return false;
  // Must be inside the exterior ring (index 0)
  if (!isPointInRing(lon, lat, rings[0])) {
    return false;
  }
  // Must NOT be inside any interior holes (indices 1..n)
  for (let i = 1; i < rings.length; i++) {
    if (isPointInRing(lon, lat, rings[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Tests if point (lon, lat) is within a MultiPolygon coordinates array.
 */
export function isPointInMultiPolygonCoords(lon: number, lat: number, polygons: [number, number][][][]): boolean {
  if (!polygons) return false;
  for (const rings of polygons) {
    if (isPointInPolygonCoords(lon, lat, rings)) {
      return true;
    }
  }
  return false;
}

/**
 * Tests whether a point (lat, lon) is contained inside a GeoJSON geometry object.
 * Returns boolean if a valid polygon geometry was evaluated, or null if no valid geometry found.
 */
export function isPointInGeoJsonGeometry(lat: number, lon: number, geometry: any): boolean | null {
  if (!geometry || !geometry.type) return null;

  switch (geometry.type) {
    case 'Polygon':
      return isPointInPolygonCoords(lon, lat, geometry.coordinates);
    case 'MultiPolygon':
      return isPointInMultiPolygonCoords(lon, lat, geometry.coordinates);
    case 'GeometryCollection':
      if (Array.isArray(geometry.geometries)) {
        for (const geom of geometry.geometries) {
          const res = isPointInGeoJsonGeometry(lat, lon, geom);
          if (res === true) return true;
        }
        return false;
      }
      return null;
    default:
      return null;
  }
}

/**
 * Tests whether a point (lat, lon) is contained inside a GeoJSON Feature or FeatureCollection.
 * Returns true/false if polygon geometries were present and checked, or null if GeoJSON has no polygons.
 */
export function isPointInPolygonGeoJson(lat: number, lon: number, geojson: any): boolean | null {
  if (!geojson) return null;

  // Single Feature
  if (geojson.type === 'Feature' && geojson.geometry) {
    return isPointInGeoJsonGeometry(lat, lon, geojson.geometry);
  }

  // FeatureCollection
  if (geojson.type === 'FeatureCollection' && Array.isArray(geojson.features)) {
    if (geojson.features.length === 0) return null;
    let checkedAtLeastOne = false;
    for (const feature of geojson.features) {
      if (feature && feature.geometry) {
        checkedAtLeastOne = true;
        const inside = isPointInGeoJsonGeometry(lat, lon, feature.geometry);
        if (inside === true) return true;
      }
    }
    return checkedAtLeastOne ? false : null;
  }

  // Raw geometry object directly
  if (geojson.type === 'Polygon' || geojson.type === 'MultiPolygon') {
    return isPointInGeoJsonGeometry(lat, lon, geojson);
  }

  return null;
}

export interface StudyAreaValidationResult {
  isInside: boolean;
  method: 'polygon' | 'bounding_box';
  reason?: string;
}

/**
 * Comprehensive study area validation comparing polygon geometry (when available)
 * with bounding box approximation fallback.
 */
export function checkStudyAreaContainment(
  lat: number,
  lon: number,
  boundaryGeoJson?: any | null
): StudyAreaValidationResult {
  const polygonResult = isPointInPolygonGeoJson(lat, lon, boundaryGeoJson);
  const bboxInside = isInsideBoundingBox(lat, lon);

  if (polygonResult !== null) {
    // Definitive polygon check performed
    if (polygonResult) {
      return {
        isInside: true,
        method: 'polygon',
        reason: 'Coordinates verified within official PMC municipal boundary polygon.'
      };
    } else {
      return {
        isInside: false,
        method: 'polygon',
        reason: bboxInside
          ? 'Coordinates fall within rectangular bounding box but outside the irregular PMC municipal boundary polygon (PostGIS ST_Covers will reject this).'
          : 'Coordinates are outside the PMC municipal boundary polygon and outside the bounding box.'
      };
    }
  }

  // Fallback to bounding box approximation when boundary GeoJSON is not yet loaded
  return {
    isInside: bboxInside,
    method: 'bounding_box',
    reason: bboxInside
      ? 'Coordinates within PMC bounding box approximation (pending polygon vector load).'
      : 'Coordinates outside PMC core study area bounding box.'
  };
}

/**
 * Formats and validates bounding box coordinates strictly in the backend contract order:
 * minLon,minLat,maxLon,maxLat
 *
 * Validates:
 * - -180 <= minLon < maxLon <= 180
 * - -90 <= minLat < maxLat <= 90
 */
export function formatBBox(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number
): string;
export function formatBBox(
  input:
    | string
    | [number, number, number, number]
    | { minLon: number; minLat: number; maxLon: number; maxLat: number }
): string;
export function formatBBox(
  a: number | string | [number, number, number, number] | { minLon: number; minLat: number; maxLon: number; maxLat: number },
  b?: number,
  c?: number,
  d?: number
): string {
  let minLon: number;
  let minLat: number;
  let maxLon: number;
  let maxLat: number;

  if (typeof a === 'number' && typeof b === 'number' && typeof c === 'number' && typeof d === 'number') {
    minLon = a;
    minLat = b;
    maxLon = c;
    maxLat = d;
  } else if (Array.isArray(a) && a.length === 4) {
    [minLon, minLat, maxLon, maxLat] = a;
  } else if (typeof a === 'object' && a !== null && 'minLon' in a) {
    minLon = a.minLon;
    minLat = a.minLat;
    maxLon = a.maxLon;
    maxLat = a.maxLat;
  } else if (typeof a === 'string') {
    const parts = a.trim().split(',').map((p) => parseFloat(p.trim()));
    if (parts.length !== 4 || parts.some(isNaN)) {
      throw new Error(`Invalid bounding box string format '${a}'. Expected minLon,minLat,maxLon,maxLat`);
    }
    [minLon, minLat, maxLon, maxLat] = parts;
  } else {
    throw new Error('Invalid bounding box parameters. Expected formatBBox(minLon, minLat, maxLon, maxLat)');
  }

  // Strict range and ordering validation aligning with backend contract
  if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
    throw new Error(`Coordinates out of range (-180..180 lon, -90..90 lat): received [${minLon}, ${minLat}, ${maxLon}, ${maxLat}]`);
  }
  if (minLon >= maxLon) {
    throw new Error(`Invalid bounds: minLon (${minLon}) must be strictly less than maxLon (${maxLon})`);
  }
  if (minLat >= maxLat) {
    throw new Error(`Invalid bounds: minLat (${minLat}) must be strictly less than maxLat (${maxLat})`);
  }

  return `${minLon},${minLat},${maxLon},${maxLat}`;
}

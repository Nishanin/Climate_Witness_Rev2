import { describe, it, expect } from 'vitest';
import {
  isInsideBoundingBox,
  isPointInRing,
  isPointInPolygonCoords,
  isPointInPolygonGeoJson,
  checkStudyAreaContainment,
  formatBBox,
  PMC_CORE_BOUNDS
} from '../utils/geo';

describe('Spatial Boundary Utilities (geo.ts)', () => {
  // --- Bounding box tests ---
  describe('isInsideBoundingBox', () => {
    it('returns true for Pune city centre (18.5204, 73.8567)', () => {
      expect(isInsideBoundingBox(18.5204, 73.8567)).toBe(true);
    });

    it('returns false for a point outside the bounding box (Mumbai: 19.076, 72.877)', () => {
      expect(isInsideBoundingBox(19.076, 72.877)).toBe(false);
    });

    it('returns false for a point south of PMC bounds (17.0, 73.8)', () => {
      expect(isInsideBoundingBox(17.0, 73.8)).toBe(false);
    });

    it('returns true for points on the boundary edge', () => {
      expect(isInsideBoundingBox(PMC_CORE_BOUNDS.minLat, PMC_CORE_BOUNDS.minLon)).toBe(true);
      expect(isInsideBoundingBox(PMC_CORE_BOUNDS.maxLat, PMC_CORE_BOUNDS.maxLon)).toBe(true);
    });
  });

  // --- Ray-casting ring test ---
  describe('isPointInRing', () => {
    // Simple square: [0,0] -> [0,1] -> [1,1] -> [1,0] -> [0,0]
    const square: [number, number][] = [
      [0, 0], [0, 1], [1, 1], [1, 0], [0, 0]
    ];

    it('correctly identifies a point inside the square ring', () => {
      expect(isPointInRing(0.5, 0.5, square)).toBe(true);
    });

    it('correctly identifies a point outside the square ring', () => {
      expect(isPointInRing(2, 2, square)).toBe(false);
    });
  });

  // --- Polygon coords test ---
  describe('isPointInPolygonCoords', () => {
    // Simple convex polygon (triangle)
    const triangle: [number, number][][] = [
      [[0, 0], [0, 4], [4, 0], [0, 0]]
    ];

    it('correctly identifies a point inside the triangle', () => {
      expect(isPointInPolygonCoords(0.5, 0.5, triangle)).toBe(true);
    });

    it('correctly identifies a point outside the triangle', () => {
      expect(isPointInPolygonCoords(3, 3, triangle)).toBe(false);
    });

    // Polygon with hole: outer square minus inner square
    const outerSquare: [number, number][] = [[0,0],[0,10],[10,10],[10,0],[0,0]];
    const innerHole: [number, number][] = [[3,3],[3,7],[7,7],[7,3],[3,3]];

    it('returns true for a point inside the outer ring but outside the hole', () => {
      expect(isPointInPolygonCoords(1, 1, [outerSquare, innerHole])).toBe(true);
    });

    it('returns false for a point inside both the outer ring AND the hole', () => {
      expect(isPointInPolygonCoords(5, 5, [outerSquare, innerHole])).toBe(false);
    });
  });

  // --- GeoJSON containment test ---
  describe('isPointInPolygonGeoJson', () => {
    const simplePolygonFeature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          // A simple rectangle around Pune city core
          [[73.8, 18.5], [73.9, 18.5], [73.9, 18.6], [73.8, 18.6], [73.8, 18.5]]
        ]
      },
      properties: { name: 'Test Pune Polygon' }
    };

    it('returns true for a point inside a GeoJSON Feature polygon', () => {
      // 18.5204, 73.8567 is inside the test rectangle
      expect(isPointInPolygonGeoJson(18.55, 73.85, simplePolygonFeature)).toBe(true);
    });

    it('returns false for a point outside the GeoJSON Feature polygon', () => {
      // A point clearly outside Pune
      expect(isPointInPolygonGeoJson(19.0, 73.85, simplePolygonFeature)).toBe(false);
    });

    it('returns null for null input', () => {
      expect(isPointInPolygonGeoJson(18.55, 73.85, null)).toBeNull();
    });

    const featureCollection = {
      type: 'FeatureCollection',
      features: [simplePolygonFeature]
    };

    it('works with FeatureCollection input', () => {
      expect(isPointInPolygonGeoJson(18.55, 73.85, featureCollection)).toBe(true);
    });
  });

  // --- checkStudyAreaContainment integration test ---
  describe('checkStudyAreaContainment', () => {
    const validBoundaryGeoJson = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[73.8, 18.5], [73.9, 18.5], [73.9, 18.6], [73.8, 18.6], [73.8, 18.5]]
        ]
      },
      properties: {}
    };

    it('uses polygon method when boundary GeoJSON is loaded and point is inside', () => {
      const result = checkStudyAreaContainment(18.55, 73.85, validBoundaryGeoJson);
      expect(result.isInside).toBe(true);
      expect(result.method).toBe('polygon');
    });

    it('uses polygon method and returns false when point is outside polygon', () => {
      // Mumbai: inside bounding box? No. But outside our test polygon definitely.
      const result = checkStudyAreaContainment(18.45, 73.85, validBoundaryGeoJson);
      expect(result.isInside).toBe(false);
      expect(result.method).toBe('polygon');
    });

    it('falls back to bounding_box when no GeoJSON is provided', () => {
      const result = checkStudyAreaContainment(18.5204, 73.8567, null);
      expect(result.isInside).toBe(true);
      expect(result.method).toBe('bounding_box');
    });

    it('falls back to bounding_box and returns false for out-of-bounds without GeoJSON', () => {
      const result = checkStudyAreaContainment(19.076, 72.877, undefined);
      expect(result.isInside).toBe(false);
      expect(result.method).toBe('bounding_box');
    });
  });

  // --- formatBBox ordering tests ---
  describe('formatBBox', () => {
    it('serializes array input in minLon,minLat,maxLon,maxLat order', () => {
      const bbox = formatBBox([73.75, 18.42, 73.98, 18.62]);
      expect(bbox).toBe('73.75,18.42,73.98,18.62');
    });

    it('serializes object input in minLon,minLat,maxLon,maxLat order', () => {
      const bbox = formatBBox({ minLon: 73.75, minLat: 18.42, maxLon: 73.98, maxLat: 18.62 });
      expect(bbox).toBe('73.75,18.42,73.98,18.62');
    });

    it('passes through trimmed string input', () => {
      const bbox = formatBBox(' 73.75,18.42,73.98,18.62 ');
      expect(bbox).toBe('73.75,18.42,73.98,18.62');
    });

    it('throws on longitude out of range (-200)', () => {
      expect(() => formatBBox(-200, 18, 74, 19)).toThrow();
    });

    it('throws when minLon >= maxLon (inverted east-west bounds)', () => {
      expect(() => formatBBox(74, 18, 73, 19)).toThrow();
    });

    it('throws when minLat >= maxLat (inverted north-south bounds)', () => {
      expect(() => formatBBox(73.75, 19, 73.98, 18)).toThrow();
    });

    it('throws on latitude out of range (91)', () => {
      expect(() => formatBBox(73.75, 18.42, 73.98, 91)).toThrow();
    });

    it('serializes 4-number overload directly in minLon,minLat,maxLon,maxLat order', () => {
      expect(formatBBox(73.75, 18.42, 73.98, 18.62)).toBe('73.75,18.42,73.98,18.62');
    });
  });
});

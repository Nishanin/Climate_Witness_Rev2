/**
 * Rainfall Color Scale & Swatches for NASA GPM IMERG Precipitation Rates
 * Unit: mm/hr
 */

export interface RainfallColorStyle {
  fillColor: string;
  color: string;
  fillOpacity: number;
}

export function getRainfallColor(value: number | undefined | null): RainfallColorStyle {
  if (value === undefined || value === null || isNaN(value)) {
    return { fillColor: '#94a3b8', color: '#64748b', fillOpacity: 0.15 }; // Missing / null
  }
  if (value === 0) {
    return { fillColor: '#f1f5f9', color: '#94a3b8', fillOpacity: 0.2 }; // Dry / 0.0 mm/hr
  }
  if (value <= 2.5) {
    return { fillColor: '#38bdf8', color: '#0284c7', fillOpacity: 0.45 }; // Light rain
  }
  if (value <= 7.5) {
    return { fillColor: '#2563eb', color: '#1d4ed8', fillOpacity: 0.6 }; // Moderate rain
  }
  if (value <= 15.0) {
    return { fillColor: '#6366f1', color: '#4338ca', fillOpacity: 0.72 }; // Heavy rain
  }
  return { fillColor: '#a855f7', color: '#7e22ce', fillOpacity: 0.82 }; // Extreme torrential rain (>15 mm/hr)
}

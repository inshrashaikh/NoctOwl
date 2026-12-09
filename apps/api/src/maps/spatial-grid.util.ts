import type { IntelligenceBoundingBox } from './night-intelligence.types';

/** ~500m grid step in degrees near 19.87N */
export const GRID_CELL_STEP_DEG = 0.0045;
export const DEFAULT_CENTER_LAT = 19.8762;
export const DEFAULT_CENTER_LON = 75.3433;
export const DEFAULT_RADIUS_METERS = 3500;

export function toGridCellId(lat: number, lon: number): string {
  const latIdx = Math.floor(lat / GRID_CELL_STEP_DEG);
  const lonIdx = Math.floor(lon / GRID_CELL_STEP_DEG);
  return `g:${latIdx}:${lonIdx}`;
}

export function gridCellBounds(cellId: string): {
  centerLat: number;
  centerLon: number;
  bounds: IntelligenceBoundingBox;
} {
  const parts = cellId.split(':');
  const latIdx = Number(parts[1] ?? 0);
  const lonIdx = Number(parts[2] ?? 0);
  const minLat = Number((latIdx * GRID_CELL_STEP_DEG).toFixed(6));
  const maxLat = Number(((latIdx + 1) * GRID_CELL_STEP_DEG).toFixed(6));
  const minLon = Number((lonIdx * GRID_CELL_STEP_DEG).toFixed(6));
  const maxLon = Number(((lonIdx + 1) * GRID_CELL_STEP_DEG).toFixed(6));
  return {
    centerLat: Number(((minLat + maxLat) / 2).toFixed(6)),
    centerLon: Number(((minLon + maxLon) / 2).toFixed(6)),
    bounds: { minLat, maxLat, minLon, maxLon },
  };
}

export function resolveBoundingBox(params: {
  lat?: number;
  lon?: number;
  radiusMeters?: number;
  minLat?: number;
  maxLat?: number;
  minLon?: number;
  maxLon?: number;
}): IntelligenceBoundingBox {
  if (
    params.minLat !== undefined &&
    params.maxLat !== undefined &&
    params.minLon !== undefined &&
    params.maxLon !== undefined
  ) {
    const minLat = Math.min(params.minLat, params.maxLat);
    const maxLat = Math.max(params.minLat, params.maxLat);
    const minLon = Math.min(params.minLon, params.maxLon);
    const maxLon = Math.max(params.minLon, params.maxLon);
    // Clamp span to ~0.3 deg (~33km) to prevent oversized spatial queries
    const clampedMaxLat = Math.min(maxLat, minLat + 0.3);
    const clampedMaxLon = Math.min(maxLon, minLon + 0.3);
    return {
      minLat,
      maxLat: clampedMaxLat,
      minLon,
      maxLon: clampedMaxLon,
    };
  }

  const centerLat = params.lat ?? DEFAULT_CENTER_LAT;
  const centerLon = params.lon ?? DEFAULT_CENTER_LON;
  const radiusMeters = params.radiusMeters ?? DEFAULT_RADIUS_METERS;
  const latDelta = radiusMeters / 111_320;
  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));
  const lonDelta = radiusMeters / (111_320 * cosLat);

  return {
    minLat: Number(Math.max(-90, centerLat - latDelta).toFixed(6)),
    maxLat: Number(Math.min(90, centerLat + latDelta).toFixed(6)),
    minLon: Number(Math.max(-180, centerLon - lonDelta).toFixed(6)),
    maxLon: Number(Math.min(180, centerLon + lonDelta).toFixed(6)),
  };
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

import type { MapLocationPoint, TripSummary } from '../store/tripStore';
import type { RouteDeviationEvent } from './types';

export interface LatLon {
  lat: number;
  lon: number;
}

interface ValhallaLegShape {
  shape?: string;
}

interface ValhallaRouteShape {
  trip?: {
    legs?: ValhallaLegShape[];
  };
}

const EARTH_RADIUS_METERS = 6_371_000;
export const PLANNED_ROUTE_THRESHOLD_METERS = 250;
export const CORRIDOR_ESTIMATE_THRESHOLD_METERS = 600;
export const CONSECUTIVE_SAMPLES_REQUIRED = 2;
export const DEVIATION_COOLDOWN_MS = 3 * 60 * 1000;
export const MAX_LOCATION_AGE_MS = 2 * 60 * 1000;
export const MAX_GPS_ACCURACY_METERS = 100;

export function decodePolyline6(encoded: string): LatLon[] {
  if (!encoded) {
    return [];
  }
  const points: LatLon[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;

    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;

    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLon = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lon += deltaLon;

    points.push({
      lat: lat * 1e-6,
      lon: lon * 1e-6,
    });
  }

  return points;
}

export function extractRouteCoordinates(routeData: unknown): LatLon[] {
  if (!routeData || typeof routeData !== 'object') {
    return [];
  }

  const valhalla = routeData as ValhallaRouteShape;
  const legs = valhalla.trip?.legs;
  if (!Array.isArray(legs)) {
    return [];
  }

  const coords: LatLon[] = [];
  for (const leg of legs) {
    if (typeof leg?.shape === 'string' && leg.shape.length > 0) {
      const decoded = decodePolyline6(leg.shape);
      for (const pt of decoded) {
        coords.push(pt);
      }
    }
  }
  return coords;
}

export function haversineMeters(a: LatLon, b: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);

  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;

  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function pointToSegmentMeters(
  p: LatLon,
  segStart: LatLon,
  segEnd: LatLon,
): number {
  const refLatRad = ((segStart.lat + segEnd.lat) / 2) * (Math.PI / 180);
  const cosLat = Math.cos(refLatRad);

  const ax = segStart.lon * cosLat;
  const ay = segStart.lat;
  const bx = segEnd.lon * cosLat;
  const by = segEnd.lat;
  const px = p.lon * cosLat;
  const py = p.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return haversineMeters(p, segStart);
  }

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const closest: LatLon = {
    lat: segStart.lat + t * (segEnd.lat - segStart.lat),
    lon: segStart.lon + t * (segEnd.lon - segStart.lon),
  };

  return haversineMeters(p, closest);
}

export function minDistanceToPolylineMeters(
  point: LatLon,
  polyline: LatLon[],
): number {
  if (polyline.length === 0) {
    return Infinity;
  }
  if (polyline.length === 1) {
    return haversineMeters(point, polyline[0]);
  }

  let minDist = Infinity;
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const dist = pointToSegmentMeters(point, polyline[i], polyline[i + 1]);
    if (dist < minDist) {
      minDist = dist;
    }
  }
  return minDist;
}

export interface DeviationEvaluation {
  deviated: boolean;
  distanceMeters: number;
  source: 'planned_route' | 'corridor_estimate';
}

export function evaluateRouteDeviation(
  location: MapLocationPoint,
  trip: TripSummary | null,
  plannedPolyline: LatLon[],
): DeviationEvaluation | null {
  if (!trip || trip.status !== 'ACTIVE') {
    return null;
  }

  const point: LatLon = { lat: location.lat, lon: location.lon };

  if (plannedPolyline.length >= 2) {
    const distanceMeters = minDistanceToPolylineMeters(point, plannedPolyline);
    return {
      deviated: distanceMeters > PLANNED_ROUTE_THRESHOLD_METERS,
      distanceMeters,
      source: 'planned_route',
    };
  }

  if (
    trip.startLat !== null &&
    trip.startLon !== null &&
    trip.endLat !== null &&
    trip.endLon !== null
  ) {
    const distanceMeters = pointToSegmentMeters(
      point,
      { lat: trip.startLat, lon: trip.startLon },
      { lat: trip.endLat, lon: trip.endLon },
    );
    return {
      deviated: distanceMeters > CORRIDOR_ESTIMATE_THRESHOLD_METERS,
      distanceMeters,
      source: 'corridor_estimate',
    };
  }

  return null;
}

export class RouteDeviationTracker {
  private consecutiveOffRoute = 0;
  private lastAlertTimestampMs = 0;
  private lastSampleTimestampMs = 0;
  private lastTripId: string | null = null;

  reset(tripId?: string): void {
    this.consecutiveOffRoute = 0;
    this.lastAlertTimestampMs = 0;
    this.lastSampleTimestampMs = 0;
    this.lastTripId = tripId ?? null;
  }

  processLocation(
    location: MapLocationPoint,
    trip: TripSummary | null,
    plannedPolyline: LatLon[],
    nowMs: number = Date.now(),
  ): RouteDeviationEvent | null {
    if (!trip || trip.status !== 'ACTIVE') {
      this.reset();
      return null;
    }

    if (this.lastTripId !== trip.id) {
      this.reset(trip.id);
    }

    // Reject stale, invalid, or out-of-order GPS fixes
    const sampleTimeMs = Date.parse(location.timestamp);
    if (Number.isNaN(sampleTimeMs)) {
      return null;
    }
    if (nowMs - sampleTimeMs > MAX_LOCATION_AGE_MS) {
      return null;
    }
    if (sampleTimeMs <= this.lastSampleTimestampMs) {
      return null;
    }
    this.lastSampleTimestampMs = sampleTimeMs;

    // Reject low-accuracy fixes (e.g. coarse cell-tower jumps) to avoid false alerts
    if (
      location.accuracy != null &&
      location.accuracy > MAX_GPS_ACCURACY_METERS
    ) {
      return null;
    }

    const evaluation = evaluateRouteDeviation(location, trip, plannedPolyline);
    if (!evaluation) {
      return null;
    }

    if (!evaluation.deviated) {
      this.consecutiveOffRoute = 0;
      return null;
    }

    this.consecutiveOffRoute += 1;
    if (this.consecutiveOffRoute < CONSECUTIVE_SAMPLES_REQUIRED) {
      return null;
    }

    if (
      this.lastAlertTimestampMs > 0 &&
      nowMs - this.lastAlertTimestampMs < DEVIATION_COOLDOWN_MS
    ) {
      return null;
    }

    this.lastAlertTimestampMs = nowMs;

    return {
      id: `dev-${trip.id}-${nowMs}`,
      tripId: trip.id,
      distanceMeters: Math.round(evaluation.distanceMeters),
      lat: location.lat,
      lon: location.lon,
      detectedAt: new Date(nowMs).toISOString(),
      source: evaluation.source,
      acknowledged: false,
    };
  }
}

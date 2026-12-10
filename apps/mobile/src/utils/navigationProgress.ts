import type { RouteManeuver } from '../api/trips';
import {
  haversineMeters,
  minDistanceToPolylineMeters,
  type LatLon,
} from '../bot/routeDeviation';
import type { MapLocationPoint, SafeZoneItem, TripSummary } from '../store/tripStore';

export const ARRIVAL_DETECTION_RADIUS_METERS = 50;

export interface TurnByTurnProgress {
  activeStepIndex: number;
  currentManeuver: RouteManeuver | null;
  nextManeuver: RouteManeuver | null;
  distanceToNextTurnKm: number | null;
  remainingDistanceKm: number | null;
  remainingEtaMinutes: number | null;
  closestPointIndex: number;
  completionRatio: number;
}

export type ManeuverDirectionKind =
  | 'straight'
  | 'turn_left'
  | 'slight_left'
  | 'sharp_left'
  | 'turn_right'
  | 'slight_right'
  | 'sharp_right'
  | 'u_turn'
  | 'roundabout'
  | 'destination';

export function findClosestRoutePointIndex(
  location: LatLon,
  routeCoords: LatLon[],
): number {
  if (routeCoords.length === 0) return -1;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < routeCoords.length; i++) {
    const d = haversineMeters(location, routeCoords[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function resolveTurnByTurnProgress(
  location: LatLon | null,
  routeCoords: LatLon[],
  maneuvers: RouteManeuver[],
  totalDistanceKm: number | null,
  totalEtaMinutes: number | null,
): TurnByTurnProgress {
  if (maneuvers.length === 0) {
    return {
      activeStepIndex: 0,
      currentManeuver: null,
      nextManeuver: null,
      distanceToNextTurnKm: null,
      remainingDistanceKm: totalDistanceKm,
      remainingEtaMinutes: totalEtaMinutes,
      closestPointIndex: 0,
      completionRatio: 0,
    };
  }

  if (!location || routeCoords.length < 2) {
    return {
      activeStepIndex: 0,
      currentManeuver: maneuvers[0] ?? null,
      nextManeuver: maneuvers[1] ?? null,
      distanceToNextTurnKm: maneuvers[0]?.lengthKm ?? null,
      remainingDistanceKm: totalDistanceKm,
      remainingEtaMinutes: totalEtaMinutes,
      closestPointIndex: 0,
      completionRatio: 0,
    };
  }

  const closestIdx = findClosestRoutePointIndex(location, routeCoords);

  let activeStepIndex = 0;
  let hasShapeIndices = false;
  for (let i = 0; i < maneuvers.length; i++) {
    const m = maneuvers[i];
    if (
      typeof m.beginShapeIndex === 'number' &&
      typeof m.endShapeIndex === 'number'
    ) {
      hasShapeIndices = true;
      if (closestIdx >= m.beginShapeIndex && closestIdx <= m.endShapeIndex) {
        activeStepIndex = i;
        break;
      }
      if (closestIdx > m.endShapeIndex) {
        activeStepIndex = Math.min(i + 1, maneuvers.length - 1);
      }
    }
  }

  if (!hasShapeIndices) {
    const progressRatio = Math.max(
      0,
      Math.min(1, closestIdx / Math.max(1, routeCoords.length - 1)),
    );
    activeStepIndex = Math.min(
      maneuvers.length - 1,
      Math.floor(progressRatio * maneuvers.length),
    );
  }

  const currentManeuver = maneuvers[activeStepIndex] ?? null;
  const nextManeuver = maneuvers[activeStepIndex + 1] ?? null;

  // Compute remaining distance along polyline from closestIdx to destination
  let remainingMeters = 0;
  for (let i = closestIdx; i < routeCoords.length - 1; i++) {
    remainingMeters += haversineMeters(routeCoords[i], routeCoords[i + 1]);
  }
  const remainingDistanceKm = Number((remainingMeters / 1000).toFixed(2));

  let distanceToNextTurnKm: number | null = currentManeuver?.lengthKm ?? null;
  if (
    currentManeuver &&
    typeof currentManeuver.endShapeIndex === 'number' &&
    currentManeuver.endShapeIndex >= closestIdx &&
    currentManeuver.endShapeIndex < routeCoords.length
  ) {
    let segMeters = 0;
    for (
      let i = closestIdx;
      i < currentManeuver.endShapeIndex && i < routeCoords.length - 1;
      i++
    ) {
      segMeters += haversineMeters(routeCoords[i], routeCoords[i + 1]);
    }
    distanceToNextTurnKm = Number((segMeters / 1000).toFixed(2));
  }

  let remainingEtaMinutes = totalEtaMinutes;
  if (
    totalDistanceKm !== null &&
    totalDistanceKm > 0 &&
    totalEtaMinutes !== null
  ) {
    const ratio = Math.max(0, Math.min(1, remainingDistanceKm / totalDistanceKm));
    remainingEtaMinutes = Math.max(1, Math.round(totalEtaMinutes * ratio));
  }

  const completionRatio =
    totalDistanceKm && totalDistanceKm > 0
      ? Math.max(0, Math.min(1, 1 - remainingDistanceKm / totalDistanceKm))
      : routeCoords.length > 1
        ? closestIdx / (routeCoords.length - 1)
        : 0;

  return {
    activeStepIndex,
    currentManeuver,
    nextManeuver,
    distanceToNextTurnKm,
    remainingDistanceKm,
    remainingEtaMinutes,
    closestPointIndex: closestIdx,
    completionRatio: Number(completionRatio.toFixed(3)),
  };
}

export function isArrivalDetected(
  location: LatLon | null,
  destination: LatLon | null,
  thresholdMeters: number = ARRIVAL_DETECTION_RADIUS_METERS,
  accuracyMeters?: number | null,
): boolean {
  if (!location || !destination) return false;
  if (typeof accuracyMeters === 'number' && accuracyMeters > 85) {
    return false;
  }
  return haversineMeters(location, destination) <= thresholdMeters;
}

/**
 * Converts reliable GPS speed (m/s) into smoothed km/h.
 * Returns null if speed is missing, negative, or implausible glitch.
 */
export function computeSmoothedSpeedKmh(
  rawSpeedMs: number | null | undefined,
  previousSpeedKmh: number | null,
  accuracyMeters?: number | null,
): number | null {
  if (
    typeof rawSpeedMs !== 'number' ||
    !Number.isFinite(rawSpeedMs) ||
    rawSpeedMs < 0
  ) {
    return null;
  }
  if (typeof accuracyMeters === 'number' && accuracyMeters > 75) {
    return previousSpeedKmh;
  }
  // Suppress GPS stationary noise below ~1.4 km/h
  if (rawSpeedMs < 0.4) {
    return previousSpeedKmh !== null && previousSpeedKmh > 6
      ? Math.round(previousSpeedKmh * 0.4)
      : 0;
  }
  const rawKmh = rawSpeedMs * 3.6;
  // Guard impossible teleportation spikes (> 180 km/h city envelope)
  if (rawKmh > 180) {
    return previousSpeedKmh;
  }
  if (previousSpeedKmh === null || !Number.isFinite(previousSpeedKmh)) {
    return Math.round(rawKmh);
  }
  // EMA smoothing prevents sudden jittery jumps
  return Math.round(previousSpeedKmh * 0.65 + rawKmh * 0.35);
}

/**
 * Computes true clockwise bearing [0..360) in degrees from point A to point B.
 */
export function computeBearingDegrees(from: LatLon, to: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLon = toRad(to.lon - from.lon);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = (toDeg(Math.atan2(y, x)) + 360) % 360;
  return Number.isFinite(brng) ? brng : 0;
}

/**
 * Shortest-arc angular smoothing across the 0/360 boundary.
 */
export function smoothAngleDegrees(
  targetDeg: number,
  previousDeg: number | null,
  alpha: number = 0.4,
): number {
  const normalizedTarget = ((targetDeg % 360) + 360) % 360;
  if (previousDeg === null || !Number.isFinite(previousDeg)) {
    return normalizedTarget;
  }
  const normalizedPrev = ((previousDeg % 360) + 360) % 360;
  let delta = normalizedTarget - normalizedPrev;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return ((normalizedPrev + delta * alpha) % 360 + 360) % 360;
}

/**
 * Resolves user travel orientation bearing strictly from movement / compass,
 * completely distinct from next-turn maneuver arrows.
 */
export function resolveUserHeadingDegrees(params: {
  gpsHeading?: number | null;
  speedMs?: number | null;
  compassHeading?: number | null;
  previousFix?: LatLon | null;
  currentFix?: LatLon | null;
  previousHeading?: number | null;
}): number | null {
  let candidate: number | null = null;
  const moving =
    typeof params.speedMs === 'number' &&
    Number.isFinite(params.speedMs) &&
    params.speedMs >= 1.0;

  if (
    moving &&
    typeof params.gpsHeading === 'number' &&
    Number.isFinite(params.gpsHeading) &&
    params.gpsHeading >= 0
  ) {
    candidate = params.gpsHeading;
  } else if (
    params.previousFix &&
    params.currentFix &&
    haversineMeters(params.previousFix, params.currentFix) >= 4
  ) {
    candidate = computeBearingDegrees(params.previousFix, params.currentFix);
  } else if (
    typeof params.compassHeading === 'number' &&
    Number.isFinite(params.compassHeading) &&
    params.compassHeading >= 0
  ) {
    candidate = params.compassHeading;
  } else if (
    typeof params.gpsHeading === 'number' &&
    Number.isFinite(params.gpsHeading) &&
    params.gpsHeading >= 0
  ) {
    candidate = params.gpsHeading;
  }

  if (candidate === null) return params.previousHeading ?? null;
  return smoothAngleDegrees(candidate, params.previousHeading ?? null, 0.45);
}

/**
 * Maps Valhalla maneuver types to next-turn indicator icons.
 */
export function resolveManeuverDirection(
  maneuver: RouteManeuver | null | undefined,
): ManeuverDirectionKind {
  if (!maneuver) return 'straight';
  switch (maneuver.type) {
    case 4:
    case 5:
    case 6:
      return 'destination';
    case 9:
    case 12:
    case 18:
    case 20:
      return 'slight_right';
    case 10:
    case 21:
      return 'turn_right';
    case 11:
      return 'sharp_right';
    case 14:
    case 19:
      return 'slight_left';
    case 15:
    case 22:
      return 'turn_left';
    case 16:
      return 'sharp_left';
    case 13:
    case 17:
      return 'u_turn';
    case 26:
    case 27:
      return 'roundabout';
    default: {
      const text = maneuver.instruction.toLowerCase();
      if (text.includes('u-turn')) return 'u_turn';
      if (text.includes('roundabout')) return 'roundabout';
      if (text.includes('sharp right')) return 'sharp_right';
      if (text.includes('slight right') || text.includes('keep right')) {
        return 'slight_right';
      }
      if (text.includes('right')) return 'turn_right';
      if (text.includes('sharp left')) return 'sharp_left';
      if (text.includes('slight left') || text.includes('keep left')) {
        return 'slight_left';
      }
      if (text.includes('left')) return 'turn_left';
      if (text.includes('destination') || text.includes('arrive')) {
        return 'destination';
      }
      return 'straight';
    }
  }
}

/**
 * Returns non-empty human-readable maneuver text, falling back to semantic
 * maneuver direction only when a cached route lacks explicit instruction copy.
 */
export function resolveManeuverText(
  maneuver: RouteManeuver | null | undefined,
): string {
  if (!maneuver) return '';
  const explicit = maneuver.instruction?.trim();
  if (explicit) return explicit;
  const road =
    Array.isArray(maneuver.streetNames) && maneuver.streetNames.length > 0
      ? ` onto ${maneuver.streetNames[0]}`
      : '';
  const dir = resolveManeuverDirection(maneuver);
  switch (dir) {
    case 'destination':
      return 'Arrive at destination';
    case 'turn_right':
      return `Turn right${road}`;
    case 'slight_right':
      return `Keep right${road}`;
    case 'sharp_right':
      return `Sharp right${road}`;
    case 'turn_left':
      return `Turn left${road}`;
    case 'slight_left':
      return `Keep left${road}`;
    case 'sharp_left':
      return `Sharp left${road}`;
    case 'u_turn':
      return `Make a U-turn${road}`;
    case 'roundabout':
      return `Take the roundabout${road}`;
    default:
      return `Continue${road || ' along route'}`;
  }
}

export function splitRouteAtUserPosition(
  routeCoords: LatLon[],
  closestIdx: number,
): { traveled: LatLon[]; remaining: LatLon[] } {
  if (routeCoords.length < 2) {
    return { traveled: [], remaining: routeCoords };
  }
  const idx = Math.max(0, Math.min(routeCoords.length - 1, closestIdx));
  return {
    traveled: idx >= 1 ? routeCoords.slice(0, idx + 1) : [],
    remaining: routeCoords.slice(idx),
  };
}

export interface CompletedTripSummary {
  distanceKm: number | null;
  durationMinutes: number | null;
  completedAtLabel: string | null;
  hasReliableTrail: boolean;
}

export function buildCompletedTripSummary(params: {
  trip: TripSummary | null;
  trail: MapLocationPoint[];
  plannedRouteKm: number | null;
}): CompletedTripSummary {
  const { trip, trail, plannedRouteKm } = params;
  let trailMeters = 0;
  const hasReliableTrail = trail.length >= 2;
  if (hasReliableTrail) {
    for (let i = 0; i < trail.length - 1; i++) {
      trailMeters += haversineMeters(trail[i], trail[i + 1]);
    }
  }

  const distanceKm = hasReliableTrail
    ? Number((trailMeters / 1000).toFixed(2))
    : plannedRouteKm;

  let durationMinutes: number | null = null;
  const startIso = trip?.startTime ?? trail[0]?.timestamp ?? null;
  const endIso =
    trip?.endTime ?? (trail.length > 0 ? trail[trail.length - 1].timestamp : null);
  if (startIso && endIso) {
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60_000));
    }
  }

  const completedAtLabel = endIso ? new Date(endIso).toLocaleString() : null;

  return {
    distanceKm,
    durationMinutes,
    completedAtLabel,
    hasReliableTrail,
  };
}

/**
 * Converts any SafeZone (Polygon geometry or circular centerLat/centerLon/radius)
 * into a GeoJSON Polygon Feature so circular SafeZones are always visible.
 */
export function safeZoneToGeoJsonFeature(
  zone: SafeZoneItem,
): GeoJSON.Feature | null {
  if (zone.geometry?.coordinates?.length > 0) {
    return {
      type: 'Feature',
      properties: { name: zone.name, color: zone.color },
      geometry: {
        type: 'Polygon',
        coordinates: zone.geometry.coordinates,
      },
    };
  }

  if (
    typeof zone.centerLat === 'number' &&
    typeof zone.centerLon === 'number' &&
    typeof zone.radius === 'number' &&
    zone.radius > 0
  ) {
    const steps = 32;
    const latRad = (zone.centerLat * Math.PI) / 180;
    const dLat = zone.radius / 111_320;
    const dLon = zone.radius / (111_320 * Math.max(0.2, Math.cos(latRad)));
    const ring: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * 2 * Math.PI;
      ring.push([
        zone.centerLon + dLon * Math.cos(angle),
        zone.centerLat + dLat * Math.sin(angle),
      ]);
    }
    return {
      type: 'Feature',
      properties: { name: zone.name, color: zone.color },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    };
  }

  return null;
}

export interface OffRouteEvaluationResult {
  shouldReroute: boolean;
  distanceMeters: number;
  consecutiveOffRoute: number;
  ignoredReason?: 'poor_accuracy' | 'no_route' | 'cooldown' | 'sample_too_soon';
}

/**
 * Hysteresis & accuracy-gated detector for automatic active navigation rerouting.
 * Filters out momentary GPS drift/poor accuracy while reacting promptly (~120m+)
 * on real off-route turns.
 */
export class OffRouteMonitor {
  private consecutiveCount = 0;
  private lastSampleMs = 0;
  private lastRerouteMs = 0;

  constructor(
    private readonly offRouteThresholdMeters = 120,
    private readonly maxAccuracyMeters = 55,
    private readonly consecutiveRequired = 2,
    private readonly minSampleGapMs = 3_000,
    private readonly rerouteCooldownMs = 25_000,
  ) {}

  reset(): void {
    this.consecutiveCount = 0;
    this.lastSampleMs = 0;
  }

  markRerouted(nowMs = Date.now()): void {
    this.consecutiveCount = 0;
    this.lastRerouteMs = nowMs;
  }

  evaluate(
    point: LatLon & { accuracy?: number | null },
    routeCoords: LatLon[],
    nowMs = Date.now(),
  ): OffRouteEvaluationResult {
    if (routeCoords.length < 2) {
      return {
        shouldReroute: false,
        distanceMeters: 0,
        consecutiveOffRoute: 0,
        ignoredReason: 'no_route',
      };
    }

    if (
      typeof point.accuracy === 'number' &&
      Number.isFinite(point.accuracy) &&
      point.accuracy > this.maxAccuracyMeters
    ) {
      return {
        shouldReroute: false,
        distanceMeters: 0,
        consecutiveOffRoute: this.consecutiveCount,
        ignoredReason: 'poor_accuracy',
      };
    }

    const distanceMeters = Math.round(
      minDistanceToPolylineMeters(point, routeCoords),
    );
    const dynamicThreshold = Math.max(
      this.offRouteThresholdMeters,
      Math.round((point.accuracy ?? 0) * 1.4),
    );

    if (distanceMeters <= dynamicThreshold) {
      this.consecutiveCount = 0;
      this.lastSampleMs = nowMs;
      return {
        shouldReroute: false,
        distanceMeters,
        consecutiveOffRoute: 0,
      };
    }

    if (this.lastRerouteMs > 0 && nowMs - this.lastRerouteMs < this.rerouteCooldownMs) {
      return {
        shouldReroute: false,
        distanceMeters,
        consecutiveOffRoute: this.consecutiveCount,
        ignoredReason: 'cooldown',
      };
    }

    if (this.lastSampleMs > 0 && nowMs - this.lastSampleMs < this.minSampleGapMs) {
      return {
        shouldReroute: false,
        distanceMeters,
        consecutiveOffRoute: this.consecutiveCount,
        ignoredReason: 'sample_too_soon',
      };
    }

    this.lastSampleMs = nowMs;
    this.consecutiveCount += 1;
    const shouldReroute = this.consecutiveCount >= this.consecutiveRequired;
    return {
      shouldReroute,
      distanceMeters,
      consecutiveOffRoute: this.consecutiveCount,
    };
  }
}

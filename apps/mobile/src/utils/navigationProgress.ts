import type { RouteManeuver } from '../api/trips';
import { haversineMeters, type LatLon } from '../bot/routeDeviation';

export const ARRIVAL_DETECTION_RADIUS_METERS = 80;

export interface TurnByTurnProgress {
  activeStepIndex: number;
  currentManeuver: RouteManeuver | null;
  nextManeuver: RouteManeuver | null;
  distanceToNextTurnKm: number | null;
  remainingDistanceKm: number | null;
  remainingEtaMinutes: number | null;
}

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

  return {
    activeStepIndex,
    currentManeuver,
    nextManeuver,
    distanceToNextTurnKm,
    remainingDistanceKm,
    remainingEtaMinutes,
  };
}

export function isArrivalDetected(
  location: LatLon | null,
  destination: LatLon | null,
  thresholdMeters: number = ARRIVAL_DETECTION_RADIUS_METERS,
): boolean {
  if (!location || !destination) return false;
  return haversineMeters(location, destination) <= thresholdMeters;
}

import type { TripEtaResponse } from '../api/trips';
import type {
  MapLocationPoint,
  SafeZoneItem,
  TripSummary,
} from '../store/tripStore';
import { haversineMeters, type LatLon } from './routeDeviation';
import type { RouteDeviationEvent } from './types';

export interface JourneySnapshot {
  hasActiveTrip: boolean;
  trip: TripSummary | null;
  plannedTrip: TripSummary | null;
  recentTripCount: number;
  elapsedMinutes: number | null;
  remainingDistanceKm: number | null;
  totalDirectDistanceKm: number | null;
  trailPointCount: number;
  hasCoordinates: boolean;
  insideSafeZones: string[];
  nearestSafeZone: { name: string; distanceMeters: number } | null;
  activeDeviation: RouteDeviationEvent | null;
}

function toLatLon(lat: number | null, lon: number | null): LatLon | null {
  if (typeof lat !== 'number' || typeof lon !== 'number') {
    return null;
  }
  return { lat, lon };
}

function findCircularSafeZoneMatch(
  location: MapLocationPoint,
  safeZones: SafeZoneItem[],
): { inside: string[]; nearest: { name: string; distanceMeters: number } | null } {
  const point: LatLon = { lat: location.lat, lon: location.lon };
  const inside: string[] = [];
  let nearest: { name: string; distanceMeters: number } | null = null;

  for (const zone of safeZones) {
    if (!zone.active) continue;
    const center = toLatLon(zone.centerLat, zone.centerLon);
    if (!center) continue;
    const dist = Math.round(haversineMeters(point, center));
    if (zone.radius !== null && dist <= zone.radius) {
      inside.push(zone.name);
    }
    if (!nearest || dist < nearest.distanceMeters) {
      nearest = { name: zone.name, distanceMeters: dist };
    }
  }

  return { inside, nearest };
}

/**
 * Computes a grounded snapshot of trip progress, distances, and safe zones from local state.
 * Never fabricates coordinates, ETA, or route data when unavailable.
 */
export function buildJourneySnapshot(params: {
  activeTrip: TripSummary | null;
  trips?: TripSummary[];
  latestLocation: MapLocationPoint | null;
  trailCount?: number;
  safeZones?: SafeZoneItem[];
  activeDeviation: RouteDeviationEvent | null;
}): JourneySnapshot {
  const {
    activeTrip,
    trips = [],
    latestLocation,
    trailCount = 0,
    safeZones = [],
    activeDeviation,
  } = params;

  const trip = activeTrip ?? trips.find((t) => t.status === 'ACTIVE') ?? null;
  const plannedTrip = trips.find((t) => t.status === 'PLANNED') ?? null;

  let elapsedMinutes: number | null = null;
  if (trip?.startTime) {
    const startMs = Date.parse(trip.startTime);
    if (!Number.isNaN(startMs)) {
      const endMs = trip.endTime ? Date.parse(trip.endTime) : Date.now();
      if (!Number.isNaN(endMs) && endMs >= startMs) {
        elapsedMinutes = Math.max(0, Math.round((endMs - startMs) / 60000));
      }
    }
  }

  const startCoord = trip ? toLatLon(trip.startLat, trip.startLon) : null;
  const endCoord = trip ? toLatLon(trip.endLat, trip.endLon) : null;

  let remainingDistanceKm: number | null = null;
  if (latestLocation && endCoord) {
    remainingDistanceKm = Number(
      (
        haversineMeters(
          { lat: latestLocation.lat, lon: latestLocation.lon },
          endCoord,
        ) / 1000
      ).toFixed(2),
    );
  }

  let totalDirectDistanceKm: number | null = null;
  if (startCoord && endCoord) {
    totalDirectDistanceKm = Number(
      (haversineMeters(startCoord, endCoord) / 1000).toFixed(2),
    );
  }

  const safeZoneInfo = latestLocation
    ? findCircularSafeZoneMatch(latestLocation, safeZones)
    : { inside: [], nearest: null };

  return {
    hasActiveTrip: Boolean(trip && trip.status === 'ACTIVE'),
    trip,
    plannedTrip,
    recentTripCount: trips.length,
    elapsedMinutes,
    remainingDistanceKm,
    totalDirectDistanceKm,
    trailPointCount: trailCount,
    hasCoordinates: Boolean(latestLocation),
    insideSafeZones: safeZoneInfo.inside,
    nearestSafeZone: safeZoneInfo.nearest,
    activeDeviation,
  };
}

export function formatDurationLabel(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function formatEtaText(
  snapshot: JourneySnapshot,
  liveEta: TripEtaResponse | null,
  isHinglish: boolean,
): string {
  if (!snapshot.trip) {
    return isHinglish
      ? 'Abhi koi active trip nahi hai, isliye destination ya ETA data available nahi hai.'
      : 'There is no active trip right now, so destination and ETA data are unavailable.';
  }

  if (liveEta) {
    const etaLabel = formatDurationLabel(Math.round(liveEta.etaMinutes));
    const distLabel = `${liveEta.distanceKm.toFixed(1)} km`;
    return isHinglish
      ? `Current route ETA lagbhag ${etaLabel} hai (${distLabel} bacha hai).`
      : `Your current route ETA is about ${etaLabel} (${distLabel} remaining).`;
  }

  if (
    snapshot.trip.endLat !== null &&
    snapshot.trip.endLon !== null &&
    snapshot.remainingDistanceKm !== null
  ) {
    return isHinglish
      ? `Live traffic ETA abhi fetch nahi hua, par destination (${snapshot.trip.endLat.toFixed(4)}, ${snapshot.trip.endLon.toFixed(4)}) se straight-line doori ${snapshot.remainingDistanceKm} km hai.`
      : `Live route ETA is unavailable offline, but your destination (${snapshot.trip.endLat.toFixed(4)}, ${snapshot.trip.endLon.toFixed(4)}) is ${snapshot.remainingDistanceKm} km away in a straight line.`;
  }

  if (snapshot.trip.endLat !== null && snapshot.trip.endLon !== null) {
    return isHinglish
      ? `Destination coordinates (${snapshot.trip.endLat.toFixed(4)}, ${snapshot.trip.endLon.toFixed(4)}) set hain, par abhi GPS fix ya live route ETA available nahi hai.`
      : `Your destination is set at (${snapshot.trip.endLat.toFixed(4)}, ${snapshot.trip.endLon.toFixed(4)}), but a live GPS fix or route ETA is not available yet.`;
  }

  return isHinglish
    ? `Trip "${snapshot.trip.title || 'Active Trip'}" chal rahi hai, lekin is trip mein destination coordinates set nahi hain, isliye ETA calculate nahi ho sakta.`
    : `Trip "${snapshot.trip.title || 'Active Trip'}" does not have destination coordinates set, so I cannot calculate an ETA.`;
}

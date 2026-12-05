import { calculateTripRoute, updateTripDestination } from '../api/trips';
import type { MapLocationPoint } from '../store/tripStore';
import { haversineMeters } from './routeDeviation';

export type SafePlaceCategory = 'police' | 'hospital' | 'staffed_public';

export interface VerifiedEscapePlace {
  id: string;
  name: string;
  category: SafePlaceCategory;
  lat: number;
  lon: number;
  distanceMeters: number;
  reason: string;
}

export type EscapeSearchResult =
  | {
      ok: true;
      places: VerifiedEscapePlace[];
      sourceLabel: string;
    }
  | {
      ok: false;
      reason: 'offline' | 'no-location' | 'empty' | 'fetch-failed';
      message: string;
    };

interface OverpassElement {
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const OVERPASS_TIMEOUT_MS = 9000;
const SEARCH_RADIUS_METERS = 3500;
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function classifyOsmPlace(tags: Record<string, string> | undefined): {
  category: SafePlaceCategory;
  reason: string;
} | null {
  if (!tags) return null;
  if (tags.amenity === 'police') {
    return {
      category: 'police',
      reason: 'Verified police station on OpenStreetMap for immediate law-enforcement help.',
    };
  }
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic') {
    return {
      category: 'hospital',
      reason: 'Medical facility with staffed reception and bright night lighting.',
    };
  }
  if (
    tags.amenity === 'fuel' ||
    tags.amenity === 'pharmacy' ||
    tags.opening_hours === '24/7'
  ) {
    return {
      category: 'staffed_public',
      reason:
        tags.opening_hours === '24/7'
          ? 'Marked 24/7 open public place with staff and visibility.'
          : 'Staffed public point (fuel/pharmacy) usually lit at night.',
    };
  }
  return null;
}

/**
 * Queries OpenStreetMap Overpass API around real GPS coordinates for verified nearby
 * police stations, hospitals, and staffed public places. Never invents locations.
 */
export async function findVerifiedEscapePlaces(
  location: MapLocationPoint | null,
  isOnline: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<EscapeSearchResult> {
  if (!isOnline) {
    return {
      ok: false,
      reason: 'offline',
      message:
        'Escape Planner cannot query nearby places while offline. Head toward a busy main road or open shop, or call 112 immediately.',
    };
  }

  if (!location) {
    return {
      ok: false,
      reason: 'no-location',
      message:
        'I cannot search for nearby safe places without a current GPS fix. Enable location access or open Live Map first.',
    };
  }

  const query = `[out:json][timeout:8];(node(around:${SEARCH_RADIUS_METERS},${location.lat.toFixed(5)},${location.lon.toFixed(5)})["amenity"~"^(police|hospital|clinic|fuel|pharmacy)$"];way(around:${SEARCH_RADIUS_METERS},${location.lat.toFixed(5)},${location.lon.toFixed(5)})["amenity"~"^(police|hospital|clinic|fuel|pharmacy)$"];);out center 18;`;

  let elements: OverpassElement[] = [];
  let succeeded = false;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'NoctOwl-Safety-Assistant/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!res.ok) {
        continue;
      }

      const json = (await res.json()) as { elements?: OverpassElement[] };
      elements = Array.isArray(json.elements) ? json.elements : [];
      succeeded = true;
      break;
    } catch {
      // Try fallback mirror before reporting failure
    } finally {
      clearTimeout(timer);
    }
  }

  if (!succeeded) {
    return {
      ok: false,
      reason: 'fetch-failed',
      message:
        'Escape Planner could not reach OpenStreetMap right now. Move to a well-lit main road or dial 112 if unsafe.',
    };
  }

  const mapped: VerifiedEscapePlace[] = [];
    for (const el of elements) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;

      const classified = classifyOsmPlace(el.tags);
      if (!classified) continue;

      const name =
        el.tags?.name?.trim() ||
        (classified.category === 'police'
          ? 'Police Station'
          : classified.category === 'hospital'
            ? 'Hospital / Clinic'
            : 'Staffed Public Stop');

      const distanceMeters = Math.round(
        haversineMeters({ lat: location.lat, lon: location.lon }, { lat, lon }),
      );

      mapped.push({
        id: `osm-${el.id}`,
        name,
        category: classified.category,
        lat,
        lon,
        distanceMeters,
        reason: classified.reason,
      });
    }

    if (mapped.length === 0) {
      return {
        ok: false,
        reason: 'empty',
        message: `No verified police stations, hospitals, or staffed stops were returned within ${(SEARCH_RADIUS_METERS / 1000).toFixed(1)} km in OpenStreetMap.`,
      };
    }

    mapped.sort((a, b) => a.distanceMeters - b.distanceMeters);
    return {
      ok: true,
      places: mapped.slice(0, 4),
      sourceLabel: 'OpenStreetMap Overpass',
    };
}

/**
 * Integrates a chosen verified escape place into the active trip's Valhalla route when online.
 */
export async function routeActiveTripToEscapePlace(
  tripId: string,
  place: VerifiedEscapePlace,
): Promise<{ ok: boolean; message: string }> {
  try {
    await updateTripDestination(tripId, place.lat, place.lon);
    const route = await calculateTripRoute(tripId);
    return {
      ok: true,
      message: `Valhalla route updated toward ${place.name} (~${route.distanceKm.toFixed(1)} km, ETA ${Math.round(route.etaMinutes)} min). Open Live Map to follow it.`,
    };
  } catch {
    return {
      ok: false,
      message: `Could not compute a Valhalla route to ${place.name} right now. Coordinates: ${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}.`,
    };
  }
}

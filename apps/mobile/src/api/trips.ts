import {
  MapLocationPoint,
  SafeZoneItem,
  TripStatus,
  TripSummary,
} from '../store/tripStore';
import { apiClient } from './client';

export interface TripTrailResponse {
  locations: MapLocationPoint[];
  route?: unknown;
}

export interface TripMarkersResponse {
  start: { lat: number; lon: number } | null;
  end: { lat: number; lon: number } | null;
  latestLocation: MapLocationPoint | null;
  safeZones: SafeZoneItem[];
}

export interface TripEtaResponse {
  distanceKm: number;
  etaMinutes: number;
  routeSummary: {
    length: number;
    time: number;
  };
}

export async function listTrips(): Promise<TripSummary[]> {
  try {
    const res = await apiClient.get<TripSummary[]>('/trips');
    return res.data;
  } catch (error: unknown) {
    console.error('listTrips failed:', error);
    throw error;
  }
}

export async function createTrip(input: {
  title?: string;
  startLat?: number;
  startLon?: number;
  endLat?: number;
  endLon?: number;
}): Promise<TripSummary> {
  try {
    const res = await apiClient.post<TripSummary>('/trips', input, {
      timeout: 4500,
    });
    return res.data;
  } catch (error: unknown) {
    console.error('createTrip failed:', error);
    throw error;
  }
}

export async function getTrip(tripId: string): Promise<TripSummary> {
  try {
    const res = await apiClient.get<TripSummary>(`/trips/${tripId}`);
    return res.data;
  } catch (error: unknown) {
    console.error('getTrip failed:', error);
    throw error;
  }
}

export async function updateTripStatus(
  tripId: string,
  status: TripStatus,
): Promise<TripSummary> {
  try {
    const res = await apiClient.patch<TripSummary>(`/trips/${tripId}/status`, {
      status,
    });
    return res.data;
  } catch (error: unknown) {
    console.error('updateTripStatus failed:', error);
    throw error;
  }
}

export async function triggerEmergency(
  tripId?: string,
  metadata?: Record<string, unknown>,
): Promise<{ notificationId: string; status: string }> {
  try {
    const res = await apiClient.post<{ notificationId: string; status: string }>(
      '/emergency/trigger',
      { tripId, metadata },
    );
    return res.data;
  } catch (error: unknown) {
    console.error('triggerEmergency failed:', error);
    throw error;
  }
}

export async function getTripTrail(tripId: string): Promise<TripTrailResponse> {
  try {
    const res = await apiClient.get<TripTrailResponse>(
      `/trips/${tripId}/map/trail`,
    );
    return res.data;
  } catch (error: unknown) {
    console.error('getTripTrail failed:', error);
    throw error;
  }
}

export async function getTripMarkers(
  tripId: string,
): Promise<TripMarkersResponse> {
  try {
    const res = await apiClient.get<TripMarkersResponse>(
      `/trips/${tripId}/map/markers`,
    );
    return res.data;
  } catch (error: unknown) {
    console.error('getTripMarkers failed:', error);
    throw error;
  }
}

export async function getTripEta(tripId: string): Promise<TripEtaResponse> {
  try {
    const res = await apiClient.get<TripEtaResponse>(`/trips/${tripId}/eta`);
    return res.data;
  } catch (error: unknown) {
    console.error('getTripEta failed:', error);
    throw error;
  }
}

export interface RouteManeuver {
  instruction: string;
  lengthKm: number;
  timeSeconds: number;
  type: number;
  streetNames?: string[];
  beginShapeIndex?: number;
  endShapeIndex?: number;
}

export interface RouteLeg {
  summary: { length: number; time: number };
  shape: string;
  maneuvers?: RouteManeuver[];
}

export interface RouteDetail {
  tripId: string;
  kind?: 'safety_prioritized' | 'balanced' | 'shortest';
  label?: string;
  distanceKm: number;
  etaMinutes: number;
  routeSummary: { length: number; time: number };
  legs: RouteLeg[];
  cached: boolean;
  recommended?: boolean;
  riskScore?: number | null;
  dataConfidence?: number;
  riskFactors?: string[];
  blackSpotsOnRoute?: number;
  scoringVersion?: string;
  publicPresence?: {
    method: string;
    visibilityScore: number;
    lightingSummary: string;
    safeZonesNearby: number;
    limitation: string;
  };
  collectiveRouteMemory?: {
    available: boolean;
    minimumThreshold: number;
    timeWindow?: 'EVENING' | 'LATE_NIGHT' | 'EARLY_MORNING' | 'DAYTIME';
    distinctUsersBucket: string;
    freshnessWeight?: number;
    staleContributorsReduced?: number;
    verifiedCommunityReports?: number;
    method: string;
    disclaimer?: string;
    note: string;
  };
  scoringFactors?: {
    accidentRisk: number;
    verifiedHazard: number;
    lightingDeficiency: number;
    isolationEstimate: number;
    userHarshPenalty: number;
    emergencyAccessBonus: number;
  };
}

export interface SafeRouteResponse {
  tripId: string;
  recommended: RouteDetail;
  shortest: RouteDetail;
  balanced?: RouteDetail;
  alternatives?: RouteDetail[];
  coverage?: {
    supported: boolean;
    city: string;
    limitationNotice?: string;
  };
  riskScore: number;
  dataConfidence?: number;
  scoringVersion?: string;
  riskFactors: string[];
  blackSpotsOnRoute?: number;
  collectiveRouteMemory?: RouteDetail['collectiveRouteMemory'];
  fallback?: boolean;
  reason?: string;
}

export interface GeocodeResult {
  display_name: string;
  lat: string;
  lon: string;
}

export async function calculateSafeRoute(
  tripId: string,
  coords?: {
    startLat?: number;
    startLon?: number;
    endLat?: number;
    endLon?: number;
  },
): Promise<SafeRouteResponse> {
  try {
    const res = coords
      ? await apiClient.post<SafeRouteResponse>(
          `/trips/${tripId}/safe-route`,
          coords,
        )
      : await apiClient.post<SafeRouteResponse>(`/trips/${tripId}/safe-route`);
    return res.data;
  } catch (error: unknown) {
    console.error('calculateSafeRoute failed:', error);
    throw error;
  }
}

export async function updateTripDestination(
  tripId: string,
  endLat: number,
  endLon: number,
): Promise<TripSummary> {
  const res = await apiClient.patch<TripSummary>(
    `/trips/${tripId}/destination`,
    { endLat, endLon },
  );
  return res.data;
}

export async function selectTripRoute(
  tripId: string,
  route: {
    routeSummary: { length: number; time: number };
    legs: RouteLeg[];
  },
): Promise<{ cached: true; tripId: string }> {
  const res = await apiClient.post<{ cached: true; tripId: string }>(
    `/trips/${tripId}/select-route`,
    route,
  );
  return res.data;
}

export async function replanTripRoute(
  tripId: string,
  input: {
    currentLat: number;
    currentLon: number;
    selectedKind?: 'safety_prioritized' | 'balanced' | 'shortest';
  },
): Promise<SafeRouteResponse> {
  const res = await apiClient.post<SafeRouteResponse>(
    `/trips/${tripId}/replan`,
    input,
  );
  return res.data;
}

export async function calculateTripRoute(
  tripId: string,
): Promise<{ tripId: string; distanceKm: number; etaMinutes: number }> {
  const res = await apiClient.post<{
    tripId: string;
    distanceKm: number;
    etaMinutes: number;
  }>(`/trips/${tripId}/route`);
  return res.data;
}

export async function acknowledgeEmergencyNotification(
  notificationId: string,
): Promise<{ notificationId: string; status: string }> {
  const res = await apiClient.patch<{ notificationId: string; status: string }>(
    `/emergency/${notificationId}/acknowledge`,
  );
  return res.data;
}

export async function safeCheck(
  tripId: string,
): Promise<{ status: string; message: string }> {
  try {
    const res = await apiClient.post<{ status: string; message: string }>(
      `/trips/${tripId}/safe-check`,
    );
    return res.data;
  } catch (error: unknown) {
    console.error('safeCheck failed:', error);
    throw error;
  }
}

export async function recordHarshEvent(
  tripId: string,
  event: {
    type: 'HARSH_BRAKE' | 'HARSH_ACCEL' | 'HARSH_CORNER';
    lat: number;
    lon: number;
    timestamp?: string;
  },
): Promise<{ id: string }> {
  try {
    const res = await apiClient.post<{ id: string }>(
      `/trips/${tripId}/harsh-events`,
      event,
    );
    return res.data;
  } catch (error: unknown) {
    console.error('recordHarshEvent failed:', error);
    throw error;
  }
}

export async function geocodeAddress(query: string): Promise<GeocodeResult[]> {
  try {
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Prefer NoctOwl backend cached search (/maps/intelligence/search) first to reduce client Nominatim load
    try {
      const backendRes = await apiClient.get<
        Array<{ name: string; subtitle?: string | null; lat: number; lon: number }>
      >('/maps/intelligence/search', {
        params: { q: trimmed },
        timeout: 6000,
      });
      if (Array.isArray(backendRes.data) && backendRes.data.length > 0) {
        return backendRes.data.map((item) => ({
          display_name: item.subtitle
            ? `${item.name}, ${item.subtitle}`
            : item.name,
          lat: String(item.lat),
          lon: String(item.lon),
        }));
      }
    } catch {
      // Fall back to direct Nominatim only if backend search is unavailable
    }

    const encoded = encodeURIComponent(trimmed);
    const url = `https://nominatim.openstreetmap.org/search?q=${encoded}&format=json&limit=5`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'NoctOwl-Mobile/1.0',
      },
    });
    if (!res.ok) {
      return [];
    }
    const data = (await res.json()) as GeocodeResult[];
    return data;
  } catch (error: unknown) {
    console.warn('geocodeAddress failed:', error);
    return [];
  }
}

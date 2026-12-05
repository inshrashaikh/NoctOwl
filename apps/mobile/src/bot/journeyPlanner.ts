import type { TripEtaResponse } from '../api/trips';
import type { MapLocationPoint, TripSummary } from '../store/tripStore';
import type { VerifiedEscapePlace } from './escapePlanner';
import { haversineMeters } from './routeDeviation';
import type {
  JourneyPlanDraft,
  JourneyPlanMode,
  JourneyPlanStop,
  JourneyRouteOption,
  SafetyMemoryState,
} from './types';
import type { WeatherLookupResult } from './weatherService';

const NOMINATIM_TIMEOUT_MS = 7000;

export interface GeocodedPlace {
  label: string;
  lat: number;
  lon: number;
}

export interface ParsedJourneyIntent {
  destinationQuery: string | null;
  stopQuery: string | null;
  mode: JourneyPlanMode | null;
  departureLabel: string | null;
  isReturnTrip: boolean;
}

export interface JourneyPlanOutcome {
  draft: JourneyPlanDraft;
  summaryText: string;
  feasibilityWarnings: string[];
  safeHavens: VerifiedEscapePlace[];
}

export interface ReplanOutcome {
  draft: JourneyPlanDraft;
  changedFields: string[];
  summaryText: string;
}

/**
 * Extracts destination, intermediate stops, transport mode, departure hint, and return-leg flags
 * from natural English and Hinglish journey requests.
 */
export function parseJourneyPrompt(text: string): ParsedJourneyIntent {
  const cleaned = text.trim();
  const lower = cleaned.toLowerCase();

  let mode: JourneyPlanMode | null = null;
  if (/\b(walk|walking|on foot|paidal)\b/i.test(lower)) {
    mode = 'walk';
  } else if (/\b(bike|bicycle|cycle|two[- ]?wheeler|scooter|scooty)\b/i.test(lower)) {
    mode = 'bike';
  } else if (/\b(cab|taxi|auto|car|uber|ola|rideshare)\b/i.test(lower)) {
    mode = 'cab';
  }

  const isReturnTrip =
    /\b(return trip|return journey|way back|back home|wapas|vaapas|round trip)\b/i.test(
      lower,
    );

  let departureLabel: string | null = null;
  const atTimeMatch = cleaned.match(
    /\b(?:at|around|baje)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i,
  );
  const inMinsMatch = cleaned.match(
    /\b(?:in|after|baad)\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i,
  );
  const laterMatch = /\b(later|thodi der|baad mein)\b/i.test(lower);
  if (atTimeMatch?.[1]) {
    departureLabel = `Around ${atTimeMatch[1].trim()}`;
  } else if (inMinsMatch?.[1]) {
    departureLabel = `In ${inMinsMatch[1]} min`;
  } else if (/\b(now|abhi|immediately|right now)\b/i.test(lower)) {
    departureLabel = 'Now';
  } else if (laterMatch) {
    departureLabel = 'Later tonight';
  }

  let stopQuery: string | null = null;
  const stopMatch = cleaned.match(
    /\b(?:stop(?:over)?\s+(?:at|by|near)|add\s+(?:a\s+)?stop(?:\s+at|\s+near|\s+by)?|via)\s+([a-zA-Z0-9\s,.-]{2,45}?)(?:\s+(?:before|then|and|by|at)\b|$)/i,
  );
  if (stopMatch?.[1]) {
    stopQuery = stopMatch[1].trim();
  }

  let destinationQuery: string | null = null;
  const destMatch = cleaned.match(
    /\b(?:to|destination(?:\s+to)?|towards|for|tak)\s+([a-zA-Z0-9\s,.-]{2,55}?)(?:\s+(?:by|via|at|in|after|with|before|stop|using)\b|$)/i,
  );
  if (destMatch?.[1]) {
    const candidate = destMatch[1].trim();
    if (
      !/^(cab|walk|walking|bike|auto|car|home|safely|now|safe place|emergency)$/i.test(
        candidate,
      ) ||
      /^home$/i.test(candidate)
    ) {
      destinationQuery = candidate;
    }
  }

  return {
    destinationQuery,
    stopQuery,
    mode,
    departureLabel,
    isReturnTrip,
  };
}

/**
 * Resolves a human-entered place query via OpenStreetMap Nominatim when online.
 * Never fabricates coordinates offline or when Nominatim finds no match.
 */
export async function geocodePlaceNominatim(
  query: string,
  biasLocation: MapLocationPoint | null,
  isOnline: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<GeocodedPlace | null> {
  const trimmed = query.trim();
  if (!isOnline || !trimmed || /^home$/i.test(trimmed)) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NOMINATIM_TIMEOUT_MS);
  try {
    const viewbox = biasLocation
      ? `&viewbox=${(biasLocation.lon - 0.35).toFixed(4)},${(biasLocation.lat + 0.35).toFixed(4)},${(biasLocation.lon + 0.35).toFixed(4)},${(biasLocation.lat - 0.35).toFixed(4)}`
      : '';
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(trimmed)}${viewbox}`;
    const res = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'NoctOwl-Safety-Assistant/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return null;
    }
    const items = (await res.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
    }>;
    const first = items[0];
    if (!first?.lat || !first?.lon) {
      return null;
    }
    const lat = Number(first.lat);
    const lon = Number(first.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      return null;
    }
    return {
      label: (first.display_name || trimmed).split(',').slice(0, 2).join(', '),
      lat,
      lon,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function estimateModeSpeedKmh(mode: JourneyPlanMode): number {
  if (mode === 'walk') return 4.5;
  if (mode === 'bike') return 22;
  return 28;
}

export function buildRouteAlternatives(params: {
  originLat: number | null;
  originLon: number | null;
  destinationLat: number | null;
  destinationLon: number | null;
  stops: JourneyPlanStop[];
  weather?: WeatherLookupResult | null;
  liveEta?: TripEtaResponse | null;
}): JourneyRouteOption[] {
  const {
    originLat,
    originLon,
    destinationLat,
    destinationLon,
    stops,
    weather,
    liveEta,
  } = params;

  if (
    originLat === null ||
    originLon === null ||
    destinationLat === null ||
    destinationLon === null
  ) {
    return [
      {
        mode: 'cab',
        label: 'Cab / Auto-Rideshare',
        distanceKm: null,
        etaMinutes: null,
        source: 'unavailable',
        feasible: true,
        note: 'Verify pickup/drop coordinates to compute Valhalla or distance estimate.',
      },
    ];
  }

  let totalMeters = 0;
  let prevLat = originLat;
  let prevLon = originLon;
  for (const s of stops) {
    if (typeof s.lat === 'number' && typeof s.lon === 'number') {
      totalMeters += haversineMeters(
        { lat: prevLat, lon: prevLon },
        { lat: s.lat, lon: s.lon },
      );
      prevLat = s.lat;
      prevLon = s.lon;
    }
  }
  totalMeters += haversineMeters(
    { lat: prevLat, lon: prevLon },
    { lat: destinationLat, lon: destinationLon },
  );

  const straightKm = Number((totalMeters / 1000).toFixed(2));
  const rainyOrWindy = Boolean(
    weather?.ok &&
      ((weather.rainProbabilityNext3h ?? 0) >= 50 || weather.windKmh >= 30),
  );

  const cabDist =
    liveEta && stops.length === 0 ? Number(liveEta.distanceKm.toFixed(2)) : straightKm;
  const cabEta =
    liveEta && stops.length === 0
      ? liveEta.etaMinutes
      : Math.max(3, Math.round((cabDist / estimateModeSpeedKmh('cab')) * 60) + stops.length * 4);

  const walkEta = Math.max(
    4,
    Math.round((straightKm / estimateModeSpeedKmh('walk')) * 60) + stops.length * 4,
  );
  const bikeEta = Math.max(
    3,
    Math.round((straightKm / estimateModeSpeedKmh('bike')) * 60) + stops.length * 4,
  );

  return [
    {
      mode: 'cab',
      label: 'Cab / Auto',
      distanceKm: cabDist,
      etaMinutes: cabEta,
      source: liveEta && stops.length === 0 ? 'valhalla' : 'straight_line_estimate',
      feasible: true,
      note:
        liveEta && stops.length === 0
          ? 'Valhalla road route + door-lock safety baseline.'
          : `Straight-line estimate (${cabDist} km) including ${stops.length} stop(s).`,
    },
    {
      mode: 'bike',
      label: 'Two-Wheeler / Bike',
      distanceKm: straightKm,
      etaMinutes: bikeEta,
      source: 'straight_line_estimate',
      feasible: !rainyOrWindy && straightKm <= 25,
      note: rainyOrWindy
        ? 'Not advised right now due to rain/wind conditions.'
        : 'Straight-line estimate; stay on lit arterial roads.',
    },
    {
      mode: 'walk',
      label: 'Walking',
      distanceKm: straightKm,
      etaMinutes: walkEta,
      source: 'straight_line_estimate',
      feasible: straightKm <= 3.5 && !rainyOrWindy,
      note:
        straightKm > 3.5
          ? `Low feasibility at night (${straightKm} km straight-line span).`
          : rainyOrWindy
            ? 'Not advised during rain/high wind.'
            : 'Short walk feasible; stick to staffed, lit streets.',
    },
  ];
}

/**
 * Builds an end-to-end grounded Journey Intelligence Plan integrating GPS,
 * active/planned trips, Safety Memory preferences, safe havens, weather, and contingency rules.
 */
export function buildJourneyPlan(params: {
  promptText: string;
  latestLocation: MapLocationPoint | null;
  activeTrip: TripSummary | null;
  safetyMemory: SafetyMemoryState;
  geocodedDest?: GeocodedPlace | null;
  geocodedStop?: GeocodedPlace | null;
  safeHavens?: VerifiedEscapePlace[];
  weather?: WeatherLookupResult | null;
  liveEta?: TripEtaResponse | null;
  isOnline: boolean;
  isHinglish: boolean;
  contactsCount: number;
}): JourneyPlanOutcome {
  const parsed = parseJourneyPrompt(params.promptText);
  const preferredMode =
    parsed.mode ?? params.safetyMemory.preferredMode ?? 'cab';

  const matchedMemoryRoute =
    parsed.destinationQuery && /^home$/i.test(parsed.destinationQuery)
      ? params.safetyMemory.preferredRoutes[0] ?? null
      : null;

  const originLat =
    params.latestLocation?.lat ?? params.activeTrip?.startLat ?? null;
  const originLon =
    params.latestLocation?.lon ?? params.activeTrip?.startLon ?? null;
  const originLabel = params.latestLocation
    ? `Current GPS (${params.latestLocation.lat.toFixed(4)}, ${params.latestLocation.lon.toFixed(4)})`
    : originLat !== null && originLon !== null
      ? `Trip start (${originLat.toFixed(4)}, ${originLon.toFixed(4)})`
      : 'GPS Unavailable';

  const destinationLabel =
    params.geocodedDest?.label ??
    (matchedMemoryRoute ? `${matchedMemoryRoute.label} (Saved Pattern)` : null) ??
    parsed.destinationQuery ??
    params.activeTrip?.title ??
    null;

  const destinationLat =
    params.geocodedDest?.lat ??
    matchedMemoryRoute?.endLat ??
    params.activeTrip?.endLat ??
    null;
  const destinationLon =
    params.geocodedDest?.lon ??
    matchedMemoryRoute?.endLon ??
    params.activeTrip?.endLon ??
    null;

  const stops: JourneyPlanStop[] = [];
  if (parsed.stopQuery) {
    stops.push({
      label: params.geocodedStop?.label ?? parsed.stopQuery,
      lat: params.geocodedStop?.lat ?? null,
      lon: params.geocodedStop?.lon ?? null,
    });
  }
  const safeHavens = (params.safeHavens ?? []).slice(0, 3);
  if (stops.length === 0 && safeHavens.length > 0) {
    stops.push({
      label: `Contingency Safe Haven: ${safeHavens[0].name}`,
      lat: safeHavens[0].lat,
      lon: safeHavens[0].lon,
      verifiedSafeHaven: true,
    });
  }

  const alternatives = buildRouteAlternatives({
    originLat,
    originLon,
    destinationLat,
    destinationLon,
    stops,
    weather: params.weather,
    liveEta: params.liveEta,
  });

  const feasibilityWarnings: string[] = [];
  if (!params.latestLocation && originLat === null) {
    feasibilityWarnings.push('GPS origin fix is missing; enable location for exact ETAs.');
  }
  if (destinationLat === null || destinationLon === null) {
    feasibilityWarnings.push(
      params.isOnline
        ? 'Destination coordinates unresolved yet; specify a clearer landmark or pin on Live Map.'
        : 'Offline mode: cannot geocode new destination names without saved coordinates.',
    );
  }
  if (params.contactsCount === 0) {
    feasibilityWarnings.push('Zero emergency contacts configured; add at least one guardian before departure.');
  }
  if (!params.isOnline) {
    feasibilityWarnings.push('Offline: local SQLite queuing & 112/SMS remain active; live Valhalla routing requires internet.');
  }

  const checkInMinutes =
    params.safetyMemory.missedCheckIns > 0
      ? 5
      : params.safetyMemory.checkInIntervalMinutes;

  const contingencies = [
    `Silent Guardian check-in every ${checkInMinutes} min (30s cancel window before alert).`,
    params.contactsCount > 0
      ? `Primary fallback: offline SMS with GPS + 112 emergency dialer.`
      : `Fallback: 112 dialer ready (add a guardian contact for SMS fallback).`,
    safeHavens.length > 0
      ? `Nearest verified shelter: ${safeHavens[0].name} (${safeHavens[0].distanceMeters} m).`
      : 'If route deviates, pull over at a staffed 24/7 fuel station or police post.',
  ];

  const draft: JourneyPlanDraft = {
    id: `plan-${Date.now()}`,
    originLabel,
    originLat,
    originLon,
    destinationQuery: parsed.destinationQuery,
    destinationLabel,
    destinationLat,
    destinationLon,
    mode: preferredMode,
    departureLabel: parsed.departureLabel ?? 'Now',
    isReturnTrip: parsed.isReturnTrip,
    stops,
    alternatives,
    checkInIntervalMinutes: checkInMinutes,
    contingencies,
    changelog: ['Initial grounded journey plan created.'],
    updatedAt: new Date().toISOString(),
  };

  const selectedAlt =
    alternatives.find((a) => a.mode === preferredMode) ?? alternatives[0];
  const altLine = alternatives
    .map((a) =>
      a.etaMinutes !== null
        ? `${a.label}: ~${a.etaMinutes} min (${a.distanceKm} km${a.feasible ? '' : ', low feasibility'})`
        : `${a.label}: awaiting coordinates`,
    )
    .join(' | ');

  const havenLine =
    safeHavens.length > 0
      ? `Verified safe havens: ${safeHavens
          .map((h) => `${h.name} (${h.distanceMeters} m)`)
          .join(', ')}.`
      : 'Verified safe-haven lookup not yet loaded for destination.';

  const warningLine =
    feasibilityWarnings.length > 0
      ? `Feasibility check: ${feasibilityWarnings.join(' ')}`
      : 'Feasibility: GPS, guardian readiness, and route baseline look good.';

  const transitNote =
    'Public transit/bus/metro schedules are not connected to NoctOwl and are not guessed.';

  const summaryText = params.isHinglish
    ? `Journey Plan (${draft.departureLabel}, mode: ${draft.mode.toUpperCase()}): ${draft.originLabel} -> ${draft.destinationLabel ?? 'Destination batayein'}. Options: ${altLine}. ${havenLine} ${warningLine} Check-in: har ${checkInMinutes} min. (${transitNote})`
    : `Journey Plan (${draft.departureLabel}, mode: ${draft.mode.toUpperCase()}): ${draft.originLabel} -> ${draft.destinationLabel ?? 'Destination needed'}. Options: ${altLine}. ${havenLine} ${warningLine} Check-in: every ${checkInMinutes} min (Selected ETA: ${selectedAlt?.etaMinutes !== null ? `~${selectedAlt.etaMinutes} min` : 'pending coordinates'}). ${transitNote}`;

  return {
    draft,
    summaryText,
    feasibilityWarnings,
    safeHavens,
  };
}

/**
 * Applies natural-language dynamic modifications (stops, destination change,
 * return journey flip, departure shift, or transport mode change) while preserving prior context.
 */
export function applyDynamicReplan(params: {
  existingDraft: JourneyPlanDraft | null;
  promptText: string;
  latestLocation: MapLocationPoint | null;
  activeTrip: TripSummary | null;
  safetyMemory: SafetyMemoryState;
  geocodedDest?: GeocodedPlace | null;
  geocodedStop?: GeocodedPlace | null;
  weather?: WeatherLookupResult | null;
  liveEta?: TripEtaResponse | null;
  isOnline: boolean;
  isHinglish: boolean;
}): ReplanOutcome {
  const base: JourneyPlanDraft = params.existingDraft ?? {
    id: `plan-${Date.now()}`,
    originLabel: params.latestLocation
      ? `Current GPS (${params.latestLocation.lat.toFixed(4)}, ${params.latestLocation.lon.toFixed(4)})`
      : 'Origin',
    originLat: params.latestLocation?.lat ?? params.activeTrip?.startLat ?? null,
    originLon: params.latestLocation?.lon ?? params.activeTrip?.startLon ?? null,
    destinationQuery: params.activeTrip?.title ?? null,
    destinationLabel: params.activeTrip?.title ?? null,
    destinationLat: params.activeTrip?.endLat ?? null,
    destinationLon: params.activeTrip?.endLon ?? null,
    mode: params.safetyMemory.preferredMode ?? 'cab',
    departureLabel: 'Now',
    isReturnTrip: false,
    stops: [],
    alternatives: [],
    checkInIntervalMinutes: params.safetyMemory.checkInIntervalMinutes,
    contingencies: [],
    changelog: [],
    updatedAt: new Date().toISOString(),
  };

  const parsed = parseJourneyPrompt(params.promptText);
  const changedFields: string[] = [];

  let nextOriginLabel = base.originLabel;
  let nextOriginLat = base.originLat;
  let nextOriginLon = base.originLon;
  let nextDestLabel = base.destinationLabel;
  let nextDestLat = base.destinationLat;
  let nextDestLon = base.destinationLon;
  let nextMode = base.mode;
  let nextDeparture = base.departureLabel;
  let nextStops = [...base.stops];
  let nextIsReturn = base.isReturnTrip;

  if (parsed.isReturnTrip) {
    nextIsReturn = true;
    if (base.destinationLabel || base.originLabel) {
      nextOriginLabel = base.destinationLabel ?? 'Previous Destination';
      nextOriginLat = base.destinationLat;
      nextOriginLon = base.destinationLon;
      nextDestLabel =
        base.originLabel.startsWith('Current GPS')
          ? 'Return to Origin'
          : base.originLabel;
      nextDestLat = base.originLat;
      nextDestLon = base.originLon;
      changedFields.push('Reversed origin and destination for return leg');
    } else {
      changedFields.push('Enabled return-leg mode');
    }
  } else if (parsed.destinationQuery || params.geocodedDest) {
    nextDestLabel =
      params.geocodedDest?.label ?? parsed.destinationQuery ?? nextDestLabel;
    nextDestLat = params.geocodedDest?.lat ?? nextDestLat;
    nextDestLon = params.geocodedDest?.lon ?? nextDestLon;
    changedFields.push(`Updated destination to "${nextDestLabel}"`);
  }

  if (parsed.stopQuery || params.geocodedStop) {
    const stopLabel = params.geocodedStop?.label ?? parsed.stopQuery ?? 'Added Stop';
    nextStops = [
      ...nextStops.filter((s) => !s.verifiedSafeHaven),
      {
        label: stopLabel,
        lat: params.geocodedStop?.lat ?? null,
        lon: params.geocodedStop?.lon ?? null,
      },
    ];
    changedFields.push(`Added stop "${stopLabel}"`);
  }

  if (parsed.mode && parsed.mode !== base.mode) {
    nextMode = parsed.mode;
    changedFields.push(`Switched transport mode from ${base.mode} to ${parsed.mode}`);
  }

  if (parsed.departureLabel && parsed.departureLabel !== base.departureLabel) {
    nextDeparture = parsed.departureLabel;
    changedFields.push(`Shifted departure to ${parsed.departureLabel}`);
  }

  const nextAlternatives = buildRouteAlternatives({
    originLat: nextOriginLat,
    originLon: nextOriginLon,
    destinationLat: nextDestLat,
    destinationLon: nextDestLon,
    stops: nextStops,
    weather: params.weather,
    liveEta: changedFields.length === 0 ? params.liveEta : null,
  });

  const selectedAlt =
    nextAlternatives.find((a) => a.mode === nextMode) ?? nextAlternatives[0];

  const reasonNote =
    changedFields.length > 0
      ? changedFields.join('; ')
      : 'Recalculated route & ETA with current trip parameters';

  const updatedDraft: JourneyPlanDraft = {
    ...base,
    originLabel: nextOriginLabel,
    originLat: nextOriginLat,
    originLon: nextOriginLon,
    destinationLabel: nextDestLabel,
    destinationLat: nextDestLat,
    destinationLon: nextDestLon,
    mode: nextMode,
    departureLabel: nextDeparture,
    isReturnTrip: nextIsReturn,
    stops: nextStops,
    alternatives: nextAlternatives,
    changelog: [...base.changelog, reasonNote].slice(-5),
    updatedAt: new Date().toISOString(),
  };

  const etaSummary =
    selectedAlt?.etaMinutes !== null
      ? `Updated ETA (${selectedAlt.label}): ~${selectedAlt.etaMinutes} min (${selectedAlt.distanceKm} km, ${nextStops.length} stop(s)).`
      : 'Destination coordinates are needed to calculate updated ETA.';

  const summaryText = params.isHinglish
    ? `Route update kar diya gaya: ${reasonNote}. ${etaSummary}`
    : `Journey replanned: ${reasonNote}. ${etaSummary}`;

  return {
    draft: updatedDraft,
    changedFields,
    summaryText,
  };
}

import { haversineMeters } from './routeDeviation';
import {
  DEFAULT_SAFETY_MEMORY,
  type JourneyPlanMode,
  type SafetyMemoryState,
  type SavedRoutePattern,
} from './types';
import type { MapLocationPoint } from '../store/tripStore';

const MIN_ESTABLISHED_ROUTE_SAMPLES = 3;
const MAX_ACCEPTABLE_ACCURACY_METERS = 100;
const MAX_PLAUSIBLE_SPEED_KMH = 160;
const FAMILIAR_CORRIDOR_METERS = 1200;

export interface TwinObservationInput {
  memory: SafetyMemoryState;
  trip?: {
    title: string | null;
    startLat: number | null;
    startLon: number | null;
    endLat: number | null;
    endLon: number | null;
  } | null;
  locations?: MapLocationPoint[];
  preferredMode?: JourneyPlanMode | null;
  departureHour?: number | null;
}

export interface TwinDeviationAnalysis {
  baselineStatus: 'learning_paused' | 'sparse' | 'established';
  familiarRoute: SavedRoutePattern | null;
  distanceFromFamiliarMeters: number | null;
  isUnusualHour: boolean;
  hasMeaningfulDeviation: boolean;
  noisyPointsFiltered: number;
  validLocationCount: number;
  summaryText: string;
  recommendation: string | null;
}

/**
 * Filters GPS points that have poor accuracy (>100m) or implausible teleportation jumps
 * (>160 km/h between consecutive samples) so noisy sensor spikes never corrupt patterns.
 */
export function filterNoisyLocations(locations: MapLocationPoint[]): {
  clean: MapLocationPoint[];
  filteredCount: number;
} {
  const clean: MapLocationPoint[] = [];
  let filteredCount = 0;

  for (const pt of locations) {
    if (
      typeof pt.lat !== 'number' ||
      typeof pt.lon !== 'number' ||
      Number.isNaN(pt.lat) ||
      Number.isNaN(pt.lon)
    ) {
      filteredCount += 1;
      continue;
    }

    if (
      typeof pt.accuracy === 'number' &&
      pt.accuracy > MAX_ACCEPTABLE_ACCURACY_METERS
    ) {
      filteredCount += 1;
      continue;
    }

    const prev = clean[clean.length - 1];
    if (prev) {
      const distMeters = haversineMeters(
        { lat: prev.lat, lon: prev.lon },
        { lat: pt.lat, lon: pt.lon },
      );
      const prevMs = Date.parse(prev.timestamp);
      const curMs = Date.parse(pt.timestamp);
      if (!Number.isNaN(prevMs) && !Number.isNaN(curMs) && curMs > prevMs) {
        const dtHours = (curMs - prevMs) / 3_600_000;
        const impliedKmh = distMeters / 1000 / dtHours;
        if (impliedKmh > MAX_PLAUSIBLE_SPEED_KMH && distMeters > 500) {
          filteredCount += 1;
          continue;
        }
      }
    }

    clean.push(pt);
  }

  return { clean, filteredCount };
}

/**
 * Analyzes current GPS trail and clock hour against learned personal patterns,
 * handling sparse history and noisy GPS carefully without SQLite/native dependencies.
 */
export function analyzeTwinPattern(params: {
  memory: SafetyMemoryState;
  latestLocation: MapLocationPoint | null;
  trail?: MapLocationPoint[];
  nowHour?: number;
  isHinglish?: boolean;
}): TwinDeviationAnalysis {
  const {
    memory = DEFAULT_SAFETY_MEMORY,
    latestLocation,
    trail = [],
    nowHour = new Date().getHours(),
    isHinglish = false,
  } = params;

  const learningOn = memory.learningEnabled !== false;
  const { clean, filteredCount } = filterNoisyLocations(
    latestLocation ? [...trail, latestLocation] : trail,
  );
  const validLocationCount = clean.length;

  const totalRouteSamples = memory.preferredRoutes.reduce(
    (sum, r) => sum + r.usageCount,
    0,
  );

  if (!learningOn) {
    return {
      baselineStatus: 'learning_paused',
      familiarRoute: null,
      distanceFromFamiliarMeters: null,
      isUnusualHour: false,
      hasMeaningfulDeviation: false,
      noisyPointsFiltered: filteredCount,
      validLocationCount,
      summaryText: isHinglish
        ? 'Personal Safety Twin learning abhi PAUSED hai. Aapka naya route/time data store nahi ho raha.'
        : 'Personal Safety Twin learning is PAUSED. No new journey patterns are being stored.',
      recommendation: null,
    };
  }

  const establishedRoutes = memory.preferredRoutes.filter(
    (r) => r.usageCount >= MIN_ESTABLISHED_ROUTE_SAMPLES,
  );

  if (
    establishedRoutes.length === 0 ||
    totalRouteSamples < MIN_ESTABLISHED_ROUTE_SAMPLES
  ) {
    return {
      baselineStatus: 'sparse',
      familiarRoute: memory.preferredRoutes[0] ?? null,
      distanceFromFamiliarMeters: null,
      isUnusualHour: false,
      hasMeaningfulDeviation: false,
      noisyPointsFiltered: filteredCount,
      validLocationCount,
      summaryText: isHinglish
        ? `Safety Twin history abhi sparse hai (${totalRouteSamples}/${MIN_ESTABLISHED_ROUTE_SAMPLES} completed route samples chahiye reliable pattern ke liye).`
        : `Safety Twin history is still sparse (${totalRouteSamples}/${MIN_ESTABLISHED_ROUTE_SAMPLES} route samples recorded; ${filteredCount} noisy GPS sample(s) filtered). I will not flag fake pattern deviations yet.`,
      recommendation:
        memory.missedCheckIns > 0
          ? isHinglish
            ? 'Pichhle missed check-ins ki wajah se 5-minute check-in interval recommend kar raha hoon.'
            : 'Based on past missed check-ins, I recommend a 5-minute Silent Guardian interval.'
          : null,
    };
  }

  let closestRoute: SavedRoutePattern | null = null;
  let closestDist: number | null = null;
  if (clean.length > 0) {
    const cur = clean[clean.length - 1];
    for (const r of establishedRoutes) {
      const distEnd = Math.round(
        haversineMeters(
          { lat: cur.lat, lon: cur.lon },
          { lat: r.endLat, lon: r.endLon },
        ),
      );
      const distStart = Math.round(
        haversineMeters(
          { lat: cur.lat, lon: cur.lon },
          { lat: r.startLat, lon: r.startLon },
        ),
      );
      const minD = Math.min(distEnd, distStart);
      if (closestDist === null || minD < closestDist) {
        closestDist = minD;
        closestRoute = r;
      }
    }
  }

  const learnedHours = memory.typicalDepartureHours ?? [];
  const isUnusualHour =
    learnedHours.length >= 2 &&
    !learnedHours.some(
      (h) => Math.abs(h - nowHour) <= 2 || Math.abs(h - nowHour) >= 22,
    );

  const farFromFamiliar =
    closestDist !== null && closestDist > FAMILIAR_CORRIDOR_METERS;
  const hasMeaningfulDeviation =
    farFromFamiliar && (isUnusualHour || clean.length >= 3);

  const modeNote = memory.preferredMode
    ? ` Preferred mode: ${memory.preferredMode}.`
    : '';
  const summaryText = hasMeaningfulDeviation
    ? isHinglish
      ? `Safety Twin alert: aap apni familiar routes se ~${closestDist} m door hain${isUnusualHour ? ' aur time bhi usual window se alag hai' : ''}. Silent Guardian chalu rakhein.`
      : `Safety Twin notice: current position is ~${closestDist} m outside your learned corridors${isUnusualHour ? ' at an unusual hour' : ''}.${modeNote} Consider arming Silent Guardian.`
    : isHinglish
      ? `Safety Twin active (${establishedRoutes.length} familiar route patterns, ${memory.completedCheckIns} safe check-ins).${modeNote}`
      : `Safety Twin established (${establishedRoutes.length} familiar corridor(s), ${memory.completedCheckIns} completed check-ins, ${filteredCount} noisy GPS points ignored).${modeNote}`;

  const recommendation =
    memory.missedCheckIns > 0
      ? 'Recommended check-in interval: 5 minutes (due to earlier missed check-in).'
      : `Recommended check-in interval: ${memory.checkInIntervalMinutes} minutes.`;

  return {
    baselineStatus: 'established',
    familiarRoute: closestRoute,
    distanceFromFamiliarMeters: closestDist,
    isUnusualHour,
    hasMeaningfulDeviation,
    noisyPointsFiltered: filteredCount,
    validLocationCount,
    summaryText,
    recommendation,
  };
}

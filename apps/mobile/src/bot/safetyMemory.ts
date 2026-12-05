import { getAuthValue, setAuthValue } from '../db/queue';
import {
  filterNoisyLocations,
  type TwinObservationInput,
} from './personalSafetyTwin';
import {
  buildSafetyMemorySummary,
  DEFAULT_SAFETY_MEMORY,
  type SafetyMemoryState,
  type SavedRoutePattern,
} from './types';

export {
  buildSafetyMemorySummary,
  DEFAULT_SAFETY_MEMORY,
  type SafetyMemoryState,
  type SavedRoutePattern,
};

const SAFETY_MEMORY_KEY = 'noctowl_safety_memory_v1';

/**
 * Loads user-approved safety preferences and journey patterns from local SQLite storage.
 */
export async function loadSafetyMemory(): Promise<SafetyMemoryState> {
  try {
    const raw = await getAuthValue(SAFETY_MEMORY_KEY);
    if (!raw) {
      return { ...DEFAULT_SAFETY_MEMORY };
    }
    const parsed = JSON.parse(raw) as Partial<SafetyMemoryState>;
    return {
      ...DEFAULT_SAFETY_MEMORY,
      ...parsed,
      recentTripTitles: Array.isArray(parsed.recentTripTitles)
        ? parsed.recentTripTitles.slice(0, 5)
        : [],
      preferredRoutes: Array.isArray(parsed.preferredRoutes)
        ? parsed.preferredRoutes.slice(0, 5)
        : [],
    };
  } catch {
    return { ...DEFAULT_SAFETY_MEMORY };
  }
}

export async function saveSafetyMemory(
  memory: SafetyMemoryState,
): Promise<SafetyMemoryState> {
  const next: SafetyMemoryState = {
    ...memory,
    recentTripTitles: memory.recentTripTitles.slice(0, 5),
    preferredRoutes: memory.preferredRoutes.slice(0, 5),
    updatedAt: new Date().toISOString(),
  };
  await setAuthValue(SAFETY_MEMORY_KEY, JSON.stringify(next));
  return next;
}

export async function recordJourneyPattern(
  memory: SafetyMemoryState,
  input: {
    title: string | null;
    startLat: number | null;
    startLon: number | null;
    endLat: number | null;
    endLon: number | null;
  },
): Promise<SafetyMemoryState> {
  const nextTitles = input.title
    ? [input.title, ...memory.recentTripTitles.filter((t) => t !== input.title)].slice(0, 5)
    : memory.recentTripTitles;

  let nextRoutes = memory.preferredRoutes;
  if (
    input.startLat !== null &&
    input.startLon !== null &&
    input.endLat !== null &&
    input.endLon !== null
  ) {
    const label = input.title || 'Night Route';
    const existingIdx = memory.preferredRoutes.findIndex(
      (r) =>
        Math.abs(r.endLat - input.endLat!) < 0.005 &&
        Math.abs(r.endLon - input.endLon!) < 0.005,
    );
    const updatedRoute: SavedRoutePattern = {
      label,
      startLat: input.startLat,
      startLon: input.startLon,
      endLat: input.endLat,
      endLon: input.endLon,
      usageCount:
        existingIdx >= 0 ? memory.preferredRoutes[existingIdx].usageCount + 1 : 1,
      lastUsedAt: new Date().toISOString(),
    };
    nextRoutes = [
      updatedRoute,
      ...memory.preferredRoutes.filter((_, i) => i !== existingIdx),
    ].slice(0, 5);
  }

  return saveSafetyMemory({
    ...memory,
    recentTripTitles: nextTitles,
    preferredRoutes: nextRoutes,
  });
}

export async function clearSafetyMemory(): Promise<SafetyMemoryState> {
  const fresh: SafetyMemoryState = {
    ...DEFAULT_SAFETY_MEMORY,
    updatedAt: new Date().toISOString(),
  };
  await setAuthValue(SAFETY_MEMORY_KEY, JSON.stringify(fresh));
  return fresh;
}

/**
 * Records opt-in Personal Safety Twin patterns into local SQLite storage.
 * Leaves stored patterns untouched when `learningEnabled === false`.
 */
export async function recordTwinObservation(
  input: TwinObservationInput,
): Promise<SafetyMemoryState> {
  const current: SafetyMemoryState = {
    ...DEFAULT_SAFETY_MEMORY,
    ...input.memory,
  };

  if (current.learningEnabled === false) {
    return current;
  }

  const { filteredCount } = filterNoisyLocations(input.locations ?? []);

  let updated = input.trip
    ? await recordJourneyPattern(current, input.trip)
    : current;

  const existingHours = Array.isArray(updated.typicalDepartureHours)
    ? updated.typicalDepartureHours
    : [];
  const nextHours =
    typeof input.departureHour === 'number' &&
    input.departureHour >= 0 &&
    input.departureHour <= 23
      ? [
          input.departureHour,
          ...existingHours.filter((h) => h !== input.departureHour),
        ].slice(0, 6)
      : existingHours;

  updated = await saveSafetyMemory({
    ...updated,
    learningEnabled: true,
    preferredMode: input.preferredMode ?? updated.preferredMode ?? null,
    typicalDepartureHours: nextHours,
    noiseFilteredCount: (updated.noiseFilteredCount ?? 0) + filteredCount,
  });

  return updated;
}

export async function setTwinLearningEnabled(
  memory: SafetyMemoryState,
  enabled: boolean,
): Promise<SafetyMemoryState> {
  return saveSafetyMemory({
    ...DEFAULT_SAFETY_MEMORY,
    ...memory,
    learningEnabled: enabled,
  });
}

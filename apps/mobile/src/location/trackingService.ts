import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { ingestLocation } from '../api/tracking';
import { recordHarshEvent } from '../api/trips';
import { RouteDeviationTracker } from '../bot/routeDeviation';
import { enqueue, saveLocalTripLocation } from '../db/queue';
import { HarshEventDetector } from '../sensors/harsh-event-detector';
import { useBotStore } from '../store/botStore';
import { useTripStore } from '../store/tripStore';
import { flush } from '../sync/syncEngine';
import { requestLocationPermissions } from './permissions';

export const BACKGROUND_LOCATION_TASK = 'noctowl-background-location';
const deviationTracker = new RouteDeviationTracker();

const harshEventDetector = new HarshEventDetector();

export interface LocationSample {
  lat: number;
  lon: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp: number;
}

let activeTrackedTripId: string | null = null;

interface BackgroundTaskBody {
  locations?: Location.LocationObject[];
}

if (typeof TaskManager.defineTask === 'function') {
  TaskManager.defineTask<BackgroundTaskBody>(
    BACKGROUND_LOCATION_TASK,
    async ({ data, error }) => {
      if (error) {
        console.error('Background location task error:', error);
        return;
      }

      const tripId =
        activeTrackedTripId || useTripStore.getState().activeTrip?.id;
      if (!tripId || !data?.locations?.length) {
        return;
      }

      for (const loc of data.locations) {
        await handleLocationSample(tripId, {
          lat: loc.coords.latitude,
          lon: loc.coords.longitude,
          accuracy: loc.coords.accuracy,
          speed: loc.coords.speed,
          heading: loc.coords.heading,
          timestamp: loc.timestamp,
        });
      }
    },
  );
}

export async function handleLocationSample(
  tripId: string,
  sample: LocationSample,
): Promise<void> {
  const timestampIso = new Date(sample.timestamp).toISOString();

  await saveLocalTripLocation({
    tripId,
    lat: sample.lat,
    lon: sample.lon,
    speed: sample.speed ?? null,
    heading: sample.heading ?? null,
    timestamp: timestampIso,
    synced: 0,
  });

  await enqueue(
    'LOCATION',
    {
      tripId,
      lat: sample.lat,
      lon: sample.lon,
      ...(sample.accuracy != null ? { accuracy: sample.accuracy } : {}),
      ...(sample.speed != null ? { speed: sample.speed } : {}),
      ...(sample.heading != null ? { heading: sample.heading } : {}),
    },
    timestampIso,
  );

  const locPoint = {
    lat: sample.lat,
    lon: sample.lon,
    accuracy: sample.accuracy ?? null,
    speed: sample.speed ?? null,
    heading: sample.heading ?? null,
    timestamp: timestampIso,
  };
  useTripStore.getState().setLatestLocation(locPoint);

  const tripState = useTripStore.getState();
  const deviation = deviationTracker.processLocation(
    locPoint,
    tripState.activeTrip,
    tripState.plannedRouteCoords,
    sample.timestamp,
  );
  if (deviation) {
    tripState.setActiveDeviation(deviation);
    void useBotStore.getState().notifyRouteDeviation(deviation);
  }

  try {
    await ingestLocation(tripId, {
      lat: sample.lat,
      lon: sample.lon,
      ...(sample.accuracy != null ? { accuracy: sample.accuracy } : {}),
      ...(sample.speed != null ? { speed: sample.speed } : {}),
      ...(sample.heading != null ? { heading: sample.heading } : {}),
      timestamp: timestampIso,
    });
  } catch (error: unknown) {
    console.warn(
      'Live location upload failed; retained in offline queue:',
      error,
    );
  }
}

export async function startTripTracking(tripId: string): Promise<void> {
  const perms = await requestLocationPermissions();
  if (!perms.foregroundGranted) {
    throw new Error('Location permission denied');
  }

  activeTrackedTripId = tripId;
  useTripStore.getState().setIsTracking(true);

  harshEventDetector.start(async (type) => {
    const loc = useTripStore.getState().latestLocation;
    const lastKnown =
      loc ??
      (await Location.getLastKnownPositionAsync().catch(() => null))?.coords;
    if (!lastKnown) {
      return;
    }
    const lat = 'lat' in lastKnown ? lastKnown.lat : lastKnown.latitude;
    const lon = 'lon' in lastKnown ? lastKnown.lon : lastKnown.longitude;
    const timestampIso = new Date().toISOString();

    await enqueue(
      'HARSH_EVENT',
      {
        tripId,
        type,
        lat,
        lon,
      },
      timestampIso,
    );

    try {
      await recordHarshEvent(tripId, {
        type,
        lat,
        lon,
        timestamp: timestampIso,
      });
    } catch (e) {
      console.warn('Harsh event live upload failed, retained in offline queue:', e);
    }
  });

  const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
    BACKGROUND_LOCATION_TASK,
  );
  if (!alreadyStarted) {
    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 10_000,
      distanceInterval: 50,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'NoctOwl Trip Protection Active',
        notificationBody: 'NoctOwl is tracking your trip for safety',
      },
    });
  }
}

export async function ensureTrackingAlive(tripId: string): Promise<boolean> {
  const isStarted = await Location.hasStartedLocationUpdatesAsync(
    BACKGROUND_LOCATION_TASK,
  );
  if (!isStarted) {
    console.log('Watchdog: background tracking not running, restarting...');
    await startTripTracking(tripId);
    return true;
  }
  return false;
}

export async function stopTripTracking(): Promise<void> {
  activeTrackedTripId = null;
  deviationTracker.reset();
  useTripStore.getState().setIsTracking(false);
  harshEventDetector.stop();

  try {
    const started = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK,
    );
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch (error: unknown) {
    console.warn('Failed to stop background location updates:', error);
  }

  await flush();
}

import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import {
  startLocationSharingSession,
  stopLocationSharingSession,
} from '../api/safety';
import { ingestLocation } from '../api/tracking';
import { socketClient } from '../realtime/socketClient';
import { recordHarshEvent } from '../api/trips';
import { RouteDeviationTracker } from '../bot/routeDeviation';
import {
  enqueue,
  getAuthValue,
  pruneLocalTripLocations,
  saveLocalTripLocation,
  setAuthValue,
} from '../db/queue';
import { accidentDetectorService } from '../sensors/accidentDetector';
import { HarshEventDetector } from '../sensors/harsh-event-detector';
import { useBotStore } from '../store/botStore';
import { useEmergencyStore } from '../store/emergencyStore';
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
const ACTIVE_TRACKED_TRIP_KEY = 'active_tracked_trip_id';
let lastSampleHandledAtMs = 0;
let lastSampleTripId: string | null = null;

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

      let tripId =
        activeTrackedTripId || useTripStore.getState().activeTrip?.id || null;
      if (!tripId && typeof getAuthValue === 'function') {
        tripId = await getAuthValue(ACTIVE_TRACKED_TRIP_KEY).catch(() => null);
      }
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
  accidentDetectorService.pushGpsSpeed(sample.speed, sample.accuracy);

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
    const emergencyState = useEmergencyStore.getState();
    const consentDeviation =
      emergencyState.driverProfile?.routeDeviationConsent ?? true;
    if (
      consentDeviation &&
      deviation.distanceMeters >= 350 &&
      !emergencyState.activePrompt
    ) {
      void emergencyState.triggerDeviationConfirmation({
        tripId,
        distanceMeters: deviation.distanceMeters,
        lat: sample.lat,
        lon: sample.lon,
        accuracyMeters: sample.accuracy ?? null,
      });
    }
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
  if (typeof setAuthValue === 'function') {
    await setAuthValue(ACTIVE_TRACKED_TRIP_KEY, tripId).catch(() => undefined);
  }
  useTripStore.getState().setIsTracking(true);

  void useEmergencyStore
    .getState()
    .loadDriverProfile()
    .then((profile) => {
      if (
        profile?.enabled &&
        profile.accidentDetectionConsent &&
        profile.emergencyLocationConsent &&
        !accidentDetectorService.isRunning()
      ) {
        return accidentDetectorService.start(
          {
            vehicleCategory: profile.vehicleCategory,
            sensitivityMode: profile.sensitivityMode,
          },
          (result) => {
            void useEmergencyStore
              .getState()
              .triggerAccidentConfirmation(result, tripId);
          },
        );
      }
      return undefined;
    })
    .catch(() => undefined);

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
  lastSampleTripId = null;
  lastSampleHandledAtMs = 0;
  if (typeof setAuthValue === 'function') {
    await setAuthValue(ACTIVE_TRACKED_TRIP_KEY, '').catch(() => undefined);
  }
  deviationTracker.reset();
  useTripStore.getState().setIsTracking(false);
  harshEventDetector.stop();
  accidentDetectorService.stop();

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

  if (typeof pruneLocalTripLocations === 'function') {
    await pruneLocalTripLocations(7).catch(() => undefined);
  }

  await flush();
}

export async function startStandaloneLocationSharing(): Promise<{
  tripId: string;
  sharedWithCount: number;
}> {
  const perms = await requestLocationPermissions();
  if (!perms.foregroundGranted) {
    throw new Error('Location permission is required to share live location.');
  }

  const session = await startLocationSharingSession({ durationMinutes: 180 });
  useTripStore.getState().setActiveTrip({
    id: session.tripId,
    title: session.tripTitle || 'Live Location Sharing',
    status: 'ACTIVE',
    startTime: new Date().toISOString(),
    endTime: null,
    startLat: null,
    startLon: null,
    endLat: null,
    endLon: null,
    createdAt: new Date().toISOString(),
  });
  socketClient.joinTrip(session.tripId);
  await startTripTracking(session.tripId);

  try {
    const pos =
      (await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }).catch(() => null)) ?? (await Location.getLastKnownPositionAsync());
    if (pos?.coords) {
      await handleLocationSample(session.tripId, {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed,
        heading: pos.coords.heading,
        timestamp: pos.timestamp || Date.now(),
      });
    }
  } catch {
    // Non-fatal: background tracker will emit next fix
  }

  return {
    tripId: session.tripId,
    sharedWithCount: session.sharedWithCount,
  };
}

export async function stopStandaloneLocationSharing(
  tripId?: string,
): Promise<void> {
  await stopTripTracking();
  if (tripId) {
    socketClient.leaveTrip(tripId);
  }
  await stopLocationSharingSession(tripId);
  const currentActive = useTripStore.getState().activeTrip;
  if (
    currentActive &&
    (!tripId || currentActive.id === tripId) &&
    currentActive.title === 'Live Location Sharing'
  ) {
    useTripStore.getState().setActiveTrip(null);
  }
}

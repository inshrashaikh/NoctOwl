import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { Vibration } from 'react-native';
import { create } from 'zustand';
import {
  confirmEmergencySafe,
  DriverSafetyProfileDto,
  EmergencyEventDto,
  EmergencyEventSource,
  escalateEmergencyNow,
  getDriverSafetyProfile,
  reportEmergencyEvent,
  resolveEmergencyEvent,
} from '../api/safety';
import type { AccidentDetectionResult } from '../sensors/accidentDetector';
import { accidentDetectorService } from '../sensors/accidentDetector';
import { useTripStore } from './tripStore';

export interface ActiveEmergencyPrompt {
  localId: string;
  serverEventId: string | null;
  source: EmergencyEventSource;
  tripId: string | null;
  title: string;
  subtitle: string;
  lat: number | null;
  lon: number | null;
  accuracyMeters: number | null;
  confidenceScore: number | null;
  distanceMeters?: number | null;
  deadlineMs: number;
  escalatedEvent: EmergencyEventDto | null;
  primaryGuardianName: string | null;
  primaryGuardianPhone: string | null;
  phase: 'AWAITING_CONFIRMATION' | 'ESCALATING' | 'ESCALATED' | 'OFFLINE_QUEUED';
  statusMessage: string | null;
}

interface EmergencyStoreState {
  driverProfile: DriverSafetyProfileDto | null;
  driverMonitorActive: boolean;
  driverSensorsAvailable: { accelerometer: boolean; gyroscope: boolean };
  guardiansSummary: Array<{
    id: string;
    name: string;
    phone: string;
    relation?: string | null;
    status: string;
  }>;
  activePrompt: ActiveEmergencyPrompt | null;
  busyAction: boolean;

  loadDriverProfile: () => Promise<DriverSafetyProfileDto | null>;
  setDriverProfile: (profile: DriverSafetyProfileDto | null) => void;
  startStandaloneDriverMonitor: () => Promise<boolean>;
  stopStandaloneDriverMonitor: () => void;

  triggerAccidentConfirmation: (
    result: AccidentDetectionResult,
    tripId?: string | null,
  ) => Promise<void>;
  triggerDeviationConfirmation: (params: {
    tripId: string;
    distanceMeters: number;
    lat?: number | null;
    lon?: number | null;
    accuracyMeters?: number | null;
    serverEventId?: string | null;
    confirmationDeadlineAt?: string | null;
  }) => Promise<void>;

  confirmUserSafe: (
    reason?: 'IM_OK' | 'IM_SAFE' | 'INTENTIONAL_REROUTE',
  ) => Promise<{ shouldReplan?: boolean }>;
  escalateActivePromptNow: (reason?: string) => Promise<void>;
  resolveEscalatedPrompt: () => Promise<void>;
  dismissPrompt: () => void;
}

let alarmIntervalId: ReturnType<typeof setInterval> | null = null;

function startAlarmFeedback(spokenPrompt: string): void {
  stopAlarmFeedback();
  try {
    Vibration.vibrate([0, 450, 180, 450], true);
  } catch {
    // Ignore on headless/test environments
  }
  const speakCue = () => {
    try {
      Speech.stop();
      Speech.speak(spokenPrompt, {
        language: 'en-IN',
        rate: 1.0,
        pitch: 1.05,
      });
    } catch {
      // Ignore if TTS unavailable
    }
  };
  speakCue();
  alarmIntervalId = setInterval(speakCue, 6500);
  if (
    alarmIntervalId &&
    typeof (alarmIntervalId as { unref?: () => void }).unref === 'function'
  ) {
    (alarmIntervalId as { unref: () => void }).unref();
  }
}

function stopAlarmFeedback(): void {
  if (alarmIntervalId) {
    clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
  try {
    Vibration.cancel();
  } catch {
    // Ignore
  }
  try {
    Speech.stop();
  } catch {
    // Ignore
  }
}

async function resolveCurrentGpsSnapshot(): Promise<{
  lat: number | null;
  lon: number | null;
  accuracyMeters: number | null;
}> {
  const cached = useTripStore.getState().latestLocation;
  if (cached) {
    return {
      lat: cached.lat,
      lon: cached.lon,
      accuracyMeters: cached.accuracy ?? null,
    };
  }
  try {
    const last = await Location.getLastKnownPositionAsync();
    if (last?.coords) {
      return {
        lat: last.coords.latitude,
        lon: last.coords.longitude,
        accuracyMeters: last.coords.accuracy ?? null,
      };
    }
  } catch {
    // Ignore
  }
  return { lat: null, lon: null, accuracyMeters: null };
}

export const useEmergencyStore = create<EmergencyStoreState>((set, get) => ({
  driverProfile: null,
  driverMonitorActive: false,
  driverSensorsAvailable: { accelerometer: true, gyroscope: true },
  guardiansSummary: [],
  activePrompt: null,
  busyAction: false,

  loadDriverProfile: async () => {
    try {
      const res = await getDriverSafetyProfile();
      set({
        driverProfile: res.profile,
        guardiansSummary: res.guardians,
      });
      return res.profile;
    } catch {
      return get().driverProfile;
    }
  },

  setDriverProfile: (profile) => {
    set({ driverProfile: profile });
  },

  startStandaloneDriverMonitor: async () => {
    const profile = get().driverProfile ?? (await get().loadDriverProfile());
    if (
      !profile ||
      !profile.enabled ||
      !profile.accidentDetectionConsent ||
      !profile.emergencyLocationConsent
    ) {
      return false;
    }

    const avail = await accidentDetectorService.start(
      {
        vehicleCategory: profile.vehicleCategory,
        sensitivityMode: profile.sensitivityMode,
      },
      (result) => {
        const tripId = useTripStore.getState().activeTrip?.id ?? null;
        void get().triggerAccidentConfirmation(result, tripId);
      },
    );
    set({
      driverMonitorActive: avail.accelerometerAvailable,
      driverSensorsAvailable: {
        accelerometer: avail.accelerometerAvailable,
        gyroscope: avail.gyroscopeAvailable,
      },
    });
    return avail.accelerometerAvailable;
  },

  stopStandaloneDriverMonitor: () => {
    accidentDetectorService.stop();
    set({ driverMonitorActive: false });
  },

  triggerAccidentConfirmation: async (result, tripId = null) => {
    if (get().activePrompt) {
      return;
    }
    const profile = get().driverProfile;
    const countdownSec = profile?.confirmationCountdownSec ?? 25;
    const gps = await resolveCurrentGpsSnapshot();
    const guardians = get().guardiansSummary;
    const primary =
      guardians.find((g) => g.id === profile?.primaryGuardianContactId) ??
      guardians[0] ??
      null;
    const localId = `acc-${Date.now()}`;
    const deadlineMs = Date.now() + countdownSec * 1000;

    set({
      activePrompt: {
        localId,
        serverEventId: null,
        source: 'ACCIDENT_SENSOR',
        tripId: tripId ?? null,
        title: 'Suspected Accident Detected',
        subtitle: `${result.reason}. Confirm you are safe before your guardians are alerted.`,
        lat: gps.lat,
        lon: gps.lon,
        accuracyMeters: gps.accuracyMeters,
        confidenceScore: result.confidenceScore,
        deadlineMs,
        escalatedEvent: null,
        primaryGuardianName: primary?.name ?? null,
        primaryGuardianPhone: primary?.phone ?? null,
        phase: 'AWAITING_CONFIRMATION',
        statusMessage: null,
      },
    });

    startAlarmFeedback(
      'Possible crash detected. Please tap I am OK if you are safe.',
    );

    try {
      const serverEvent = await reportEmergencyEvent({
        source: 'ACCIDENT_SENSOR',
        tripId: tripId ?? undefined,
        clientId: localId,
        confidenceScore: result.confidenceScore,
        sensorSummary: {
          signalsUsed: result.signalsUsed,
          peakDynamicG: result.peakDynamicG,
          peakGyroRadSec: result.peakGyroRadSec,
          speedDropKmh: result.speedDropKmh,
          priorCruiseSpeedKmh: result.priorCruiseSpeedKmh,
          postImpactStillnessRatio: result.postImpactStillnessRatio,
        },
        lat: gps.lat ?? undefined,
        lon: gps.lon ?? undefined,
        accuracyMeters: gps.accuracyMeters ?? undefined,
        locationCapturedAt: new Date().toISOString(),
        countdownSeconds: countdownSec,
      });

      const current = get().activePrompt;
      if (current && current.localId === localId) {
        set({
          activePrompt: {
            ...current,
            serverEventId: serverEvent.id,
            deadlineMs: serverEvent.confirmationDeadlineAt
              ? new Date(serverEvent.confirmationDeadlineAt).getTime()
              : current.deadlineMs,
          },
        });
      }
    } catch {
      const current = get().activePrompt;
      if (current && current.localId === localId) {
        set({
          activePrompt: {
            ...current,
            statusMessage:
              'Network unreachable — local countdown running. Device SMS/Dial fallback will unlock if unconfirmed.',
          },
        });
      }
    }
  },

  triggerDeviationConfirmation: async (params) => {
    const current = get().activePrompt;
    if (
      current &&
      current.source === 'ROUTE_DEVIATION' &&
      current.tripId === params.tripId
    ) {
      if (params.serverEventId && !current.serverEventId) {
        set({
          activePrompt: {
            ...current,
            serverEventId: params.serverEventId,
          },
        });
      }
      return;
    }
    if (current) {
      return;
    }

    const gps = await resolveCurrentGpsSnapshot();
    const lat = params.lat ?? gps.lat;
    const lon = params.lon ?? gps.lon;
    const accuracyMeters = params.accuracyMeters ?? gps.accuracyMeters;
    const guardians = get().guardiansSummary;
    const profile = get().driverProfile;
    const primary =
      guardians.find((g) => g.id === profile?.primaryGuardianContactId) ??
      guardians[0] ??
      null;
    const localId = `dev-${params.tripId}-${Math.floor(Date.now() / 60_000)}`;
    const deadlineMs = params.confirmationDeadlineAt
      ? new Date(params.confirmationDeadlineAt).getTime()
      : Date.now() + 45_000;

    set({
      activePrompt: {
        localId,
        serverEventId: params.serverEventId ?? null,
        source: 'ROUTE_DEVIATION',
        tripId: params.tripId,
        title: 'Route Deviation Detected',
        subtitle: `You are ~${Math.round(params.distanceMeters)} m off the planned route. Confirm you are safe or intentionally took a new route.`,
        lat,
        lon,
        accuracyMeters,
        confidenceScore: null,
        distanceMeters: Math.round(params.distanceMeters),
        deadlineMs,
        escalatedEvent: null,
        primaryGuardianName: primary?.name ?? null,
        primaryGuardianPhone: primary?.phone ?? null,
        phase: 'AWAITING_CONFIRMATION',
        statusMessage: null,
      },
    });

    startAlarmFeedback(
      'Route deviation detected. Please confirm you are safe.',
    );

    if (!params.serverEventId) {
      try {
        const serverEvent = await reportEmergencyEvent({
          source: 'ROUTE_DEVIATION',
          tripId: params.tripId,
          clientId: localId,
          lat: lat ?? undefined,
          lon: lon ?? undefined,
          accuracyMeters: accuracyMeters ?? undefined,
          locationCapturedAt: new Date().toISOString(),
          sensorSummary: { distanceMeters: Math.round(params.distanceMeters) },
          countdownSeconds: 45,
        });
        const latest = get().activePrompt;
        if (latest && latest.localId === localId) {
          set({
            activePrompt: {
              ...latest,
              serverEventId: serverEvent.id,
              deadlineMs: serverEvent.confirmationDeadlineAt
                ? new Date(serverEvent.confirmationDeadlineAt).getTime()
                : latest.deadlineMs,
            },
          });
        }
      } catch {
        // Offline countdown continues cleanly
      }
    }
  },

  confirmUserSafe: async (reason = 'IM_OK') => {
    stopAlarmFeedback();
    const prompt = get().activePrompt;
    if (!prompt) {
      return {};
    }
    set({ busyAction: true });
    try {
      if (prompt.serverEventId) {
        await confirmEmergencySafe(prompt.serverEventId, { reason });
      }
    } catch {
      // Clear local prompt reliably even if transient network drop occurs
    } finally {
      useTripStore.getState().setActiveDeviation(null);
      set({ activePrompt: null, busyAction: false });
    }
    return { shouldReplan: reason === 'INTENTIONAL_REROUTE' };
  },

  escalateActivePromptNow: async (reason) => {
    stopAlarmFeedback();
    const prompt = get().activePrompt;
    if (!prompt || prompt.phase === 'ESCALATED' || prompt.phase === 'ESCALATING') {
      return;
    }

    set({
      busyAction: true,
      activePrompt: { ...prompt, phase: 'ESCALATING' },
    });

    const gps = await resolveCurrentGpsSnapshot();
    const lat = gps.lat ?? prompt.lat;
    const lon = gps.lon ?? prompt.lon;
    const accuracyMeters = gps.accuracyMeters ?? prompt.accuracyMeters;

    try {
      let result: EmergencyEventDto;
      if (prompt.serverEventId) {
        result = await escalateEmergencyNow(prompt.serverEventId, {
          lat: lat ?? undefined,
          lon: lon ?? undefined,
          accuracyMeters: accuracyMeters ?? undefined,
          reason: reason ?? 'CONFIRMATION_TIMEOUT_OR_USER_HELP',
        });
      } else {
        result = await reportEmergencyEvent({
          source: prompt.source,
          tripId: prompt.tripId ?? undefined,
          clientId: prompt.localId,
          lat: lat ?? undefined,
          lon: lon ?? undefined,
          accuracyMeters: accuracyMeters ?? undefined,
          locationCapturedAt: new Date().toISOString(),
          immediate: true,
        });
      }

      set({
        busyAction: false,
        activePrompt: {
          ...prompt,
          serverEventId: result.id,
          lat: result.lat ?? lat,
          lon: result.lon ?? lon,
          accuracyMeters: result.accuracyMeters ?? accuracyMeters,
          escalatedEvent: result,
          phase: 'ESCALATED',
          statusMessage:
            'Emergency escalated. Linked guardians notified with latest GPS coordinates.',
        },
      });
    } catch {
      set({
        busyAction: false,
        activePrompt: {
          ...prompt,
          lat,
          lon,
          accuracyMeters,
          phase: 'OFFLINE_QUEUED',
          statusMessage:
            'Server unavailable right now. Use Dial Guardian, SMS with GPS, or Call 112 immediately below.',
        },
      });
    }
  },

  resolveEscalatedPrompt: async () => {
    stopAlarmFeedback();
    const prompt = get().activePrompt;
    if (!prompt) return;
    set({ busyAction: true });
    try {
      if (prompt.serverEventId) {
        await resolveEmergencyEvent(
          prompt.serverEventId,
          'Resolved safely by user',
        );
      }
    } catch {
      // Ignore transient error
    } finally {
      useTripStore.getState().setActiveDeviation(null);
      set({ activePrompt: null, busyAction: false });
    }
  },

  dismissPrompt: () => {
    stopAlarmFeedback();
    set({ activePrompt: null, busyAction: false });
  },
}));

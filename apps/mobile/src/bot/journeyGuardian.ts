import type { MapLocationPoint, TripSummary } from '../store/tripStore';
import { haversineMeters } from './routeDeviation';
import type { RouteDeviationEvent } from './types';

export type GuardianAlertType =
  | 'CHECK_IN_DUE'
  | 'PROLONGED_STOP'
  | 'SILENT_COUNTDOWN';

export interface GuardianState {
  silentGuardianEnabled: boolean;
  checkInIntervalMs: number;
  lastCheckInAtMs: number | null;
  pendingCheckInId: string | null;
  silentCountdownEndsAtMs: number | null;
  lastProlongedStopAlertAtMs: number | null;
}

export interface GuardianEvaluation {
  alertType: GuardianAlertType | null;
  message: string | null;
  stationaryMinutes: number;
  shouldPromptCheckIn: boolean;
  shouldStartSilentCountdown: boolean;
}

const DEFAULT_STATIONARY_RADIUS_METERS = 35;
const PROLONGED_STOP_MIN_MINUTES = 6;
const STOP_ALERT_COOLDOWN_MS = 10 * 60 * 1000;
export const SILENT_GUARDIAN_GRACE_SECONDS = 30;

export function createInitialGuardianState(
  silentGuardianEnabled = false,
  checkInIntervalMinutes = 10,
): GuardianState {
  return {
    silentGuardianEnabled,
    checkInIntervalMs: Math.max(1, checkInIntervalMinutes) * 60 * 1000,
    lastCheckInAtMs: null,
    pendingCheckInId: null,
    silentCountdownEndsAtMs: null,
    lastProlongedStopAlertAtMs: null,
  };
}

/**
 * Computes how many consecutive minutes the latest trail points stayed within a small radius.
 */
export function computeStationaryMinutes(
  trail: MapLocationPoint[],
  radiusMeters: number = DEFAULT_STATIONARY_RADIUS_METERS,
): number {
  if (trail.length < 2) {
    return 0;
  }

  const latest = trail[trail.length - 1];
  const latestMs = Date.parse(latest.timestamp);
  if (Number.isNaN(latestMs)) {
    return 0;
  }

  let earliestWithinMs = latestMs;
  for (let i = trail.length - 2; i >= 0; i -= 1) {
    const pt = trail[i];
    const dist = haversineMeters(
      { lat: latest.lat, lon: latest.lon },
      { lat: pt.lat, lon: pt.lon },
    );
    if (dist > radiusMeters) {
      break;
    }
    const ptMs = Date.parse(pt.timestamp);
    if (!Number.isNaN(ptMs)) {
      earliestWithinMs = ptMs;
    }
  }

  return Math.max(0, Math.round((latestMs - earliestWithinMs) / 60000));
}

/**
 * Evaluates active trip telemetry for proactive Journey Guardian & Silent Guardian checks.
 */
export function evaluateJourneyGuardian(params: {
  activeTrip: TripSummary | null;
  trail: MapLocationPoint[];
  activeDeviation: RouteDeviationEvent | null;
  guardian: GuardianState;
  nowMs?: number;
}): GuardianEvaluation {
  const {
    activeTrip,
    trail,
    activeDeviation,
    guardian,
    nowMs = Date.now(),
  } = params;

  if (!activeTrip || activeTrip.status !== 'ACTIVE') {
    return {
      alertType: null,
      message: null,
      stationaryMinutes: 0,
      shouldPromptCheckIn: false,
      shouldStartSilentCountdown: false,
    };
  }

  const stationaryMinutes = computeStationaryMinutes(trail);
  const lastCheckBase =
    guardian.lastCheckInAtMs ??
    (activeTrip.startTime ? Date.parse(activeTrip.startTime) : nowMs);

  const checkInOverdue =
    !Number.isNaN(lastCheckBase) &&
    nowMs - lastCheckBase >= guardian.checkInIntervalMs &&
    !guardian.pendingCheckInId;

  if (
    stationaryMinutes >= PROLONGED_STOP_MIN_MINUTES &&
    (!guardian.lastProlongedStopAlertAtMs ||
      nowMs - guardian.lastProlongedStopAlertAtMs >= STOP_ALERT_COOLDOWN_MS)
  ) {
    return {
      alertType: 'PROLONGED_STOP',
      message: `Journey Guardian noticed your vehicle has been stationary for ~${stationaryMinutes} minutes. Is everything okay?`,
      stationaryMinutes,
      shouldPromptCheckIn: true,
      shouldStartSilentCountdown: guardian.silentGuardianEnabled,
    };
  }

  if (checkInOverdue || (activeDeviation && !activeDeviation.acknowledged && guardian.silentGuardianEnabled && !guardian.pendingCheckInId)) {
    return {
      alertType: guardian.silentGuardianEnabled
        ? 'SILENT_COUNTDOWN'
        : 'CHECK_IN_DUE',
      message: guardian.silentGuardianEnabled
        ? `Silent Guardian check-in: tap "I'm Safe" within ${SILENT_GUARDIAN_GRACE_SECONDS}s, or I will prompt an emergency escalation.`
        : 'Scheduled Journey Guardian check-in: are you feeling safe on your ride?',
      stationaryMinutes,
      shouldPromptCheckIn: true,
      shouldStartSilentCountdown: guardian.silentGuardianEnabled,
    };
  }

  return {
    alertType: null,
    message: null,
    stationaryMinutes,
    shouldPromptCheckIn: false,
    shouldStartSilentCountdown: false,
  };
}

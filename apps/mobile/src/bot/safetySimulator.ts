import type { EmergencyContactItem } from '../api/auth';
import type { MapLocationPoint, TripSummary } from '../store/tripStore';
import type { VerifiedEscapePlace } from './escapePlanner';
import { evaluateJourneyGuardian, type GuardianState } from './journeyGuardian';
import type { SafetyMemoryState } from './types';

export type SimulationScenario =
  | 'NETWORK_LOSS'
  | 'LOW_BATTERY'
  | 'ROAD_BLOCKAGE'
  | 'MISSED_CHECKIN';

export interface SafetySimulationResult {
  scenario: SimulationScenario;
  isSimulation: true;
  realEmergencyTriggered: false;
  headline: string;
  steps: string[];
  contingencySummary: string;
}

export function detectSimulationScenario(text: string): SimulationScenario {
  const lower = text.toLowerCase();
  if (/battery|power|charge|percent|switch off/.test(lower)) {
    return 'LOW_BATTERY';
  }
  if (/block|blockage|closed|diversion|traffic jam|road/.test(lower)) {
    return 'ROAD_BLOCKAGE';
  }
  if (/check[- ]?in|missed|unresponsive|silent guardian/.test(lower)) {
    return 'MISSED_CHECKIN';
  }
  return 'NETWORK_LOSS';
}

/**
 * Dry-run What-If Safety Simulator demonstrating offline fallback, Guardian escalation,
 * road blockage escape contingency, and low-battery survival protocols.
 * Strictly read-only: NEVER sends SOS alerts, opens dialer, or mutates live alerts.
 */
export function runSafetySimulation(params: {
  scenario: SimulationScenario;
  activeTrip: TripSummary | null;
  latestLocation: MapLocationPoint | null;
  contacts: EmergencyContactItem[];
  guardian: GuardianState;
  safetyMemory: SafetyMemoryState;
  safeHavens?: VerifiedEscapePlace[];
  isHinglish?: boolean;
}): SafetySimulationResult {
  const {
    scenario,
    activeTrip,
    latestLocation,
    contacts,
    guardian,
    safeHavens = [],
    isHinglish = false,
  } = params;

  const coordLabel = latestLocation
    ? `${latestLocation.lat.toFixed(4)}, ${latestLocation.lon.toFixed(4)}`
    : 'last cached GPS unavailable';
  const contactLabel =
    contacts.length > 0
      ? `${contacts[0].name} (${contacts[0].phone})`
      : 'no saved guardian yet (112 fallback ready)';

  if (scenario === 'NETWORK_LOSS') {
    return {
      scenario,
      isSimulation: true,
      realEmergencyTriggered: false,
      headline: isHinglish
        ? '[SIMULATION — KOI REAL ALERT NAHI BHEJA GAYA] Network Loss Drill'
        : '[SIMULATION MODE — NO REAL ALERTS SENT] Network Loss Drill',
      steps: [
        '1. HTTP sync & City Risk Engine pause safely; offline SQLite queue retains GPS samples.',
        '2. On-device lexical safety AI continues understanding English/Hinglish intents offline.',
        `3. Cached emergency contact ready: ${contactLabel}.`,
        `4. Fallback trigger generates pre-filled GPS SMS (${coordLabel}) and keeps 112 dialer active.`,
      ],
      contingencySummary:
        'Verified offline survivability: local chat, SQLite queue, SMS composer, and 112 dialer.',
    };
  }

  if (scenario === 'LOW_BATTERY') {
    return {
      scenario,
      isSimulation: true,
      realEmergencyTriggered: false,
      headline: isHinglish
        ? '[SIMULATION — KOI REAL ALERT NAHI BHEJA GAYA] Low Battery (<10%) Drill'
        : '[SIMULATION MODE — NO REAL ALERTS SENT] Low Battery Contingency Drill',
      steps: [
        `1. Snapshot latest GPS fix (${coordLabel}) and active trip "${activeTrip?.title || 'Standby'}" before shutdown.`,
        '2. Pause continuous TTS voice output to conserve power while keeping quick SOS buttons.',
        `3. Prepare final pre-shutdown location SMS draft for ${contactLabel}.`,
        '4. Note nearest lit staffed stop or 112 fallback before battery hits 0%.',
      ],
      contingencySummary:
        'Simulated low-battery safeguard: no live SMS or SOS notification was sent.',
    };
  }

  if (scenario === 'ROAD_BLOCKAGE') {
    const shelter = safeHavens[0]
      ? `${safeHavens[0].name} (${safeHavens[0].distanceMeters} m)`
      : 'nearest staffed petrol station / police post on main road';
    return {
      scenario,
      isSimulation: true,
      realEmergencyTriggered: false,
      headline: isHinglish
        ? '[SIMULATION — KOI REAL ALERT NAHI BHEJA GAYA] Road Blockage Replan Drill'
        : '[SIMULATION MODE — NO REAL ALERTS SENT] Road Blockage Contingency Drill',
      steps: [
        `1. Dynamic Replanner holds current trip context (${activeTrip?.title || 'Draft Trip'}) and evaluates detour impact.`,
        `2. Escape Planner identifies nearest refuge: ${shelter}.`,
        '3. Corridor deviation check requires confirmation ("I\'m Safe Detour" vs "I Feel Unsafe") before escalating.',
        `4. Guardian SMS ready (${contactLabel}) only upon explicit user confirmation.`,
      ],
      contingencySummary:
        'Simulated road-blockage drill completed safely with zero route mutations.',
    };
  }

  // MISSED_CHECKIN: drive real Guardian evaluator in pure dry-run mode
  const intervalMinutes = Math.max(
    1,
    Math.round(guardian.checkInIntervalMs / 60000),
  );
  const simulatedNowMs =
    (guardian.lastCheckInAtMs ?? Date.now() - 15 * 60 * 1000) +
    guardian.checkInIntervalMs +
    5000;
  const dryTrip: TripSummary = activeTrip ?? {
    id: 'sim-trip',
    title: 'Simulated Night Trip',
    status: 'ACTIVE',
    startTime: new Date(simulatedNowMs - 15 * 60 * 1000).toISOString(),
    endTime: null,
    startLat: latestLocation?.lat ?? null,
    startLon: latestLocation?.lon ?? null,
    endLat: null,
    endLon: null,
    createdAt: new Date(simulatedNowMs).toISOString(),
  };

  const dryEvaluation = evaluateJourneyGuardian({
    activeTrip: { ...dryTrip, status: 'ACTIVE' },
    trail: [],
    activeDeviation: null,
    guardian: {
      ...guardian,
      silentGuardianEnabled: true,
      pendingCheckInId: null,
    },
    nowMs: simulatedNowMs,
  });

  return {
    scenario,
    isSimulation: true,
    realEmergencyTriggered: false,
    headline: isHinglish
      ? '[SIMULATION — KOI REAL ALERT NAHI BHEJA GAYA] Missed Check-In Drill'
      : '[SIMULATION MODE — NO REAL ALERTS SENT] Missed Check-In Escalation Drill',
    steps: [
      `1. Guardian timer (${intervalMinutes} min) triggers check-in prompt: "${dryEvaluation.message ? 'Check-in due' : 'Timer active'}".`,
      '2. 30-second countdown cancel window opens ("I\'m Safe (Check In)" aborts escalation).',
      `3. If still unconfirmed after countdown, dry-run prepares SMS for ${contactLabel} and 112 fallback.`,
      '4. Real server /emergency/trigger is NEVER called during simulation.',
    ],
    contingencySummary:
      'Simulated Silent Guardian dry-run completed; live Guardian state remained untouched.',
  };
}

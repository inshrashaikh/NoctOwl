import type { EmergencyContactItem } from '../api/auth';
import type { TripEtaResponse } from '../api/trips';
import type {
  MapLocationPoint,
  SafeZoneItem,
  TripSummary,
} from '../store/tripStore';
import { classifyIntent, normalizeText } from './intentEngine';
import { buildJourneySnapshot } from './journeyAssistant';
import { composeBotReply, type GeneratedReply } from './responseGenerator';
import type { JourneyPlanOutcome, ReplanOutcome } from './journeyPlanner';
import type { TwinDeviationAnalysis } from './personalSafetyTwin';
import type { EscapeSearchResult } from './escapePlanner';
import type { RiskIntelligenceResult } from './riskIntelligence';
import type { SafetyMemoryState } from './safetyMemory';
import type { SafetySimulationResult } from './safetySimulator';
import type { ConversationContext, RouteDeviationEvent } from './types';
import type { WeatherLookupResult } from './weatherService';

export type ConversationResponse = GeneratedReply;

export interface ConversationInputState {
  activeTrip: TripSummary | null;
  trips?: TripSummary[];
  latestLocation: MapLocationPoint | null;
  trailCount?: number;
  safeZones?: SafeZoneItem[];
  contacts: EmergencyContactItem[];
  activeDeviation: RouteDeviationEvent | null;
  isOnline: boolean;
  liveEta?: TripEtaResponse | null;
  weather?: WeatherLookupResult | null;
  riskInfo?: RiskIntelligenceResult | null;
  escapeResult?: EscapeSearchResult | null;
  safetyMemory?: SafetyMemoryState | null;
  trail?: MapLocationPoint[];
  journeyPlan?: JourneyPlanOutcome | null;
  replanOutcome?: ReplanOutcome | null;
  twinAnalysis?: TwinDeviationAnalysis | null;
  simulationResult?: SafetySimulationResult | null;
}

export function createInitialContext(
  sessionId: string,
  trip: TripSummary | null,
): ConversationContext {
  return {
    sessionId,
    tripId: trip?.id ?? null,
    tripStatus: trip?.status ?? null,
    hasActiveDeviation: false,
    deviationDistanceMeters: null,
    pendingQuestion: 'NONE',
    lastIntent: null,
    turnCount: 0,
    safetyEscalationLevel: 'normal',
    recentIntents: [],
    lastSubject: null,
    followUpDepth: 0,
    preferredLanguage: 'en',
    lastVariantIndex: -1,
  };
}

export function buildDeviationPrompt(
  deviation: RouteDeviationEvent,
  context: ConversationContext,
): ConversationResponse {
  const roundedDist = Math.round(deviation.distanceMeters);
  const routeSourceLabel =
    deviation.source === 'planned_route'
      ? 'planned route'
      : 'expected travel corridor';

  return {
    text: `Your vehicle appears to have moved about ${roundedDist} meters away from the ${routeSourceLabel}. Is everything okay?`,
    intent: 'ROUTE_DEVIATION',
    confidence: 1,
    nextContext: {
      ...context,
      hasActiveDeviation: true,
      deviationDistanceMeters: roundedDist,
      pendingQuestion: 'DEVIATION_SAFETY_CHECK',
      lastIntent: 'ROUTE_DEVIATION',
      lastSubject: 'DEVIATION',
      recentIntents: [
        ...(context.recentIntents ?? []),
        'ROUTE_DEVIATION' as const,
      ].slice(-6),
      safetyEscalationLevel:
        context.safetyEscalationLevel === 'high' ? 'high' : 'caution',
    },
    actionPrompt: 'DEVIATION_CHECK',
    actionButtons: [
      {
        id: 'btn-dev-safe',
        label: "I'm Safe (Traffic / Detour)",
        variant: 'secondary',
        actionType: 'MARK_SAFE',
      },
      {
        id: 'btn-dev-unsafe',
        label: 'I Feel Unsafe',
        variant: 'danger',
        actionType: 'MARK_UNSAFE',
      },
    ],
    speakable: true,
    isUrgentAlert: true,
  };
}

/**
 * Orchestrates intent classification, live app state snapshot, and dynamic response generation.
 */
export function generateBotResponse(
  userText: string,
  context: ConversationContext,
  appState: ConversationInputState,
): ConversationResponse {
  const match = classifyIntent(userText, context);
  const normalized = normalizeText(userText);
  const snapshot = buildJourneySnapshot({
    activeTrip: appState.activeTrip,
    trips: appState.trips,
    latestLocation: appState.latestLocation,
    trailCount: appState.trailCount,
    safeZones: appState.safeZones,
    activeDeviation: appState.activeDeviation,
  });

  return composeBotReply({
    userText,
    normalized,
    match,
    context,
    snapshot,
    latestLocation: appState.latestLocation,
    contacts: appState.contacts,
    isOnline: appState.isOnline,
    liveEta: appState.liveEta,
    weather: appState.weather,
    riskInfo: appState.riskInfo,
    escapeResult: appState.escapeResult,
    safetyMemory: appState.safetyMemory,
    trail: appState.trail,
    journeyPlan: appState.journeyPlan,
    replanOutcome: appState.replanOutcome,
    twinAnalysis: appState.twinAnalysis,
    simulationResult: appState.simulationResult,
  });
}

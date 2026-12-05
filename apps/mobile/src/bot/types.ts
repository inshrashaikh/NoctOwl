export type BotIntent =
  | 'WRONG_ROUTE'
  | 'ROUTE_DEVIATION'
  | 'FEELING_UNSAFE'
  | 'SUSPICIOUS_DRIVER'
  | 'HARASSMENT_OR_FOLLOWING'
  | 'EMERGENCY'
  | 'SHARE_LOCATION'
  | 'CONTACT_GUARDIAN'
  | 'FEELING_UNCOMFORTABLE'
  | 'SAFETY_ADVICE'
  | 'START_JOURNEY'
  | 'JOURNEY_STATUS'
  | 'DESTINATION_ETA'
  | 'JOURNEY_SUMMARY'
  | 'WEATHER_QUERY'
  | 'LOCATION_INFO'
  | 'RISK_INTELLIGENCE'
  | 'ESCAPE_PLANNER'
  | 'SILENT_GUARDIAN'
  | 'SAFETY_MEMORY'
  | 'FOLLOW_UP'
  | 'FALSE_ALARM'
  | 'PLAN_JOURNEY'
  | 'REPLAN_JOURNEY'
  | 'PERSONAL_TWIN'
  | 'WHAT_IF_SIMULATION'
  | 'GENERAL_CONVERSATION'
  | 'STOP_VOICE'
  | 'UNKNOWN';

export type PendingQuestionType =
  | 'NONE'
  | 'DEVIATION_SAFETY_CHECK'
  | 'SAFETY_CHECK'
  | 'ASK_SHARE_LOCATION'
  | 'ASK_CONTACT_GUARDIAN'
  | 'ASK_EMERGENCY'
  | 'ASK_START_JOURNEY';

export type ActionPromptType =
  | 'CONFIRM_SHARE_LOCATION'
  | 'CONFIRM_EMERGENCY'
  | 'CONFIRM_CONTACT_GUARDIAN'
  | 'CONFIRM_START_JOURNEY'
  | 'DEVIATION_CHECK'
  | 'OFFLINE_SPEECH_PACK_DOWNLOAD';

export type LanguageStyle = 'en' | 'hinglish';

export type ConversationSubject =
  | 'DEVIATION'
  | 'UNSAFE'
  | 'HARASSMENT'
  | 'DRIVER'
  | 'EMERGENCY'
  | 'LOCATION'
  | 'GUARDIAN'
  | 'JOURNEY'
  | 'ETA'
  | 'WEATHER'
  | 'RISK'
  | 'ESCAPE'
  | 'MEMORY'
  | 'ADVICE'
  | 'GENERAL';

export type JourneyPlanMode = 'cab' | 'walk' | 'bike';

export interface JourneyPlanStop {
  label: string;
  lat?: number | null;
  lon?: number | null;
  verifiedSafeHaven?: boolean;
}

export interface JourneyRouteOption {
  mode: JourneyPlanMode;
  label: string;
  distanceKm: number | null;
  etaMinutes: number | null;
  source: 'valhalla' | 'straight_line_estimate' | 'unavailable';
  feasible: boolean;
  note: string;
}

export interface JourneyPlanDraft {
  id: string;
  originLabel: string;
  originLat: number | null;
  originLon: number | null;
  destinationQuery: string | null;
  destinationLabel: string | null;
  destinationLat: number | null;
  destinationLon: number | null;
  mode: JourneyPlanMode;
  departureLabel: string;
  isReturnTrip: boolean;
  stops: JourneyPlanStop[];
  alternatives: JourneyRouteOption[];
  checkInIntervalMinutes: number;
  contingencies: string[];
  changelog: string[];
  updatedAt: string;
}
export interface RouteDeviationEvent {
  id: string;
  tripId: string;
  distanceMeters: number;
  lat: number;
  lon: number;
  detectedAt: string;
  source: 'planned_route' | 'corridor_estimate';
  acknowledged: boolean;
}

export interface ConversationContext {
  sessionId: string;
  tripId: string | null;
  tripStatus: 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | null;
  hasActiveDeviation: boolean;
  deviationDistanceMeters: number | null;
  pendingQuestion: PendingQuestionType;
  lastIntent: BotIntent | null;
  turnCount: number;
  safetyEscalationLevel: 'normal' | 'caution' | 'high';
  recentIntents?: BotIntent[];
  lastSubject?: ConversationSubject | null;
  followUpDepth?: number;
  preferredLanguage?: LanguageStyle;
  lastVariantIndex?: number;
  journeyDraft?: JourneyPlanDraft | null;
}

export interface IntentMatchResult {
  intent: BotIntent;
  confidence: number;
  score: number;
  matchedTerms: string[];
  resolvedFromContext: boolean;
  languageStyle?: LanguageStyle;
  engineType: 'deterministic-lexical-fallback';
}

export interface BotActionButton {
  id: string;
  label: string;
  variant: 'primary' | 'danger' | 'secondary' | 'warning';
  actionType:
    | 'TRIGGER_EMERGENCY_API'
    | 'DIAL_EMERGENCY_112'
    | 'CONFIRM_SHARE_SMS'
    | 'CONFIRM_SHARE_SYSTEM'
    | 'CALL_GUARDIAN'
    | 'SMS_GUARDIAN'
    | 'OPEN_CONTACTS'
    | 'START_TRIP'
    | 'CHECK_ETA'
    | 'CHECK_WEATHER'
    | 'CHECK_RISK'
    | 'FIND_ESCAPE_PLACES'
    | 'ROUTE_TO_ESCAPE'
    | 'TOGGLE_SILENT_GUARDIAN'
    | 'GUARDIAN_CHECKIN_OK'
    | 'CLEAR_SAFETY_MEMORY'
    | 'APPLY_PLANNED_TRIP'
    | 'REPLAN_RETURN'
    | 'TOGGLE_TWIN_LEARNING'
    | 'RUN_SIMULATION'
    | 'OPEN_LIVE_MAP'
    | 'MARK_SAFE'
    | 'MARK_UNSAFE'
    | 'DOWNLOAD_OFFLINE_VOICE'
    | 'DISMISS';
  contactId?: string;
  contactName?: string;
  contactPhone?: string;
  targetLat?: number;
  targetLon?: number;
  targetName?: string;
  simulationScenario?:
    | 'NETWORK_LOSS'
    | 'LOW_BATTERY'
    | 'ROAD_BLOCKAGE'
    | 'MISSED_CHECKIN';
}

export interface BotMessage {
  id: string;
  sender: 'user' | 'bot' | 'system';
  text: string;
  timestamp: string;
  intent?: BotIntent;
  confidence?: number;
  actionPrompt?: ActionPromptType;
  actionButtons?: BotActionButton[];
  speakable?: boolean;
  isUrgentAlert?: boolean;
  isSimulation?: boolean;
}

export interface VoiceState {
  status: 'idle' | 'listening' | 'processing' | 'unavailable' | 'error';
  interimTranscript: string;
  errorMessage: string | null;
  missingOfflinePackLocale: string | null;
  isSpeaking: boolean;
  isMuted: boolean;
}

export interface SavedRoutePattern {
  label: string;
  startLat: number;
  startLon: number;
  endLat: number;
  endLon: number;
  usageCount: number;
  lastUsedAt: string;
}

export interface SafetyMemoryState {
  preferredLanguage: 'en' | 'hinglish';
  silentGuardianEnabled: boolean;
  checkInIntervalMinutes: number;
  motionDetectionConsent: boolean;
  learningEnabled?: boolean;
  preferredMode?: JourneyPlanMode | null;
  typicalDepartureHours?: number[];
  noiseFilteredCount?: number;
  recentTripTitles: string[];
  preferredRoutes: SavedRoutePattern[];
  completedCheckIns: number;
  missedCheckIns: number;
  updatedAt: string;
}

export const DEFAULT_SAFETY_MEMORY: SafetyMemoryState = {
  preferredLanguage: 'en',
  silentGuardianEnabled: false,
  checkInIntervalMinutes: 10,
  motionDetectionConsent: false,
  learningEnabled: true,
  preferredMode: null,
  typicalDepartureHours: [],
  noiseFilteredCount: 0,
  recentTripTitles: [],
  preferredRoutes: [],
  completedCheckIns: 0,
  missedCheckIns: 0,
  updatedAt: new Date(0).toISOString(),
};

export function buildSafetyMemorySummary(
  memory: SafetyMemoryState,
  isHinglish: boolean,
): string {
  const checkInPattern = `${memory.completedCheckIns} completed, ${memory.missedCheckIns} missed check-ins`;
  const routesCount = memory.preferredRoutes.length;
  const suggestion =
    memory.missedCheckIns > 0
      ? isHinglish
        ? 'Suggestion: check-in interval 5 min rakhna safe rahega.'
        : 'Suggestion: a shorter 5-minute check-in interval may fit your rides better.'
      : isHinglish
        ? `Check-in interval abhi ${memory.checkInIntervalMinutes} min par set hai.`
        : `Your check-in interval is set to ${memory.checkInIntervalMinutes} minutes.`;

  if (isHinglish) {
    return `Safety Memory: Silent Guardian ${memory.silentGuardianEnabled ? 'ON' : 'OFF'}, motion-check consent ${memory.motionDetectionConsent ? 'ON' : 'OFF'}, ${routesCount} saved routes, aur ${checkInPattern}. ${suggestion}`;
  }
  return `Safety Memory: Silent Guardian is ${memory.silentGuardianEnabled ? 'ON' : 'OFF'}, consent-gated motion checks are ${memory.motionDetectionConsent ? 'ON' : 'OFF'}, ${routesCount} learned route(s), ${checkInPattern}. ${suggestion}`;
}

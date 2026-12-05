import type {
  BotIntent,
  ConversationContext,
  ConversationSubject,
  LanguageStyle,
} from './types';

const MAX_RECENT_INTENTS = 6;

const INTENT_TO_SUBJECT: Partial<Record<BotIntent, ConversationSubject>> = {
  ROUTE_DEVIATION: 'DEVIATION',
  WRONG_ROUTE: 'DEVIATION',
  FEELING_UNSAFE: 'UNSAFE',
  FEELING_UNCOMFORTABLE: 'UNSAFE',
  HARASSMENT_OR_FOLLOWING: 'HARASSMENT',
  SUSPICIOUS_DRIVER: 'DRIVER',
  EMERGENCY: 'EMERGENCY',
  SHARE_LOCATION: 'LOCATION',
  LOCATION_INFO: 'LOCATION',
  CONTACT_GUARDIAN: 'GUARDIAN',
  START_JOURNEY: 'JOURNEY',
  JOURNEY_STATUS: 'JOURNEY',
  JOURNEY_SUMMARY: 'JOURNEY',
  PLAN_JOURNEY: 'JOURNEY',
  REPLAN_JOURNEY: 'JOURNEY',
  DESTINATION_ETA: 'ETA',
  WEATHER_QUERY: 'WEATHER',
  RISK_INTELLIGENCE: 'RISK',
  ESCAPE_PLANNER: 'ESCAPE',
  SILENT_GUARDIAN: 'GUARDIAN',
  SAFETY_MEMORY: 'MEMORY',
  PERSONAL_TWIN: 'MEMORY',
  WHAT_IF_SIMULATION: 'ADVICE',
  SAFETY_ADVICE: 'ADVICE',
  GENERAL_CONVERSATION: 'GENERAL',
};

export type FollowUpKind = 'WHY' | 'WHAT_NEXT' | 'MORE_DETAILS';

export interface FollowUpResolution {
  kind: FollowUpKind;
  subject: ConversationSubject;
  depth: number;
}

/**
 * Maps an intent to a high-level conversation subject for follow-up memory.
 */
export function intentToSubject(
  intent: BotIntent,
  fallback: ConversationSubject | null = null,
): ConversationSubject | null {
  if (intent === 'FOLLOW_UP') {
    return fallback;
  }
  return INTENT_TO_SUBJECT[intent] ?? fallback;
}

/**
 * Classifies what kind of follow-up the user is asking and resolves it against recent context.
 */
export function resolveFollowUp(
  normalizedText: string,
  context: ConversationContext,
): FollowUpResolution {
  let kind: FollowUpKind = 'MORE_DETAILS';

  if (/\b(why|kyu|kyun|reason|wajah|aisa kyu)\b/.test(normalizedText)) {
    kind = 'WHY';
  } else if (
    /\b(what should i do|what now|what next|ab kya|phir kya|how|kaise)\b/.test(
      normalizedText,
    )
  ) {
    kind = 'WHAT_NEXT';
  }

  let subject: ConversationSubject =
    context.lastSubject ??
    intentToSubject(context.lastIntent ?? 'GENERAL_CONVERSATION', 'ADVICE') ??
    'ADVICE';

  if (context.hasActiveDeviation && subject === 'GENERAL') {
    subject = 'DEVIATION';
  } else if (
    context.safetyEscalationLevel === 'high' &&
    kind === 'WHAT_NEXT' &&
    subject === 'GENERAL'
  ) {
    subject = 'UNSAFE';
  }

  const nextDepth =
    context.lastIntent === 'FOLLOW_UP' ? (context.followUpDepth ?? 0) + 1 : 1;

  return {
    kind,
    subject,
    depth: nextDepth,
  };
}

/**
 * Advances conversation memory cleanly across turns while keeping recent history bounded.
 */
export function advanceConversationContext(
  prev: ConversationContext,
  intent: BotIntent,
  language: LanguageStyle,
  updates: Partial<ConversationContext> = {},
): ConversationContext {
  const prevRecent = prev.recentIntents ?? [];
  const nextRecent =
    intent === 'STOP_VOICE' || intent === 'UNKNOWN'
      ? prevRecent
      : [...prevRecent, intent].slice(-MAX_RECENT_INTENTS);

  const nextSubject =
    updates.lastSubject !== undefined
      ? updates.lastSubject
      : intentToSubject(intent, prev.lastSubject ?? null);

  const nextFollowUpDepth =
    intent === 'FOLLOW_UP' ? (updates.followUpDepth ?? (prev.followUpDepth ?? 0) + 1) : 0;

  return {
    ...prev,
    ...updates,
    lastIntent: intent === 'STOP_VOICE' ? prev.lastIntent : intent,
    turnCount: prev.turnCount + 1,
    recentIntents: nextRecent,
    lastSubject: nextSubject,
    followUpDepth: nextFollowUpDepth,
    preferredLanguage: language,
    lastVariantIndex: ((prev.lastVariantIndex ?? -1) + 1) % 3,
  };
}

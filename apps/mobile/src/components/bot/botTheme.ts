import type { BotIntent } from '../../bot/types';

export type AiVisualState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'urgent';

export const BOT_THEME = {
  bgDeep: '#040814',
  bgSurface: '#081126',
  bgCard: '#0C1732',
  bgCardElevated: '#122142',
  bgGlass: 'rgba(13, 24, 51, 0.86)',
  bgInput: '#091229',
  borderSubtle: 'rgba(148, 163, 184, 0.16)',
  borderCyan: 'rgba(34, 211, 238, 0.34)',
  borderBlue: 'rgba(59, 130, 246, 0.36)',
  borderViolet: 'rgba(129, 140, 248, 0.36)',
  borderEmerald: 'rgba(16, 185, 129, 0.42)',
  borderAmber: 'rgba(245, 158, 11, 0.42)',
  borderDanger: 'rgba(239, 68, 68, 0.56)',
  cyan: '#22D3EE',
  sky: '#38BDF8',
  blue: '#3B82F6',
  indigo: '#6366F1',
  violet: '#8B5CF6',
  emerald: '#10B981',
  amber: '#F59E0B',
  crimson: '#EF4444',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#8FA2C2',
} as const;

export interface AiStatePalette {
  state: AiVisualState;
  primary: string;
  secondary: string;
  glowBg: string;
  ringBg: string;
  badgeLabel: string;
  headline: string;
  hint: string;
}

export function getAiStatePalette(state: AiVisualState): AiStatePalette {
  switch (state) {
    case 'listening':
      return {
        state,
        primary: '#10B981',
        secondary: '#22D3EE',
        glowBg: 'rgba(16, 185, 129, 0.16)',
        ringBg: 'rgba(34, 211, 238, 0.12)',
        badgeLabel: 'LISTENING • VOICE',
        headline: 'Listening on-device',
        hint: 'Speak naturally in English or Hinglish. Tap orb to stop.',
      };
    case 'thinking':
      return {
        state,
        primary: '#8B5CF6',
        secondary: '#38BDF8',
        glowBg: 'rgba(139, 92, 246, 0.18)',
        ringBg: 'rgba(56, 189, 248, 0.12)',
        badgeLabel: 'THINKING • ANALYZING',
        headline: 'Evaluating safety context',
        hint: 'Checking trip state, memory & offline rules.',
      };
    case 'speaking':
      return {
        state,
        primary: '#38BDF8',
        secondary: '#6366F1',
        glowBg: 'rgba(56, 189, 248, 0.18)',
        ringBg: 'rgba(99, 102, 241, 0.14)',
        badgeLabel: 'SPEAKING ALOUD',
        headline: 'Voice guidance active',
        hint: 'Tap orb or mic anytime to interrupt.',
      };
    case 'urgent':
      return {
        state,
        primary: '#EF4444',
        secondary: '#F59E0B',
        glowBg: 'rgba(239, 68, 68, 0.22)',
        ringBg: 'rgba(245, 158, 11, 0.14)',
        badgeLabel: 'URGENT • SAFETY ALERT',
        headline: 'Priority attention needed',
        hint: 'Review alert controls, confirm SOS, or dial 112.',
      };
    case 'idle':
    default:
      return {
        state: 'idle',
        primary: '#22D3EE',
        secondary: '#818CF8',
        glowBg: 'rgba(34, 211, 238, 0.13)',
        ringBg: 'rgba(129, 140, 248, 0.11)',
        badgeLabel: 'STANDBY • READY',
        headline: 'Command Center armed',
        hint: 'Tap the orb to speak or trigger a safety module below.',
      };
  }
}

export function resolveAiVisualState(params: {
  voiceStatus: 'idle' | 'listening' | 'processing' | 'error' | 'unavailable';
  isTyping: boolean;
  isSpeaking: boolean;
  isUrgent: boolean;
}): AiVisualState {
  if (params.isUrgent) return 'urgent';
  if (params.voiceStatus === 'listening') return 'listening';
  if (params.voiceStatus === 'processing' || params.isTyping) return 'thinking';
  if (params.isSpeaking) return 'speaking';
  return 'idle';
}

const INTENT_LABELS: Record<BotIntent, string> = {
  WRONG_ROUTE: 'ROUTE CHECK',
  ROUTE_DEVIATION: 'DEVIATION ALERT',
  FEELING_UNSAFE: 'UNSAFE SITUATION',
  SUSPICIOUS_DRIVER: 'DRIVER ALERT',
  HARASSMENT_OR_FOLLOWING: 'SAFETY THREAT',
  EMERGENCY: 'SOS PROTOCOL',
  SHARE_LOCATION: 'GPS SHARE',
  CONTACT_GUARDIAN: 'GUARDIAN LINK',
  FEELING_UNCOMFORTABLE: 'REASSURANCE',
  SAFETY_ADVICE: 'SAFETY GUIDANCE',
  START_JOURNEY: 'JOURNEY START',
  JOURNEY_STATUS: 'TRIP TELEMETRY',
  DESTINATION_ETA: 'ROUTE & ETA',
  JOURNEY_SUMMARY: 'TRIP SUMMARY',
  WEATHER_QUERY: 'WEATHER CHECK',
  LOCATION_INFO: 'LOCATION INFO',
  RISK_INTELLIGENCE: 'RISK ENGINE',
  ESCAPE_PLANNER: 'ESCAPE PLANNER',
  SILENT_GUARDIAN: 'SILENT GUARDIAN',
  SAFETY_MEMORY: 'SAFETY MEMORY',
  FOLLOW_UP: 'CONTEXT FOLLOW-UP',
  FALSE_ALARM: 'FALSE ALARM',
  PLAN_JOURNEY: 'JOURNEY PLANNER',
  REPLAN_JOURNEY: 'DYNAMIC REPLAN',
  PERSONAL_TWIN: 'SAFETY TWIN',
  WHAT_IF_SIMULATION: 'WHAT-IF SIMULATOR',
  GENERAL_CONVERSATION: 'COMPANION',
  STOP_VOICE: 'VOICE CONTROL',
  UNKNOWN: 'CLARIFICATION',
};

export function formatIntentBadge(intent?: BotIntent): string | null {
  if (!intent) return null;
  return INTENT_LABELS[intent] ?? null;
}

import { normalizeText, tokenize } from './intentEngine';

export interface VoiceDistressSignal {
  detected: boolean;
  level: 'none' | 'elevated' | 'high';
  reasons: string[];
  requiresConfirmation: true;
}

export interface AccelerometerSample {
  x: number;
  y: number;
  z: number;
  timestampMs: number;
}

export interface MotionAnomalyResult {
  detected: boolean;
  peakMagnitudeG: number;
  reason: string | null;
  requiresConfirmation: true;
}

const PANIC_TOKENS = new Set([
  'help',
  'bachao',
  'sos',
  'emergency',
  'stop',
  'police',
  'kidnap',
  'attack',
  'scared',
  'unsafe',
  'dar',
  'darr',
  'madad',
  'chhodo',
  'roko',
]);

const IMPACT_THRESHOLD_G = 2.6;
const FREEFALL_THRESHOLD_G = 0.35;

/**
 * Privacy-safe distress signal detector on user-initiated voice transcripts.
 * Never uses always-on audio recording and NEVER auto-triggers SOS.
 */
export function analyzeVoiceDistressTranscript(
  transcript: string,
  sttConfidence?: number,
): VoiceDistressSignal {
  const normalized = normalizeText(transcript);
  const tokens = tokenize(normalized);
  if (tokens.length === 0) {
    return {
      detected: false,
      level: 'none',
      reasons: [],
      requiresConfirmation: true,
    };
  }

  const reasons: string[] = [];
  const panicMatches = tokens.filter((t) => PANIC_TOKENS.has(t));
  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const hasRepeatedPanic = Array.from(counts.entries()).some(
    ([word, count]) => count >= 2 && PANIC_TOKENS.has(word),
  );

  if (hasRepeatedPanic) {
    reasons.push('repeated_distress_phrase');
  }
  if (panicMatches.length >= 2) {
    reasons.push('multiple_distress_keywords');
  } else if (panicMatches.length === 1) {
    reasons.push('single_distress_keyword');
  }
  if (typeof sttConfidence === 'number' && sttConfidence > 0 && sttConfidence < 0.45 && panicMatches.length > 0) {
    reasons.push('low_clarity_distress_speech');
  }

  const level: VoiceDistressSignal['level'] =
    hasRepeatedPanic || panicMatches.length >= 2
      ? 'high'
      : panicMatches.length === 1
        ? 'elevated'
        : 'none';

  return {
    detected: level !== 'none',
    level,
    reasons,
    requiresConfirmation: true,
  };
}

/**
 * Evaluates recent consented accelerometer samples for sudden impact/drop anomalies.
 * Requires explicit user consent (`consentGranted = true`) and never triggers SOS automatically.
 */
export function evaluateMotionAnomaly(
  samples: AccelerometerSample[],
  consentGranted: boolean,
): MotionAnomalyResult {
  if (!consentGranted || samples.length < 2) {
    return {
      detected: false,
      peakMagnitudeG: 0,
      reason: null,
      requiresConfirmation: true,
    };
  }

  let peak = 0;
  let hadFreefall = false;
  for (const s of samples) {
    const mag = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z);
    if (mag > peak) {
      peak = mag;
    }
    if (mag < FREEFALL_THRESHOLD_G) {
      hadFreefall = true;
    }
  }

  if (peak >= IMPACT_THRESHOLD_G) {
    return {
      detected: true,
      peakMagnitudeG: Number(peak.toFixed(2)),
      reason: hadFreefall
        ? 'Sudden drop followed by high-G impact detected—confirm if you are safe.'
        : 'Sudden high-G jolt or abrupt braking detected—confirm if you are safe.',
      requiresConfirmation: true,
    };
  }

  return {
    detected: false,
    peakMagnitudeG: Number(peak.toFixed(2)),
    reason: null,
    requiresConfirmation: true,
  };
}

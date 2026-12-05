import lexiconData from './intentLexicon.json';
import type {
  BotIntent,
  ConversationContext,
  IntentMatchResult,
  LanguageStyle,
} from './types';

type ScoredIntent = Exclude<BotIntent, 'UNKNOWN'>;

interface IntentRuleConfig {
  priority: number;
  phrases: Record<string, number>;
  keywords: Record<string, number>;
  fuzzyRoots: string[];
}

interface LexiconShape {
  version: string;
  engineType: 'deterministic-lexical-fallback';
  trainedMlModel: boolean;
  intents: Record<ScoredIntent, IntentRuleConfig>;
}

const LEXICON = lexiconData as LexiconShape;

const MINIMUM_CONFIDENCE_SCORE = 1.6;

const HINGLISH_MARKERS = new Set([
  'nahi',
  'nhi',
  'haan',
  'han',
  'kya',
  'kyu',
  'kyun',
  'kaise',
  'kahan',
  'kab',
  'kitna',
  'kitni',
  'karo',
  'karu',
  'karun',
  'bhejo',
  'batao',
  'raha',
  'rha',
  'rahi',
  'hoon',
  'hu',
  'hai',
  'mein',
  'galat',
  'rasta',
  'raasta',
  'dar',
  'darr',
  'bachao',
  'madad',
  'khatra',
  'peeke',
  'ghoor',
  'gaadi',
  'ghar',
  'mummy',
  'papa',
  'bhai',
  'shukriya',
  'dhanyawad',
  'namaste',
  'theek',
  'thik',
  'ajeeb',
  'chup',
  'awaaz',
  'awaz',
  'barish',
  'baarish',
  'mausam',
  'peecha',
  'picha',
  'safar',
  'shuru',
  'aur',
  'ab',
  'phir',
  'mat',
]);

const HINGLISH_TOKEN_SYNONYMS: Record<string, string> = {
  nahin: 'nahi',
  nhii: 'nhi',
  kyaa: 'kya',
  kyon: 'kyun',
  kahaan: 'kahan',
  kaha: 'kahan',
  bhejiye: 'bhejo',
  bataiye: 'batao',
  btaiye: 'batao',
  btao: 'batao',
  lagrha: 'lag raha',
  plz: 'please',
  pls: 'please',
  loc: 'location',
  msg: 'message',
  u: 'you',
  ur: 'your',
  im: "i'm",
  cant: "can't",
  wont: "won't",
  dont: "don't",
};

const NEGATIVE_SAFETY_PATTERNS = [
  /\bnot\s+(?:feeling\s+)?safe\b/i,
  /\bdon'?t\s+feel\s+safe\b/i,
  /\bdo\s+not\s+feel\s+safe\b/i,
  /\bsafe\s+nahi\b/i,
  /\bsafe\s+nhi\b/i,
  /\btheek\s+nahi\b/i,
  /\bsahi\s+nahi\b/i,
  /\bnot\s+(?:ok|okay|fine|alright|comfortable)\b/i,
  /\bno\s*,?\s*i\s*(?:am|'m)\s*(?:not|scared|unsafe)/i,
];

const NOT_FALSE_ALARM_PATTERNS = [
  /\bnot\s+(?:a\s+)?false\s+(?:alarm|alert)\b/i,
  /\bno\s+false\s+(?:alarm|alert)\b/i,
  /\bfalse\s+alarm\s+nahi\b/i,
];

const ACTION_CANCEL_PATTERNS = [
  /\b(?:don'?t|do\s+not|never)\s+(?:share|send|call|trigger|alert|contact|notify)\b/i,
  /\b(?:share|send|call|alert)\s+mat\s+(?:karo|kr|bhejo)\b/i,
  /\bmat\s+(?:bhejo|karo)\b/i,
];

const AFFIRMATIVE_SHORT = new Set([
  'yes',
  'yeah',
  'yep',
  'yup',
  'sure',
  'ok',
  'okay',
  'please',
  'confirm',
  'haan',
  'ha',
  'han',
  'theek',
  'thik',
  'ji',
]);

const NEGATIVE_SHORT = new Set([
  'no',
  'nope',
  'nah',
  'nahi',
  'nhi',
  'na',
  'not',
  'cancel',
]);

/**
 * Normalizes English and Hinglish text while keeping contractions intact.
 */
export function normalizeText(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/['’]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  return cleaned
    .split(' ')
    .map((tok) => HINGLISH_TOKEN_SYNONYMS[tok] ?? tok)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(normalized: string): string[] {
  if (!normalized) {
    return [];
  }
  return normalized.split(' ').filter(Boolean);
}

/**
 * Detects whether an utterance uses Hinglish markers or defaults to English.
 */
export function detectLanguageStyle(
  tokens: string[],
  fallback?: LanguageStyle,
): LanguageStyle {
  const hinglishCount = tokens.filter((t) => HINGLISH_MARKERS.has(t)).length;
  if (hinglishCount >= 1) {
    return 'hinglish';
  }
  return fallback ?? 'en';
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

function isFuzzyMatch(token: string, root: string): boolean {
  if (token === root) return false;
  if (Math.abs(token.length - root.length) > 2) return false;
  if (token.length < 5 || root.length < 5) return false;
  const maxDist = root.length >= 8 ? 2 : 1;
  return levenshtein(token, root) <= maxDist;
}

function tryResolveShortContextualReply(
  tokens: string[],
  normalized: string,
  languageStyle: LanguageStyle,
  context?: ConversationContext,
): IntentMatchResult | null {
  if (!context || context.pendingQuestion === 'NONE') {
    return null;
  }
  if (tokens.length === 0 || tokens.length > 5) {
    return null;
  }
  if (
    /\b(traffic|diversion|road\s*work|jam|construction|blocked)\b/.test(
      normalized,
    )
  ) {
    return null;
  }

  const hasYes = tokens.some((t) => AFFIRMATIVE_SHORT.has(t));
  const hasNo =
    tokens.some((t) => NEGATIVE_SHORT.has(t)) ||
    /\bnot\s+(?:ok|okay|fine|safe|really)\b/.test(normalized);

  if (
    context.pendingQuestion === 'DEVIATION_SAFETY_CHECK' ||
    context.pendingQuestion === 'SAFETY_CHECK'
  ) {
    if (hasNo && !hasYes) {
      return {
        intent: 'FEELING_UNSAFE',
        confidence: 0.88,
        score: 3.5,
        matchedTerms: ['contextual:negative_safety_reply'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
    if (hasYes && !hasNo) {
      return {
        intent: 'FALSE_ALARM',
        confidence: 0.82,
        score: 3.0,
        matchedTerms: ['contextual:affirmative_safety_reply'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
  }

  if (context.pendingQuestion === 'ASK_SHARE_LOCATION') {
    if (hasYes && !hasNo) {
      return {
        intent: 'SHARE_LOCATION',
        confidence: 0.9,
        score: 3.6,
        matchedTerms: ['contextual:confirm_share_location'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
    if (hasNo && !hasYes) {
      return {
        intent: 'FALSE_ALARM',
        confidence: 0.78,
        score: 2.5,
        matchedTerms: ['contextual:decline_share_location'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
  }

  if (context.pendingQuestion === 'ASK_CONTACT_GUARDIAN') {
    if (hasYes && !hasNo) {
      return {
        intent: 'CONTACT_GUARDIAN',
        confidence: 0.9,
        score: 3.6,
        matchedTerms: ['contextual:confirm_contact_guardian'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
  }

  if (context.pendingQuestion === 'ASK_EMERGENCY') {
    if (hasYes && !hasNo) {
      return {
        intent: 'EMERGENCY',
        confidence: 0.92,
        score: 4.0,
        matchedTerms: ['contextual:confirm_emergency'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
    if (hasNo && !hasYes) {
      return {
        intent: 'FALSE_ALARM',
        confidence: 0.8,
        score: 2.8,
        matchedTerms: ['contextual:decline_emergency'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
  }

  if (context.pendingQuestion === 'ASK_START_JOURNEY') {
    if (hasYes && !hasNo) {
      return {
        intent: 'START_JOURNEY',
        confidence: 0.88,
        score: 3.5,
        matchedTerms: ['contextual:confirm_start_journey'],
        resolvedFromContext: true,
        languageStyle,
        engineType: LEXICON.engineType,
      };
    }
  }

  return null;
}

export function classifyIntent(
  rawText: string,
  context?: ConversationContext,
): IntentMatchResult {
  const normalized = normalizeText(rawText);
  const tokens = tokenize(normalized);
  const languageStyle = detectLanguageStyle(tokens, context?.preferredLanguage);

  if (tokens.length === 0) {
    return {
      intent: 'UNKNOWN',
      confidence: 0,
      score: 0,
      matchedTerms: [],
      resolvedFromContext: false,
      languageStyle,
      engineType: LEXICON.engineType,
    };
  }

  const contextualShort = tryResolveShortContextualReply(
    tokens,
    normalized,
    languageStyle,
    context,
  );
  if (contextualShort) {
    return contextualShort;
  }

  const hasNegativeSafetyPhrase = NEGATIVE_SAFETY_PATTERNS.some((re) =>
    re.test(normalized),
  );
  const hasNotFalseAlarm = NOT_FALSE_ALARM_PATTERNS.some((re) =>
    re.test(normalized),
  );
  const hasActionCancel = ACTION_CANCEL_PATTERNS.some((re) =>
    re.test(normalized),
  );

  const intentNames = Object.keys(LEXICON.intents) as ScoredIntent[];
  let bestIntent: BotIntent = 'UNKNOWN';
  let bestScore = 0;
  let bestPriority = -1;
  let bestMatched: string[] = [];

  for (const intentName of intentNames) {
    const config = LEXICON.intents[intentName];
    let score = 0;
    const matchedTerms: string[] = [];

    for (const [phrase, weight] of Object.entries(config.phrases)) {
      const normalizedPhrase = normalizeText(phrase);
      if (
        normalizedPhrase &&
        (` ${normalized} `.includes(` ${normalizedPhrase} `) ||
          normalized === normalizedPhrase)
      ) {
        score += weight;
        matchedTerms.push(phrase);
      }
    }

    const tokenSet = new Set(tokens);
    for (const [keyword, weight] of Object.entries(config.keywords)) {
      if (tokenSet.has(keyword)) {
        if (intentName === 'FALSE_ALARM' && keyword === 'safe' && hasNegativeSafetyPhrase) {
          continue;
        }
        if (intentName === 'FALSE_ALARM' && keyword === 'ok' && hasNegativeSafetyPhrase) {
          continue;
        }
        score += weight;
        matchedTerms.push(keyword);
      }
    }

    if (score === 0 && config.fuzzyRoots.length > 0) {
      for (const token of tokens) {
        for (const root of config.fuzzyRoots) {
          if (isFuzzyMatch(token, root)) {
            score += 2.2;
            matchedTerms.push(`fuzzy:${token}->${root}`);
            break;
          }
        }
      }
    }

    if (hasNegativeSafetyPhrase || hasNotFalseAlarm) {
      if (intentName === 'FEELING_UNSAFE') {
        score += 2.5;
      } else if (intentName === 'FALSE_ALARM') {
        score = 0;
      }
    }

    if (hasActionCancel) {
      if (
        intentName === 'SHARE_LOCATION' ||
        intentName === 'CONTACT_GUARDIAN' ||
        intentName === 'EMERGENCY'
      ) {
        score = 0;
      } else if (intentName === 'FALSE_ALARM') {
        score += 2.6;
        matchedTerms.push('negation:action_cancelled');
      }
    }

    if (
      intentName === 'ROUTE_DEVIATION' &&
      /\b(traffic|road\s+work|jam|construction|blocked)\b/.test(normalized) &&
      (context?.hasActiveDeviation ||
        context?.lastIntent === 'WRONG_ROUTE' ||
        context?.lastIntent === 'ROUTE_DEVIATION' ||
        context?.pendingQuestion === 'DEVIATION_SAFETY_CHECK')
    ) {
      score += 2.4;
      matchedTerms.push('contextual:traffic_reason');
    }

    if (
      intentName === 'ROUTE_DEVIATION' &&
      context?.hasActiveDeviation &&
      score > 0
    ) {
      score += 0.6;
    }

    // Only treat short follow-up queries ("why?", "tell me more", "what should I do now?") as FOLLOW_UP
    // when there is prior conversation context; otherwise let SAFETY_ADVICE or UNKNOWN handle them.
    if (intentName === 'FOLLOW_UP') {
      const hasPriorContext = Boolean(
        context &&
          (context.lastIntent ||
            context.lastSubject ||
            context.hasActiveDeviation ||
            context.turnCount > 0),
      );
      if (!hasPriorContext) {
        score = 0;
      } else if (
        score > 0 &&
        /\b(what should i do now|ab kya karu|ab kya karun|tell me more|aur batao|why|kyu|kyun|what next|phir kya)\b/.test(
          normalized,
        )
      ) {
        score += 1.2;
        matchedTerms.push('contextual:follow_up_boost');
      }
    }

    if (
      score > bestScore ||
      (score === bestScore && score > 0 && config.priority > bestPriority)
    ) {
      bestScore = score;
      bestPriority = config.priority;
      bestIntent = intentName;
      bestMatched = matchedTerms;
    }
  }

  if (bestScore < MINIMUM_CONFIDENCE_SCORE) {
    return {
      intent: 'UNKNOWN',
      confidence: Number(Math.min(0.45, bestScore / 4).toFixed(2)),
      score: Number(bestScore.toFixed(2)),
      matchedTerms: bestMatched,
      resolvedFromContext: false,
      languageStyle,
      engineType: LEXICON.engineType,
    };
  }

  const confidence = Number(Math.min(0.98, 0.45 + bestScore / 8).toFixed(2));
  return {
    intent: bestIntent,
    confidence,
    score: Number(bestScore.toFixed(2)),
    matchedTerms: bestMatched,
    resolvedFromContext: false,
    languageStyle,
    engineType: LEXICON.engineType,
  };
}

export function getIntentEngineMetadata() {
  return {
    version: LEXICON.version,
    engineType: LEXICON.engineType,
    trainedMlModel: LEXICON.trainedMlModel,
    supportedIntentCount: Object.keys(LEXICON.intents).length,
  };
}

import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

export type OfflineSttCheckResult =
  | {
      available: true;
      locale: string;
      installedLocales: string[];
    }
  | {
      available: false;
      reason:
        | 'not-supported'
        | 'android-version-too-old'
        | 'permission-denied'
        | 'offline-pack-missing'
        | 'service-unavailable';
      message: string;
      missingLocale?: string;
    };

export interface SpeakOptions {
  language?: string;
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onDone?: () => void;
  onStopped?: () => void;
  onError?: (err: Error) => void;
}

const DEFAULT_LOCALE = 'en-US';
const ENGLISH_LOCALE_FALLBACKS = ['en-IN', 'en-US', 'en-GB'];
const MIN_GUARANTEED_ON_DEVICE_ANDROID_API = 33;

function localeMatchesInstalled(
  targetLocale: string,
  installedLocales: string[],
): string | null {
  if (installedLocales.length === 0) {
    return null;
  }
  const lowerTarget = targetLocale.toLowerCase();
  const exact = installedLocales.find((l) => l.toLowerCase() === lowerTarget);
  if (exact) {
    return exact;
  }
  const baseLang = lowerTarget.split('-')[0];
  const prefixMatch = installedLocales.find(
    (l) => l.toLowerCase().split('-')[0] === baseLang,
  );
  return prefixMatch ?? null;
}

/**
 * Resolves the best installed offline STT locale, preferring Indian English (for Hinglish),
 * standard English, or Hindi when available.
 */
export function resolvePreferredVoiceLocale(
  installedLocales: string[],
  preferredLocale: string = DEFAULT_LOCALE,
): string | null {
  const direct = localeMatchesInstalled(preferredLocale, installedLocales);
  if (direct) {
    return direct;
  }

  if (preferredLocale.toLowerCase().startsWith('en')) {
    for (const candidate of ENGLISH_LOCALE_FALLBACKS) {
      const matched = localeMatchesInstalled(candidate, installedLocales);
      if (matched) {
        return matched;
      }
    }
  }

  return null;
}

/**
 * Cleans STT transcripts (including Hinglish punctuation/casing quirks) before intent routing.
 */
export function normalizeVoiceTranscript(raw: string): string {
  return raw
    .replace(/\bnight\s+owl\b/gi, 'NoctOwl')
    .replace(/\bnoct\s+owl\b/gi, 'NoctOwl')
    .replace(/\be\s*t\s*a\b/gi, 'ETA')
    .replace(/\bs\s*o\s*s\b/gi, 'SOS')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formats assistant messages so TTS reads naturally without reading raw URLs or 5-decimal coords.
 */
export function formatTextForSpeech(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, 'map link')
    .replace(/\((-?\d+\.\d{3,}),\s*(-?\d+\.\d{3,})\)/g, '(your GPS coordinates)')
    .replace(/\b(-?\d+\.\d{3,}),\s*(-?\d+\.\d{3,})\b/g, 'your GPS coordinates')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function checkOfflineVoiceInputAvailability(
  preferredLocale: string = DEFAULT_LOCALE,
): Promise<OfflineSttCheckResult> {
  if (Platform.OS === 'web') {
    return {
      available: false,
      reason: 'not-supported',
      message: 'On-device offline speech recognition is not supported on web.',
    };
  }

  if (
    Platform.OS === 'android' &&
    typeof Platform.Version === 'number' &&
    Platform.Version < MIN_GUARANTEED_ON_DEVICE_ANDROID_API
  ) {
    return {
      available: false,
      reason: 'android-version-too-old',
      message:
        'Strict offline-only speech recognition requires Android 13 (API 33) or higher to avoid cloud fallback. Please type your message.',
    };
  }

  if (
    typeof ExpoSpeechRecognitionModule.supportsOnDeviceRecognition !== 'function' ||
    !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()
  ) {
    return {
      available: false,
      reason: 'not-supported',
      message:
        'On-device speech recognition is unavailable on this device. Please type your message instead.',
    };
  }

  const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  if (!perm.granted) {
    return {
      available: false,
      reason: 'permission-denied',
      message:
        'Microphone permission is required for voice commands. You can still type your message.',
    };
  }

  try {
    const supported = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    const installed = supported.installedLocales ?? [];
    const matched = resolvePreferredVoiceLocale(installed, preferredLocale);

    if (!matched) {
      return {
        available: false,
        reason: 'offline-pack-missing',
        missingLocale: preferredLocale,
        message: `Offline speech pack for ${preferredLocale} is not downloaded on this device. Download the offline language pack or type your message.`,
      };
    }

    return {
      available: true,
      locale: matched,
      installedLocales: installed,
    };
  } catch {
    return {
      available: false,
      reason: 'service-unavailable',
      message:
        'Could not verify installed offline speech recognition languages. Please type your message.',
    };
  }
}

export function startOnDeviceSpeechRecognition(locale: string): void {
  ExpoSpeechRecognitionModule.start({
    lang: locale,
    interimResults: true,
    maxAlternatives: 3,
    continuous: false,
    requiresOnDeviceRecognition: true,
    addsPunctuation: true,
    contextualStrings: [
      'NoctOwl',
      'wrong route',
      'I feel unsafe',
      'emergency',
      'share my location',
      'contact guardian',
      'false alarm',
      'stop speaking',
      'trip status',
      'start trip',
      'what is my ETA',
      'weather',
      'galat rasta',
      'dar lag raha hai',
      'bachao',
      'madad karo',
      'peecha kar raha hai',
      'kitna time lagega',
      'mausam kaisa hai',
      'barish hogi kya',
      'aur batao',
      'ab kya karun',
    ],
    androidIntentOptions: {
      EXTRA_PREFER_OFFLINE: true,
    },
  });
}

export function stopSpeechRecognition(): void {
  try {
    ExpoSpeechRecognitionModule.stop();
  } catch {
    // Ignore stop errors if recognizer is already inactive
  }
}

export function abortSpeechRecognition(): void {
  try {
    ExpoSpeechRecognitionModule.abort();
  } catch {
    // Ignore abort errors if recognizer is already inactive
  }
}

export async function triggerOfflineLanguagePackDownload(
  locale: string = DEFAULT_LOCALE,
): Promise<{ status: string; message: string }> {
  return ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({
    locale,
  });
}

export async function speakBotText(
  text: string,
  options: SpeakOptions = {},
): Promise<boolean> {
  const cleaned = formatTextForSpeech(text);
  if (!cleaned) {
    return false;
  }

  try {
    const speaking = await Speech.isSpeakingAsync();
    if (speaking) {
      await Speech.stop();
    }

    Speech.speak(cleaned, {
      language: options.language ?? DEFAULT_LOCALE,
      rate: options.rate ?? 0.98,
      pitch: options.pitch ?? 1.0,
      onStart: options.onStart,
      onDone: options.onDone,
      onStopped: options.onStopped,
      onError: options.onError,
    });
    return true;
  } catch (error: unknown) {
    if (options.onError) {
      options.onError(
        error instanceof Error ? error : new Error('TTS playback failed'),
      );
    }
    return false;
  }
}

export async function stopBotSpeech(): Promise<void> {
  try {
    await Speech.stop();
  } catch {
    // Ignore if TTS engine is not active
  }
}

export async function isTtsAvailable(): Promise<boolean> {
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    return Array.isArray(voices) && voices.length > 0;
  } catch {
    return false;
  }
}

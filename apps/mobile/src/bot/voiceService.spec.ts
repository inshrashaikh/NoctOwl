import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';
import {
  abortSpeechRecognition,
  checkOfflineVoiceInputAvailability,
  formatTextForSpeech,
  isTtsAvailable,
  normalizeVoiceTranscript,
  resolvePreferredVoiceLocale,
  speakBotText,
  startOnDeviceSpeechRecognition,
  stopBotSpeech,
  stopSpeechRecognition,
  triggerOfflineLanguagePackDownload,
} from './voiceService';

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn().mockResolvedValue(undefined),
  isSpeakingAsync: jest.fn().mockResolvedValue(false),
  getAvailableVoicesAsync: jest
    .fn()
    .mockResolvedValue([{ identifier: 'en-us-local', language: 'en-US' }]),
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    supportsOnDeviceRecognition: jest.fn(),
    requestPermissionsAsync: jest.fn(),
    getSupportedLocales: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    androidTriggerOfflineModelDownload: jest.fn(),
  },
}));

describe('voiceService (offline STT & TTS)', () => {
  const originalOs = Platform.OS;
  const originalVersion = Platform.Version;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 34, configurable: true });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    Object.defineProperty(Platform, 'Version', {
      value: originalVersion,
      configurable: true,
    });
  });

  it('refuses Android < 33 to prevent silent cloud speech fallback', async () => {
    Object.defineProperty(Platform, 'Version', { value: 31, configurable: true });
    const res = await checkOfflineVoiceInputAvailability('en-US');
    expect(res.available).toBe(false);
    if (!res.available) {
      expect(res.reason).toBe('android-version-too-old');
    }
    expect(ExpoSpeechRecognitionModule.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('refuses when on-device recognition is unsupported', async () => {
    (
      ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock
    ).mockReturnValue(false);
    const res = await checkOfflineVoiceInputAvailability('en-US');
    expect(res.available).toBe(false);
    if (!res.available) {
      expect(res.reason).toBe('not-supported');
    }
  });

  it('handles denied microphone permission cleanly', async () => {
    (
      ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock
    ).mockReturnValue(true);
    (
      ExpoSpeechRecognitionModule.requestPermissionsAsync as jest.Mock
    ).mockResolvedValue({ granted: false });

    const res = await checkOfflineVoiceInputAvailability('en-US');
    expect(res.available).toBe(false);
    if (!res.available) {
      expect(res.reason).toBe('permission-denied');
    }
  });

  it('detects missing offline language pack and supports triggering download', async () => {
    (
      ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock
    ).mockReturnValue(true);
    (
      ExpoSpeechRecognitionModule.requestPermissionsAsync as jest.Mock
    ).mockResolvedValue({ granted: true });
    (
      ExpoSpeechRecognitionModule.getSupportedLocales as jest.Mock
    ).mockResolvedValue({
      locales: ['en-US', 'hi-IN'],
      installedLocales: ['hi-IN'],
    });

    const res = await checkOfflineVoiceInputAvailability('en-US');
    expect(res.available).toBe(false);
    if (!res.available) {
      expect(res.reason).toBe('offline-pack-missing');
      expect(res.missingLocale).toBe('en-US');
    }

    (
      ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload as jest.Mock
    ).mockResolvedValue({ status: 'download_scheduled', message: 'Scheduled' });
    const dl = await triggerOfflineLanguagePackDownload('en-US');
    expect(dl.status).toBe('download_scheduled');
  });

  it('starts strictly on-device speech recognition when offline pack is installed', async () => {
    (
      ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock
    ).mockReturnValue(true);
    (
      ExpoSpeechRecognitionModule.requestPermissionsAsync as jest.Mock
    ).mockResolvedValue({ granted: true });
    (
      ExpoSpeechRecognitionModule.getSupportedLocales as jest.Mock
    ).mockResolvedValue({
      locales: ['en-US', 'en-IN'],
      installedLocales: ['en-IN'],
    });

    const res = await checkOfflineVoiceInputAvailability('en-US');
    expect(res).toEqual({
      available: true,
      locale: 'en-IN',
      installedLocales: ['en-IN'],
    });

    startOnDeviceSpeechRecognition('en-IN');
    expect(ExpoSpeechRecognitionModule.start).toHaveBeenCalledWith(
      expect.objectContaining({
        lang: 'en-IN',
        requiresOnDeviceRecognition: true,
        androidIntentOptions: { EXTRA_PREFER_OFFLINE: true },
      }),
    );

    stopSpeechRecognition();
    abortSpeechRecognition();
    expect(ExpoSpeechRecognitionModule.stop).toHaveBeenCalledTimes(1);
    expect(ExpoSpeechRecognitionModule.abort).toHaveBeenCalledTimes(1);
  });

  it('speaks and stops TTS responses via expo-speech', async () => {
    (Speech.isSpeakingAsync as jest.Mock).mockResolvedValueOnce(true);
    const ok = await speakBotText('Are you feeling safe?');
    expect(ok).toBe(true);
    expect(Speech.stop).toHaveBeenCalledTimes(1);
    expect(Speech.speak).toHaveBeenCalledWith(
      'Are you feeling safe?',
      expect.objectContaining({ language: 'en-US' }),
    );

    await stopBotSpeech();
    expect(Speech.stop).toHaveBeenCalledTimes(2);
    expect(await isTtsAvailable()).toBe(true);
  });

  it('handles web platform, getSupportedLocales error, empty TTS text, and TTS errors safely', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const webRes = await checkOfflineVoiceInputAvailability('en-US');
    expect(webRes.available).toBe(false);
    if (!webRes.available) {
      expect(webRes.reason).toBe('not-supported');
    }

    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 34, configurable: true });
    (
      ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock
    ).mockReturnValue(true);
    (
      ExpoSpeechRecognitionModule.requestPermissionsAsync as jest.Mock
    ).mockResolvedValue({ granted: true });
    (
      ExpoSpeechRecognitionModule.getSupportedLocales as jest.Mock
    ).mockRejectedValueOnce(new Error('package_not_found'));

    const errRes = await checkOfflineVoiceInputAvailability('en-US');
    expect(errRes.available).toBe(false);
    if (!errRes.available) {
      expect(errRes.reason).toBe('service-unavailable');
    }

    expect(await speakBotText('   ')).toBe(false);

    const onError = jest.fn();
    (Speech.speak as jest.Mock).mockImplementationOnce(() => {
      throw new Error('TTS engine dead');
    });
    expect(await speakBotText('Hello', { onError })).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('normalizes Hinglish voice transcripts, formats speech text, and resolves preferred locales', () => {
    expect(normalizeVoiceTranscript('night owl what is my e t a')).toBe(
      'NoctOwl what is my ETA',
    );
    expect(normalizeVoiceTranscript('send s o s now')).toBe('send SOS now');

    expect(
      formatTextForSpeech(
        'Coordinates (19.88200, 75.34900) https://maps.google.com/?q=19.88,75.34',
      ),
    ).toBe('Coordinates (your GPS coordinates) map link');

    expect(resolvePreferredVoiceLocale(['en-US', 'en-IN'], 'en-IN')).toBe('en-IN');
    expect(resolvePreferredVoiceLocale(['en-US', 'hi-IN'], 'en-IN')).toBe('en-US');
    expect(resolvePreferredVoiceLocale(['hi-IN'], 'hi-IN')).toBe('hi-IN');
    expect(resolvePreferredVoiceLocale(['hi-IN'], 'en-US')).toBeNull();
  });
});

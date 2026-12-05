import * as Speech from 'expo-speech';
import { listContacts } from '../api/auth';
import {
  acknowledgeEmergencyNotification,
  calculateTripRoute,
  createTrip,
  getTripEta,
  triggerEmergency,
  updateTripDestination,
} from '../api/trips';
import * as queue from '../db/queue';
import { useBotStore } from './botStore';
import { useTripStore } from './tripStore';

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn().mockResolvedValue(undefined),
  isSpeakingAsync: jest.fn().mockResolvedValue(false),
  getAvailableVoicesAsync: jest.fn().mockResolvedValue([]),
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    supportsOnDeviceRecognition: jest.fn(() => false),
    requestPermissionsAsync: jest.fn(),
    getSupportedLocales: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    androidTriggerOfflineModelDownload: jest.fn(),
  },
}));

jest.mock('../api/auth', () => ({
  listContacts: jest.fn(),
}));

jest.mock('../api/trips', () => ({
  getTripEta: jest.fn(),
  createTrip: jest.fn(),
  calculateTripRoute: jest.fn(),
  updateTripDestination: jest.fn(),
  triggerEmergency: jest.fn(),
  acknowledgeEmergencyNotification: jest.fn(),
}));

jest.mock('../api/risk', () => ({
  getCityRiskAssessment: jest.fn(),
  lookupRiskZone: jest.fn(),
}));

jest.mock('../db/queue', () => ({
  listBotMessagesLocally: jest.fn().mockResolvedValue([]),
  saveBotMessageLocally: jest.fn().mockResolvedValue(undefined),
  clearBotMessagesLocally: jest.fn().mockResolvedValue(undefined),
  getCachedContactsLocally: jest.fn().mockResolvedValue([]),
  cacheContactsLocally: jest.fn().mockResolvedValue(undefined),
  getAuthValue: jest.fn().mockResolvedValue(null),
  setAuthValue: jest.fn().mockResolvedValue(undefined),
}));

describe('botStore (offline session, TTS mute/unmute, deviation alerts)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    useTripStore.setState({
      activeTrip: {
        id: 'trip-offline-1',
        title: 'Night Cab',
        status: 'ACTIVE',
        startTime: '2026-12-03T22:00:00.000Z',
        endTime: null,
        startLat: 19.8762,
        startLon: 75.3433,
        endLat: 19.8962,
        endLon: 75.3433,
        createdAt: '2026-12-03T21:55:00.000Z',
      },
      latestLocation: {
        lat: 19.882,
        lon: 75.349,
        timestamp: '2026-12-03T22:10:00.000Z',
      },
      activeDeviation: null,
    });
    useBotStore.setState({
      initialized: false,
      isOnline: false,
      messages: [],
      contacts: [],
      notifiedDeviationIds: [],
      voice: {
        status: 'idle',
        interimTranscript: '',
        errorMessage: null,
        missingOfflinePackLocale: null,
        isSpeaking: false,
        isMuted: false,
      },
    });
  });

  it('initializes offline using cached contacts without calling network APIs', async () => {
    (queue.getCachedContactsLocally as jest.Mock).mockResolvedValueOnce([
      {
        id: 'c1',
        name: 'Mom',
        phone: '+919999999999',
        relation: 'Mother',
        priority: 1,
        fcmToken: null,
      },
    ]);

    await useBotStore.getState().initializeSession('trip-offline-1');
    const state = useBotStore.getState();

    expect(state.initialized).toBe(true);
    expect(state.messages.length).toBeGreaterThanOrEqual(1);
    expect(state.contacts).toHaveLength(1);
    expect(listContacts).not.toHaveBeenCalled();
  });

  it('processes messages offline, speaks when unmuted, and respects mute/stop speaking', async () => {
    await useBotStore.getState().initializeSession('trip-offline-1');

    await useBotStore.getState().sendUserMessage('I feel unsafe');
    expect(Speech.speak).toHaveBeenCalledTimes(1);
    expect(useBotStore.getState().messages.some((m) => m.intent === 'FEELING_UNSAFE')).toBe(
      true,
    );

    await useBotStore.getState().toggleMute();
    expect(useBotStore.getState().voice.isMuted).toBe(true);
    expect(Speech.stop).toHaveBeenCalled();

    await useBotStore.getState().sendUserMessage('Need safety advice');
    // Still only 1 speak call because voice is muted
    expect(Speech.speak).toHaveBeenCalledTimes(1);

    await useBotStore.getState().toggleMute();
    expect(useBotStore.getState().voice.isMuted).toBe(false);

    await useBotStore.getState().sendUserMessage('Stop speaking');
    expect(useBotStore.getState().voice.isMuted).toBe(true);
  });

  it('deduplicates route deviation alerts and handles geofence exits', async () => {
    await useBotStore.getState().initializeSession('trip-offline-1');

    const dev = {
      id: 'dev-dup-1',
      tripId: 'trip-offline-1',
      distanceMeters: 380,
      lat: 19.882,
      lon: 75.349,
      detectedAt: '2026-12-03T22:12:00.000Z',
      source: 'planned_route' as const,
      acknowledged: false,
    };

    await useBotStore.getState().notifyRouteDeviation(dev);
    const countAfterFirst = useBotStore.getState().messages.length;
    await useBotStore.getState().notifyRouteDeviation(dev);
    expect(useBotStore.getState().messages.length).toBe(countAfterFirst);

    await useBotStore.getState().notifyGeofenceExit('Home Safe Zone');
    expect(
      useBotStore
        .getState()
        .messages.some((m) => m.text.includes('Home Safe Zone')),
    ).toBe(true);

    await useBotStore.getState().resetSession();
    expect(useBotStore.getState().messages).toHaveLength(1);
  });

  it('restores persisted SQLite history, skips deviations for other trips, and survives SQLite write failures', async () => {
    (queue.listBotMessagesLocally as jest.Mock).mockResolvedValueOnce([
      {
        id: 'm-saved-1',
        sessionId: 'current-session',
        tripId: 'trip-offline-1',
        sender: 'user',
        text: 'Earlier message',
        intent: null,
        metadata: null,
        createdAt: '2026-12-03T21:59:00.000Z',
      },
    ]);
    useTripStore.setState({
      activeDeviation: {
        id: 'dev-other-trip',
        tripId: 'trip-different',
        distanceMeters: 400,
        lat: 19.88,
        lon: 75.34,
        detectedAt: '2026-12-03T22:00:00.000Z',
        source: 'planned_route',
        acknowledged: false,
      },
    });

    await useBotStore.getState().initializeSession('trip-offline-1');
    const msgs = useBotStore.getState().messages;
    expect(msgs).toHaveLength(1);
    expect(msgs[0].text).toBe('Earlier message');

    (queue.saveBotMessageLocally as jest.Mock).mockRejectedValue(
      new Error('SQLite locked'),
    );
    await expect(
      useBotStore.getState().sendUserMessage('Wrong way'),
    ).resolves.toBeUndefined();
    expect(
      useBotStore.getState().messages.some((m) => m.intent === 'WRONG_ROUTE'),
    ).toBe(true);
  });

  it('interrupts active speech on new message and enriches online ETA queries', async () => {
    await useBotStore.getState().initializeSession('trip-offline-1');
    useBotStore.getState().setIsOnline(true);
    useBotStore.getState().setVoiceState({ isSpeaking: true });
    (getTripEta as jest.Mock).mockResolvedValueOnce({
      distanceKm: 2.5,
      etaMinutes: 9,
      routeSummary: { length: 2.5, time: 540 },
    });

    await useBotStore.getState().sendUserMessage('What is my ETA?');
    expect(Speech.stop).toHaveBeenCalled();
    expect(getTripEta).toHaveBeenCalledWith('trip-offline-1');
    expect(
      useBotStore
        .getState()
        .messages.some((m) => m.text.includes('9 min') && m.text.includes('2.5 km')),
    ).toBe(true);
  });

  it('supports Silent Guardian toggle, check-in, emergency acknowledge, and clearing safety history', async () => {
    await useBotStore.getState().initializeSession('trip-offline-1');
    await useBotStore.getState().toggleSilentGuardian();
    expect(useBotStore.getState().safetyMemory.silentGuardianEnabled).toBe(true);

    await useBotStore.getState().markGuardianCheckInSafe();
    expect(useBotStore.getState().safetyMemory.completedCheckIns).toBe(1);

    (acknowledgeEmergencyNotification as jest.Mock).mockResolvedValueOnce({
      notificationId: 'notif-abc12345',
      status: 'ACKNOWLEDGED',
    });
    useBotStore.getState().setLastEmergencyNotificationId('notif-abc12345');
    const ackMsg = await useBotStore.getState().cancelEmergencyAlert();
    expect(ackMsg).toContain('ACKNOWLEDGED');
    expect(useBotStore.getState().lastEmergencyNotificationId).toBeNull();

    await useBotStore.getState().clearAllSafetyHistory();
    expect(useBotStore.getState().safetyMemory.silentGuardianEnabled).toBe(false);
    expect(useBotStore.getState().messages).toHaveLength(1);
  });

  it('runs end-to-end Co-Pilot flows: journey plan, dynamic replan, twin toggle, and dry-run simulation without triggering SOS', async () => {
    await useBotStore.getState().initializeSession('trip-offline-1');
    useBotStore.getState().setIsOnline(false);

    await useBotStore
      .getState()
      .sendUserMessage('Plan a safe night trip to Railway Station at 11 pm by cab');
    expect(useBotStore.getState().context.journeyDraft?.mode).toBe('cab');

    await useBotStore
      .getState()
      .sendUserMessage('Add stop at City Pharmacy and make this a return trip');
    expect(useBotStore.getState().context.journeyDraft?.isReturnTrip).toBe(true);

    await useBotStore.getState().toggleTwinLearning();
    expect(useBotStore.getState().safetyMemory.learningEnabled).toBe(false);

    await useBotStore.getState().sendUserMessage('Simulate network loss');
    const simMsg = useBotStore
      .getState()
      .messages.find((m) => m.intent === 'WHAT_IF_SIMULATION');
    expect(simMsg?.isSimulation).toBe(true);
    expect(simMsg?.text).toContain('SIMULATION');
    expect(triggerEmergency).not.toHaveBeenCalled();

    useBotStore.getState().setIsOnline(true);
    (createTrip as jest.Mock).mockResolvedValueOnce({
      id: 'trip-planned-99',
      title: 'Trip to Railway Station',
      status: 'PLANNED',
      startTime: null,
      endTime: null,
      startLat: 19.88,
      startLon: 75.34,
      endLat: 19.86,
      endLon: 75.31,
      createdAt: '2026-12-06T01:00:00Z',
    });
    (calculateTripRoute as jest.Mock).mockResolvedValueOnce({
      tripId: 'trip-planned-99',
      distanceKm: 4.1,
      etaMinutes: 12,
    });
    useBotStore.setState((s) => ({
      context: {
        ...s.context,
        journeyDraft: s.context.journeyDraft
          ? {
              ...s.context.journeyDraft,
              originLat: 19.88,
              originLon: 75.34,
              destinationLat: 19.86,
              destinationLon: 75.31,
            }
          : null,
      },
    }));

    const applied = await useBotStore.getState().applyPlannedTripFromDraft();
    expect(applied).toContain('Valhalla route calculated');
  });
});

import * as safetyApi from '../api/safety';
import { useEmergencyStore } from './emergencyStore';

jest.mock('expo-location', () => ({
  getLastKnownPositionAsync: jest.fn().mockResolvedValue({
    coords: { latitude: 19.8762, longitude: 75.3433, accuracy: 12 },
  }),
}));

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
}));

jest.mock('../api/safety', () => ({
  getDriverSafetyProfile: jest.fn(),
  saveDriverSafetyProfile: jest.fn(),
  reportEmergencyEvent: jest.fn(),
  confirmEmergencySafe: jest.fn(),
  escalateEmergencyNow: jest.fn(),
  resolveEmergencyEvent: jest.fn(),
  listMyEmergencies: jest.fn(),
}));

describe('useEmergencyStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useEmergencyStore.getState().dismissPrompt();
  });

  it('starts countdown prompt on suspected accident and cancels on confirmUserSafe', async () => {
    (safetyApi.reportEmergencyEvent as jest.Mock).mockResolvedValue({
      id: 'srv-ev-1',
      state: 'AWAITING_CONFIRMATION',
      confirmationDeadlineAt: new Date(Date.now() + 25_000).toISOString(),
    });
    (safetyApi.confirmEmergencySafe as jest.Mock).mockResolvedValue({
      id: 'srv-ev-1',
      state: 'CANCELLED',
    });

    await useEmergencyStore.getState().triggerAccidentConfirmation(
      {
        classification: 'SUSPECTED_ACCIDENT',
        confidenceScore: 0.85,
        signalsUsed: ['LINEAR_IMPACT', 'GYROSCOPE_ROTATION'],
        peakDynamicG: 3.5,
        peakGyroRadSec: 3.4,
        speedDropKmh: 28,
        priorCruiseSpeedKmh: 38,
        postImpactStillnessRatio: 0.9,
        reason: 'Multi-signal test',
        detectedAtMs: Date.now(),
      },
      'trip-1',
    );

    const prompt = useEmergencyStore.getState().activePrompt;
    expect(prompt).not.toBeNull();
    expect(prompt?.serverEventId).toBe('srv-ev-1');
    expect(prompt?.phase).toBe('AWAITING_CONFIRMATION');

    const res = await useEmergencyStore.getState().confirmUserSafe('IM_OK');
    expect(res.shouldReplan).toBe(false);
    expect(safetyApi.confirmEmergencySafe).toHaveBeenCalledWith('srv-ev-1', {
      reason: 'IM_OK',
    });
    expect(useEmergencyStore.getState().activePrompt).toBeNull();
  });

  it('escalates route deviation prompt immediately when help requested', async () => {
    (safetyApi.escalateEmergencyNow as jest.Mock).mockResolvedValue({
      id: 'srv-dev-1',
      state: 'NOTIFIED',
      lat: 19.8762,
      lon: 75.3433,
      accuracyMeters: 12,
      deliveries: [{ id: 'd1', channel: 'WEBSOCKET', status: 'DELIVERED' }],
    });

    await useEmergencyStore.getState().triggerDeviationConfirmation({
      tripId: 'trip-2',
      distanceMeters: 620,
      serverEventId: 'srv-dev-1',
      confirmationDeadlineAt: new Date(Date.now() + 45_000).toISOString(),
    });

    await useEmergencyStore
      .getState()
      .escalateActivePromptNow('USER_REQUESTED_HELP');

    const prompt = useEmergencyStore.getState().activePrompt;
    expect(prompt?.phase).toBe('ESCALATED');
    expect(prompt?.escalatedEvent?.deliveries).toHaveLength(1);
  });
});

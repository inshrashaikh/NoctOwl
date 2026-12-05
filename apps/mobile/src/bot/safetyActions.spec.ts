import * as Location from 'expo-location';
import { Linking, Share } from 'react-native';
import { createTrip, triggerEmergency, updateTripStatus } from '../api/trips';
import { enqueue } from '../db/queue';
import { startTripTracking } from '../location/trackingService';
import { socketClient } from '../realtime/socketClient';
import {
  buildLocationShareText,
  executeServerEmergencyAlert,
  openDialer,
  openOfflineSmsComposer,
  resolveBestAvailableLocation,
  shareLocationWithDeviceSheet,
  startJourneyFromBot,
} from './safetyActions';

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

jest.mock('../api/trips', () => ({
  createTrip: jest.fn(),
  updateTripStatus: jest.fn(),
  triggerEmergency: jest.fn(),
}));

jest.mock('../db/queue', () => ({
  enqueue: jest.fn().mockResolvedValue('queued-1'),
}));

jest.mock('../location/trackingService', () => ({
  startTripTracking: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../realtime/socketClient', () => ({
  socketClient: {
    joinTrip: jest.fn(),
  },
}));

describe('safetyActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not fabricate coordinates when location and permission are unavailable', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
    });
    const loc = await resolveBestAvailableLocation(null);
    expect(loc).toBeNull();
    expect(buildLocationShareText(null, 'trip-1')).toContain('unavailable');
  });

  it('refuses server emergency API when offline and guides user to dialer/SMS', async () => {
    const res = await executeServerEmergencyAlert('trip-1', null, false);
    expect(res.ok).toBe(false);
    expect(res.message).toContain('offline');
    expect(triggerEmergency).not.toHaveBeenCalled();
  });

  it('queues server emergency alert when online and reports real notificationId', async () => {
    (triggerEmergency as jest.Mock).mockResolvedValue({
      notificationId: 'notif-12345678',
      status: 'PENDING',
    });

    const res = await executeServerEmergencyAlert(
      'trip-1',
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-03T22:00:00.000Z' },
      true,
    );
    expect(res.ok).toBe(true);
    expect(res.message).toContain('notif-12');
    expect(res.message).toContain('PENDING');
  });

  it('opens phone dialer without claiming call was already placed', async () => {
    const canOpenSpy = jest
      .spyOn(Linking, 'canOpenURL')
      .mockResolvedValue(true);
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue();

    const res = await openDialer('112', 'Emergency 112');
    expect(res.ok).toBe(true);
    expect(openSpy).toHaveBeenCalledWith('tel:112');
    expect(res.message).toContain('Tap Call in the dialer');

    canOpenSpy.mockRestore();
    openSpy.mockRestore();
  });

  it('prepares offline SMS composer with real GPS coordinates without claiming sent', async () => {
    const canOpenSpy = jest
      .spyOn(Linking, 'canOpenURL')
      .mockResolvedValue(true);
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue();

    const res = await openOfflineSmsComposer(
      { name: 'Amina', phone: '+91 98765-43210' },
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-03T22:00:00.000Z' },
      'trip-12345678',
    );
    expect(res.ok).toBe(true);
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('sms:+919876543210'),
    );
    expect(res.message).toContain('Review and tap Send');

    canOpenSpy.mockRestore();
    openSpy.mockRestore();
  });

  it('handles system share sheet shared vs dismissed outcomes', async () => {
    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValueOnce({ action: Share.sharedAction, activityType: undefined })
      .mockResolvedValueOnce({ action: Share.dismissedAction, activityType: undefined });

    const shared = await shareLocationWithDeviceSheet(
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-03T22:00:00.000Z' },
      'trip-1',
    );
    expect(shared.ok).toBe(true);

    const cancelled = await shareLocationWithDeviceSheet(null, null);
    expect(cancelled.ok).toBe(false);
    expect(cancelled.message).toContain('cancelled');

    shareSpy.mockRestore();
  });

  it('never reports success when server SOS, dialer, SMS, or share sheet fail', async () => {
    (triggerEmergency as jest.Mock).mockRejectedValueOnce(new Error('503'));
    const apiFail = await executeServerEmergencyAlert('trip-1', null, true);
    expect(apiFail.ok).toBe(false);
    expect(apiFail.message).not.toContain('queued');

    const canOpenSpy = jest
      .spyOn(Linking, 'canOpenURL')
      .mockResolvedValue(false);
    const dialFail = await openDialer('112', 'Emergency 112');
    expect(dialFail.ok).toBe(false);
    expect(dialFail.message).toContain('unavailable');

    const smsFail = await openOfflineSmsComposer(
      { name: 'Amina', phone: '+919876543210' },
      null,
      null,
    );
    expect(smsFail.ok).toBe(false);
    expect(smsFail.message).toContain('unavailable');
    canOpenSpy.mockRestore();

    const invalidDial = await openDialer('   ', 'Nobody');
    expect(invalidDial.ok).toBe(false);

    const invalidSms = await openOfflineSmsComposer(
      { name: 'Nobody', phone: 'abc' },
      null,
      null,
    );
    expect(invalidSms.ok).toBe(false);

    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockRejectedValueOnce(new Error('Share unavailable'));
    const shareFail = await shareLocationWithDeviceSheet(null, null);
    expect(shareFail.ok).toBe(false);
    expect(shareFail.message).not.toContain('completed');
    shareSpy.mockRestore();
  });

  it('starts or activates journeys online and queues planned trip activation offline', async () => {
    const offlineNew = await startJourneyFromBot({
      activeTrip: null,
      trips: [],
      location: null,
      isOnline: false,
    });
    expect(offlineNew.ok).toBe(false);
    expect(offlineNew.message).toContain('offline');

    (createTrip as jest.Mock).mockResolvedValueOnce({
      id: 'trip-new-1',
      title: 'Night Trip',
      status: 'PLANNED',
      startTime: null,
      endTime: null,
      startLat: 19.88,
      startLon: 75.34,
      endLat: null,
      endLon: null,
      createdAt: '2026-12-05T17:00:00Z',
    });
    (updateTripStatus as jest.Mock).mockResolvedValueOnce({
      id: 'trip-new-1',
      title: 'Night Trip',
      status: 'ACTIVE',
      startTime: '2026-12-05T17:00:01Z',
      endTime: null,
      startLat: 19.88,
      startLon: 75.34,
      endLat: null,
      endLon: null,
      createdAt: '2026-12-05T17:00:00Z',
    });

    const onlineNew = await startJourneyFromBot({
      activeTrip: null,
      trips: [],
      location: { lat: 19.88, lon: 75.34, timestamp: '2026-12-05T17:00:00Z' },
      isOnline: true,
    });
    expect(onlineNew.ok).toBe(true);
    expect(onlineNew.trip?.status).toBe('ACTIVE');
    expect(socketClient.joinTrip).toHaveBeenCalledWith('trip-new-1');
    expect(startTripTracking).toHaveBeenCalledWith('trip-new-1');

    (updateTripStatus as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const plannedFallback = await startJourneyFromBot({
      activeTrip: {
        id: 'trip-plan-1',
        title: 'Planned Ride',
        status: 'PLANNED',
        startTime: null,
        endTime: null,
        startLat: null,
        startLon: null,
        endLat: null,
        endLon: null,
        createdAt: '2026-12-05T17:00:00Z',
      },
      trips: [],
      location: null,
      isOnline: false,
    });
    expect(plannedFallback.ok).toBe(false);
    expect(enqueue).toHaveBeenCalledWith('TRIP_STATUS', {
      tripId: 'trip-plan-1',
      status: 'ACTIVE',
    });
  });
});

import type { EmergencyContactItem } from '../api/auth';
import type { MapLocationPoint, TripSummary } from '../store/tripStore';
import {
  buildDeviationPrompt,
  createInitialContext,
  generateBotResponse,
} from './conversationEngine';
import type { RouteDeviationEvent } from './types';

const SAMPLE_TRIP: TripSummary = {
  id: 'trip-1234',
  title: 'Late Night Ride',
  status: 'ACTIVE',
  startTime: '2026-12-03T22:00:00.000Z',
  endTime: null,
  startLat: 19.8762,
  startLon: 75.3433,
  endLat: 19.901,
  endLon: 75.352,
  createdAt: '2026-12-03T21:55:00.000Z',
};

const SAMPLE_LOCATION: MapLocationPoint = {
  lat: 19.882,
  lon: 75.349,
  speed: 9.5,
  heading: 45,
  timestamp: '2026-12-03T22:10:00.000Z',
};

const SAMPLE_CONTACTS: EmergencyContactItem[] = [
  {
    id: 'c-1',
    name: 'Amina',
    phone: '+919876543210',
    relation: 'Sister',
    priority: 1,
    fcmToken: null,
  },
];

describe('conversationEngine', () => {
  it('handles route deviation dialogue without assuming danger immediately', () => {
    const ctx0 = createInitialContext('s1', SAMPLE_TRIP);
    const deviation: RouteDeviationEvent = {
      id: 'dev-1',
      tripId: SAMPLE_TRIP.id,
      distanceMeters: 420,
      lat: SAMPLE_LOCATION.lat,
      lon: SAMPLE_LOCATION.lon,
      detectedAt: '2026-12-03T22:10:00.000Z',
      source: 'planned_route',
      acknowledged: false,
    };

    const devPrompt = buildDeviationPrompt(deviation, ctx0);
    expect(devPrompt.text).toContain('420 meters');
    expect(devPrompt.text).toContain('Is everything okay?');
    expect(devPrompt.nextContext.pendingQuestion).toBe('DEVIATION_SAFETY_CHECK');

    const turn1 = generateBotResponse(
      'The driver is taking a different road.',
      devPrompt.nextContext,
      {
        activeTrip: SAMPLE_TRIP,
        latestLocation: SAMPLE_LOCATION,
        contacts: SAMPLE_CONTACTS,
        activeDeviation: deviation,
        isOnline: false,
      },
    );
    expect(turn1.intent).toBe('ROUTE_DEVIATION');
    expect(turn1.text).toContain('traffic diversion');
    expect(turn1.nextContext.pendingQuestion).toBe('SAFETY_CHECK');

    const turn2 = generateBotResponse('No, I feel unsafe.', turn1.nextContext, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: deviation,
      isOnline: false,
    });
    expect(turn2.intent).toBe('FEELING_UNSAFE');
    expect(turn2.actionPrompt).toBe('CONFIRM_SHARE_LOCATION');
    expect(turn2.text).toContain('share your current location');
    expect(turn2.text).toContain('Amina');
    expect(
      turn2.actionButtons?.some((b) => b.actionType === 'CONFIRM_SHARE_SMS'),
    ).toBe(true);
  });

  it('handles wrong route -> traffic -> scared multi-turn context', () => {
    const ctx0 = createInitialContext('s2', SAMPLE_TRIP);
    const deviation: RouteDeviationEvent = {
      id: 'dev-2',
      tripId: SAMPLE_TRIP.id,
      distanceMeters: 310,
      lat: SAMPLE_LOCATION.lat,
      lon: SAMPLE_LOCATION.lon,
      detectedAt: '2026-12-03T22:15:00.000Z',
      source: 'planned_route',
      acknowledged: false,
    };

    const t1 = generateBotResponse(
      'I think the driver is going the wrong way.',
      ctx0,
      {
        activeTrip: SAMPLE_TRIP,
        latestLocation: SAMPLE_LOCATION,
        contacts: SAMPLE_CONTACTS,
        activeDeviation: deviation,
        isOnline: false,
      },
    );
    expect(t1.intent).toBe('WRONG_ROUTE');
    expect(t1.text).toContain('possible deviation');

    const t2 = generateBotResponse(
      'Yes, maybe there is traffic.',
      t1.nextContext,
      {
        activeTrip: SAMPLE_TRIP,
        latestLocation: SAMPLE_LOCATION,
        contacts: SAMPLE_CONTACTS,
        activeDeviation: deviation,
        isOnline: false,
      },
    );
    expect(t2.intent).toBe('ROUTE_DEVIATION');
    expect(t2.text).toContain('Keep an eye on the route');

    const t3 = generateBotResponse('I am scared.', t2.nextContext, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: deviation,
      isOnline: false,
    });
    expect(t3.intent).toBe('FEELING_UNSAFE');
    expect(t3.actionPrompt).toBe('CONFIRM_SHARE_LOCATION');
  });

  it('requires confirmation before emergency/location actions and adapts to offline mode', () => {
    const ctx0 = createInitialContext('s3', SAMPLE_TRIP);

    const offlineEmergency = generateBotResponse('Emergency SOS', ctx0, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: null,
      isOnline: false,
    });
    expect(offlineEmergency.intent).toBe('EMERGENCY');
    expect(offlineEmergency.actionPrompt).toBe('CONFIRM_EMERGENCY');
    expect(offlineEmergency.text).toContain('offline');
    expect(
      offlineEmergency.actionButtons?.some(
        (b) => b.actionType === 'DIAL_EMERGENCY_112',
      ),
    ).toBe(true);
    expect(
      offlineEmergency.actionButtons?.some(
        (b) => b.actionType === 'TRIGGER_EMERGENCY_API',
      ),
    ).toBe(false);

    const onlineEmergency = generateBotResponse('Emergency SOS', ctx0, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: null,
      isOnline: true,
    });
    expect(
      onlineEmergency.actionButtons?.some(
        (b) => b.actionType === 'TRIGGER_EMERGENCY_API',
      ),
    ).toBe(true);
  });

  it('does not invent a guardian when contacts list is empty', () => {
    const ctx0 = createInitialContext('s4', null);
    const res = generateBotResponse('Contact my trusted person', ctx0, {
      activeTrip: null,
      latestLocation: null,
      contacts: [],
      activeDeviation: null,
      isOnline: false,
    });
    expect(res.intent).toBe('CONTACT_GUARDIAN');
    expect(res.text).toContain('No trusted emergency contacts are saved');
    expect(
      res.actionButtons?.some((b) => b.actionType === 'OPEN_CONTACTS'),
    ).toBe(true);
  });

  it('stops voice output without speaking when STOP_VOICE is matched', () => {
    const ctx0 = createInitialContext('s5', null);
    const res = generateBotResponse('Stop speaking', ctx0, {
      activeTrip: null,
      latestLocation: null,
      contacts: [],
      activeDeviation: null,
      isOnline: false,
    });
    expect(res.intent).toBe('STOP_VOICE');
    expect(res.shouldStopVoice).toBe(true);
    expect(res.speakable).toBe(false);
  });

  it('provides a clarification prompt for unknown messages', () => {
    const ctx0 = createInitialContext('s6', null);
    const res = generateBotResponse('tell me a joke about penguins', ctx0, {
      activeTrip: null,
      latestLocation: null,
      contacts: [],
      activeDeviation: null,
      isOnline: false,
    });
    expect(res.intent).toBe('UNKNOWN');
    expect(res.text).toContain("didn't fully catch that");
  });

  it('handles contextual follow-ups (Why?, What should I do now?, Tell me more) and journey/weather honesty', () => {
    const ctx0 = createInitialContext('s7', SAMPLE_TRIP);
    const deviation: RouteDeviationEvent = {
      id: 'dev-7',
      tripId: SAMPLE_TRIP.id,
      distanceMeters: 350,
      lat: SAMPLE_LOCATION.lat,
      lon: SAMPLE_LOCATION.lon,
      detectedAt: '2026-12-03T22:10:00.000Z',
      source: 'planned_route',
      acknowledged: false,
    };

    const devPrompt = buildDeviationPrompt(deviation, ctx0);
    const whyRes = generateBotResponse('Why?', devPrompt.nextContext, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: deviation,
      isOnline: false,
    });
    expect(whyRes.intent).toBe('FOLLOW_UP');
    expect(whyRes.text).toContain('350 meters');

    const nextRes = generateBotResponse('What should I do now?', whyRes.nextContext, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: deviation,
      isOnline: false,
    });
    expect(nextRes.intent).toBe('FOLLOW_UP');
    expect(nextRes.actionButtons?.some((b) => b.actionType === 'OPEN_LIVE_MAP')).toBe(true);

    const moreRes = generateBotResponse('Tell me more', nextRes.nextContext, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: deviation,
      isOnline: false,
    });
    expect(moreRes.intent).toBe('FOLLOW_UP');
    expect(moreRes.text.length).toBeGreaterThan(20);

    const weatherOffline = generateBotResponse('How is the weather?', ctx0, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: null,
      isOnline: false,
    });
    expect(weatherOffline.intent).toBe('WEATHER_QUERY');
    expect(weatherOffline.text).toContain('offline');

    const statusRes = generateBotResponse('What is my trip status?', ctx0, {
      activeTrip: SAMPLE_TRIP,
      latestLocation: SAMPLE_LOCATION,
      trailCount: 4,
      contacts: SAMPLE_CONTACTS,
      activeDeviation: null,
      isOnline: false,
    });
    expect(statusRes.intent).toBe('JOURNEY_STATUS');
    expect(statusRes.text).toContain('Late Night Ride');
    expect(statusRes.text).toContain('4 GPS points');
  });
});

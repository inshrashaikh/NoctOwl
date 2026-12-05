import type { SafeZoneItem, TripSummary } from '../store/tripStore';
import {
  buildJourneySnapshot,
  formatDurationLabel,
  formatEtaText,
} from './journeyAssistant';

const ACTIVE_TRIP: TripSummary = {
  id: 'trip-1',
  title: 'Midnight Commute',
  status: 'ACTIVE',
  startTime: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
  endTime: null,
  startLat: 19.8762,
  startLon: 75.3433,
  endLat: 19.901,
  endLon: 75.352,
  createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
};

const SAFE_ZONES: SafeZoneItem[] = [
  {
    id: 'sz-1',
    name: 'Home Safe Zone',
    geometry: { type: 'Polygon', coordinates: [] },
    radius: 300,
    centerLat: 19.882,
    centerLon: 75.349,
    color: '#10B981',
    active: true,
  },
];

describe('journeyAssistant', () => {
  it('computes real distance, elapsed time, and safe zone matches without inventing ETA', () => {
    const snap = buildJourneySnapshot({
      activeTrip: ACTIVE_TRIP,
      trips: [ACTIVE_TRIP],
      latestLocation: {
        lat: 19.882,
        lon: 75.349,
        timestamp: new Date().toISOString(),
      },
      trailCount: 7,
      safeZones: SAFE_ZONES,
      activeDeviation: null,
    });

    expect(snap.hasActiveTrip).toBe(true);
    expect(snap.elapsedMinutes).toBeGreaterThanOrEqual(24);
    expect(snap.remainingDistanceKm).toBeGreaterThan(0);
    expect(snap.totalDirectDistanceKm).toBeGreaterThan(0);
    expect(snap.trailPointCount).toBe(7);
    expect(snap.insideSafeZones).toEqual(['Home Safe Zone']);
    expect(snap.nearestSafeZone?.name).toBe('Home Safe Zone');
  });

  it('formats live backend ETA when present and honest straight-line fallback when offline', () => {
    const snap = buildJourneySnapshot({
      activeTrip: ACTIVE_TRIP,
      latestLocation: {
        lat: 19.882,
        lon: 75.349,
        timestamp: new Date().toISOString(),
      },
      activeDeviation: null,
    });

    const liveText = formatEtaText(
      snap,
      { distanceKm: 3.4, etaMinutes: 12, routeSummary: { length: 3.4, time: 720 } },
      false,
    );
    expect(liveText).toContain('12 min');
    expect(liveText).toContain('3.4 km');

    const offlineText = formatEtaText(snap, null, false);
    expect(offlineText).toContain('offline');
    expect(offlineText).toContain('straight line');

    const noTripSnap = buildJourneySnapshot({
      activeTrip: null,
      latestLocation: null,
      activeDeviation: null,
    });
    expect(formatEtaText(noTripSnap, null, false)).toContain('no active trip');
  });

  it('formats duration labels cleanly', () => {
    expect(formatDurationLabel(15)).toBe('15 min');
    expect(formatDurationLabel(75)).toBe('1h 15m');
    expect(formatDurationLabel(120)).toBe('2h');
  });
});

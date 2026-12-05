import type { TripSummary } from '../store/tripStore';
import {
  decodePolyline6,
  evaluateRouteDeviation,
  extractRouteCoordinates,
  haversineMeters,
  minDistanceToPolylineMeters,
  RouteDeviationTracker,
} from './routeDeviation';

const ACTIVE_TRIP: TripSummary = {
  id: 'trip-route-1',
  title: 'Station to Home',
  status: 'ACTIVE',
  startTime: '2026-12-03T22:00:00.000Z',
  endTime: null,
  startLat: 19.8762,
  startLon: 75.3433,
  endLat: 19.8962,
  endLon: 75.3433,
  createdAt: '2026-12-03T21:58:00.000Z',
};

describe('routeDeviation', () => {
  it('computes accurate Haversine distances', () => {
    const dist = haversineMeters(
      { lat: 19.8762, lon: 75.3433 },
      { lat: 19.8852, lon: 75.3433 },
    );
    expect(dist).toBeGreaterThan(990);
    expect(dist).toBeLessThan(1010);
  });

  it('decodes Valhalla polyline6 shape strings', () => {
    // Simple 2-point encoded polyline6 (precision 1e-6)
    const encodePoint = (val: number) => {
      let v = val < 0 ? ~(val << 1) : val << 1;
      let out = '';
      while (v >= 0x20) {
        out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
        v >>= 5;
      }
      out += String.fromCharCode(v + 63);
      return out;
    };

    const p1 = { lat: 19.8762, lon: 75.3433 };
    const p2 = { lat: 19.8862, lon: 75.3433 };
    const encoded =
      encodePoint(Math.round(p1.lat * 1e6)) +
      encodePoint(Math.round(p1.lon * 1e6)) +
      encodePoint(Math.round((p2.lat - p1.lat) * 1e6)) +
      encodePoint(Math.round((p2.lon - p1.lon) * 1e6));

    const decoded = decodePolyline6(encoded);
    expect(decoded).toHaveLength(2);
    expect(decoded[0].lat).toBeCloseTo(p1.lat, 5);
    expect(decoded[0].lon).toBeCloseTo(p1.lon, 5);
    expect(decoded[1].lat).toBeCloseTo(p2.lat, 5);
    expect(decoded[1].lon).toBeCloseTo(p2.lon, 5);

    const extracted = extractRouteCoordinates({
      trip: { legs: [{ shape: encoded }] },
    });
    expect(extracted).toHaveLength(2);
  });

  it('evaluates planned route deviation vs on-route points', () => {
    const planned = [
      { lat: 19.8762, lon: 75.3433 },
      { lat: 19.8962, lon: 75.3433 },
    ];

    const onRoute = evaluateRouteDeviation(
      { lat: 19.885, lon: 75.3435, timestamp: '2026-12-03T22:02:00.000Z' },
      ACTIVE_TRIP,
      planned,
    );
    expect(onRoute?.deviated).toBe(false);
    expect(onRoute?.source).toBe('planned_route');
    expect(onRoute?.distanceMeters).toBeLessThan(50);

    // ~520m east of route
    const offRoute = evaluateRouteDeviation(
      { lat: 19.885, lon: 75.3485, timestamp: '2026-12-03T22:03:00.000Z' },
      ACTIVE_TRIP,
      planned,
    );
    expect(offRoute?.deviated).toBe(true);
    expect(offRoute?.distanceMeters).toBeGreaterThan(450);
  });

  it('falls back to start-to-end corridor when planned polyline is absent, and returns null if coords missing', () => {
    const offCorridor = evaluateRouteDeviation(
      { lat: 19.885, lon: 75.352, timestamp: '2026-12-03T22:03:00.000Z' },
      ACTIVE_TRIP,
      [],
    );
    expect(offCorridor?.source).toBe('corridor_estimate');
    expect(offCorridor?.deviated).toBe(true);

    const noCoordsTrip: TripSummary = {
      ...ACTIVE_TRIP,
      startLat: null,
      startLon: null,
      endLat: null,
      endLon: null,
    };
    expect(
      evaluateRouteDeviation(
        { lat: 19.885, lon: 75.352, timestamp: '2026-12-03T22:03:00.000Z' },
        noCoordsTrip,
        [],
      ),
    ).toBeNull();
  });

  it('requires consecutive off-route samples and respects alert cooldown', () => {
    const tracker = new RouteDeviationTracker();
    const planned = [
      { lat: 19.8762, lon: 75.3433 },
      { lat: 19.8962, lon: 75.3433 },
    ];
    const t1 = 1_795_550_400_000;
    const offSample1 = {
      lat: 19.885,
      lon: 75.3485,
      accuracy: 12,
      timestamp: new Date(t1).toISOString(),
    };
    const offSample2 = {
      lat: 19.8855,
      lon: 75.3485,
      accuracy: 12,
      timestamp: new Date(t1 + 10_000).toISOString(),
    };
    const offSample3 = {
      lat: 19.886,
      lon: 75.3485,
      accuracy: 12,
      timestamp: new Date(t1 + 60_000).toISOString(),
    };
    const offSample4 = {
      lat: 19.8865,
      lon: 75.3485,
      accuracy: 12,
      timestamp: new Date(t1 + 250_000).toISOString(),
    };

    // Single sample should NOT alert (prevents GPS jitter false positives)
    expect(tracker.processLocation(offSample1, ACTIVE_TRIP, planned, t1)).toBeNull();

    // Second consecutive sample triggers deviation
    const alert1 = tracker.processLocation(
      offSample2,
      ACTIVE_TRIP,
      planned,
      t1 + 10_000,
    );
    expect(alert1).not.toBeNull();
    expect(alert1?.tripId).toBe(ACTIVE_TRIP.id);
    expect(alert1?.acknowledged).toBe(false);

    // Within cooldown: suppressed
    expect(
      tracker.processLocation(offSample3, ACTIVE_TRIP, planned, t1 + 60_000),
    ).toBeNull();

    // After 3 minute cooldown: allows new alert
    const alert2 = tracker.processLocation(
      offSample4,
      ACTIVE_TRIP,
      planned,
      t1 + 250_000,
    );
    expect(alert2).not.toBeNull();

    expect(minDistanceToPolylineMeters({ lat: 19.8762, lon: 75.3433 }, [])).toBe(
      Infinity,
    );
  });

  it('rejects stale, out-of-order, and low-accuracy GPS fixes to prevent false deviation alerts', () => {
    const tracker = new RouteDeviationTracker();
    const planned = [
      { lat: 19.8762, lon: 75.3433 },
      { lat: 19.8962, lon: 75.3433 },
    ];
    const now = 1_795_550_500_000;

    // Stale fix (> 2 minutes older than now)
    expect(
      tracker.processLocation(
        {
          lat: 19.885,
          lon: 75.3485,
          accuracy: 10,
          timestamp: new Date(now - 180_000).toISOString(),
        },
        ACTIVE_TRIP,
        planned,
        now,
      ),
    ).toBeNull();

    // Poor accuracy fix (> 100m cell-tower jump)
    expect(
      tracker.processLocation(
        {
          lat: 19.885,
          lon: 75.3485,
          accuracy: 350,
          timestamp: new Date(now - 5_000).toISOString(),
        },
        ACTIVE_TRIP,
        planned,
        now,
      ),
    ).toBeNull();

    // Valid sample 1
    expect(
      tracker.processLocation(
        {
          lat: 19.885,
          lon: 75.3485,
          accuracy: 15,
          timestamp: new Date(now).toISOString(),
        },
        ACTIVE_TRIP,
        planned,
        now,
      ),
    ).toBeNull();

    // Duplicate/out-of-order timestamp must NOT count as second consecutive off-route sample
    expect(
      tracker.processLocation(
        {
          lat: 19.885,
          lon: 75.3485,
          accuracy: 15,
          timestamp: new Date(now - 1_000).toISOString(),
        },
        ACTIVE_TRIP,
        planned,
        now + 5_000,
      ),
    ).toBeNull();
  });
});

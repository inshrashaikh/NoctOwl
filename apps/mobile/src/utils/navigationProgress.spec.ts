import {
  buildCompletedTripSummary,
  computeBearingDegrees,
  computeSmoothedSpeedKmh,
  isArrivalDetected,
  OffRouteMonitor,
  resolveManeuverDirection,
  resolveTurnByTurnProgress,
  resolveUserHeadingDegrees,
  safeZoneToGeoJsonFeature,
  smoothAngleDegrees,
  splitRouteAtUserPosition,
} from './navigationProgress';

describe('navigationProgress utilities', () => {
  const coords = [
    { lat: 19.87, lon: 75.34 },
    { lat: 19.873, lon: 75.34 },
    { lat: 19.876, lon: 75.343 },
    { lat: 19.879, lon: 75.346 },
  ];

  const maneuvers = [
    {
      instruction: 'Head north on Jalna Road',
      lengthKm: 0.4,
      timeSeconds: 45,
      type: 1,
      beginShapeIndex: 0,
      endShapeIndex: 1,
    },
    {
      instruction: 'Turn right toward Kranti Chowk',
      lengthKm: 0.8,
      timeSeconds: 90,
      type: 10,
      beginShapeIndex: 2,
      endShapeIndex: 3,
    },
  ];

  it('advances turn-by-turn maneuver step and computes remaining distance/ETA', () => {
    const progressStart = resolveTurnByTurnProgress(
      { lat: 19.8701, lon: 75.3401 },
      coords,
      maneuvers,
      1.2,
      5,
    );
    expect(progressStart.activeStepIndex).toBe(0);
    expect(progressStart.currentManeuver?.instruction).toContain('Jalna Road');
    expect(progressStart.nextManeuver?.instruction).toContain('Kranti Chowk');

    const progressMid = resolveTurnByTurnProgress(
      { lat: 19.8761, lon: 75.3431 },
      coords,
      maneuvers,
      1.2,
      5,
    );
    expect(progressMid.activeStepIndex).toBe(1);
    expect(progressMid.currentManeuver?.instruction).toContain('Kranti Chowk');
    expect(progressMid.remainingDistanceKm).toBeGreaterThan(0);
    expect(progressMid.remainingDistanceKm).toBeLessThan(1.2);
  });

  it('detects arrival within 50 meters and rejects poor accuracy fixes', () => {
    const dest = { lat: 19.8794, lon: 75.3665 };
    expect(isArrivalDetected({ lat: 19.8795, lon: 75.3666 }, dest, 50, 10)).toBe(true);
    expect(isArrivalDetected({ lat: 19.8795, lon: 75.3666 }, dest, 50, 120)).toBe(false);
    expect(isArrivalDetected({ lat: 19.87, lon: 75.34 }, dest)).toBe(false);
  });

  it('computes smoothed live speed in km/h without fabricating unavailable readings', () => {
    expect(computeSmoothedSpeedKmh(null, null)).toBeNull();
    expect(computeSmoothedSpeedKmh(-1, 20)).toBeNull();
    expect(computeSmoothedSpeedKmh(0.2, null, 8)).toBe(0);
    // ~10 m/s = 36 km/h
    expect(computeSmoothedSpeedKmh(10, null, 8)).toBe(36);
    // Reject absurd spike > 180 km/h while retaining previous valid speed
    expect(computeSmoothedSpeedKmh(90, 36, 10)).toBe(36);
    // EMA smooths toward 54 km/h
    const smoothed = computeSmoothedSpeedKmh(15, 36, 10);
    expect(smoothed).toBe(42);
  });

  it('resolves user heading and shortest-arc angular wrap cleanly', () => {
    const northBearing = computeBearingDegrees(
      { lat: 19.87, lon: 75.34 },
      { lat: 19.88, lon: 75.34 },
    );
    expect(northBearing).toBeCloseTo(0, 0);

    const wrapped = smoothAngleDegrees(10, 350, 0.5);
    expect(wrapped).toBeCloseTo(0, 0);

    const heading = resolveUserHeadingDegrees({
      gpsHeading: 92,
      speedMs: 5,
      compassHeading: 120,
      previousHeading: null,
    });
    expect(heading).toBeCloseTo(92, 0);
  });

  it('maps maneuver types distinctly and splits traveled vs remaining route', () => {
    expect(resolveManeuverDirection(maneuvers[0])).toBe('straight');
    expect(resolveManeuverDirection(maneuvers[1])).toBe('turn_right');
    expect(resolveManeuverDirection({ instruction: 'Arrive', lengthKm: 0, timeSeconds: 0, type: 4 })).toBe('destination');

    const split = splitRouteAtUserPosition(coords, 2);
    expect(split.traveled).toHaveLength(3);
    expect(split.remaining).toHaveLength(2);
  });

  it('builds reliable completed trip summary and converts circular SafeZones to polygon GeoJSON', () => {
    const summary = buildCompletedTripSummary({
      trip: {
        id: 't1',
        title: 'Test',
        status: 'COMPLETED',
        startTime: '2026-12-10T10:00:00.000Z',
        endTime: '2026-12-10T10:25:00.000Z',
        startLat: 19.87,
        startLon: 75.34,
        endLat: 19.879,
        endLon: 75.346,
        createdAt: '2026-12-10T09:55:00.000Z',
      },
      trail: [
        { lat: 19.87, lon: 75.34, timestamp: '2026-12-10T10:00:00.000Z' },
        { lat: 19.876, lon: 75.343, timestamp: '2026-12-10T10:25:00.000Z' },
      ],
      plannedRouteKm: 1.5,
    });
    expect(summary.durationMinutes).toBe(25);
    expect(summary.distanceKm).toBeGreaterThan(0.5);
    expect(summary.hasReliableTrail).toBe(true);

    const poly = safeZoneToGeoJsonFeature({
      id: 'sz-1',
      name: 'Home Circle',
      geometry: { type: 'Polygon', coordinates: [] },
      radius: 300,
      centerLat: 19.8762,
      centerLon: 75.3433,
      color: '#10B981',
      active: true,
    });
    expect(poly?.geometry.type).toBe('Polygon');
    if (poly?.geometry.type === 'Polygon') {
      expect(poly.geometry.coordinates[0].length).toBe(33);
    }
  });

  it('guards off-route rerouting against coarse GPS accuracy and requires consecutive fixes', () => {
    const monitor = new OffRouteMonitor(120, 55, 2, 3_000, 25_000);
    // Poor accuracy sample (~95m) off route must be ignored
    const poor = monitor.evaluate(
      { lat: 19.873, lon: 75.346, accuracy: 95 },
      coords,
      10_000,
    );
    expect(poor.shouldReroute).toBe(false);
    expect(poor.ignoredReason).toBe('poor_accuracy');

    // First clean off-route sample (>300m away) -> count = 1, not yet triggered
    const first = monitor.evaluate(
      { lat: 19.873, lon: 75.346, accuracy: 12 },
      coords,
      11_000,
    );
    expect(first.shouldReroute).toBe(false);
    expect(first.consecutiveOffRoute).toBe(1);

    // Second clean off-route sample >= 3s later -> triggers reroute
    const second = monitor.evaluate(
      { lat: 19.873, lon: 75.3465, accuracy: 10 },
      coords,
      15_000,
    );
    expect(second.shouldReroute).toBe(true);
    expect(second.distanceMeters).toBeGreaterThan(200);

    monitor.markRerouted(15_000);
    const cooldown = monitor.evaluate(
      { lat: 19.873, lon: 75.3465, accuracy: 10 },
      coords,
      20_000,
    );
    expect(cooldown.shouldReroute).toBe(false);
    expect(cooldown.ignoredReason).toBe('cooldown');
  });
});

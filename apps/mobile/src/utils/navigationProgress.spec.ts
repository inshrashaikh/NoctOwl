import {
  isArrivalDetected,
  resolveTurnByTurnProgress,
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

  it('detects arrival within 80 meters of destination', () => {
    const dest = { lat: 19.8794, lon: 75.3665 };
    expect(isArrivalDetected({ lat: 19.8795, lon: 75.3666 }, dest)).toBe(true);
    expect(isArrivalDetected({ lat: 19.87, lon: 75.34 }, dest)).toBe(false);
  });
});

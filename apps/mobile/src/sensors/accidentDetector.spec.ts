import { AccidentDetectionEngine } from './accidentDetector';

describe('AccidentDetectionEngine (Multi-Signal Confidence Model)', () => {
  it('never triggers an accident from gyroscope movement alone', () => {
    const engine = new AccidentDetectionEngine({
      vehicleCategory: 'CAR',
      sensitivityMode: 'STANDARD',
    });

    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 20; i += 1) {
      engine.pushGyro({ x: 4.5, y: 2.0, z: 1.5, timestampMs: t0 + i * 100 });
      const res = engine.pushAccel({
        x: 0.05,
        y: 0.02,
        z: 1.0, // stationary 1g
        timestampMs: t0 + i * 100,
      });
      expect(res).toBeNull();
    }
  });

  it('ignores normal driving & braking maneuvers or single-sample phone bumps', () => {
    const engine = new AccidentDetectionEngine({
      vehicleCategory: 'CAR',
      sensitivityMode: 'STANDARD',
    });
    const t0 = 1_700_000_000_000;
    engine.pushSpeed({ speedKmh: 35, accuracyMeters: 10, timestampMs: t0 });

    // Single isolated tap spike (2.9g on 1 frame only, then normal driving)
    engine.pushAccel({ x: 0.1, y: 0.2, z: 3.9, timestampMs: t0 + 5000 });
    for (let i = 1; i <= 25; i += 1) {
      const res = engine.pushAccel({
        x: 0.1,
        y: 0.1,
        z: 1.0,
        timestampMs: t0 + 5000 + i * 120,
      });
      expect(res).toBeNull();
    }
  });

  it('triggers SUSPECTED_ACCIDENT only with sustained impact + corroborating gyro/speed drop + stillness', () => {
    const engine = new AccidentDetectionEngine({
      vehicleCategory: 'CAR',
      sensitivityMode: 'STANDARD',
    });
    const t0 = 1_700_000_000_000;

    // Cruise speed 42 km/h before impact
    engine.pushSpeed({
      speedKmh: 42,
      accuracyMeters: 8,
      timestampMs: t0 - 3000,
    });

    // Gyroscope rotation spike around impact
    engine.pushGyro({ x: 3.6, y: 1.8, z: 1.1, timestampMs: t0 });

    // Sustained high dynamic G (> 3g) across 2 frames within 300ms
    engine.pushAccel({ x: 3.2, y: 2.1, z: 1.8, timestampMs: t0 });
    engine.pushAccel({ x: 3.4, y: 2.2, z: 1.9, timestampMs: t0 + 120 });

    // Speed drops sharply to 2 km/h after crash
    engine.pushSpeed({
      speedKmh: 2,
      accuracyMeters: 10,
      timestampMs: t0 + 1800,
    });

    // Post-impact stillness across settle window (> 2.2s)
    let triggered = null;
    for (let ms = 250; ms <= 3000; ms += 200) {
      const res = engine.pushAccel({
        x: 0.02,
        y: 0.01,
        z: 1.0,
        timestampMs: t0 + ms,
      });
      if (res) triggered = res;
    }

    expect(triggered).not.toBeNull();
    expect(triggered?.classification).toBe('SUSPECTED_ACCIDENT');
    expect(triggered?.confidenceScore).toBeGreaterThanOrEqual(0.65);
    expect(triggered?.signalsUsed).toContain('GYROSCOPE_ROTATION');
    expect(triggered?.signalsUsed).toContain('GPS_SUDDEN_DECELERATION');
  });

  it('respects trigger cooldown so the same crash does not spam duplicate triggers', () => {
    const engine = new AccidentDetectionEngine({
      vehicleCategory: 'CAR',
      sensitivityMode: 'STANDARD',
    });
    const t0 = 1_700_000_000_000;

    engine.pushSpeed({ speedKmh: 45, accuracyMeters: 10, timestampMs: t0 - 3000 });
    engine.pushGyro({ x: 4.0, y: 1.0, z: 1.0, timestampMs: t0 });
    engine.pushAccel({ x: 3.8, y: 2.0, z: 2.0, timestampMs: t0 });
    engine.pushAccel({ x: 3.8, y: 2.0, z: 2.0, timestampMs: t0 + 100 });
    engine.pushSpeed({ speedKmh: 0, accuracyMeters: 10, timestampMs: t0 + 1500 });

    let first = null;
    for (let ms = 200; ms <= 2600; ms += 200) {
      const r = engine.pushAccel({ x: 0, y: 0, z: 1.0, timestampMs: t0 + ms });
      if (r) first = r;
    }
    expect(first?.classification).toBe('SUSPECTED_ACCIDENT');

    // Second impact 5s later must be suppressed by 90s cooldown
    const t1 = t0 + 5000;
    engine.pushGyro({ x: 4.0, y: 1.0, z: 1.0, timestampMs: t1 });
    engine.pushAccel({ x: 3.9, y: 2.0, z: 2.0, timestampMs: t1 });
    engine.pushAccel({ x: 3.9, y: 2.0, z: 2.0, timestampMs: t1 + 100 });
    for (let ms = 200; ms <= 2600; ms += 200) {
      expect(
        engine.pushAccel({ x: 0, y: 0, z: 1.0, timestampMs: t1 + ms }),
      ).toBeNull();
    }
  });
});

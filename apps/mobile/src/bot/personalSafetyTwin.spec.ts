import * as queue from '../db/queue';
import {
  analyzeTwinPattern,
  filterNoisyLocations,
} from './personalSafetyTwin';
import {
  recordTwinObservation,
  setTwinLearningEnabled,
} from './safetyMemory';
import { DEFAULT_SAFETY_MEMORY } from './types';

jest.mock('../db/queue', () => ({
  getAuthValue: jest.fn().mockResolvedValue(null),
  setAuthValue: jest.fn().mockResolvedValue(undefined),
}));

describe('personalSafetyTwin', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('filters low-accuracy (>100m) and unrealistic speed-jump GPS noise', () => {
    const { clean, filteredCount } = filterNoisyLocations([
      { lat: 19.882, lon: 75.349, accuracy: 12, timestamp: '2026-12-06T00:00:00Z' },
      { lat: 19.884, lon: 75.351, accuracy: 240, timestamp: '2026-12-06T00:01:00Z' },
      { lat: 21.5, lon: 76.5, accuracy: 10, timestamp: '2026-12-06T00:01:10Z' },
      { lat: 19.883, lon: 75.35, accuracy: 15, timestamp: '2026-12-06T00:02:00Z' },
    ]);
    expect(clean).toHaveLength(2);
    expect(filteredCount).toBe(2);
  });

  it('handles sparse history conservatively without inventing false deviations', () => {
    const analysis = analyzeTwinPattern({
      memory: {
        ...DEFAULT_SAFETY_MEMORY,
        preferredRoutes: [
          {
            label: 'Home Ride',
            startLat: 19.88,
            startLon: 75.34,
            endLat: 19.9,
            endLon: 75.36,
            usageCount: 1,
            lastUsedAt: '2026-12-06T00:00:00Z',
          },
        ],
      },
      latestLocation: { lat: 19.95, lon: 75.41, accuracy: 10, timestamp: '2026-12-06T00:10:00Z' },
      nowHour: 23,
    });
    expect(analysis.baselineStatus).toBe('sparse');
    expect(analysis.hasMeaningfulDeviation).toBe(false);
  });

  it('detects meaningful personal pattern deviations once baseline is established', () => {
    const analysis = analyzeTwinPattern({
      memory: {
        ...DEFAULT_SAFETY_MEMORY,
        learningEnabled: true,
        typicalDepartureHours: [21, 22],
        preferredMode: 'cab',
        preferredRoutes: [
          {
            label: 'Office to Home',
            startLat: 19.88,
            startLon: 75.34,
            endLat: 19.89,
            endLon: 75.35,
            usageCount: 4,
            lastUsedAt: '2026-12-05T22:00:00Z',
          },
        ],
      },
      latestLocation: { lat: 19.94, lon: 75.42, accuracy: 10, timestamp: '2026-12-06T03:00:00Z' },
      nowHour: 3,
    });
    expect(analysis.baselineStatus).toBe('established');
    expect(analysis.isUnusualHour).toBe(true);
    expect(analysis.hasMeaningfulDeviation).toBe(true);
    expect(analysis.distanceFromFamiliarMeters).toBeGreaterThan(1200);
  });

  it('respects opt-in consent and pauses pattern recording when disabled', async () => {
    const paused = await setTwinLearningEnabled(DEFAULT_SAFETY_MEMORY, false);
    expect(paused.learningEnabled).toBe(false);

    (queue.setAuthValue as jest.Mock).mockClear();
    const after = await recordTwinObservation({
      memory: paused,
      preferredMode: 'walk',
      departureHour: 23,
    });
    expect(after.preferredMode).toBeNull();
    expect(queue.setAuthValue).not.toHaveBeenCalled();
  });
});

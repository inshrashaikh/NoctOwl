import { getAuthValue, setAuthValue } from '../db/queue';
import {
  buildSafetyMemorySummary,
  clearSafetyMemory,
  DEFAULT_SAFETY_MEMORY,
  loadSafetyMemory,
  recordJourneyPattern,
} from './safetyMemory';

jest.mock('../db/queue', () => ({
  getAuthValue: jest.fn(),
  setAuthValue: jest.fn().mockResolvedValue(undefined),
}));

describe('safetyMemory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('loads defaults, records route patterns, and clears history cleanly', async () => {
    (getAuthValue as jest.Mock).mockResolvedValueOnce(null);
    const initial = await loadSafetyMemory();
    expect(initial.silentGuardianEnabled).toBe(false);

    const updated = await recordJourneyPattern(initial, {
      title: 'Airport Return',
      startLat: 19.87,
      startLon: 75.34,
      endLat: 19.9,
      endLon: 75.35,
    });
    expect(updated.recentTripTitles).toEqual(['Airport Return']);
    expect(updated.preferredRoutes).toHaveLength(1);
    expect(setAuthValue).toHaveBeenCalled();

    const summary = buildSafetyMemorySummary(updated, false);
    expect(summary).toContain('1 learned route(s)');

    const cleared = await clearSafetyMemory();
    expect(cleared.recentTripTitles).toEqual([]);
    expect(cleared.preferredRoutes).toEqual([]);
    expect(cleared.silentGuardianEnabled).toBe(
      DEFAULT_SAFETY_MEMORY.silentGuardianEnabled,
    );
  });
});

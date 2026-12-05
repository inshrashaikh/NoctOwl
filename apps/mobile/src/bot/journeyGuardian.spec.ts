import type { TripSummary } from '../store/tripStore';
import {
  computeStationaryMinutes,
  createInitialGuardianState,
  evaluateJourneyGuardian,
} from './journeyGuardian';

const ACTIVE_TRIP: TripSummary = {
  id: 'trip-g1',
  title: 'Late Cab',
  status: 'ACTIVE',
  startTime: '2026-12-05T16:00:00.000Z',
  endTime: null,
  startLat: 19.8762,
  startLon: 75.3433,
  endLat: 19.901,
  endLon: 75.352,
  createdAt: '2026-12-05T15:55:00.000Z',
};

describe('journeyGuardian', () => {
  it('computes stationary duration when consecutive GPS samples stay in place', () => {
    const minutes = computeStationaryMinutes([
      { lat: 19.882, lon: 75.349, timestamp: '2026-12-05T16:00:00.000Z' },
      { lat: 19.88205, lon: 75.34905, timestamp: '2026-12-05T16:08:00.000Z' },
    ]);
    expect(minutes).toBe(8);
  });

  it('triggers PROLONGED_STOP and silent countdown when Silent Guardian is enabled', () => {
    const guardian = createInitialGuardianState(true, 10);
    const evalRes = evaluateJourneyGuardian({
      activeTrip: ACTIVE_TRIP,
      trail: [
        { lat: 19.882, lon: 75.349, timestamp: '2026-12-05T16:00:00.000Z' },
        { lat: 19.882, lon: 75.349, timestamp: '2026-12-05T16:07:00.000Z' },
      ],
      activeDeviation: null,
      guardian,
      nowMs: Date.parse('2026-12-05T16:07:05.000Z'),
    });

    expect(evalRes.alertType).toBe('PROLONGED_STOP');
    expect(evalRes.stationaryMinutes).toBe(7);
    expect(evalRes.shouldPromptCheckIn).toBe(true);
    expect(evalRes.shouldStartSilentCountdown).toBe(true);
  });

  it('triggers CHECK_IN_DUE when interval elapses and returns null when inactive', () => {
    const guardian = createInitialGuardianState(false, 5);
    const due = evaluateJourneyGuardian({
      activeTrip: ACTIVE_TRIP,
      trail: [{ lat: 19.882, lon: 75.349, timestamp: '2026-12-05T16:06:00.000Z' }],
      activeDeviation: null,
      guardian,
      nowMs: Date.parse('2026-12-05T16:06:00.000Z'),
    });
    expect(due.alertType).toBe('CHECK_IN_DUE');
    expect(due.shouldStartSilentCountdown).toBe(false);

    const idle = evaluateJourneyGuardian({
      activeTrip: null,
      trail: [],
      activeDeviation: null,
      guardian,
    });
    expect(idle.alertType).toBeNull();
  });
});

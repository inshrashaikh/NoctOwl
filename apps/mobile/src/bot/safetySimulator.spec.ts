import { detectSimulationScenario, runSafetySimulation } from './safetySimulator';
import { DEFAULT_SAFETY_MEMORY } from './types';

describe('safetySimulator (strict non-emergency dry-run)', () => {
  const baseParams = {
    activeTrip: null,
    latestLocation: { lat: 19.882, lon: 75.349, timestamp: '2026-12-06T00:00:00Z' },
    contacts: [
      {
        id: 'c1',
        name: 'Mom',
        phone: '+919999900001',
        relation: null,
        priority: 1,
        fcmToken: null,
      },
    ],
    guardian: {
      silentGuardianEnabled: false,
      checkInIntervalMs: 10 * 60 * 1000,
      lastCheckInAtMs: 1_000_000,
      pendingCheckInId: null,
      silentCountdownEndsAtMs: null,
      lastProlongedStopAlertAtMs: null,
    },
    safetyMemory: DEFAULT_SAFETY_MEMORY,
  };

  it('detects and runs all four contingency scenarios with zero real emergency triggers', () => {
    const scenarios = [
      { prompt: 'Simulate network loss', expected: 'NETWORK_LOSS' },
      { prompt: 'What if low battery happens', expected: 'LOW_BATTERY' },
      { prompt: 'Simulate road blockage', expected: 'ROAD_BLOCKAGE' },
      { prompt: 'Simulate missed check-in drill', expected: 'MISSED_CHECKIN' },
    ] as const;

    for (const item of scenarios) {
      const detected = detectSimulationScenario(item.prompt);
      expect(detected).toBe(item.expected);
      const out = runSafetySimulation({ ...baseParams, scenario: detected });
      expect(out.isSimulation).toBe(true);
      expect(out.realEmergencyTriggered).toBe(false);
      expect(out.headline).toContain('SIMULATION');
      expect(out.steps.length).toBeGreaterThanOrEqual(3);
    }
  });
});

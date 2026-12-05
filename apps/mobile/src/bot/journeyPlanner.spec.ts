import {
  applyDynamicReplan,
  buildJourneyPlan,
  geocodePlaceNominatim,
  parseJourneyPrompt,
} from './journeyPlanner';
import { DEFAULT_SAFETY_MEMORY } from './types';

describe('journeyPlanner & dynamic replanner', () => {
  it('extracts destination, stopover, mode, departure time, and return intent cleanly', () => {
    const parsed = parseJourneyPrompt(
      'Plan a safe night trip to Railway Station via Civil Hospital at 11:30 pm by cab',
    );
    expect(parsed.destinationQuery).toBe('Railway Station');
    expect(parsed.stopQuery).toBe('Civil Hospital');
    expect(parsed.mode).toBe('cab');
    expect(parsed.departureLabel).toBe('Around 11:30 pm');
    expect(parsed.isReturnTrip).toBe(false);

    const ret = parseJourneyPrompt('Wapas ghar ke liye return trip plan karo walk');
    expect(ret.isReturnTrip).toBe(true);
    expect(ret.mode).toBe('walk');
  });

  it('builds grounded transport alternatives, safe havens, and feasibility checks without transit fabrication', () => {
    const plan = buildJourneyPlan({
      promptText: 'Plan night trip to Railway Station at 11 pm',
      latestLocation: { lat: 19.882, lon: 75.349, timestamp: '2026-12-06T00:00:00Z' },
      activeTrip: null,
      safetyMemory: { ...DEFAULT_SAFETY_MEMORY, missedCheckIns: 1 },
      geocodedDest: { label: 'Aurangabad Station', lat: 19.862, lon: 75.312 },
      safeHavens: [
        {
          id: 'p-1',
          name: 'Kranti Chowk Police Station',
          category: 'police',
          lat: 19.874,
          lon: 75.331,
          distanceMeters: 1100,
          reason: 'Verified police station',
        },
      ],
      isOnline: true,
      isHinglish: false,
      contactsCount: 0,
    });

    expect(plan.draft.alternatives.length).toBeGreaterThanOrEqual(3);
    expect(plan.draft.checkInIntervalMinutes).toBe(5);
    expect(plan.feasibilityWarnings.some((w) => w.includes('Zero emergency contacts'))).toBe(true);
    expect(plan.summaryText).toContain('Kranti Chowk Police Station');
    expect(plan.summaryText).toContain('Public transit');
  });

  it('dynamically replans stops, mode switches, and return legs while preserving context', () => {
    const initial = buildJourneyPlan({
      promptText: 'Plan trip to Tech Park by cab',
      latestLocation: { lat: 19.882, lon: 75.349, timestamp: '2026-12-06T00:00:00Z' },
      activeTrip: null,
      safetyMemory: DEFAULT_SAFETY_MEMORY,
      geocodedDest: { label: 'Tech Park', lat: 19.902, lon: 75.379 },
      isOnline: true,
      isHinglish: false,
      contactsCount: 1,
    });

    const addStop = applyDynamicReplan({
      existingDraft: initial.draft,
      promptText: 'Add a stop at Apollo Pharmacy and switch to bike in 20 min',
      latestLocation: { lat: 19.882, lon: 75.349, timestamp: '2026-12-06T00:00:00Z' },
      activeTrip: null,
      safetyMemory: DEFAULT_SAFETY_MEMORY,
      geocodedStop: { label: 'Apollo Pharmacy', lat: 19.892, lon: 75.362 },
      isOnline: true,
      isHinglish: false,
    });

    expect(addStop.changedFields).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Apollo Pharmacy'),
        expect.stringContaining('bike'),
        expect.stringContaining('In 20 min'),
      ]),
    );
    expect(addStop.draft.destinationLabel).toBe('Tech Park');

    const ret = applyDynamicReplan({
      existingDraft: addStop.draft,
      promptText: 'Make this a return trip now',
      latestLocation: { lat: 19.902, lon: 75.379, timestamp: '2026-12-06T01:00:00Z' },
      activeTrip: null,
      safetyMemory: DEFAULT_SAFETY_MEMORY,
      isOnline: true,
      isHinglish: false,
    });
    expect(ret.draft.isReturnTrip).toBe(true);
    expect(ret.draft.originLabel).toBe('Tech Park');
    expect(ret.draft.destinationLat).toBeCloseTo(19.882, 3);
  });

  it('never fabricates geocoded coordinates offline', async () => {
    const mockFetch = jest.fn();
    const offline = await geocodePlaceNominatim('Airport', null, false, mockFetch as unknown as typeof fetch);
    expect(offline).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

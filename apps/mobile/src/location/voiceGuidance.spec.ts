jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => undefined),
  isSpeakingAsync: jest.fn(async () => false),
}));

import {
  buildManeuverSpeechText,
  VoiceGuidanceController,
  type VoiceSpeechAdapter,
} from './voiceGuidance';
import type { TurnByTurnProgress } from '../utils/navigationProgress';

function makeAdapter() {
  const spoken: string[] = [];
  let stopCount = 0;
  const adapter: VoiceSpeechAdapter = {
    speak: async (text) => {
      spoken.push(text);
      return true;
    },
    stop: async () => {
      stopCount += 1;
    },
  };
  return { adapter, spoken, getStopCount: () => stopCount };
}

function makeProgress(overrides: Partial<TurnByTurnProgress>): TurnByTurnProgress {
  return {
    activeStepIndex: 1,
    currentManeuver: {
      instruction: 'Continue straight',
      lengthKm: 0.5,
      timeSeconds: 45,
      type: 1,
      beginShapeIndex: 0,
      endShapeIndex: 5,
    },
    nextManeuver: {
      instruction: 'Turn right onto Jalna Road',
      lengthKm: 0.8,
      timeSeconds: 70,
      type: 10,
      beginShapeIndex: 5,
      endShapeIndex: 14,
    },
    distanceToNextTurnKm: 0.3,
    remainingDistanceKm: 1.5,
    remainingEtaMinutes: 4,
    closestPointIndex: 3,
    completionRatio: 0.3,
    ...overrides,
  };
}

describe('VoiceGuidanceController', () => {
  it('formats distance-aware turn instructions cleanly', () => {
    expect(
      buildManeuverSpeechText('Turn left onto Paithan Road', 0.25, 'APPROACHING'),
    ).toBe('In 250 meters, Turn left onto Paithan Road.');
    expect(
      buildManeuverSpeechText('Turn left onto Paithan Road', 0.04, 'IMMINENT'),
    ).toBe('Turn left onto Paithan Road now.');
  });

  it('announces approaching and imminent turns once per stage without repeating', async () => {
    const { adapter, spoken } = makeAdapter();
    const controller = new VoiceGuidanceController(adapter);

    const p1 = makeProgress({ distanceToNextTurnKm: 0.32 });
    await controller.announceProgress(p1);
    await controller.announceProgress(p1); // duplicate distance in same band
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toContain('In 300 meters, Turn right onto Jalna Road.');

    const p2 = makeProgress({ distanceToNextTurnKm: 0.07 });
    await controller.announceProgress(p2);
    expect(spoken).toHaveLength(2);
    expect(spoken[1]).toBe('Turn right onto Jalna Road now.');
  });

  it('respects mute/unmute, announces reroute with cooldown, and arrival once', async () => {
    const { adapter, spoken, getStopCount } = makeAdapter();
    const controller = new VoiceGuidanceController(adapter);

    controller.setMuted(true);
    expect(getStopCount()).toBe(1);
    expect(await controller.announceProgress(makeProgress({}))).toBeNull();
    expect(spoken).toHaveLength(0);

    controller.setMuted(false);
    const reroute = await controller.announceReroute('Head north on Station Road', 10_000);
    expect(reroute).toBe('Route updated. Head north on Station Road.');
    expect(
      await controller.announceReroute('Ignored within cooldown', 15_000),
    ).toBeNull();

    const arrived1 = await controller.announceArrival('GMCH Hospital');
    const arrived2 = await controller.announceArrival('GMCH Hospital');
    expect(arrived1).toBe('You have arrived near GMCH Hospital.');
    expect(arrived2).toBeNull();
  });
});

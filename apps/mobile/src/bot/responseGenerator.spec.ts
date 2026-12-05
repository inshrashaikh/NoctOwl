import { createInitialContext } from './conversationEngine';
import { classifyIntent } from './intentEngine';
import { buildJourneySnapshot } from './journeyAssistant';
import { composeBotReply } from './responseGenerator';

describe('responseGenerator', () => {
  it('rotates phrasing across repeated turns instead of repeating one static string', () => {
    const ctx0 = createInitialContext('s1', null);
    const snapshot = buildJourneySnapshot({
      activeTrip: null,
      latestLocation: null,
      activeDeviation: null,
    });

    const first = composeBotReply({
      userText: 'Give me safety advice',
      normalized: 'give me safety advice',
      match: classifyIntent('Give me safety advice', ctx0),
      context: ctx0,
      snapshot,
      latestLocation: null,
      contacts: [],
      isOnline: false,
    });

    const second = composeBotReply({
      userText: 'Any safety tips',
      normalized: 'any safety tips',
      match: classifyIntent('Any safety tips', first.nextContext),
      context: first.nextContext,
      snapshot,
      latestLocation: null,
      contacts: [],
      isOnline: false,
    });

    expect(first.text).not.toBe(second.text);
  });

  it('responds in Hinglish when the user speaks Hinglish', () => {
    const ctx0 = createInitialContext('s2', null);
    const snapshot = buildJourneySnapshot({
      activeTrip: null,
      latestLocation: null,
      activeDeviation: null,
    });

    const reply = composeBotReply({
      userText: 'koi peecha kar raha hai',
      normalized: 'koi peecha kar raha hai',
      match: classifyIntent('koi peecha kar raha hai', ctx0),
      context: ctx0,
      snapshot,
      latestLocation: null,
      contacts: [],
      isOnline: false,
    });

    expect(reply.intent).toBe('HARASSMENT_OR_FOLLOWING');
    expect(reply.isUrgentAlert).toBe(true);
    expect(reply.text.toLowerCase()).toContain('112');
  });
});

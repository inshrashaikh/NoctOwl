import {
  advanceConversationContext,
  intentToSubject,
  resolveFollowUp,
} from './contextManager';
import { createInitialContext } from './conversationEngine';

describe('contextManager', () => {
  it('maps intents to conversation subjects cleanly', () => {
    expect(intentToSubject('ROUTE_DEVIATION')).toBe('DEVIATION');
    expect(intentToSubject('HARASSMENT_OR_FOLLOWING')).toBe('HARASSMENT');
    expect(intentToSubject('DESTINATION_ETA')).toBe('ETA');
    expect(intentToSubject('WEATHER_QUERY')).toBe('WEATHER');
    expect(intentToSubject('FOLLOW_UP', 'JOURNEY')).toBe('JOURNEY');
  });

  it('resolves Why?, What should I do now?, and Tell me more follow-ups from context', () => {
    const deviationCtx = {
      ...createInitialContext('s1', null),
      hasActiveDeviation: true,
      lastIntent: 'ROUTE_DEVIATION' as const,
      lastSubject: 'DEVIATION' as const,
      turnCount: 1,
    };

    const whyRes = resolveFollowUp('why', deviationCtx);
    expect(whyRes.kind).toBe('WHY');
    expect(whyRes.subject).toBe('DEVIATION');
    expect(whyRes.depth).toBe(1);

    const unsafeCtx = {
      ...createInitialContext('s2', null),
      lastIntent: 'HARASSMENT_OR_FOLLOWING' as const,
      lastSubject: 'HARASSMENT' as const,
      safetyEscalationLevel: 'high' as const,
      turnCount: 2,
    };
    const whatNextRes = resolveFollowUp('ab kya karun', unsafeCtx);
    expect(whatNextRes.kind).toBe('WHAT_NEXT');
    expect(whatNextRes.subject).toBe('HARASSMENT');

    const moreRes = resolveFollowUp('aur batao', {
      ...unsafeCtx,
      lastIntent: 'FOLLOW_UP',
      followUpDepth: 1,
    });
    expect(moreRes.kind).toBe('MORE_DETAILS');
    expect(moreRes.depth).toBe(2);
  });

  it('bounds recentIntents history to 6 and tracks preferred language', () => {
    let ctx = createInitialContext('s3', null);
    const intents = [
      'GENERAL_CONVERSATION',
      'JOURNEY_STATUS',
      'DESTINATION_ETA',
      'WEATHER_QUERY',
      'LOCATION_INFO',
      'SAFETY_ADVICE',
      'FEELING_UNSAFE',
    ] as const;

    for (const intent of intents) {
      ctx = advanceConversationContext(ctx, intent, 'hinglish');
    }

    expect(ctx.recentIntents).toHaveLength(6);
    expect(ctx.recentIntents?.[0]).toBe('JOURNEY_STATUS');
    expect(ctx.recentIntents?.[5]).toBe('FEELING_UNSAFE');
    expect(ctx.preferredLanguage).toBe('hinglish');
    expect(ctx.turnCount).toBe(7);
  });
});

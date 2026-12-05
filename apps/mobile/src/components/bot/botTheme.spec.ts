import {
  formatIntentBadge,
  getAiStatePalette,
  resolveAiVisualState,
} from './botTheme';

describe('botTheme Command Center visual states', () => {
  it('prioritizes urgent state over speaking, thinking, and listening', () => {
    expect(
      resolveAiVisualState({
        voiceStatus: 'listening',
        isTyping: true,
        isSpeaking: true,
        isUrgent: true,
      }),
    ).toBe('urgent');
  });

  it('resolves listening, thinking, speaking, and idle states accurately', () => {
    expect(
      resolveAiVisualState({
        voiceStatus: 'listening',
        isTyping: false,
        isSpeaking: false,
        isUrgent: false,
      }),
    ).toBe('listening');

    expect(
      resolveAiVisualState({
        voiceStatus: 'idle',
        isTyping: true,
        isSpeaking: false,
        isUrgent: false,
      }),
    ).toBe('thinking');

    expect(
      resolveAiVisualState({
        voiceStatus: 'idle',
        isTyping: false,
        isSpeaking: true,
        isUrgent: false,
      }),
    ).toBe('speaking');

    expect(
      resolveAiVisualState({
        voiceStatus: 'idle',
        isTyping: false,
        isSpeaking: false,
        isUrgent: false,
      }),
    ).toBe('idle');
  });

  it('provides distinct state palette metadata and intent labels', () => {
    expect(getAiStatePalette('listening').badgeLabel).toContain('LISTENING');
    expect(getAiStatePalette('thinking').badgeLabel).toContain('THINKING');
    expect(getAiStatePalette('speaking').badgeLabel).toContain('SPEAKING');
    expect(getAiStatePalette('urgent').badgeLabel).toContain('URGENT');
    expect(formatIntentBadge('RISK_INTELLIGENCE')).toBe('RISK ENGINE');
    expect(formatIntentBadge('ESCAPE_PLANNER')).toBe('ESCAPE PLANNER');
  });
});

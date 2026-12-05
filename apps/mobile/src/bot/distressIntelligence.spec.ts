import {
  analyzeVoiceDistressTranscript,
  evaluateMotionAnomaly,
} from './distressIntelligence';

describe('distressIntelligence', () => {
  it('flags repeated or multi-keyword distress transcripts while always requiring confirmation', () => {
    const high = analyzeVoiceDistressTranscript('help help bachao please');
    expect(high.detected).toBe(true);
    expect(high.level).toBe('high');
    expect(high.requiresConfirmation).toBe(true);

    const calm = analyzeVoiceDistressTranscript('what is my trip status');
    expect(calm.detected).toBe(false);
    expect(calm.level).toBe('none');
  });

  it('requires explicit consent for motion anomaly detection and flags high-G impact', () => {
    const denied = evaluateMotionAnomaly(
      [
        { x: 0, y: 0, z: 0.2, timestampMs: 1000 },
        { x: 2.5, y: 2.0, z: 1.5, timestampMs: 1200 },
      ],
      false,
    );
    expect(denied.detected).toBe(false);

    const impact = evaluateMotionAnomaly(
      [
        { x: 0, y: 0, z: 0.2, timestampMs: 1000 },
        { x: 2.5, y: 2.0, z: 1.5, timestampMs: 1200 },
      ],
      true,
    );
    expect(impact.detected).toBe(true);
    expect(impact.peakMagnitudeG).toBeGreaterThan(2.6);
    expect(impact.requiresConfirmation).toBe(true);
  });
});

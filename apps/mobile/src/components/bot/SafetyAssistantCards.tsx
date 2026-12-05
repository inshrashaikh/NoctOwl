import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BOT_THEME } from './botTheme';

interface VoiceWaveformBarProps {
  status: 'listening' | 'processing';
  interimTranscript: string;
  onCancel: () => void;
}

/**
 * Animated acoustic dock rendered when on-device speech recognition is listening
 * or classifying spoken Hinglish/English input.
 */
export function VoiceWaveformBar({
  status,
  interimTranscript,
  onCancel,
}: VoiceWaveformBarProps): React.JSX.Element {
  const bars = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.85),
    new Animated.Value(0.5),
    new Animated.Value(0.95),
    new Animated.Value(0.6),
    new Animated.Value(0.4),
  ]).current;

  useEffect(() => {
    if (status !== 'listening') {
      bars.forEach((b, i) => b.setValue(i % 2 === 0 ? 0.45 : 0.7));
      return;
    }

    const animations = bars.map((bar, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(bar, {
            toValue: 1,
            duration: 240 + idx * 55,
            useNativeDriver: true,
          }),
          Animated.timing(bar, {
            toValue: 0.25,
            duration: 240 + idx * 55,
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    animations.forEach((a) => a.start());
    return () => animations.forEach((a) => a.stop());
  }, [bars, status]);

  const barColor =
    status === 'listening' ? BOT_THEME.emerald : BOT_THEME.violet;

  return (
    <View style={styles.waveBar} accessibilityLiveRegion="polite">
      <View style={styles.waveLeft}>
        <View style={styles.waveBarsRow}>
          {bars.map((val, idx) => (
            <Animated.View
              key={`wave-${idx}`}
              style={[
                styles.waveTick,
                {
                  backgroundColor: barColor,
                  transform: [{ scaleY: val }],
                },
              ]}
            />
          ))}
        </View>
        <View style={styles.waveTextWrap}>
          <Text style={styles.waveEyebrow}>
            {status === 'listening'
              ? 'ON-DEVICE VOICE • EN / HINGLISH'
              : 'PROCESSING SPEECH CONTEXT'}
          </Text>
          <Text style={styles.waveText} numberOfLines={2}>
            {status === 'listening'
              ? interimTranscript
                ? `"${interimTranscript}"`
                : 'Listening for your voice command...'
              : 'Matching safety intent & context...'}
          </Text>
        </View>
      </View>

      {status === 'listening' ? (
        <Pressable
          style={styles.waveCancelBtn}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel voice listening"
        >
          <Text style={styles.waveCancelText}>Cancel</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  waveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#071B2E',
    borderTopWidth: 1,
    borderTopColor: BOT_THEME.borderCyan,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  waveLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  waveBarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 24,
  },
  waveTick: {
    width: 3,
    height: 20,
    borderRadius: 2,
  },
  waveTextWrap: {
    flex: 1,
  },
  waveEyebrow: {
    color: BOT_THEME.cyan,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 1,
  },
  waveText: {
    color: BOT_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  waveCancelBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BOT_THEME.borderDanger,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
  },
  waveCancelText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '800',
  },
});

import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { BOT_THEME } from './bot/botTheme';

interface BotAvatarProps {
  size?: number;
  isSpeaking?: boolean;
  isListening?: boolean;
  isAlert?: boolean;
}

/**
 * Compact NoctOwl geometric emblem used inside message rows and inline headers.
 */
export function BotAvatar({
  size = 38,
  isSpeaking = false,
  isListening = false,
  isAlert = false,
}: BotAvatarProps): React.JSX.Element {
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const active = isListening || isSpeaking || isAlert;

  useEffect(() => {
    if (!active) {
      pulseAnim.setValue(1);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.08,
          duration: 600,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulseAnim]);

  const ringColor = isAlert
    ? BOT_THEME.crimson
    : isListening
      ? BOT_THEME.emerald
      : isSpeaking
        ? BOT_THEME.cyan
        : BOT_THEME.indigo;

  const eyeColor = isAlert
    ? '#DC2626'
    : isListening
      ? '#059669'
      : BOT_THEME.cyan;

  return (
    <Animated.View
      style={[
        styles.outerRing,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: ringColor,
          transform: [{ scale: pulseAnim }],
        },
      ]}
      accessibilityLabel="NoctOwl Bot avatar"
    >
      <View
        style={[
          styles.innerCircle,
          {
            width: size - 6,
            height: size - 6,
            borderRadius: (size - 6) / 2,
          },
        ]}
      >
        <View style={styles.eyesRow}>
          <View style={[styles.eye, { backgroundColor: eyeColor }]} />
          <View style={[styles.eye, { backgroundColor: eyeColor }]} />
        </View>
        <View style={styles.crestBar} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outerRing: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  innerCircle: {
    backgroundColor: '#F0F9FF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  eyesRow: {
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
  },
  eye: {
    width: 5,
    height: 4,
    borderRadius: 2,
  },
  crestBar: {
    width: 8,
    height: 2,
    borderRadius: 1,
    backgroundColor: BOT_THEME.indigo,
  },
});

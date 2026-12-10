import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  BOT_THEME,
  getAiStatePalette,
  type AiVisualState,
} from './botTheme';

interface SafetyAiOrbProps {
  aiState: AiVisualState;
  interimTranscript?: string;
  compact?: boolean;
  iconOnly?: boolean;
  hasActiveTrip: boolean;
  silentGuardianEnabled: boolean;
  onPressOrb: () => void;
}

/**
 * Signature animated AI Assistant Orb serving as the focal center of the
 * NoctOwl Personal Safety Command Center.
 */
export function SafetyAiOrb({
  aiState,
  interimTranscript,
  compact = false,
  iconOnly = false,
  hasActiveTrip,
  silentGuardianEnabled,
  onPressOrb,
}: SafetyAiOrbProps): React.JSX.Element {
  const palette = getAiStatePalette(aiState);

  const breatheAnim = useRef(new Animated.Value(1)).current;
  const rippleScaleAnim = useRef(new Animated.Value(0.88)).current;
  const rippleOpacityAnim = useRef(new Animated.Value(0.5)).current;
  const orbitRotateAnim = useRef(new Animated.Value(0)).current;
  const eqAnims = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.75),
    new Animated.Value(0.5),
    new Animated.Value(0.85),
    new Animated.Value(0.4),
  ]).current;

  useEffect(() => {
    const duration =
      aiState === 'urgent'
        ? 520
        : aiState === 'listening'
          ? 650
          : aiState === 'thinking'
            ? 750
            : aiState === 'speaking'
              ? 600
              : 2200;

    const scaleTarget =
      aiState === 'idle' ? 1.04 : aiState === 'urgent' ? 1.11 : 1.08;

    const breatheLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(breatheAnim, {
          toValue: scaleTarget,
          duration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(breatheAnim, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );

    const orbitDuration =
      aiState === 'thinking' ? 2800 : aiState === 'listening' ? 4200 : 9000;
    orbitRotateAnim.setValue(0);
    const orbitLoop = Animated.loop(
      Animated.timing(orbitRotateAnim, {
        toValue: 1,
        duration: orbitDuration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );

    breatheLoop.start();
    orbitLoop.start();

    let rippleLoop: Animated.CompositeAnimation | null = null;
    if (aiState !== 'idle') {
      rippleScaleAnim.setValue(0.88);
      rippleOpacityAnim.setValue(0.65);
      rippleLoop = Animated.loop(
        Animated.parallel([
          Animated.timing(rippleScaleAnim, {
            toValue: 1.32,
            duration: aiState === 'urgent' ? 900 : 1250,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(rippleOpacityAnim, {
            toValue: 0,
            duration: aiState === 'urgent' ? 900 : 1250,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      rippleLoop.start();
    } else {
      rippleScaleAnim.setValue(1);
      rippleOpacityAnim.setValue(0.18);
    }

    const eqLoops: Animated.CompositeAnimation[] = [];
    if (
      aiState === 'listening' ||
      aiState === 'speaking' ||
      aiState === 'thinking'
    ) {
      eqAnims.forEach((bar, index) => {
        const anim = Animated.loop(
          Animated.sequence([
            Animated.timing(bar, {
              toValue: 1,
              duration: 210 + index * 55,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(bar, {
              toValue: 0.28,
              duration: 210 + index * 55,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
        );
        anim.start();
        eqLoops.push(anim);
      });
    } else {
      eqAnims.forEach((bar, idx) =>
        bar.setValue(idx === 2 ? 0.52 : idx === 1 || idx === 3 ? 0.38 : 0.24),
      );
    }

    return () => {
      breatheLoop.stop();
      orbitLoop.stop();
      rippleLoop?.stop();
      eqLoops.forEach((a) => a.stop());
    };
  }, [
    aiState,
    breatheAnim,
    eqAnims,
    orbitRotateAnim,
    rippleOpacityAnim,
    rippleScaleAnim,
  ]);

  const orbitDeg = orbitRotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const orbOuterSize = iconOnly ? 40 : compact ? 58 : 84;
  const orbCoreSize = iconOnly ? 30 : compact ? 42 : 58;

  if (iconOnly) {
    return (
      <Pressable
        onPress={onPressOrb}
        style={({ pressed }) => [
          styles.orbTouchArea,
          {
            width: orbOuterSize + 4,
            height: orbOuterSize + 4,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Activate NoctOwl AI voice assistant"
      >
        <Animated.View
          style={[
            styles.orbitalRing,
            {
              width: orbOuterSize,
              height: orbOuterSize,
              borderRadius: orbOuterSize / 2,
              borderColor: `${palette.primary}66`,
              transform: [{ rotate: orbitDeg }],
            },
          ]}
        >
          <View
            style={[
              styles.orbitNodePrimary,
              {
                width: 5,
                height: 5,
                borderRadius: 2.5,
                top: -2.5,
                backgroundColor: palette.primary,
              },
            ]}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.coreSphere,
            {
              width: orbCoreSize,
              height: orbCoreSize,
              borderRadius: orbCoreSize / 2,
              borderColor: palette.primary,
              transform: [{ scale: breatheAnim }],
            },
          ]}
        >
          <View style={[styles.visorEyesRow, { gap: 5 }]}>
            <View
              style={[
                styles.visorEyeCompact,
                { backgroundColor: palette.primary, borderRadius: 2 },
              ]}
            />
            <View
              style={[
                styles.visorEyeCompact,
                { backgroundColor: palette.secondary, borderRadius: 2 },
              ]}
            />
          </View>
        </Animated.View>
      </Pressable>
    );
  }

  return (
    <View
      style={[
        styles.heroShell,
        compact ? styles.heroShellCompact : null,
        { borderColor: `${palette.primary}44` },
      ]}
    >
      {/* Top specular accent bar */}
      <View
        style={[
          styles.topSpecularLine,
          { backgroundColor: palette.primary },
        ]}
      />

      <View style={styles.heroRow}>
        {/* Animated AI Orb Focal Element */}
        <Pressable
          onPress={onPressOrb}
          style={({ pressed }) => [
            styles.orbTouchArea,
            {
              width: orbOuterSize + 10,
              height: orbOuterSize + 10,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            aiState === 'listening'
              ? 'Stop voice listening'
              : aiState === 'speaking'
                ? 'Interrupt voice playback'
                : 'Activate NoctOwl AI voice assistant'
          }
        >
          {/* Expanding pulse wave */}
          <Animated.View
            style={[
              styles.pulseWave,
              {
                width: orbOuterSize,
                height: orbOuterSize,
                borderRadius: orbOuterSize / 2,
                borderColor: palette.primary,
                backgroundColor: palette.glowBg,
                opacity: rippleOpacityAnim,
                transform: [{ scale: rippleScaleAnim }],
              },
            ]}
          />

          {/* Rotating telemetry orbital ring + dual nodes */}
          <Animated.View
            style={[
              styles.orbitalRing,
              {
                width: orbOuterSize,
                height: orbOuterSize,
                borderRadius: orbOuterSize / 2,
                borderColor: `${palette.secondary}55`,
                transform: [{ rotate: orbitDeg }],
              },
            ]}
          >
            <View
              style={[
                styles.orbitNodePrimary,
                { backgroundColor: palette.primary },
              ]}
            />
            <View
              style={[
                styles.orbitNodeSecondary,
                { backgroundColor: palette.secondary },
              ]}
            />
          </Animated.View>

          {/* Breathing Luminous Core */}
          <Animated.View
            style={[
              styles.coreHalo,
              {
                width: orbCoreSize + 10,
                height: orbCoreSize + 10,
                borderRadius: (orbCoreSize + 10) / 2,
                backgroundColor: palette.ringBg,
                borderColor: `${palette.primary}88`,
                transform: [{ scale: breatheAnim }],
              },
            ]}
          >
            <View
              style={[
                styles.coreSphere,
                {
                  width: orbCoreSize,
                  height: orbCoreSize,
                  borderRadius: orbCoreSize / 2,
                  borderColor: palette.primary,
                },
              ]}
            >
              {/* Owl-eye luminous visor */}
              <View style={styles.visorEyesRow}>
                <View
                  style={[
                    styles.visorEye,
                    compact ? styles.visorEyeCompact : null,
                    { backgroundColor: palette.primary },
                  ]}
                />
                <View
                  style={[
                    styles.visorEye,
                    compact ? styles.visorEyeCompact : null,
                    { backgroundColor: palette.secondary },
                  ]}
                />
              </View>

              {/* Dynamic equalizer wave bars */}
              <View
                style={[
                  styles.coreEqRow,
                  compact ? styles.coreEqRowCompact : null,
                ]}
              >
                {eqAnims.map((val, idx) => (
                  <Animated.View
                    key={`orb-eq-${idx}`}
                    style={[
                      styles.coreEqBar,
                      {
                        backgroundColor:
                          idx % 2 === 0 ? palette.primary : palette.secondary,
                        height: compact ? 8 : 13,
                        transform: [{ scaleY: val }],
                      },
                    ]}
                  />
                ))}
              </View>
            </View>
          </Animated.View>
        </Pressable>

        {/* Right Telemetry & State Narrative */}
        <View style={styles.heroInfo}>
          <View style={styles.statePillRow}>
            <View
              style={[
                styles.stateBadge,
                {
                  backgroundColor: palette.glowBg,
                  borderColor: `${palette.primary}66`,
                },
              ]}
            >
              <View
                style={[
                  styles.stateDot,
                  { backgroundColor: palette.primary },
                ]}
              />
              <Text
                style={[styles.stateBadgeText, { color: palette.primary }]}
                numberOfLines={1}
              >
                {palette.badgeLabel}
              </Text>
            </View>

            {silentGuardianEnabled ? (
              <View style={styles.armedMiniPill}>
                <Text style={styles.armedMiniText}>GUARDIAN</Text>
              </View>
            ) : null}
          </View>

          <Text
            style={[
              styles.heroHeadline,
              compact ? styles.heroHeadlineCompact : null,
            ]}
            numberOfLines={1}
          >
            {palette.headline}
          </Text>

          <Text style={styles.heroSub} numberOfLines={compact ? 1 : 2}>
            {aiState === 'listening' && interimTranscript
              ? `"${interimTranscript}"`
              : palette.hint}
          </Text>

          {!compact ? (
            <View style={styles.orbActionHintRow}>
              <Text style={styles.orbMetaText} numberOfLines={1}>
                {hasActiveTrip ? 'Live Trip Shield' : 'Local AI Ready'}
              </Text>
              <Pressable
                onPress={onPressOrb}
                hitSlop={8}
                style={[
                  styles.orbActionPill,
                  {
                    borderColor: `${palette.primary}66`,
                    backgroundColor: palette.glowBg,
                  },
                ]}
              >
                <Text style={[styles.orbActionCta, { color: palette.primary }]}>
                  {aiState === 'listening'
                    ? 'Stop Mic'
                    : aiState === 'speaking'
                      ? 'Interrupt'
                      : 'Tap to Speak'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroShell: {
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 18,
    backgroundColor: BOT_THEME.bgSurface,
    borderWidth: 1,
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  heroShellCompact: {
    marginTop: 6,
    marginBottom: 6,
    paddingVertical: 7,
    borderRadius: 14,
  },
  topSpecularLine: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 2,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    opacity: 0.75,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  orbTouchArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseWave: {
    position: 'absolute',
    borderWidth: 1.5,
  },
  orbitalRing: {
    position: 'absolute',
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbitNodePrimary: {
    position: 'absolute',
    top: -3.5,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  orbitNodeSecondary: {
    position: 'absolute',
    bottom: -3,
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  coreHalo: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coreSphere: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  visorEyesRow: {
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
  },
  visorEye: {
    width: 8,
    height: 5,
    borderRadius: 3,
  },
  visorEyeCompact: {
    width: 6,
    height: 4,
  },
  coreEqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 14,
  },
  coreEqRowCompact: {
    height: 9,
    gap: 2,
  },
  coreEqBar: {
    width: 2.5,
    borderRadius: 2,
  },
  heroInfo: {
    flex: 1,
    minWidth: 0,
  },
  statePillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  stateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  stateDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stateBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  armedMiniPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BOT_THEME.borderEmerald,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  armedMiniText: {
    color: '#047857',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  heroHeadline: {
    color: BOT_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 5,
    letterSpacing: 0.1,
  },
  heroHeadlineCompact: {
    fontSize: 14,
    marginTop: 3,
  },
  heroSub: {
    color: BOT_THEME.textSecondary,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  orbActionHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 7,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: BOT_THEME.borderSubtle,
  },
  orbMetaText: {
    flex: 1,
    color: BOT_THEME.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  orbActionPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  orbActionCta: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
});

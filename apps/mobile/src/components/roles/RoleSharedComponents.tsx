import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NOCTOWL_THEME } from '../../theme/noctowlTheme';

export type BadgeTone = 'sky' | 'emerald' | 'amber' | 'crimson' | 'neutral';

const TONE_MAP: Record<
  BadgeTone,
  { bg: string; border: string; text: string }
> = {
  sky: {
    bg: NOCTOWL_THEME.skyTint,
    border: 'rgba(56, 189, 248, 0.45)',
    text: '#7DD3FC',
  },
  emerald: {
    bg: NOCTOWL_THEME.emeraldTint,
    border: 'rgba(16, 185, 129, 0.45)',
    text: '#6EE7B7',
  },
  amber: {
    bg: NOCTOWL_THEME.amberTint,
    border: 'rgba(245, 158, 11, 0.45)',
    text: '#FCD34D',
  },
  crimson: {
    bg: NOCTOWL_THEME.crimsonTint,
    border: 'rgba(239, 68, 68, 0.45)',
    text: '#FCA5A5',
  },
  neutral: {
    bg: 'rgba(148, 163, 184, 0.12)',
    border: NOCTOWL_THEME.borderSubtle,
    text: NOCTOWL_THEME.textSecondary,
  },
};

export function RoleStatusPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: BadgeTone;
}): React.JSX.Element {
  const palette = TONE_MAP[tone];
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <Text style={[styles.pillText, { color: palette.text }]}>{label}</Text>
    </View>
  );
}

/**
 * Clean geometric vector badge drawn with React Native views (no emoji glyphs).
 */
export function RoleGeometricMark({
  kind,
  accent,
}: {
  kind: 'DRIVER' | 'HEALTHCARE' | 'COMMUTER';
  accent: string;
}): React.JSX.Element {
  return (
    <View style={[styles.markBox, { borderColor: accent }]}>
      {kind === 'DRIVER' && (
        <View style={[styles.driverWheel, { borderColor: accent }]}>
          <View style={[styles.driverHub, { backgroundColor: accent }]} />
        </View>
      )}
      {kind === 'HEALTHCARE' && (
        <View style={styles.crossWrap}>
          <View style={[styles.crossVert, { backgroundColor: accent }]} />
          <View style={[styles.crossHoriz, { backgroundColor: accent }]} />
        </View>
      )}
      {kind === 'COMMUTER' && (
        <View style={styles.chainWrap}>
          <View style={[styles.chainNode, { backgroundColor: accent }]} />
          <View style={[styles.chainLink, { backgroundColor: accent }]} />
          <View style={[styles.chainNode, { backgroundColor: accent }]} />
        </View>
      )}
    </View>
  );
}

export function RoleSurfaceCard({
  title,
  subtitle,
  badge,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleWrap}>
          <Text style={styles.cardTitle}>{title}</Text>
          {subtitle ? <Text style={styles.cardSubtitle}>{subtitle}</Text> : null}
        </View>
        {badge}
      </View>
      {children}
    </View>
  );
}

export function RoleFeedbackBanner({
  tone,
  message,
  onRetry,
  retryLabel = 'Retry',
}: {
  tone: 'error' | 'success' | 'info';
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}): React.JSX.Element {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [message, opacity]);

  const palette =
    tone === 'error'
      ? TONE_MAP.crimson
      : tone === 'success'
        ? TONE_MAP.emerald
        : TONE_MAP.sky;

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          opacity,
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <Text style={[styles.bannerText, { color: palette.text }]}>{message}</Text>
      {onRetry ? (
        <Pressable
          style={[styles.bannerAction, { borderColor: palette.border }]}
          onPress={onRetry}
          accessibilityRole="button"
        >
          <Text style={[styles.bannerActionText, { color: palette.text }]}>
            {retryLabel}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

export function RoleEmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.emptyBox}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDesc}>{description}</Text>
      {actionLabel && onAction ? (
        <Pressable
          style={styles.emptyBtn}
          onPress={onAction}
          accessibilityRole="button"
        >
          <Text style={styles.emptyBtnText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function RoleSkeletonPanel(): React.JSX.Element {
  return (
    <View style={styles.skeletonWrap} accessibilityLabel="Loading role module">
      <View style={[styles.skeletonBlock, { width: '58%', height: 18 }]} />
      <View style={[styles.skeletonBlock, { width: '92%', height: 14 }]} />
      <View style={[styles.skeletonCard]} />
      <View style={[styles.skeletonCard, { height: 112 }]} />
    </View>
  );
}

export function RoleActionButton({
  label,
  onPress,
  tone = 'primary',
  disabled = false,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'secondary' | 'danger' | 'emerald' | 'amber';
  disabled?: boolean;
  accessibilityHint?: string;
}): React.JSX.Element {
  const bg =
    tone === 'primary'
      ? NOCTOWL_THEME.accentSky
      : tone === 'danger'
        ? NOCTOWL_THEME.crimson
        : tone === 'emerald'
          ? NOCTOWL_THEME.emerald
          : tone === 'amber'
            ? NOCTOWL_THEME.amber
            : NOCTOWL_THEME.bgCardElevated;
  const textColor =
    tone === 'primary' || tone === 'emerald' || tone === 'amber'
      ? '#040814'
      : NOCTOWL_THEME.textPrimary;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.actionBtn,
        {
          backgroundColor: bg,
          borderColor:
            tone === 'secondary' ? NOCTOWL_THEME.borderSubtle : 'transparent',
          opacity: disabled ? 0.5 : pressed ? 0.86 : 1,
        },
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
    >
      <Text style={[styles.actionBtnText, { color: textColor }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  markBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1.5,
    backgroundColor: NOCTOWL_THEME.bgCardElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverWheel: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverHub: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  crossWrap: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crossVert: {
    position: 'absolute',
    width: 4,
    height: 16,
    borderRadius: 2,
  },
  crossHoriz: {
    position: 'absolute',
    width: 16,
    height: 4,
    borderRadius: 2,
  },
  shieldOuter: {
    width: 16,
    height: 18,
    borderRadius: 5,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chainWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chainNode: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chainLink: {
    width: 8,
    height: 2,
  },
  card: {
    backgroundColor: NOCTOWL_THEME.bgCard,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  cardTitleWrap: {
    flex: 1,
    gap: 4,
  },
  cardTitle: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  cardSubtitle: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  banner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  bannerAction: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: 'center',
  },
  bannerActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyBox: {
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 12,
    padding: 16,
    gap: 8,
  },
  emptyTitle: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyDesc: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  emptyBtn: {
    alignSelf: 'flex-start',
    backgroundColor: NOCTOWL_THEME.bgCardElevated,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: 'center',
    marginTop: 4,
  },
  emptyBtnText: {
    color: NOCTOWL_THEME.accentSky,
    fontSize: 13,
    fontWeight: '700',
  },
  skeletonWrap: {
    gap: 12,
  },
  skeletonBlock: {
    backgroundColor: NOCTOWL_THEME.bgCardElevated,
    borderRadius: 8,
  },
  skeletonCard: {
    height: 148,
    backgroundColor: NOCTOWL_THEME.bgCard,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    borderRadius: 16,
  },
  actionBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});

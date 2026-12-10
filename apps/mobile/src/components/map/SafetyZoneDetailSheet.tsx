import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SafetyZoneFeatureDto } from '../../api/nightIntelligence';
import {
  getDataStateBadge,
  getMapOverlayTheme,
  getVerificationBadge,
  MapThemeMode,
} from '../nightMap/nightMapTheme';

interface Props {
  zone: SafetyZoneFeatureDto | null;
  mapTheme?: MapThemeMode;
  onClose: () => void;
}

function getZoneAccent(
  level: SafetyZoneFeatureDto['zoneLevel'],
  theme: ReturnType<typeof getMapOverlayTheme>,
): { label: string; color: string; bg: string } {
  const isLight = theme.mode === 'light';
  switch (level) {
    case 'HIGH_RISK':
      return {
        label: 'High-Risk Zone',
        color: theme.red,
        bg: isLight ? '#FEF2F2' : 'rgba(239, 68, 68, 0.18)',
      };
    case 'MODERATE_RISK':
      return {
        label: 'Moderate-Risk Zone',
        color: theme.amber,
        bg: isLight ? '#FFFBEB' : 'rgba(245, 158, 11, 0.18)',
      };
    case 'POSITIVE_INDICATOR':
      return {
        label: 'Positive Safety Indicator',
        color: theme.emerald,
        bg: isLight ? '#ECFDF5' : 'rgba(16, 185, 129, 0.18)',
      };
    default:
      return {
        label: 'Unknown Data Area',
        color: theme.textMuted,
        bg: theme.bgCardElevated,
      };
  }
}

export function SafetyZoneDetailSheet({
  zone,
  mapTheme = 'light',
  onClose,
}: Props): React.JSX.Element | null {
  const theme = getMapOverlayTheme(mapTheme);
  const insets = useSafeAreaInsets();
  if (!zone) return null;

  const zoneMeta = getZoneAccent(zone.zoneLevel, theme);
  const verification = getVerificationBadge(zone.verificationStatus, mapTheme);
  const dataBadge = getDataStateBadge(zone.dataState, mapTheme);

  return (
    <Modal
      visible={Boolean(zone)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.bgSurface,
              borderColor: theme.borderSubtle,
              paddingBottom: Math.max(20, insets.bottom + 12),
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <View style={[styles.levelPill, { backgroundColor: zoneMeta.bg }]}>
                <View style={[styles.levelDot, { backgroundColor: zoneMeta.color }]} />
                <Text style={[styles.levelText, { color: zoneMeta.color }]}>
                  {zoneMeta.label}
                </Text>
              </View>
              <Text style={[styles.title, { color: theme.textPrimary }]}>
                {zone.name}
              </Text>
            </View>
            <Pressable
              style={[styles.closeBtn, { backgroundColor: theme.bgCardElevated }]}
              onPress={onClose}
              accessibilityRole="button"
            >
              <Text style={[styles.closeText, { color: theme.textPrimary }]}>
                Close
              </Text>
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.badgeRow}>
              <View style={[styles.badge, { backgroundColor: verification.bg }]}>
                <Text style={[styles.badgeText, { color: verification.fg }]}>
                  {verification.label}
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: dataBadge.bg }]}>
                <Text style={[styles.badgeText, { color: dataBadge.fg }]}>
                  {dataBadge.label}
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: theme.bgCardElevated }]}>
                <Text style={[styles.badgeText, { color: theme.textSecondary }]}>
                  Radius ~{zone.radiusMeters} m
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.bgCard,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                SAFETY ASSESSMENT
              </Text>
              <Text style={[styles.bodyText, { color: theme.textPrimary }]}>
                {zone.explanation}
              </Text>
            </View>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.bgCard,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                PROVENANCE &amp; METADATA
              </Text>
              <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                Severity: {zone.severity}
              </Text>
              <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                Source: {zone.source}
              </Text>
              <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                Precision: {zone.coordinatePrecision.replace(/_/g, ' ')}
              </Text>
              {zone.lightingStatus && (
                <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                  Lighting Indicator: {zone.lightingStatus}
                </Text>
              )}
              {typeof zone.accidentCount === 'number' && (
                <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                  Historical Incidents Recorded: {zone.accidentCount}
                </Text>
              )}
              {typeof zone.supportingCount === 'number' && (
                <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                  Supporting Records: {zone.supportingCount}
                </Text>
              )}
              <Text style={[styles.metaLine, { color: theme.textMuted }]}>
                Freshness: {zone.lastUpdatedAt.slice(0, 10)}
              </Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: '72%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94A3B8',
    alignSelf: 'center',
    marginBottom: 12,
    opacity: 0.45,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  levelPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 6,
  },
  levelDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  levelText: {
    fontSize: 11,
    fontWeight: '700',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  metaLine: {
    fontSize: 12,
    lineHeight: 18,
  },
});

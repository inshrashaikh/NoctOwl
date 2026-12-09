import React from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { IntelligenceMarkerDto } from '../../api/nightIntelligence';
import {
  getDataStateBadge,
  getVerificationBadge,
  NIGHT_THEME,
} from './nightMapTheme';

interface Props {
  marker: IntelligenceMarkerDto | null;
  distanceMeters: number | null;
  onClose: () => void;
  onNavigateSafeRoute: (lat: number, lon: number, label: string) => void;
  onReportAtLocation: (lat: number, lon: number) => void;
  onFlagReport?: (reportId: string) => void;
}

export function MarkerDetailSheet({
  marker,
  distanceMeters,
  onClose,
  onNavigateSafeRoute,
  onReportAtLocation,
  onFlagReport,
}: Props): React.JSX.Element | null {
  if (!marker) return null;

  const stateBadge = getDataStateBadge(marker.dataState);
  const verBadge = getVerificationBadge(marker.verificationStatus);
  const isCommunityReport = marker.id.startsWith('report:');
  const rawReportId = isCommunityReport
    ? marker.id.replace('report:', '')
    : null;

  const openExternalDirections = async (): Promise<void> => {
    const label = encodeURIComponent(marker.name);
    const url =
      Platform.OS === 'android'
        ? `google.navigation:q=${marker.lat},${marker.lon}`
        : `https://maps.google.com/?daddr=${marker.lat},${marker.lon}&q=${label}`;
    const supported = await Linking.canOpenURL(url).catch(() => false);
    if (supported) {
      await Linking.openURL(url);
    } else {
      await Linking.openURL(
        `https://www.openstreetmap.org/directions?to=${marker.lat}%2C${marker.lon}`,
      );
    }
  };

  return (
    <Modal
      visible={Boolean(marker)}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={styles.title}>{marker.name}</Text>
              <Text style={styles.category}>
                {marker.category.replace(/_/g, ' ')}
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.badgeRow}>
              <View style={[styles.badge, { backgroundColor: verBadge.bg }]}>
                <Text style={[styles.badgeText, { color: verBadge.fg }]}>
                  {verBadge.label}
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: stateBadge.bg }]}>
                <Text style={[styles.badgeText, { color: stateBadge.fg }]}>
                  {stateBadge.label}
                </Text>
              </View>
              {marker.isAssistancePartner && (
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: 'rgba(34, 211, 238, 0.22)' },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: '#22D3EE' }]}>
                    ASSISTANCE PARTNER
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.detailGrid}>
              <DetailRow
                label="Coordinates"
                value={`${marker.lat.toFixed(6)}, ${marker.lon.toFixed(6)} (${marker.coordinatePrecision})`}
              />
              {distanceMeters !== null && (
                <DetailRow
                  label="Distance"
                  value={
                    distanceMeters < 1000
                      ? `${distanceMeters} m away`
                      : `${(distanceMeters / 1000).toFixed(2)} km away`
                  }
                />
              )}
              <DetailRow
                label="Data Source"
                value={`${marker.source} (${marker.license})`}
              />
              <DetailRow
                label="Last Updated"
                value={new Date(marker.lastUpdatedAt).toLocaleString()}
              />
              <DetailRow
                label="Opening Hours"
                value={
                  marker.openingHours
                    ? `${marker.openingHours}${
                        marker.isOpenNow === true
                          ? ' (Open now)'
                          : marker.isOpenNow === false
                            ? ' (Currently closed)'
                            : ''
                      }`
                    : 'Not verified / unavailable'
                }
              />
              <DetailRow
                label="Confidence"
                value={
                  marker.confidence !== null
                    ? `${Math.round(marker.confidence * 100)}%`
                    : 'Not scored'
                }
              />
            </View>

            {marker.description ? (
              <View style={styles.noteBox}>
                <Text style={styles.noteLabel}>Report Description</Text>
                <Text style={styles.noteText}>{marker.description}</Text>
              </View>
            ) : null}

            <View style={styles.noteBox}>
              <Text style={styles.noteLabel}>Coverage & Verification Note</Text>
              <Text style={styles.noteText}>{marker.coverageNote}</Text>
              {!marker.isAssistancePartner && !isCommunityReport && (
                <Text style={[styles.noteText, { color: '#FBBF24', marginTop: 4 }]}>
                  Note: Unless explicitly badged as a NoctOwl Assistance Partner,
                  commercial places have not agreed to provide emergency help.
                </Text>
              )}
            </View>

            <View style={styles.actions}>
              <Pressable
                style={styles.primaryBtn}
                onPress={() =>
                  onNavigateSafeRoute(marker.lat, marker.lon, marker.name)
                }
              >
                <Text style={styles.primaryBtnText}>
                  Navigate (Safe Route)
                </Text>
              </Pressable>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => void openExternalDirections()}
              >
                <Text style={styles.secondaryBtnText}>Open Directions</Text>
              </Pressable>
            </View>

            <View style={[styles.actions, { marginTop: 8 }]}>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => onReportAtLocation(marker.lat, marker.lon)}
              >
                <Text style={styles.secondaryBtnText}>
                  Report Concern Here
                </Text>
              </Pressable>
              {rawReportId && onFlagReport && (
                <Pressable
                  style={styles.dangerOutlineBtn}
                  onPress={() => onFlagReport(rawReportId)}
                >
                  <Text style={styles.dangerOutlineText}>Flag Inaccurate</Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.JSX.Element {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: NIGHT_THEME.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    maxHeight: '78%',
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  title: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  category: {
    color: NIGHT_THEME.accentSky,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  closeBtn: {
    backgroundColor: NIGHT_THEME.bgCard,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  closeText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  badge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  detailGrid: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
    gap: 8,
  },
  row: {
    gap: 2,
  },
  rowLabel: {
    color: NIGHT_THEME.textMuted,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  rowValue: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 13,
  },
  noteBox: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  noteLabel: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  noteText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: NIGHT_THEME.accentSky,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: NIGHT_THEME.bgDeep,
    fontWeight: '700',
    fontSize: 13,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: NIGHT_THEME.bgCardElevated,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
  },
  secondaryBtnText: {
    color: NIGHT_THEME.textPrimary,
    fontWeight: '600',
    fontSize: 13,
  },
  dangerOutlineBtn: {
    flex: 1,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  dangerOutlineText: {
    color: '#FCA5A5',
    fontWeight: '700',
    fontSize: 13,
  },
});

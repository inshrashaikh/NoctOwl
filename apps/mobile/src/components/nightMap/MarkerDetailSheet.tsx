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
  getMapOverlayTheme,
  getVerificationBadge,
  MapThemeMode,
} from './nightMapTheme';

interface Props {
  marker: IntelligenceMarkerDto | null;
  distanceMeters: number | null;
  mapTheme?: MapThemeMode;
  onClose: () => void;
  onNavigateSafeRoute: (lat: number, lon: number, label: string) => void;
  onReportAtLocation?: (lat: number, lon: number) => void;
  onFlagReport?: (reportId: string) => void;
}

export function MarkerDetailSheet({
  marker,
  distanceMeters,
  mapTheme = 'light',
  onClose,
  onNavigateSafeRoute,
  onReportAtLocation,
  onFlagReport,
}: Props): React.JSX.Element | null {
  if (!marker) return null;

  const theme = getMapOverlayTheme(mapTheme);
  const stateBadge = getDataStateBadge(marker.dataState, mapTheme);
  const verBadge = getVerificationBadge(marker.verificationStatus, mapTheme);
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
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.bgSurface,
              borderColor: theme.borderSubtle,
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={[styles.title, { color: theme.textPrimary }]}>
                {marker.name}
              </Text>
              <Text style={[styles.category, { color: theme.textMuted }]}>
                {marker.category.replace(/_/g, ' ')}
                {distanceMeters !== null
                  ? ` · ${
                      distanceMeters < 1000
                        ? `${distanceMeters} m away`
                        : `${(distanceMeters / 1000).toFixed(2)} km away`
                    }`
                  : ''}
              </Text>
            </View>
            <Pressable
              style={[
                styles.closeBtn,
                {
                  backgroundColor: theme.bgCardElevated,
                  borderColor: theme.borderSubtle,
                },
              ]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close facility details"
            >
              <Text style={[styles.closeText, { color: theme.textPrimary }]}>
                Close
              </Text>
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
                    { backgroundColor: 'rgba(8, 145, 178, 0.16)' },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: theme.accentCyan }]}>
                    ASSISTANCE PARTNER
                  </Text>
                </View>
              )}
            </View>

            <View
              style={[
                styles.detailGrid,
                {
                  backgroundColor: theme.bgCardElevated,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              {marker.address ? (
                <DetailRow
                  label="Address"
                  value={marker.address}
                  textColor={theme.textPrimary}
                  labelColor={theme.textMuted}
                />
              ) : null}
              {marker.phone ? (
                <DetailRow
                  label="Phone"
                  value={marker.phone}
                  textColor={theme.textPrimary}
                  labelColor={theme.textMuted}
                />
              ) : null}
              <DetailRow
                label="Coordinates"
                value={`${marker.lat.toFixed(5)}, ${marker.lon.toFixed(5)} (${marker.coordinatePrecision})`}
                textColor={theme.textPrimary}
                labelColor={theme.textMuted}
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
                textColor={theme.textPrimary}
                labelColor={theme.textMuted}
              />
              <DetailRow
                label="Data Source"
                value={`${marker.source} (${marker.license})`}
                textColor={theme.textPrimary}
                labelColor={theme.textMuted}
              />
              <DetailRow
                label="Freshness"
                value={new Date(marker.lastUpdatedAt).toLocaleString()}
                textColor={theme.textPrimary}
                labelColor={theme.textMuted}
              />
              <DetailRow
                label="Confidence"
                value={
                  marker.confidence !== null
                    ? `${Math.round(marker.confidence * 100)}%`
                    : 'Not scored'
                }
                textColor={theme.textPrimary}
                labelColor={theme.textMuted}
              />
            </View>

            {marker.description ? (
              <View
                style={[
                  styles.noteBox,
                  {
                    backgroundColor: theme.bgCardElevated,
                    borderColor: theme.borderSubtle,
                  },
                ]}
              >
                <Text style={[styles.noteLabel, { color: theme.accentPrimary }]}>
                  Details
                </Text>
                <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                  {marker.description}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.noteBox,
                {
                  backgroundColor: theme.bgCardElevated,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              <Text style={[styles.noteLabel, { color: theme.accentPrimary }]}>
                Verification &amp; Context
              </Text>
              <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                {marker.coverageNote}
              </Text>
              {!marker.isAssistancePartner && !isCommunityReport && (
                <Text
                  style={[
                    styles.noteText,
                    { color: theme.amber, marginTop: 4 },
                  ]}
                >
                  Unless badged as a NoctOwl Assistance Partner, commercial places
                  are shown for visibility/reference only.
                </Text>
              )}
            </View>

            <View style={styles.actions}>
              <Pressable
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.accentPrimary },
                ]}
                onPress={() =>
                  onNavigateSafeRoute(marker.lat, marker.lon, marker.name)
                }
              >
                <Text style={[styles.primaryBtnText, { color: theme.onPrimary }]}>
                  Navigate (Safe Route)
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: theme.bgCardElevated,
                    borderColor: theme.borderStrong,
                  },
                ]}
                onPress={() => void openExternalDirections()}
              >
                <Text
                  style={[styles.secondaryBtnText, { color: theme.textPrimary }]}
                >
                  External Maps
                </Text>
              </Pressable>
            </View>

            {(onReportAtLocation || (rawReportId && onFlagReport)) && (
              <View style={[styles.actions, { marginTop: 8 }]}>
                {onReportAtLocation && (
                  <Pressable
                    style={[
                      styles.secondaryBtn,
                      {
                        backgroundColor: theme.bgCardElevated,
                        borderColor: theme.borderStrong,
                      },
                    ]}
                    onPress={() => onReportAtLocation(marker.lat, marker.lon)}
                  >
                    <Text
                      style={[
                        styles.secondaryBtnText,
                        { color: theme.textPrimary },
                      ]}
                    >
                      Report Concern Here
                    </Text>
                  </Pressable>
                )}
                {rawReportId && onFlagReport && (
                  <Pressable
                    style={[
                      styles.dangerOutlineBtn,
                      { borderColor: theme.red },
                    ]}
                    onPress={() => onFlagReport(rawReportId)}
                  >
                    <Text style={[styles.dangerOutlineText, { color: theme.red }]}>
                      Flag Inaccurate
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function DetailRow({
  label,
  value,
  textColor,
  labelColor,
}: {
  label: string;
  value: string;
  textColor: string;
  labelColor: string;
}): React.JSX.Element {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: labelColor }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: textColor }]}>{value}</Text>
    </View>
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
    maxHeight: '80%',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 22,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94A3B8',
    alignSelf: 'center',
    marginBottom: 10,
    opacity: 0.45,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  category: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
    textTransform: 'capitalize',
  },
  closeBtn: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  detailGrid: {
    borderRadius: 14,
    padding: 12,
    gap: 8,
    marginBottom: 12,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowLabel: {
    fontSize: 12,
    width: 100,
  },
  rowValue: {
    fontSize: 12,
    flex: 1,
    textAlign: 'right',
    fontWeight: '500',
  },
  noteBox: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
  },
  noteLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  noteText: {
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    minHeight: 46,
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontWeight: '700',
    fontSize: 13,
  },
  secondaryBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    minHeight: 46,
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontWeight: '600',
    fontSize: 13,
  },
  dangerOutlineBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    minHeight: 46,
    justifyContent: 'center',
  },
  dangerOutlineText: {
    fontWeight: '700',
    fontSize: 13,
  },
});

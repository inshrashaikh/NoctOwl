import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CollectiveCorridorMemoryResponse,
  NightIntelligenceInsightsDto,
  TimePresetFilter,
} from '../../api/nightIntelligence';
import { NIGHT_THEME } from './nightMapTheme';

interface Props {
  visible: boolean;
  loading: boolean;
  insights: NightIntelligenceInsightsDto | null;
  collectiveMemory?: CollectiveCorridorMemoryResponse | null;
  activeTimePreset: TimePresetFilter;
  onChangeTimePreset: (preset: TimePresetFilter) => void;
  onFocusLocation: (lat: number, lon: number) => void;
  onClose: () => void;
}

const TIMELINE_OPTIONS: Array<{ key: TimePresetFilter; label: string }> = [
  { key: 'LAST_24H', label: '24H' },
  { key: 'LAST_7D', label: '7D' },
  { key: 'LAST_30D', label: '30D' },
];

export function NightInsightsSheet({
  visible,
  loading,
  insights,
  collectiveMemory,
  activeTimePreset,
  onChangeTimePreset,
  onFocusLocation,
  onClose,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const maxHourTrips = Math.max(
    1,
    ...(insights?.activityByHour.map((b) => b.aggregatedTrips ?? 0) ?? [1]),
  );
  const maxCategoryCount = Math.max(
    1,
    ...(insights?.incidentTrendsByCategory.map((c) => c.count) ?? [1]),
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(20, insets.bottom + 12) },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={styles.title}>Night Map Insights</Text>
              <Text style={styles.subtitle}>
                Linked to active map filters • Aggregated k&gt;=5
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          <View style={styles.timelineRow}>
            <Text style={styles.timelineLabel}>Timeline:</Text>
            {TIMELINE_OPTIONS.map((opt) => {
              const selected = activeTimePreset === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  style={[
                    styles.timelineBtn,
                    selected && styles.timelineBtnActive,
                  ]}
                  onPress={() => onChangeTimePreset(opt.key)}
                >
                  <Text
                    style={[
                      styles.timelineBtnText,
                      selected && styles.timelineBtnTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={NIGHT_THEME.accentSky} />
              <Text style={styles.muted}>Aggregating area insights...</Text>
            </View>
          ) : !insights ? (
            <View style={styles.centerBox}>
              <Text style={styles.muted}>
                Insights unavailable while offline without cached data.
              </Text>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Collective Route Intelligence */}
              {collectiveMemory && (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>
                    Collective Route Intelligence ({collectiveMemory.timeWindow.replace(/_/g, ' ')})
                  </Text>
                  <Text style={styles.helperText}>
                    {collectiveMemory.disclaimer}
                  </Text>
                  {!collectiveMemory.available ? (
                    <Text style={[styles.bodyText, { marginTop: 6 }]}>
                      {collectiveMemory.insufficientEvidenceMessage ??
                        `Insufficient community route evidence (k < ${collectiveMemory.minimumThreshold} privacy threshold).`}
                    </Text>
                  ) : (
                    collectiveMemory.segments.slice(0, 5).map((seg) => (
                      <Pressable
                        key={`${seg.segmentKey}-${seg.timeWindow}`}
                        style={styles.locRow}
                        onPress={() =>
                          onFocusLocation(seg.centerLat, seg.centerLon)
                        }
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.listTitle}>
                            {seg.segmentName} • {seg.distinctUsersBucket} contributors
                          </Text>
                          <Text style={styles.helperText}>
                            {seg.freshnessLabel} · Score {seg.weightedEvidenceScore} · Usage does not imply safety
                          </Text>
                        </View>
                        <Text style={styles.focusLink}>Locate</Text>
                      </Pressable>
                    ))
                  )}
                </View>
              )}

              {/* Historical Comparison */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Historical Comparison</Text>
                <Text style={styles.bodyText}>
                  {insights.historicalComparison.note}
                </Text>
                {insights.historicalComparison.available &&
                  insights.historicalComparison.deltaPercent !== null && (
                    <Text style={styles.deltaText}>
                      Window Delta:{' '}
                      {insights.historicalComparison.deltaPercent >= 0 ? '+' : ''}
                      {insights.historicalComparison.deltaPercent}%
                    </Text>
                  )}
              </View>

              {/* Activity by Hour */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  Activity Density by Hour (IST)
                </Text>
                <Text style={styles.helperText}>
                  Hours with fewer than {insights.minimumAggregationThreshold}{' '}
                  distinct users are suppressed for privacy.
                </Text>
                <View style={styles.barChartRow}>
                  {insights.activityByHour.map((bucket) => {
                    const heightPct = bucket.aggregatedTrips
                      ? Math.max(12, (bucket.aggregatedTrips / maxHourTrips) * 60)
                      : bucket.suppressedForPrivacy
                        ? 10
                        : 4;
                    return (
                      <View key={bucket.hour} style={styles.barCol}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: heightPct,
                              backgroundColor: bucket.aggregatedTrips
                                ? NIGHT_THEME.accentCyan
                                : bucket.suppressedForPrivacy
                                  ? 'rgba(245, 158, 11, 0.45)'
                                  : '#CBD5E1',
                            },
                          ]}
                        />
                        {bucket.hour % 6 === 0 && (
                          <Text style={styles.barAxisLabel}>{bucket.hour}</Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>

              {/* Incident Trends by Category */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  Incident Trends by Category
                </Text>
                {insights.incidentTrendsByCategory.length === 0 ? (
                  <Text style={styles.muted}>
                    No reported incidents inside the selected window and area.
                  </Text>
                ) : (
                  insights.incidentTrendsByCategory.map((item) => (
                    <View key={item.category} style={styles.trendRow}>
                      <View style={styles.trendTop}>
                        <Text style={styles.trendLabel}>
                          {item.category.replace(/_/g, ' ')}
                        </Text>
                        <Text style={styles.trendValue}>
                          {item.count} ({item.verifiedCount} verified)
                        </Text>
                      </View>
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            {
                              width: `${Math.round((item.count / maxCategoryCount) * 100)}%`,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* Infrastructure Coverage */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Infrastructure Coverage</Text>
                {insights.infrastructureCoverage.length === 0 ? (
                  <Text style={styles.muted}>
                    No cached OSM infrastructure inside current viewport.
                  </Text>
                ) : (
                  insights.infrastructureCoverage.map((infra) => (
                    <View key={infra.category} style={styles.listRow}>
                      <Text style={styles.listTitle}>
                        {infra.category.replace(/_/g, ' ')}
                      </Text>
                      <Text style={styles.listCount}>
                        {infra.verifiedCount}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              {/* Most Frequently Reported Locations */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  Most Frequently Reported Locations
                </Text>
                {insights.topReportedLocations.length === 0 ? (
                  <Text style={styles.muted}>
                    No clustered report locations in this area.
                  </Text>
                ) : (
                  insights.topReportedLocations.map((loc) => (
                    <Pressable
                      key={loc.gridCellId}
                      style={styles.locRow}
                      onPress={() =>
                        onFocusLocation(loc.centerLat, loc.centerLon)
                      }
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.listTitle}>
                          {loc.topCategory.replace(/_/g, ' ')} •{' '}
                          {loc.centerLat.toFixed(4)}, {loc.centerLon.toFixed(4)}
                        </Text>
                        <Text style={styles.helperText}>
                          {loc.verificationSummary}
                        </Text>
                      </View>
                      <Text style={styles.focusLink}>Focus</Text>
                    </Pressable>
                  ))
                )}
              </View>

              {/* Top Recurring Road Hazards */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Top Recurring Road Hazards</Text>
                {insights.topRecurringHazards.map((hz) => (
                  <Pressable
                    key={hz.id}
                    style={styles.locRow}
                    onPress={() => onFocusLocation(hz.lat, hz.lon)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.listTitle}>{hz.name}</Text>
                      <Text style={styles.helperText}>
                        {hz.count} incident(s) • {hz.source}
                      </Text>
                    </View>
                    <Text style={styles.focusLink}>Locate</Text>
                  </Pressable>
                ))}
              </View>

              {/* Areas with Insufficient Data */}
              <View style={[styles.card, { marginBottom: 24 }]}>
                <Text style={styles.cardTitle}>
                  Areas with Insufficient Data
                </Text>
                {insights.insufficientDataAreas.map((gap) => (
                  <View key={gap.id} style={styles.gapRow}>
                    <Text style={styles.gapTitle}>{gap.area}</Text>
                    <Text style={styles.helperText}>{gap.gap}</Text>
                    <Text style={styles.gapImpact}>{gap.impact}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.74)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: NIGHT_THEME.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    maxHeight: '86%',
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    color: NIGHT_THEME.textMuted,
    fontSize: 12,
  },
  closeBtn: {
    backgroundColor: NIGHT_THEME.bgCard,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  closeText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  timelineLabel: {
    color: NIGHT_THEME.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  timelineBtn: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  timelineBtnActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    borderColor: NIGHT_THEME.accentSky,
  },
  timelineBtnText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  timelineBtnTextActive: {
    color: NIGHT_THEME.textPrimary,
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 32,
    gap: 8,
  },
  muted: {
    color: NIGHT_THEME.textMuted,
    fontSize: 12,
  },
  card: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  cardTitle: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  bodyText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  deltaText: {
    color: NIGHT_THEME.accentCyan,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 6,
  },
  helperText: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
  },
  barChartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 82,
    marginTop: 10,
    paddingTop: 6,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: 6,
    borderRadius: 3,
  },
  barAxisLabel: {
    color: NIGHT_THEME.textMuted,
    fontSize: 9,
    marginTop: 3,
  },
  trendRow: {
    marginTop: 8,
  },
  trendTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  trendLabel: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  trendValue: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    backgroundColor: NIGHT_THEME.amber,
    borderRadius: 3,
  },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.1)',
  },
  listTitle: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  listCount: {
    color: NIGHT_THEME.accentSky,
    fontSize: 12,
    fontWeight: '700',
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.1)',
  },
  focusLink: {
    color: NIGHT_THEME.accentSky,
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 10,
  },
  gapRow: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.1)',
  },
  gapTitle: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '700',
  },
  gapImpact: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
});

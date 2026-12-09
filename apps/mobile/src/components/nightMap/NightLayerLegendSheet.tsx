import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { NightIntelligenceResponseDto } from '../../api/nightIntelligence';
import {
  NIGHT_LAYER_META,
  NightLayerKey,
} from '../../utils/nightMapStyle';
import { getDataStateBadge, NIGHT_THEME } from './nightMapTheme';

interface Props {
  visible: boolean;
  enabledLayers: NightLayerKey[];
  intelligence: NightIntelligenceResponseDto | null;
  onToggleLayer: (layer: NightLayerKey) => void;
  onClose: () => void;
}

const ORDERED_LAYERS: NightLayerKey[] = [
  'NIGHT_ACTIVITY_HEATMAP',
  'INCIDENT_HEATMAP',
  'LIGHTING_COVERAGE',
  'SAFE_HAVEN_POINTS',
  'EMERGENCY_FACILITIES',
  'ROAD_HAZARD_MARKERS',
  'PUBLIC_TRANSPORT_POINTS',
  'COMMUNITY_REPORTS',
];

export function NightLayerLegendSheet({
  visible,
  enabledLayers,
  intelligence,
  onToggleLayer,
  onClose,
}: Props): React.JSX.Element {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Layers, Legends & Provenance</Text>
              <Text style={styles.subtitle}>
                Toggle overlays and inspect source confidence
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Done</Text>
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {intelligence?.epistemicBanner && (
              <View style={styles.noticeCard}>
                <Text style={styles.noticeTitle}>Data Integrity Policy</Text>
                <Text style={styles.noticeBody}>
                  {intelligence.epistemicBanner.densitySafetyNotice}
                </Text>
                <Text style={[styles.noticeBody, { marginTop: 4 }]}>
                  {intelligence.epistemicBanner.missingDataNotice}
                </Text>
              </View>
            )}

            <Text style={styles.sectionHeader}>MAP INTELLIGENCE LAYERS</Text>
            {ORDERED_LAYERS.map((layerKey) => {
              const meta = NIGHT_LAYER_META[layerKey];
              const enabled = enabledLayers.includes(layerKey);

              let layerStatus = 'AVAILABLE';
              let statusReason = meta.description;
              if (layerKey === 'NIGHT_ACTIVITY_HEATMAP' && intelligence) {
                layerStatus = intelligence.layers.nightActivityHeatmap.dataState;
                statusReason =
                  intelligence.layers.nightActivityHeatmap.availabilityReason;
              } else if (layerKey === 'INCIDENT_HEATMAP' && intelligence) {
                layerStatus = intelligence.layers.incidentHeatmap.dataState;
                statusReason =
                  intelligence.layers.incidentHeatmap.availabilityReason;
              } else if (layerKey === 'LIGHTING_COVERAGE' && intelligence) {
                layerStatus = intelligence.layers.lightingCoverage.dataState;
                statusReason =
                  intelligence.layers.lightingCoverage.proxyNotice;
              }

              const badge = getDataStateBadge(layerStatus);

              return (
                <View key={layerKey} style={styles.layerRow}>
                  <View
                    style={[
                      styles.glyphBadge,
                      {
                        backgroundColor: `${meta.color}26`,
                        borderColor: meta.borderColor,
                      },
                    ]}
                  >
                    <Text style={[styles.glyphText, { color: meta.borderColor }]}>
                      {meta.glyph}
                    </Text>
                  </View>
                  <View style={{ flex: 1, marginHorizontal: 10 }}>
                    <View style={styles.layerTitleRow}>
                      <Text style={styles.layerTitle}>{meta.label}</Text>
                      {layerStatus !== 'AVAILABLE' && (
                        <View
                          style={[
                            styles.statePill,
                            { backgroundColor: badge.bg },
                          ]}
                        >
                          <Text style={[styles.stateText, { color: badge.fg }]}>
                            {badge.label}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.layerDesc}>{statusReason}</Text>
                  </View>
                  <Switch
                    value={enabled}
                    onValueChange={() => onToggleLayer(layerKey)}
                    trackColor={{ false: '#334155', true: '#0284C7' }}
                    thumbColor={enabled ? '#38BDF8' : '#94A3B8'}
                  />
                </View>
              );
            })}

            {intelligence && intelligence.provenance.length > 0 && (
              <>
                <Text style={[styles.sectionHeader, { marginTop: 16 }]}>
                  DATA SOURCES & KNOWN GAPS
                </Text>
                {intelligence.provenance.map((item) => {
                  const badge = getDataStateBadge(item.dataState);
                  return (
                    <View key={item.code} style={styles.provCard}>
                      <View style={styles.layerTitleRow}>
                        <Text style={styles.provName}>{item.name}</Text>
                        <View
                          style={[
                            styles.statePill,
                            { backgroundColor: badge.bg },
                          ]}
                        >
                          <Text style={[styles.stateText, { color: badge.fg }]}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.provMeta}>
                        Source: {item.source} • License: {item.license}
                      </Text>
                      <Text style={styles.provMeta}>
                        Precision: {item.coordinatePrecision} • Confidence:{' '}
                        {Math.round(item.confidence * 100)}%
                      </Text>
                      <Text style={styles.provLimitation}>
                        {item.limitations}
                      </Text>
                    </View>
                  );
                })}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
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
    marginBottom: 12,
  },
  title: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    color: NIGHT_THEME.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    backgroundColor: NIGHT_THEME.accentSky,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  closeText: {
    color: NIGHT_THEME.bgDeep,
    fontWeight: '700',
    fontSize: 13,
  },
  noticeCard: {
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    padding: 12,
    marginBottom: 14,
  },
  noticeTitle: {
    color: NIGHT_THEME.accentSky,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  noticeBody: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 11,
    lineHeight: 16,
  },
  sectionHeader: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  layerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  glyphBadge: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphText: {
    fontSize: 10,
    fontWeight: '800',
  },
  layerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  layerTitle: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  layerDesc: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  statePill: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  stateText: {
    fontSize: 9,
    fontWeight: '800',
  },
  provCard: {
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  provName: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  provMeta: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 11,
    marginTop: 4,
  },
  provLimitation: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    marginTop: 4,
    lineHeight: 15,
  },
});

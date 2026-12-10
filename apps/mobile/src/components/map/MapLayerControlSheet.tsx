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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  MAP_LAYER_CONTROL_ITEMS,
  MapFilterSection,
  MapLayerCategoryKey,
  MapLayerPreferences,
} from '../../store/mapSettingsStore';
import {
  getMapOverlayTheme,
  MapThemeMode,
} from '../nightMap/nightMapTheme';

interface Props {
  visible: boolean;
  mapTheme: MapThemeMode;
  preferences: MapLayerPreferences;
  counts?: Partial<Record<MapLayerCategoryKey, number>>;
  onToggleCategory: (key: MapLayerCategoryKey) => void;
  onToggleMapTheme: () => void;
  onResetAll: () => void;
  onClearAll?: () => void;
  onClose: () => void;
}

const SECTION_META: Array<{ key: MapFilterSection; title: string }> = [
  { key: 'SAFETY', title: 'SAFETY ZONES & REPORTS' },
  { key: 'EMERGENCY', title: 'EMERGENCY FACILITIES' },
  { key: 'INFRASTRUCTURE', title: 'INFRASTRUCTURE & TRANSIT' },
  { key: 'DISPLAY', title: 'DISPLAY CONTROLS' },
];

export function MapLayerControlSheet({
  visible,
  mapTheme,
  preferences,
  counts,
  onToggleCategory,
  onToggleMapTheme,
  onResetAll,
  onClearAll,
  onClose,
}: Props): React.JSX.Element {
  const theme = getMapOverlayTheme(mapTheme);
  const insets = useSafeAreaInsets();
  const activeCount = MAP_LAYER_CONTROL_ITEMS.filter(
    (item) => preferences[item.key],
  ).length;

  return (
    <Modal
      visible={visible}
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
              paddingBottom: Math.max(20, insets.bottom + 12),
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={[styles.title, { color: theme.textPrimary }]}>
                Map Filters &amp; Layers
              </Text>
              <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                {activeCount} of {MAP_LAYER_CONTROL_ITEMS.length} active · saved across themes
              </Text>
            </View>
            <Pressable
              style={[
                styles.closeBtn,
                { backgroundColor: theme.accentPrimary },
              ]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close map filters sheet"
            >
              <Text style={[styles.closeText, { color: theme.onPrimary }]}>
                Done
              </Text>
            </Pressable>
          </View>

          <View style={styles.actionToolbar}>
            <Pressable
              style={[
                styles.toolbarBtn,
                {
                  borderColor: theme.borderSubtle,
                  backgroundColor: theme.bgCardElevated,
                },
              ]}
              onPress={onResetAll}
              accessibilityRole="button"
            >
              <Text style={[styles.toolbarBtnText, { color: theme.accentPrimary }]}>
                Reset Defaults
              </Text>
            </Pressable>
            {onClearAll && (
              <Pressable
                style={[
                  styles.toolbarBtn,
                  {
                    borderColor: theme.borderSubtle,
                    backgroundColor: theme.bgCardElevated,
                  },
                ]}
                onPress={onClearAll}
                accessibilityRole="button"
              >
                <Text style={[styles.toolbarBtnText, { color: theme.red }]}>
                  Clear Filters
                </Text>
              </Pressable>
            )}
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Theme Switch Row */}
            <View
              style={[
                styles.themeBox,
                {
                  backgroundColor: theme.bgCardElevated,
                  borderColor: theme.borderSubtle,
                },
              ]}
            >
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.rowTitle, { color: theme.textPrimary }]}>
                  Night Map Style
                </Text>
                <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                  {mapTheme === 'night'
                    ? 'Dark vector style active — route & filters preserved'
                    : 'Clean light daylight style active (Default)'}
                </Text>
              </View>
              <Switch
                value={mapTheme === 'night'}
                onValueChange={onToggleMapTheme}
                trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                thumbColor="#FFFFFF"
              />
            </View>

            {SECTION_META.map((sec) => {
              const items = MAP_LAYER_CONTROL_ITEMS.filter(
                (i) => i.section === sec.key,
              );
              return (
                <View key={sec.key} style={styles.sectionBlock}>
                  <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
                    {sec.title}
                  </Text>
                  {items.map((item) => {
                    const enabled = preferences[item.key];
                    const count = counts?.[item.key];
                    return (
                      <Pressable
                        key={item.key}
                        style={[
                          styles.row,
                          { borderBottomColor: theme.borderSubtle },
                        ]}
                        onPress={() => onToggleCategory(item.key)}
                      >
                        <View
                          style={[
                            styles.swatch,
                            {
                              backgroundColor: item.swatch,
                              opacity: enabled ? 1 : 0.3,
                            },
                          ]}
                        />
                        <View style={{ flex: 1, marginHorizontal: 12 }}>
                          <View style={styles.titleRow}>
                            <Text
                              style={[
                                styles.rowTitle,
                                { color: theme.textPrimary },
                              ]}
                            >
                              {item.label}
                            </Text>
                            {typeof count === 'number' && (
                              <View
                                style={[
                                  styles.countPill,
                                  { backgroundColor: theme.bgCardElevated },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.countText,
                                    { color: theme.textSecondary },
                                  ]}
                                >
                                  {count}
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text
                            style={[styles.rowSub, { color: theme.textMuted }]}
                          >
                            {item.subtitle}
                          </Text>
                        </View>
                        <Switch
                          value={enabled}
                          onValueChange={() => onToggleCategory(item.key)}
                          trackColor={{ false: '#CBD5E1', true: item.swatch }}
                          thumbColor="#FFFFFF"
                        />
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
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
    paddingBottom: 24,
    maxHeight: '82%',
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 40,
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  themeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  actionToolbar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  toolbarBtn: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionBlock: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  resetText: {
    fontSize: 12,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    minHeight: 56,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
    marginTop: 2,
  },
  countPill: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
  },
});

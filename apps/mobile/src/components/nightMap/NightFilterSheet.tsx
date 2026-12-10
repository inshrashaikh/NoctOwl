import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityLevelFilter,
  countActiveFilters,
  DEFAULT_NIGHT_FILTERS,
  FacilityCategoryCode,
  NightMapFilters,
  ReportCategoryCode,
  TimeOfDayFilter,
  TimePresetFilter,
  WorkforceContextCode,
} from '../../api/nightIntelligence';
import { NIGHT_THEME } from './nightMapTheme';

interface Props {
  visible: boolean;
  filters: NightMapFilters;
  onChange: (next: NightMapFilters) => void;
  onClose: () => void;
}

const TIME_PRESETS: Array<{ key: TimePresetFilter; label: string }> = [
  { key: 'LIVE', label: 'Live (1h*)' },
  { key: 'LAST_24H', label: 'Last 24h' },
  { key: 'LAST_7D', label: 'Last 7d' },
  { key: 'LAST_30D', label: 'Last 30d' },
  { key: 'CUSTOM', label: 'Custom' },
];

const TIME_OF_DAY: Array<{ key: TimeOfDayFilter; label: string }> = [
  { key: 'EVENING', label: 'Evening (17-21)' },
  { key: 'LATE_NIGHT', label: 'Late Night (22-01)' },
  { key: 'EARLY_MORNING', label: 'Early Morning (02-05)' },
];

const ACTIVITY_OPTIONS: Array<{ key: ActivityLevelFilter; label: string }> = [
  { key: 'HIGH', label: 'High Activity' },
  { key: 'MEDIUM', label: 'Medium Activity' },
  { key: 'LOW', label: 'Low Activity' },
  { key: 'CROWDED', label: 'Crowded Zones' },
  { key: 'ISOLATED', label: 'Isolated Areas' },
];

const INCIDENT_OPTIONS: Array<{ key: ReportCategoryCode; label: string }> = [
  { key: 'ROAD_ACCIDENT', label: 'Road Accidents' },
  { key: 'HARASSMENT', label: 'Harassment' },
  { key: 'THEFT_ROBBERY', label: 'Theft / Robbery' },
  { key: 'ROAD_OBSTRUCTION', label: 'Road Obstructions' },
  { key: 'VEHICLE_BREAKDOWN', label: 'Breakdowns' },
  { key: 'MEDICAL_EMERGENCY', label: 'Medical Emergency' },
  { key: 'POOR_LIGHTING', label: 'Poor Lighting' },
  { key: 'NEAR_MISS', label: 'Near Misses' },
];

const INFRA_OPTIONS: Array<{ key: FacilityCategoryCode; label: string }> = [
  { key: 'STREETLIGHT', label: 'Streetlights' },
  { key: 'HOSPITAL', label: 'Hospitals' },
  { key: 'POLICE_STATION', label: 'Police Stations' },
  { key: 'PHARMACY', label: 'Pharmacies' },
  { key: 'PETROL_PUMP', label: 'Petrol Pumps' },
  { key: 'BUSINESS_24_7', label: '24/7 Businesses' },
  { key: 'BUS_STOP', label: 'Bus Stops' },
  { key: 'RAILWAY_STATION', label: 'Railway Stations' },
  { key: 'PUBLIC_TOILET', label: 'Public Toilets' },
  { key: 'ROAD_HAZARD', label: 'Closures & Hazards' },
];

const WORKFORCE_OPTIONS: Array<{ key: WorkforceContextCode; label: string }> = [
  { key: 'DRIVER', label: 'Drivers' },
  { key: 'DELIVERY_PARTNER', label: 'Delivery Partners' },
  { key: 'HEALTHCARE', label: 'Healthcare Workers' },
  { key: 'NIGHT_SHIFT_WORKER', label: 'Night-Shift Employees' },
];

function toggleItem<T>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export function NightFilterSheet({
  visible,
  filters,
  onChange,
  onClose,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const activeCount = countActiveFilters(filters);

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
              <Text style={styles.title}>Night Intelligence Filters</Text>
              <Text style={styles.subtitle}>
                {activeCount} active filter{activeCount === 1 ? '' : 's'}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                style={styles.clearButton}
                onPress={() =>
                  onChange({
                    ...DEFAULT_NIGHT_FILTERS,
                    layers: filters.layers,
                  })
                }
              >
                <Text style={styles.clearText}>Clear All</Text>
              </Pressable>
              <Pressable style={styles.doneButton} onPress={onClose}>
                <Text style={styles.doneText}>Apply</Text>
              </Pressable>
            </View>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.sectionLabel}>TIME</Text>
            <View style={styles.chipRow}>
              {TIME_PRESETS.map((preset) => {
                const selected = filters.timePreset === preset.key;
                return (
                  <Pressable
                    key={preset.key}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() =>
                      onChange({ ...filters, timePreset: preset.key })
                    }
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.helperNote}>
              *Live reflects recent 1h telemetry where k&gt;=5 exists; municipal
              live crowd counts are unavailable.
            </Text>

            {filters.timePreset === 'CUSTOM' && (
              <View style={styles.customDateRow}>
                <TextInput
                  style={styles.dateInput}
                  value={filters.customFrom}
                  onChangeText={(v) => onChange({ ...filters, customFrom: v })}
                  placeholder="From YYYY-MM-DD"
                  placeholderTextColor={NIGHT_THEME.textMuted}
                />
                <TextInput
                  style={styles.dateInput}
                  value={filters.customTo}
                  onChangeText={(v) => onChange({ ...filters, customTo: v })}
                  placeholder="To YYYY-MM-DD"
                  placeholderTextColor={NIGHT_THEME.textMuted}
                />
              </View>
            )}

            <View style={[styles.chipRow, { marginTop: 8 }]}>
              {TIME_OF_DAY.map((tod) => {
                const selected = filters.timeOfDay.includes(tod.key);
                return (
                  <Pressable
                    key={tod.key}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() =>
                      onChange({
                        ...filters,
                        timeOfDay: toggleItem(filters.timeOfDay, tod.key),
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {tod.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>ACTIVITY</Text>
            <View style={styles.chipRow}>
              {ACTIVITY_OPTIONS.map((opt) => {
                const selected = filters.activityLevels.includes(opt.key);
                return (
                  <Pressable
                    key={opt.key}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() =>
                      onChange({
                        ...filters,
                        activityLevels: toggleItem(
                          filters.activityLevels,
                          opt.key,
                        ),
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={styles.switchLabel}>
                  Open Now (Verified Hours Only)
                </Text>
                <Text style={styles.helperNote}>
                  Excludes places with unverified or missing OSM opening hours.
                </Text>
              </View>
              <Switch
                value={filters.openNowOnly}
                onValueChange={(v) => onChange({ ...filters, openNowOnly: v })}
                trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <Text style={styles.sectionLabel}>INCIDENTS</Text>
            <View style={styles.chipRow}>
              {INCIDENT_OPTIONS.map((opt) => {
                const selected = filters.incidentCategories.includes(opt.key);
                return (
                  <Pressable
                    key={opt.key}
                    style={[styles.chip, selected && styles.chipIncident]}
                    onPress={() =>
                      onChange({
                        ...filters,
                        incidentCategories: toggleItem(
                          filters.incidentCategories,
                          opt.key,
                        ),
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>INFRASTRUCTURE</Text>
            <View style={styles.chipRow}>
              {INFRA_OPTIONS.map((opt) => {
                const selected = filters.infrastructureCategories.includes(
                  opt.key,
                );
                return (
                  <Pressable
                    key={opt.key}
                    style={[styles.chip, selected && styles.chipInfra]}
                    onPress={() =>
                      onChange({
                        ...filters,
                        infrastructureCategories: toggleItem(
                          filters.infrastructureCategories,
                          opt.key,
                        ),
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>
              WORKFORCE CONTEXT (AGGREGATED k&gt;=5 ONLY)
            </Text>
            <Text style={styles.privacyBanner}>
              Privacy lock: Filters aggregate into 500m grid cells requiring at
              least 5 distinct users. Individual worker locations are never
              exposed.
            </Text>
            <View style={[styles.chipRow, { marginBottom: 24 }]}>
              {WORKFORCE_OPTIONS.map((opt) => {
                const selected = filters.workforceContexts.includes(opt.key);
                return (
                  <Pressable
                    key={opt.key}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() =>
                      onChange({
                        ...filters,
                        workforceContexts: toggleItem(
                          filters.workforceContexts,
                          opt.key,
                        ),
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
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
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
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
    color: NIGHT_THEME.accentSky,
    fontSize: 12,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  clearButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: NIGHT_THEME.bgCard,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  clearText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  doneButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: NIGHT_THEME.accentSky,
  },
  doneText: {
    color: NIGHT_THEME.bgDeep,
    fontSize: 13,
    fontWeight: '700',
  },
  sectionLabel: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginTop: 14,
    marginBottom: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: NIGHT_THEME.bgCard,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  chipSelected: {
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    borderColor: NIGHT_THEME.accentSky,
  },
  chipIncident: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderColor: NIGHT_THEME.red,
  },
  chipInfra: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    borderColor: NIGHT_THEME.emerald,
  },
  chipText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: NIGHT_THEME.textPrimary,
  },
  helperNote: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    marginTop: 5,
  },
  customDateRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  dateInput: {
    flex: 1,
    backgroundColor: NIGHT_THEME.bgCard,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
    borderRadius: 8,
    color: NIGHT_THEME.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: NIGHT_THEME.bgCard,
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  switchLabel: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  privacyBanner: {
    color: '#0E7490',
    backgroundColor: '#ECFEFF',
    borderWidth: 1,
    borderColor: '#A5F3FC',
    borderRadius: 10,
    padding: 10,
    fontSize: 11,
    marginBottom: 8,
  },
});

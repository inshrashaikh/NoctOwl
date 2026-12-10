import React from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MapThemeMode } from '../nightMap/nightMapTheme';
import { LIGHT_UI_THEME, ROLE_MODULE_META, RoleModuleKey } from '../../theme/noctowlTheme';

export type TripHistoryFilter = 'ALL' | 'ACTIVE' | 'COMPLETED';

interface AppDrawerProps {
  visible: boolean;
  onClose: () => void;
  mapTheme: MapThemeMode;
  voiceGuidanceEnabled: boolean;
  onToggleMapTheme: () => void;
  onToggleVoiceGuidance: () => void;
  availableRoleModules: RoleModuleKey[];
  activeRoleModule: RoleModuleKey | null;
  onSelectTripFilter: (filter: TripHistoryFilter) => void;
  onNavigate: (
    route:
      | 'Onboarding'
      | 'Guardians'
      | 'Contacts'
      | 'SafetyBot'
      | 'NightIntelligenceMap'
      | 'RoleDashboard',
    params?: { moduleKey?: RoleModuleKey },
  ) => void;
  onToggleServerSettings: () => void;
  onSignOut: () => void;
}

function DrawerRow({
  title,
  subtitle,
  badge,
  accent,
  onPress,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  accent?: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      style={styles.row}
      onPress={onPress}
      accessibilityRole="button"
    >
      <View style={[styles.dot, { backgroundColor: accent ?? LIGHT_UI_THEME.accentPrimary }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function AppDrawer({
  visible,
  onClose,
  mapTheme,
  voiceGuidanceEnabled,
  onToggleMapTheme,
  onToggleVoiceGuidance,
  availableRoleModules,
  activeRoleModule,
  onSelectTripFilter,
  onNavigate,
  onToggleServerSettings,
  onSignOut,
}: AppDrawerProps): React.JSX.Element {
  const insets = useSafeAreaInsets();

  const navigateAndClose = (
    route: Parameters<AppDrawerProps['onNavigate']>[0],
    params?: Parameters<AppDrawerProps['onNavigate']>[1],
  ) => {
    onClose();
    onNavigate(route, params);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View
          style={[
            styles.drawer,
            {
              paddingTop: Math.max(20, insets.top + 12),
              paddingBottom: Math.max(20, insets.bottom + 14),
            },
          ]}
        >
          <View style={styles.drawerHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.brandTitle}>NoctOwl</Text>
              <Text style={styles.brandSub}>
                Chhatrapati Sambhajinagar Safety &amp; Navigation
              </Text>
            </View>
            <Pressable
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close navigation drawer"
            >
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* My Account */}
            <Text style={styles.sectionLabel}>MY ACCOUNT</Text>
            <DrawerRow
              title="Profile & Preferences"
              subtitle="Safety roles, shift preferences & consents"
              onPress={() => navigateAndClose('Onboarding')}
            />
            {availableRoleModules.map((key) => {
              const meta = ROLE_MODULE_META[key];
              return (
                <DrawerRow
                  key={key}
                  title={meta.title}
                  subtitle={meta.subtitle}
                  badge={key === activeRoleModule ? 'Active' : undefined}
                  accent={meta.accent}
                  onPress={() =>
                    navigateAndClose('RoleDashboard', { moduleKey: key })
                  }
                />
              );
            })}

            {/* Journeys */}
            <Text style={styles.sectionLabel}>JOURNEYS</Text>
            <DrawerRow
              title="All Journeys"
              subtitle="View planned, active, and past trips"
              onPress={() => {
                onSelectTripFilter('ALL');
                onClose();
              }}
            />
            <DrawerRow
              title="Completed Trips History"
              subtitle="Review recorded routes & completion stats"
              accent={LIGHT_UI_THEME.accentEmerald}
              onPress={() => {
                onSelectTripFilter('COMPLETED');
                onClose();
              }}
            />

            {/* Safety */}
            <Text style={styles.sectionLabel}>SAFETY</Text>
            <DrawerRow
              title="Guardians & Escalation"
              subtitle="Manage trusted contacts and alert delays"
              accent={LIGHT_UI_THEME.accentDanger}
              onPress={() => navigateAndClose('Guardians')}
            />
            <DrawerRow
              title="Offline Emergency Contacts"
              subtitle="Cached local phone contacts for SOS fallback"
              accent={LIGHT_UI_THEME.accentAmber}
              onPress={() => navigateAndClose('Contacts')}
            />
            <DrawerRow
              title="NoctOwl Offline Safety Bot"
              subtitle="Hands-free check-in, duress & escape guidance"
              accent="#0891B2"
              onPress={() => navigateAndClose('SafetyBot')}
            />

            {/* Map & Information */}
            <Text style={styles.sectionLabel}>MAP &amp; INFORMATION</Text>
            <DrawerRow
              title="Safety Map, Safe Havens & Insights"
              subtitle="Circular risk zones, hospitals, police & community reports"
              onPress={() => navigateAndClose('NightIntelligenceMap')}
            />
            <View style={styles.switchRow}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.rowTitle}>Night Map Style</Text>
                <Text style={styles.rowSub}>
                  {mapTheme === 'night'
                    ? 'Dark vector style enabled on map screens'
                    : 'Light daylight map style (default)'}
                </Text>
              </View>
              <Switch
                value={mapTheme === 'night'}
                onValueChange={onToggleMapTheme}
                trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                thumbColor="#FFFFFF"
              />
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.rowTitle}>Voice Turn Guidance</Text>
                <Text style={styles.rowSub}>
                  Spoken turn-by-turn &amp; reroute announcements
                </Text>
              </View>
              <Switch
                value={voiceGuidanceEnabled}
                onValueChange={onToggleVoiceGuidance}
                trackColor={{ false: '#CBD5E1', true: '#059669' }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Application */}
            <Text style={styles.sectionLabel}>APPLICATION</Text>
            <DrawerRow
              title="Server & Sync Diagnostics"
              subtitle="Test or change local/USB backend URL"
              accent="#475569"
              onPress={() => {
                onClose();
                onToggleServerSettings();
              }}
            />
            <DrawerRow
              title="About NoctOwl"
              subtitle="Coverage bounds, data honesty & sources"
              accent="#64748B"
              onPress={() => {
                Alert.alert(
                  'About NoctOwl',
                  'Safety-oriented night-travel companion focused on Chhatrapati Sambhajinagar. Routing uses Valhalla local OSM tiles; facility POIs come from OpenStreetMap Contributors (ODbL-1.0); safety corridors derive from seeded local risk audits and user reports. Missing data never implies zero risk.',
                );
              }}
            />
            <Pressable
              style={styles.signOutBtn}
              onPress={() => {
                onClose();
                onSignOut();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </ScrollView>
        </View>
        <Pressable style={styles.scrim} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    flexDirection: 'row',
  },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  drawer: {
    width: '84%',
    maxWidth: 330,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRightWidth: 1,
    borderRightColor: LIGHT_UI_THEME.borderSubtle,
    paddingHorizontal: 16,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
    marginBottom: 8,
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
  },
  brandSub: {
    fontSize: 11,
    color: LIGHT_UI_THEME.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 12,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: LIGHT_UI_THEME.textMuted,
    marginTop: 14,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
    minHeight: 50,
    gap: 10,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
    minHeight: 54,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textPrimary,
  },
  rowSub: {
    fontSize: 11,
    color: LIGHT_UI_THEME.textMuted,
    marginTop: 1,
  },
  badge: {
    backgroundColor: '#DBEAFE',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 10,
    fontWeight: '700',
  },
  signOutBtn: {
    marginTop: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingVertical: 12,
    alignItems: 'center',
    minHeight: 46,
    justifyContent: 'center',
  },
  signOutText: {
    color: LIGHT_UI_THEME.accentDanger,
    fontSize: 14,
    fontWeight: '700',
  },
});

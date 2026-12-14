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
import {
  LIGHT_UI_THEME,
  ROLE_MODULE_META,
  RoleModuleKey,
} from '../../theme/noctowlTheme';
import { ChevronRightIcon, DrawerGlyphIcon } from '../icons/NavIcons';
import type { MapThemeMode } from '../nightMap/nightMapTheme';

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
  activeTripFilter?: TripHistoryFilter;
  hasActiveTrip?: boolean;
  onStartNewTrip: () => void;
  onOpenLiveNavigation: () => void;
  onSelectTripFilter: (filter: TripHistoryFilter) => void;
  onNavigate: (
    route:
      | 'Onboarding'
      | 'Guardians'
      | 'Contacts'
      | 'SafetyBot'
      | 'NightIntelligenceMap'
      | 'RoleDashboard'
      | 'DriverSafety',
    params?: { moduleKey?: RoleModuleKey },
  ) => void;
  onToggleServerSettings: () => void;
  onSignOut: () => void;
}

type GlyphKind = Parameters<typeof DrawerGlyphIcon>[0]['kind'];

function SectionHeading({ label }: { label: string }): React.JSX.Element {
  return (
    <View style={styles.sectionHeader} accessibilityRole="header">
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={styles.sectionDivider} />
    </View>
  );
}

function DrawerNavItem({
  title,
  subtitle,
  icon,
  accent = LIGHT_UI_THEME.accentPrimary,
  iconBg = '#EFF6FF',
  badge,
  selected = false,
  navigatesScreen = true,
  onPress,
}: {
  title: string;
  subtitle?: string;
  icon: GlyphKind;
  accent?: string;
  iconBg?: string;
  badge?: string;
  selected?: boolean;
  navigatesScreen?: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && styles.rowPressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityHint={navigatesScreen ? `Opens ${title}` : undefined}
    >
      <View style={[styles.iconBox, { backgroundColor: iconBg }]}>
        <DrawerGlyphIcon kind={icon} size={18} color={accent} />
      </View>
      <View style={styles.rowTextWrap}>
        <Text
          style={[styles.rowTitle, selected && styles.rowTitleSelected]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.rowSub} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
      {navigatesScreen ? (
        <ChevronRightIcon
          size={16}
          color={selected ? LIGHT_UI_THEME.accentPrimary : '#94A3B8'}
        />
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
  activeTripFilter = 'ALL',
  hasActiveTrip = false,
  onStartNewTrip,
  onOpenLiveNavigation,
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
                Chhatrapati Sambhajinagar Safety
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.closeBtn,
                pressed && { opacity: 0.72 },
              ]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close navigation drawer"
            >
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* My Account */}
            <SectionHeading label="MY ACCOUNT" />
            <DrawerNavItem
              title="Profile & Preferences"
              subtitle="Safety roles, route prefs & consents"
              icon="user"
              accent="#2563EB"
              iconBg="#EFF6FF"
              onPress={() => navigateAndClose('Onboarding')}
            />
            {availableRoleModules.map((key) => {
              const meta = ROLE_MODULE_META[key];
              const isSelected = key === activeRoleModule;
              return (
                <DrawerNavItem
                  key={key}
                  title={meta.title}
                  subtitle={meta.subtitle}
                  icon="role"
                  badge={isSelected ? 'Active' : undefined}
                  selected={isSelected}
                  accent={meta.accent}
                  iconBg={meta.accentTint}
                  onPress={() =>
                    navigateAndClose('RoleDashboard', { moduleKey: key })
                  }
                />
              );
            })}

            {/* Journeys */}
            <SectionHeading label="JOURNEYS" />
            <DrawerNavItem
              title="New Trip"
              subtitle="Set origin, destination & preview routes"
              icon="plus"
              accent="#2563EB"
              iconBg="#EFF6FF"
              onPress={() => {
                onClose();
                onStartNewTrip();
              }}
            />
            <DrawerNavItem
              title="Live Navigation"
              subtitle={
                hasActiveTrip
                  ? 'Open active turn-by-turn GPS guidance'
                  : 'Plan or resume safe route navigation'
              }
              icon="navigation"
              accent="#059669"
              iconBg="#ECFDF5"
              badge={hasActiveTrip ? 'Live' : undefined}
              onPress={() => {
                onClose();
                onOpenLiveNavigation();
              }}
            />
            <DrawerNavItem
              title="All Journeys"
              subtitle="Planned, active & recorded trips"
              icon="trips"
              accent="#2563EB"
              iconBg="#EFF6FF"
              selected={activeTripFilter === 'ALL'}
              badge={activeTripFilter === 'ALL' ? 'Selected' : undefined}
              navigatesScreen={false}
              onPress={() => {
                onSelectTripFilter('ALL');
                onClose();
              }}
            />
            <DrawerNavItem
              title="Active & Planned"
              subtitle="Upcoming routes & live journeys"
              icon="role"
              accent="#D97706"
              iconBg="#FFFBEB"
              selected={activeTripFilter === 'ACTIVE'}
              badge={activeTripFilter === 'ACTIVE' ? 'Selected' : undefined}
              navigatesScreen={false}
              onPress={() => {
                onSelectTripFilter('ACTIVE');
                onClose();
              }}
            />
            <DrawerNavItem
              title="Completed Trips History"
              subtitle="Review full route trails & times"
              icon="completed"
              accent={LIGHT_UI_THEME.accentEmerald}
              iconBg="#ECFDF5"
              selected={activeTripFilter === 'COMPLETED'}
              badge={activeTripFilter === 'COMPLETED' ? 'Selected' : undefined}
              navigatesScreen={false}
              onPress={() => {
                onSelectTripFilter('COMPLETED');
                onClose();
              }}
            />

            {/* Safety */}
            <SectionHeading label="SAFETY" />
            <DrawerNavItem
              title="Driver Safety & Accident Guard"
              subtitle="Multi-sensor crash & escalation mode"
              icon="shield"
              accent="#059669"
              iconBg="#ECFDF5"
              onPress={() => navigateAndClose('DriverSafety')}
            />
            <DrawerNavItem
              title="Trusted Guardians"
              subtitle="Web pairing codes, approvals & delays"
              icon="shield"
              accent={LIGHT_UI_THEME.accentDanger}
              iconBg="#FEF2F2"
              onPress={() => navigateAndClose('Guardians')}
            />
            <DrawerNavItem
              title="Emergency Contacts"
              subtitle="Offline SMS & dial fallback list"
              icon="phone"
              accent={LIGHT_UI_THEME.accentAmber}
              iconBg="#FFFBEB"
              onPress={() => navigateAndClose('Contacts')}
            />
            <DrawerNavItem
              title="NoctOwl Offline Safety Bot"
              subtitle="Voice check-in & escape assistant"
              icon="bot"
              accent="#0891B2"
              iconBg="#ECFEFF"
              onPress={() => navigateAndClose('SafetyBot')}
            />

            {/* Map & Information */}
            <SectionHeading label="MAP & INFORMATION" />
            <DrawerNavItem
              title="Explore Safety Map"
              subtitle="Risk circles, hospitals & safe havens"
              icon="map"
              accent="#2563EB"
              iconBg="#EFF6FF"
              onPress={() => navigateAndClose('NightIntelligenceMap')}
            />
            <View style={styles.switchRow}>
              <View style={[styles.iconBox, { backgroundColor: '#F1F5F9' }]}>
                <DrawerGlyphIcon kind="night" size={18} color="#334155" />
              </View>
              <View style={styles.rowTextWrap}>
                <Text style={styles.rowTitle}>Night Map Style</Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {mapTheme === 'night'
                    ? 'Dark vector style enabled'
                    : 'Light daylight map (default)'}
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
              <View style={[styles.iconBox, { backgroundColor: '#ECFDF5' }]}>
                <DrawerGlyphIcon kind="voice" size={18} color="#059669" />
              </View>
              <View style={styles.rowTextWrap}>
                <Text style={styles.rowTitle}>Voice Turn Guidance</Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  Spoken maneuver &amp; reroute cues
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
            <SectionHeading label="APPLICATION" />
            <DrawerNavItem
              title="Server & Wi-Fi Diagnostics"
              subtitle="Switch LAN IPv4 / USB backend URL"
              icon="server"
              accent="#475569"
              iconBg="#F1F5F9"
              onPress={() => {
                onClose();
                onToggleServerSettings();
              }}
            />
            <DrawerNavItem
              title="About NoctOwl"
              subtitle="Coverage bounds & data provenance"
              icon="info"
              accent="#64748B"
              iconBg="#F1F5F9"
              navigatesScreen={false}
              onPress={() => {
                Alert.alert(
                  'About NoctOwl',
                  'Safety-oriented night-travel companion focused on Chhatrapati Sambhajinagar. Routing uses Valhalla local OSM tiles; facility POIs come from OpenStreetMap Contributors (ODbL-1.0); safety zones reflect seeded local corridor audits and user reports. Missing data never implies zero risk.',
                );
              }}
            />

            <Pressable
              style={({ pressed }) => [
                styles.signOutBtn,
                pressed && { backgroundColor: '#FEE2E2' },
              ]}
              onPress={() => {
                onClose();
                onSignOut();
              }}
              accessibilityRole="button"
            >
              <DrawerGlyphIcon
                kind="logout"
                size={17}
                color={LIGHT_UI_THEME.accentDanger}
              />
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </ScrollView>
        </View>
        <Pressable
          style={styles.scrim}
          onPress={onClose}
          accessibilityLabel="Close drawer backdrop"
        />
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
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
  },
  drawer: {
    width: '86%',
    maxWidth: 340,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderRightWidth: 1,
    borderRightColor: LIGHT_UI_THEME.borderSubtle,
    paddingHorizontal: 14,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
    marginBottom: 4,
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
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 12,
    fontWeight: '700',
    color: LIGHT_UI_THEME.textPrimary,
  },
  scrollContent: {
    paddingBottom: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: LIGHT_UI_THEME.textMuted,
  },
  sectionDivider: {
    flex: 1,
    height: 1,
    backgroundColor: LIGHT_UI_THEME.borderSubtle,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    minHeight: 52,
    gap: 10,
    marginBottom: 3,
  },
  rowSelected: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  rowPressed: {
    backgroundColor: '#F1F5F9',
    opacity: 0.9,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: LIGHT_UI_THEME.textPrimary,
  },
  rowTitleSelected: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    minHeight: 54,
    gap: 10,
    marginBottom: 3,
  },
  signOutBtn: {
    marginTop: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingVertical: 12,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  signOutText: {
    color: LIGHT_UI_THEME.accentDanger,
    fontSize: 14,
    fontWeight: '700',
  },
});

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppRoleCode, getProfile, switchActiveRole } from '../api/users';
import { DriverGuardianDashboard } from '../components/roles/DriverGuardianDashboard';
import { HospitalGuardianDashboard } from '../components/roles/HospitalGuardianDashboard';
import { LastMileCommuterDashboard } from '../components/roles/LastMileCommuterDashboard';
import {
  RoleEmptyState,
  RoleFeedbackBanner,
  RoleGeometricMark,
} from '../components/roles/RoleSharedComponents';
import { useAuthStore } from '../store/authStore';
import {
  mapRoleCodeToModule,
  NOCTOWL_THEME,
  resolveAvailableRoleModules,
  ROLE_MODULE_META,
  RoleModuleKey,
} from '../theme/noctowlTheme';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'RoleDashboard'>;

export function RoleDashboardScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const roles = useAuthStore((s) => s.roles);
  const permissions = useAuthStore((s) => s.permissions);
  const activeRoleCode = useAuthStore((s) => s.activeRoleCode);
  const setProfileMeta = useAuthStore((s) => s.setProfileMeta);

  const availableModules = useMemo(
    () => resolveAvailableRoleModules(roles, permissions),
    [roles, permissions],
  );

  const initialKey = useMemo<RoleModuleKey | null>(() => {
    if (
      route.params?.moduleKey &&
      availableModules.includes(route.params.moduleKey)
    ) {
      return route.params.moduleKey;
    }
    const mapped = mapRoleCodeToModule(activeRoleCode);
    if (mapped && availableModules.includes(mapped)) return mapped;
    return availableModules[0] ?? null;
  }, [route.params?.moduleKey, activeRoleCode, availableModules]);

  const [selectedModule, setSelectedModule] = useState<RoleModuleKey | null>(
    initialKey,
  );
  const [switchNotice, setSwitchNotice] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (
      route.params?.moduleKey &&
      availableModules.includes(route.params.moduleKey)
    ) {
      setSelectedModule(route.params.moduleKey);
    }
  }, [route.params?.moduleKey, availableModules]);

  const activeModuleKey =
    selectedModule && availableModules.includes(selectedModule)
      ? selectedModule
      : availableModules[0] ?? null;

  const handleSelectModule = async (key: RoleModuleKey): Promise<void> => {
    setSelectedModule(key);
    setSwitchNotice(null);

    const descriptor = ROLE_MODULE_META[key];
    const matchingUserRole = descriptor.supportedCodes.find((code) =>
      roles.includes(code),
    ) as AppRoleCode | undefined;
    if (!matchingUserRole || matchingUserRole === activeRoleCode) {
      return;
    }

    setSwitching(true);
    try {
      await switchActiveRole(matchingUserRole);
      const profile = await getProfile();
      await setProfileMeta({
        activeRoleCode: profile.activeRoleCode ?? matchingUserRole,
        roles: profile.roles ?? roles,
        permissions: profile.permissions ?? permissions,
      });
    } catch {
      setSwitchNotice(
        'Switched view locally. Active server role will sync when online.',
      );
    } finally {
      setSwitching(false);
    }
  };

  const openNightMap = (
    initialLat?: number,
    initialLon?: number,
    focusLayer?: string,
  ): void => {
    navigation.navigate('NightIntelligenceMap', {
      initialLat,
      initialLon,
      focusLayer,
    });
  };

  if (!activeModuleKey) {
    return (
        <View style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <RoleEmptyState
            title="No Safety Role Assigned Yet"
            description="Choose one or more roles (Driver, Nurse/Doctor/Hospital Staff, Student, or Commuter) in Safety Profile Setup to personalize your safety workspace."
            actionLabel="Open Safety Profile"
            onAction={() => navigation.navigate('Onboarding')}
          />
        </ScrollView>
      </View>
    );
  }

  const meta = ROLE_MODULE_META[activeModuleKey];

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(36, insets.bottom + 18) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Role Identity Header */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <RoleGeometricMark kind={meta.key} accent={meta.accent} />
            <View style={styles.heroTextWrap}>
              <Text style={styles.heroTitle}>{meta.title}</Text>
              <Text style={styles.heroSubtitle}>{meta.subtitle}</Text>
            </View>
          </View>

          {availableModules.length > 1 ? (
            <View style={styles.switcherRow}>
              {availableModules.map((key) => {
                const item = ROLE_MODULE_META[key];
                const isSelected = key === activeModuleKey;
                return (
                  <Pressable
                    key={key}
                    style={[
                      styles.rolePill,
                      isSelected && {
                        backgroundColor: item.accentTint,
                        borderColor: item.accent,
                      },
                    ]}
                    onPress={() => void handleSelectModule(key)}
                    disabled={switching}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Text
                      style={[
                        styles.rolePillText,
                        isSelected && { color: item.accent },
                      ]}
                    >
                      {item.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Quick links preserving the 4 shared core features */}
          <View style={styles.commonRow}>
            <Pressable
              style={styles.commonBtn}
              onPress={() => navigation.navigate('TripList')}
              accessibilityRole="button"
            >
              <Text style={styles.commonBtnText}>Journeys</Text>
            </Pressable>
            <Pressable
              style={styles.commonBtn}
              onPress={() => openNightMap()}
              accessibilityRole="button"
            >
              <Text style={styles.commonBtnText}>Night Map</Text>
            </Pressable>
            <Pressable
              style={styles.commonBtn}
              onPress={() => navigation.navigate('SafetyBot')}
              accessibilityRole="button"
            >
              <Text style={styles.commonBtnText}>Offline Bot</Text>
            </Pressable>
            <Pressable
              style={styles.commonBtn}
              onPress={() => navigation.navigate('Guardians')}
              accessibilityRole="button"
            >
              <Text style={styles.commonBtnText}>Guardians / SOS</Text>
            </Pressable>
            <Pressable
              style={styles.commonBtn}
              onPress={() => navigation.navigate('Onboarding')}
              accessibilityRole="button"
            >
              <Text style={styles.commonBtnText}>Roles</Text>
            </Pressable>
          </View>
        </View>

        {switchNotice ? (
          <RoleFeedbackBanner tone="info" message={switchNotice} />
        ) : null}

        {activeModuleKey === 'DRIVER' ? (
          <DriverGuardianDashboard
            onOpenNightMap={openNightMap}
            onOpenGuardians={() => navigation.navigate('Guardians')}
          />
        ) : activeModuleKey === 'HEALTHCARE' ? (
          <HospitalGuardianDashboard />
        ) : (
          <LastMileCommuterDashboard onOpenNightMap={openNightMap} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: NOCTOWL_THEME.bgDeep,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
    gap: 16,
  },
  heroCard: {
    backgroundColor: NOCTOWL_THEME.bgCard,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderStrong,
    borderRadius: 18,
    padding: 16,
    gap: 14,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroTextWrap: {
    flex: 1,
    gap: 4,
  },
  heroTitle: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 19,
    fontWeight: '800',
  },
  heroSubtitle: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  switcherRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rolePill: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rolePillText: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  commonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  commonBtn: {
    flexGrow: 1,
    minWidth: '30%',
    minHeight: 46,
    borderRadius: 10,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  commonBtnText: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
});

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import axios, { AxiosError } from 'axios';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { logoutApi } from '../api/auth';
import {
  API_BASE_URL,
  getApiBaseUrl,
  probeAndSwitchReachableApiUrl,
  USB_LOCAL_API_URL,
} from '../api/client';
import { createTrip, listTrips } from '../api/trips';
import { RoleGeometricMark } from '../components/roles/RoleSharedComponents';
import { StatusBadge } from '../components/StatusBadge';
import { socketClient } from '../realtime/socketClient';
import { useAuthStore } from '../store/authStore';
import { TripSummary, useTripStore } from '../store/tripStore';
import {
  mapRoleCodeToModule,
  NOCTOWL_THEME,
  resolveAvailableRoleModules,
  ROLE_MODULE_META,
} from '../theme/noctowlTheme';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'TripList'>;

export function TripListScreen({ navigation }: Props): React.JSX.Element {
  const trips = useTripStore((state) => state.trips);
  const setTrips = useTripStore((state) => state.setTrips);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const roles = useAuthStore((state) => state.roles);
  const permissions = useAuthStore((state) => state.permissions);
  const activeRoleCode = useAuthStore((state) => state.activeRoleCode);
  const apiBaseUrl = useAuthStore((state) => state.apiBaseUrl);
  const setApiBaseUrl = useAuthStore((state) => state.setApiBaseUrl);
  const accessToken = useAuthStore((state) => state.accessToken);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [showServerPanel, setShowServerPanel] = useState(false);
  const [serverInput, setServerInput] = useState(apiBaseUrl);
  const [serverCheckStatus, setServerCheckStatus] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setServerInput(apiBaseUrl);
  }, [apiBaseUrl]);

  const availableRoleModules = useMemo(
    () => resolveAvailableRoleModules(roles, permissions),
    [roles, permissions],
  );
  const activeRoleModule = useMemo(() => {
    const mapped = mapRoleCodeToModule(activeRoleCode);
    if (mapped && availableRoleModules.includes(mapped)) return mapped;
    return availableRoleModules[0] ?? null;
  }, [activeRoleCode, availableRoleModules]);

  const loadTrips = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await listTrips();
      setTrips(data);
      setOfflineNotice(null);
    } catch {
      setOfflineNotice(
        `Cannot reach ${getApiBaseUrl()}. Tap Server to test or switch connection.`,
      );
    } finally {
      setRefreshing(false);
    }
  }, [setTrips]);

  useEffect(() => {
    void loadTrips();
    const unsub = navigation.addListener('focus', () => {
      void loadTrips();
    });
    return unsub;
  }, [loadTrips, navigation]);

  const handleSaveAndTestServer = async (candidate?: string): Promise<void> => {
    const target = (candidate ?? serverInput).trim().replace(/\/+$/, '');
    if (!target.startsWith('http://') && !target.startsWith('https://')) {
      Alert.alert('Invalid URL', 'Server URL must start with http:// or https://');
      return;
    }
    setServerCheckStatus('Checking...');
    try {
      const res = await axios.get(`${target}/health`, { timeout: 3000 });
      if (res.status === 200) {
        await setApiBaseUrl(target);
        setServerInput(target);
        setServerCheckStatus('Connected');
        setOfflineNotice(null);
        if (accessToken) {
          socketClient.disconnect();
          socketClient.connect(accessToken);
        }
        void loadTrips();
      } else {
        setServerCheckStatus(`HTTP ${res.status}`);
      }
    } catch {
      setServerCheckStatus(`Unreachable: ${target}`);
    }
  };

  const handleAutoDetectServer = async (): Promise<void> => {
    setServerCheckStatus('Auto-detecting...');
    const switched = await probeAndSwitchReachableApiUrl();
    if (switched) {
      setServerInput(switched);
      setServerCheckStatus(`Connected: ${switched}`);
      setOfflineNotice(null);
      if (accessToken) {
        socketClient.disconnect();
        socketClient.connect(accessToken);
      }
      void loadTrips();
      return;
    }
    await handleSaveAndTestServer(getApiBaseUrl());
  };

  const handleCreateTrip = async (): Promise<void> => {
    try {
      let gpsOrigin: { startLat: number; startLon: number } | undefined;
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.granted) {
          const last = await Location.getLastKnownPositionAsync();
          if (last) {
            gpsOrigin = {
              startLat: last.coords.latitude,
              startLon: last.coords.longitude,
            };
          }
        }
      } catch {
        // TripDetailScreen handles full GPS detection + manual fallback
      }
      const created = await createTrip({
        title: `Night Trip ${new Date().toLocaleTimeString()}`,
        ...(gpsOrigin ?? {}),
      });
      setTrips([created, ...trips]);
      navigation.navigate('TripDetail', { tripId: created.id });
    } catch (err: unknown) {
      const axiosErr = err as AxiosError<{ message?: string | string[] }>;
      const status = axiosErr.response?.status;
      const serverMsg = axiosErr.response?.data?.message;
      const detail = Array.isArray(serverMsg)
        ? serverMsg.join(', ')
        : serverMsg ||
          (status
            ? `Server returned HTTP ${status}`
            : `Cannot reach ${getApiBaseUrl()}. If using USB, re-run adb reverse tcp:3000 tcp:3000.`);
      Alert.alert('Failed to Create Trip', detail);
    }
  };

  const handleLogout = async (): Promise<void> => {
    await logoutApi();
    await clearAuth();
  };

  const renderTrip = ({ item }: { item: TripSummary }): React.JSX.Element => (
    <Pressable
      style={styles.card}
      onPress={() => navigation.navigate('TripDetail', { tripId: item.id })}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{item.title || 'Untitled Trip'}</Text>
        <StatusBadge status={item.status} />
      </View>
      <Text style={styles.cardMeta}>
        Created: {new Date(item.createdAt).toLocaleString()}
      </Text>
    </Pressable>
  );

  return (
    <View style={styles.container}>
      <View style={styles.actionRow}>
        <Pressable
          style={styles.primaryButton}
          onPress={() => void handleCreateTrip()}
        >
          <Text style={styles.primaryButtonText}>+ New Trip</Text>
        </Pressable>
        <Pressable
          style={styles.botButton}
          onPress={() => navigation.navigate('NightIntelligenceMap')}
          accessibilityRole="button"
          accessibilityLabel="Open Night Intelligence Map"
        >
          <Text style={styles.botButtonText}>Night Map</Text>
        </Pressable>
        <Pressable
          style={styles.botButton}
          onPress={() => navigation.navigate('SafetyBot')}
          accessibilityRole="button"
          accessibilityLabel="Open NoctOwl Bot safety assistant"
        >
          <Text style={styles.botButtonText}>Safety Bot</Text>
        </Pressable>
        <Pressable
          style={styles.secondaryButton}
          onPress={() =>
            navigation.navigate('RoleDashboard', { moduleKey: 'COMMUTER' })
          }
        >
          <Text style={styles.secondaryButtonText}>Journey Hub</Text>
        </Pressable>
        <Pressable
          style={styles.secondaryButton}
          onPress={() => navigation.navigate('Guardians')}
        >
          <Text style={styles.secondaryButtonText}>Guardians</Text>
        </Pressable>
        <Pressable
          style={styles.secondaryButton}
          onPress={() => navigation.navigate('Onboarding')}
        >
          <Text style={styles.secondaryButtonText}>Profile</Text>
        </Pressable>
        <Pressable
          style={styles.secondaryButton}
          onPress={() => setShowServerPanel((v) => !v)}
        >
          <Text style={styles.secondaryButtonText}>Server</Text>
        </Pressable>
        <Pressable
          style={styles.logoutButton}
          onPress={() => void handleLogout()}
        >
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>

      {offlineNotice && (
        <Pressable
          style={styles.offlineBanner}
          onPress={() => setShowServerPanel(true)}
        >
          <Text style={styles.offlineBannerText}>{offlineNotice}</Text>
        </Pressable>
      )}

      {showServerPanel && (
        <View style={styles.serverPanel}>
          <Text style={styles.serverTitle}>API Server: {apiBaseUrl}</Text>
          <TextInput
            style={styles.serverInput}
            value={serverInput}
            onChangeText={setServerInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="http://192.168.137.10:3000"
            placeholderTextColor="#64748B"
          />
          <View style={styles.serverActions}>
            <Pressable
              style={styles.serverChip}
              onPress={() => void handleSaveAndTestServer(USB_LOCAL_API_URL)}
            >
              <Text style={styles.serverChipText}>USB (127.0.0.1)</Text>
            </Pressable>
            {API_BASE_URL !== USB_LOCAL_API_URL && (
              <Pressable
                style={styles.serverChip}
                onPress={() => void handleSaveAndTestServer(API_BASE_URL)}
              >
                <Text style={styles.serverChipText}>LAN Default</Text>
              </Pressable>
            )}
            <Pressable
              style={styles.serverChip}
              onPress={() => void handleAutoDetectServer()}
            >
              <Text style={styles.serverChipText}>Auto-Switch</Text>
            </Pressable>
            <Pressable
              style={styles.serverSaveBtn}
              onPress={() => void handleSaveAndTestServer()}
            >
              <Text style={styles.serverSaveBtnText}>Test & Save</Text>
            </Pressable>
          </View>
          {serverCheckStatus && (
            <Text style={styles.serverStatusText}>{serverCheckStatus}</Text>
          )}
        </View>
      )}

      {activeRoleModule ? (
        <View style={styles.roleHubCard}>
          <Pressable
            style={styles.roleHubTop}
            onPress={() =>
              navigation.navigate('RoleDashboard', {
                moduleKey: activeRoleModule,
              })
            }
            accessibilityRole="button"
            accessibilityLabel={`Open ${ROLE_MODULE_META[activeRoleModule].title}`}
          >
            <RoleGeometricMark
              kind={activeRoleModule}
              accent={ROLE_MODULE_META[activeRoleModule].accent}
            />
            <View style={styles.roleHubTextWrap}>
              <Text style={styles.roleHubTitle}>
                {ROLE_MODULE_META[activeRoleModule].title}
              </Text>
              <Text style={styles.roleHubSub}>
                {ROLE_MODULE_META[activeRoleModule].subtitle}
              </Text>
            </View>
            <Text style={styles.roleHubOpen}>Open</Text>
          </Pressable>

          {availableRoleModules.length > 1 ? (
            <View style={styles.roleSwitchRow}>
              {availableRoleModules.map((key) => {
                const item = ROLE_MODULE_META[key];
                const active = key === activeRoleModule;
                return (
                  <Pressable
                    key={key}
                    style={[
                      styles.roleChip,
                      active && {
                        borderColor: item.accent,
                        backgroundColor: item.accentTint,
                      },
                    ]}
                    onPress={() =>
                      navigation.navigate('RoleDashboard', { moduleKey: key })
                    }
                    accessibilityRole="button"
                  >
                    <Text
                      style={[
                        styles.roleChipText,
                        active && { color: item.accent },
                      ]}
                    >
                      {item.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}

      <FlatList
        data={trips}
        keyExtractor={(item) => item.id}
        renderItem={renderTrip}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadTrips()}
            tintColor="#38BDF8"
          />
        }
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            No trips yet. Tap "+ New Trip" to plan one.
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
    padding: 16,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  primaryButton: {
    flexGrow: 1,
    minWidth: 110,
    minHeight: 44,
    backgroundColor: '#38BDF8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: '#0F172A',
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 14,
    paddingVertical: 11,
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: '#F8FAFC',
    fontWeight: '600',
  },
  botButton: {
    backgroundColor: '#172554',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#38BDF8',
    paddingHorizontal: 12,
    paddingVertical: 11,
    justifyContent: 'center',
  },
  botButtonText: {
    color: '#38BDF8',
    fontWeight: '700',
  },
  logoutButton: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    justifyContent: 'center',
  },
  logoutText: {
    color: '#F87171',
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  cardMeta: {
    color: '#94A3B8',
    fontSize: 12,
  },
  emptyText: {
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 40,
  },
  roleHubCard: {
    backgroundColor: NOCTOWL_THEME.bgCard,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderStrong,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    gap: 10,
  },
  roleHubTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
  },
  roleHubTextWrap: {
    flex: 1,
    gap: 2,
  },
  roleHubTitle: {
    color: NOCTOWL_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  roleHubSub: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  roleHubOpen: {
    color: NOCTOWL_THEME.accentSky,
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 6,
  },
  roleSwitchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  roleChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NOCTOWL_THEME.borderSubtle,
    backgroundColor: NOCTOWL_THEME.bgSurface,
    justifyContent: 'center',
  },
  roleChipText: {
    color: NOCTOWL_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  offlineBanner: {
    backgroundColor: '#7F1D1D',
    borderColor: '#EF4444',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  offlineBannerText: {
    color: '#FEE2E2',
    fontSize: 12,
    fontWeight: '600',
  },
  serverPanel: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  serverTitle: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  serverInput: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: '#F8FAFC',
    fontSize: 13,
  },
  serverActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  serverChip: {
    backgroundColor: '#0F172A',
    borderColor: '#475569',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  serverChipText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  serverSaveBtn: {
    backgroundColor: '#38BDF8',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  serverSaveBtnText: {
    color: '#0F172A',
    fontSize: 12,
    fontWeight: '700',
  },
  serverStatusText: {
    color: '#94A3B8',
    fontSize: 12,
  },
});

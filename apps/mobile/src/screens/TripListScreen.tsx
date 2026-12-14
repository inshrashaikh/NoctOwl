import { NativeStackScreenProps } from '@react-navigation/native-stack';
import axios, { AxiosError } from 'axios';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootStackParamList } from '../../App';
import { logoutApi } from '../api/auth';
import {
  API_BASE_URL,
  describeConnectivityError,
  getApiBaseUrl,
  probeAndSwitchReachableApiUrl,
  USB_LOCAL_API_URL,
} from '../api/client';
import {
  getLocationSharingStatus,
  LocationSharingStatusDto,
} from '../api/safety';
import { createTrip, listTrips, triggerEmergency } from '../api/trips';
import { openDialer } from '../bot/safetyActions';
import {
  startStandaloneLocationSharing,
  stopStandaloneLocationSharing,
} from '../location/trackingService';
import { MenuHamburgerIcon } from '../components/icons/NavIcons';
import {
  AppDrawer,
  TripHistoryFilter,
} from '../components/navigation/AppDrawer';
import { StatusBadge } from '../components/StatusBadge';
import { socketClient } from '../realtime/socketClient';
import { useAuthStore } from '../store/authStore';
import { useMapSettingsStore } from '../store/mapSettingsStore';
import { TripSummary, useTripStore } from '../store/tripStore';
import {
  LIGHT_UI_THEME,
  mapRoleCodeToModule,
  resolveAvailableRoleModules,
} from '../theme/noctowlTheme';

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

  const mapTheme = useMapSettingsStore((state) => state.mapTheme);
  const toggleMapTheme = useMapSettingsStore((state) => state.toggleMapTheme);
  const voiceGuidanceEnabled = useMapSettingsStore(
    (state) => state.voiceGuidanceEnabled,
  );
  const toggleVoiceGuidance = useMapSettingsStore(
    (state) => state.toggleVoiceGuidance,
  );

  const insets = useSafeAreaInsets();

  const [refreshing, setRefreshing] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [tripFilter, setTripFilter] = useState<TripHistoryFilter>('ALL');
  const [quickTitle, setQuickTitle] = useState('');
  const [gpsReady, setGpsReady] = useState<'READY' | 'DENIED' | 'CHECKING'>(
    'CHECKING',
  );
  const [showServerPanel, setShowServerPanel] = useState(false);
  const [serverInput, setServerInput] = useState(apiBaseUrl);
  const [serverCheckStatus, setServerCheckStatus] = useState<string | null>(
    null,
  );
  const [sharingStatus, setSharingStatus] =
    useState<LocationSharingStatusDto | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [creatingTrip, setCreatingTrip] = useState(false);
  const [creatingSource, setCreatingSource] = useState<'new' | 'nav' | null>(
    null,
  );

  useEffect(() => {
    setServerInput(apiBaseUrl);
  }, [apiBaseUrl]);

  useEffect(() => {
    let active = true;
    void Location.getForegroundPermissionsAsync()
      .then((perm) => {
        if (!active) return;
        setGpsReady(perm.granted ? 'READY' : 'DENIED');
      })
      .catch(() => {
        if (active) setGpsReady('CHECKING');
      });
    return () => {
      active = false;
    };
  }, []);

  const availableRoleModules = useMemo(
    () => resolveAvailableRoleModules(roles, permissions),
    [roles, permissions],
  );
  const activeRoleModule = useMemo(() => {
    const mapped = mapRoleCodeToModule(activeRoleCode);
    if (mapped && availableRoleModules.includes(mapped)) return mapped;
    return availableRoleModules[0] ?? null;
  }, [activeRoleCode, availableRoleModules]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.status === 'ACTIVE') ?? null,
    [trips],
  );

  const plannedTripWithRoute = useMemo(
    () =>
      trips.find(
        (t) =>
          t.status === 'PLANNED' && t.endLat !== null && t.endLon !== null,
      ) ?? null,
    [trips],
  );

  const filteredTrips = useMemo(() => {
    if (tripFilter === 'COMPLETED') {
      return trips.filter(
        (t) => t.status === 'COMPLETED' || t.status === 'CANCELLED',
      );
    }
    if (tripFilter === 'ACTIVE') {
      return trips.filter(
        (t) => t.status === 'ACTIVE' || t.status === 'PLANNED',
      );
    }
    return trips;
  }, [trips, tripFilter]);

  const loadTrips = useCallback(async () => {
    setRefreshing(true);
    try {
      const [data, shareState] = await Promise.all([
        listTrips(),
        getLocationSharingStatus().catch(() => null),
      ]);
      setTrips(data);
      if (shareState) {
        setSharingStatus(shareState);
      }
      setOfflineNotice(null);
    } catch {
      setOfflineNotice(describeConnectivityError(getApiBaseUrl()));
    } finally {
      setRefreshing(false);
    }
  }, [setTrips]);

  const handleToggleQuickShare = useCallback(async () => {
    setSharingBusy(true);
    try {
      if (sharingStatus?.sharingActive) {
        await stopStandaloneLocationSharing(
          sharingStatus.activeTripId ?? undefined,
        );
      } else {
        await startStandaloneLocationSharing();
      }
      await loadTrips();
    } catch (err: unknown) {
      Alert.alert(
        'Guardian Location Sharing',
        err instanceof Error
          ? err.message
          : 'Connect and approve a guardian first to share live GPS.',
      );
    } finally {
      setSharingBusy(false);
    }
  }, [sharingStatus, loadTrips]);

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
      Alert.alert(
        'Invalid URL',
        'Server URL must start with http:// or https://',
      );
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
      setServerCheckStatus(
        `Unreachable: ${target} — check phone & laptop are on the same Wi-Fi`,
      );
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

  const handleCreateTrip = async (
    source: 'new' | 'nav' = 'new',
  ): Promise<void> => {
    if (creatingTrip) return;
    setCreatingTrip(true);
    setCreatingSource(source);
    try {
      let gpsOrigin: { startLat: number; startLon: number } | undefined;
      if (gpsReady === 'READY') {
        try {
          // Guard with a short race so an idle Android location provider never stalls navigation
          const last = await Promise.race([
            Location.getLastKnownPositionAsync(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 700)),
          ]);
          if (last) {
            gpsOrigin = {
              startLat: last.coords.latitude,
              startLon: last.coords.longitude,
            };
          }
        } catch {
          // TripDetailScreen handles full GPS detection + manual fallback
        }
      }
      const note = quickTitle.trim();
      const title =
        note || `Night Trip ${new Date().toLocaleTimeString()}`;
      const created = await createTrip({
        title,
        ...(gpsOrigin ?? {}),
      });
      setQuickTitle('');
      setTrips([created, ...trips]);
      navigation.navigate('TripDetail', {
        tripId: created.id,
        ...(note ? { initialDestinationQuery: note } : {}),
      });
    } catch (err: unknown) {
      const axiosErr = err as AxiosError<{ message?: string | string[] }>;
      const status = axiosErr.response?.status;
      const serverMsg = axiosErr.response?.data?.message;
      const detail = Array.isArray(serverMsg)
        ? serverMsg.join(', ')
        : serverMsg ||
          (status
            ? `Server returned HTTP ${status}`
            : describeConnectivityError(getApiBaseUrl()));
      Alert.alert('Unable to Start Trip', detail, [
        {
          text: 'Server URL',
          onPress: () => setShowServerPanel(true),
        },
        {
          text: 'Retry',
          onPress: () => void handleCreateTrip(source),
        },
        { text: 'Dismiss', style: 'cancel' },
      ]);
    } finally {
      setCreatingTrip(false);
      setCreatingSource(null);
    }
  };

  const handleQuickSos = (): void => {
    Alert.alert(
      'Emergency SOS',
      'Alert your Guardians or dial India Emergency Services (112) immediately?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Call 112',
          onPress: () => void openDialer('112', 'India Emergency Services'),
        },
        ...(activeTrip
          ? [
              {
                text: 'Alert Guardians',
                style: 'destructive' as const,
                onPress: () => {
                  void Location.getLastKnownPositionAsync()
                    .then((pos) =>
                      triggerEmergency(activeTrip.id, {
                        lat:
                          pos?.coords.latitude ??
                          activeTrip.startLat ??
                          19.8762,
                        lon:
                          pos?.coords.longitude ??
                          activeTrip.startLon ??
                          75.3433,
                        source: 'mobile_home_sos',
                      }),
                    )
                    .then(() =>
                      Alert.alert(
                        'SOS Sent',
                        'Your active guardians have been alerted.',
                      ),
                    )
                    .catch(
                      () =>
                        void openDialer('112', 'India Emergency Services'),
                    );
                },
              },
            ]
          : []),
      ],
    );
  };

  const handleOpenLiveNavigation = (): void => {
    if (activeTrip) {
      navigation.navigate('LiveMap', { tripId: activeTrip.id });
      return;
    }
    if (plannedTripWithRoute) {
      navigation.navigate('TripDetail', { tripId: plannedTripWithRoute.id });
      return;
    }
    void handleCreateTrip('nav');
  };

  const handleLogout = async (): Promise<void> => {
    await logoutApi();
    await clearAuth();
  };

  const renderTrip = ({ item }: { item: TripSummary }): React.JSX.Element => {
    const startMs = item.startTime ? new Date(item.startTime).getTime() : null;
    const endMs = item.endTime ? new Date(item.endTime).getTime() : null;
    const durationMin =
      startMs && endMs && endMs >= startMs
        ? Math.max(1, Math.round((endMs - startMs) / 60_000))
        : null;
    const isFinished =
      item.status === 'COMPLETED' || item.status === 'CANCELLED';

    return (
      <Pressable
        style={styles.card}
        onPress={() => navigation.navigate('TripDetail', { tripId: item.id })}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {item.title || 'Untitled Trip'}
          </Text>
          <StatusBadge status={item.status} />
        </View>
        <Text style={styles.cardMeta}>
          Created: {new Date(item.createdAt).toLocaleString()}
        </Text>
        {item.status === 'ACTIVE' ? (
          <View style={styles.completedRow}>
            <Text style={styles.completedMetaText}>
              Live tracking active
            </Text>
            <View style={styles.cardActionPills}>
              <Pressable
                style={styles.cardNeutralPill}
                onPress={() =>
                  navigation.navigate('TripDetail', { tripId: item.id })
                }
              >
                <Text style={styles.cardNeutralPillText}>Route Details</Text>
              </Pressable>
              <Pressable
                style={styles.cardLiveNavPill}
                onPress={() =>
                  navigation.navigate('LiveMap', { tripId: item.id })
                }
              >
                <Text style={styles.cardLiveNavPillText}>Live Navigation</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {item.status === 'PLANNED' ? (
          <View style={styles.completedRow}>
            <Text style={styles.completedMetaText}>
              {item.endLat !== null && item.endLon !== null
                ? 'Destination set — ready for preview'
                : 'Select destination & route'}
            </Text>
            <Pressable
              style={styles.viewMapPill}
              onPress={() =>
                navigation.navigate('TripDetail', { tripId: item.id })
              }
            >
              <Text style={styles.viewMapPillText}>
                {item.endLat !== null && item.endLon !== null
                  ? 'Route Preview'
                  : 'Plan Route'}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {isFinished && (durationMin !== null || item.endTime) ? (
          <View style={styles.completedRow}>
            <Text style={styles.completedMetaText}>
              {durationMin !== null ? `Duration: ${durationMin} min` : ''}
              {durationMin !== null && item.endTime ? ' · ' : ''}
              {item.endTime
                ? `Completed: ${new Date(item.endTime).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : ''}
            </Text>
            <Pressable
              style={styles.viewMapPill}
              onPress={() =>
                navigation.navigate('LiveMap', { tripId: item.id })
              }
            >
              <Text style={styles.viewMapPillText}>View Map</Text>
            </Pressable>
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.safeRoot} edges={['top']}>
      {/* Top Bar: Hamburger Menu + Brand + Direct SOS */}
      <View style={styles.topBar}>
        <Pressable
          style={styles.menuBtn}
          onPress={() => setDrawerVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Open navigation menu"
        >
          <MenuHamburgerIcon size={20} color={LIGHT_UI_THEME.textPrimary} />
        </Pressable>
        <View style={styles.brandWrap}>
          <Text style={styles.brandTitle}>NoctOwl</Text>
          <Text style={styles.brandSub} numberOfLines={1}>
            Chhatrapati Sambhajinagar ·{' '}
            {gpsReady === 'READY'
              ? 'GPS Ready'
              : gpsReady === 'DENIED'
                ? 'GPS Denied'
                : 'GPS Checking'}
          </Text>
        </View>
        <Pressable
          style={styles.sosHeaderBtn}
          onPress={handleQuickSos}
          accessibilityRole="button"
          accessibilityLabel="Emergency SOS"
        >
          <Text style={styles.sosHeaderText}>SOS</Text>
        </Pressable>
      </View>

      <FlatList
        data={filteredTrips}
        keyExtractor={(item) => item.id}
        renderItem={renderTrip}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(24, insets.bottom + 14) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadTrips()}
            tintColor={LIGHT_UI_THEME.accentPrimary}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerStack}>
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
                <View style={styles.serverHeaderRow}>
                  <Text style={styles.serverTitle}>
                    API Server: {apiBaseUrl}
                  </Text>
                  <Pressable onPress={() => setShowServerPanel(false)}>
                    <Text style={styles.dismissText}>Hide</Text>
                  </Pressable>
                </View>
                <TextInput
                  style={styles.serverInput}
                  value={serverInput}
                  onChangeText={setServerInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="http://192.168.x.x:3000"
                  placeholderTextColor="#64748B"
                />
                <View style={styles.serverActions}>
                  {API_BASE_URL !== USB_LOCAL_API_URL && (
                    <Pressable
                      style={styles.serverChip}
                      onPress={() => void handleSaveAndTestServer(API_BASE_URL)}
                    >
                      <Text style={styles.serverChipText}>Wi-Fi LAN</Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={styles.serverChip}
                    onPress={() =>
                      void handleSaveAndTestServer(USB_LOCAL_API_URL)
                    }
                  >
                    <Text style={styles.serverChipText}>USB (127.0.0.1)</Text>
                  </Pressable>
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
                    <Text style={styles.serverSaveBtnText}>Test &amp; Save</Text>
                  </Pressable>
                </View>
                {serverCheckStatus && (
                  <Text style={styles.serverStatusText}>
                    {serverCheckStatus}
                  </Text>
                )}
              </View>
            )}

            {/* Active Trip Resume Card */}
            {activeTrip && (
              <Pressable
                style={styles.activeTripCard}
                onPress={() =>
                  navigation.navigate('LiveMap', { tripId: activeTrip.id })
                }
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.activeTripEyebrow}>ACTIVE JOURNEY</Text>
                  <Text style={styles.activeTripTitle} numberOfLines={1}>
                    {activeTrip.title || 'In-Progress Trip'}
                  </Text>
                  <Text style={styles.activeTripSub}>
                    Tap to resume live turn-by-turn navigation &amp; guardian sync
                  </Text>
                </View>
                <View style={styles.resumePill}>
                  <Text style={styles.resumePillText}>Resume</Text>
                </View>
              </Pressable>
            )}

            {/* Clean Start a Journey Card */}
            <View style={styles.heroCard}>
              <Text style={styles.heroTitle}>Plan a Safe Night Journey</Text>
              <Text style={styles.heroSub}>
                Compare safest, balanced &amp; shortest routes across verified safety zones.
              </Text>
              <TextInput
                style={styles.quickInput}
                value={quickTitle}
                onChangeText={setQuickTitle}
                placeholder="Trip label or destination note (optional)..."
                placeholderTextColor={LIGHT_UI_THEME.textMuted}
                returnKeyType="done"
              />
              <View style={styles.heroActions}>
                <Pressable
                  style={[
                    styles.primaryButton,
                    creatingTrip && styles.heroBtnBusy,
                  ]}
                  disabled={creatingTrip}
                  onPress={() => void handleCreateTrip('new')}
                >
                  {creatingTrip && creatingSource === 'new' ? (
                    <View style={styles.heroBtnLoadingRow}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.primaryButtonText}>Opening...</Text>
                    </View>
                  ) : (
                    <Text style={styles.primaryButtonText}>+ New Trip</Text>
                  )}
                </Pressable>
                <Pressable
                  style={[
                    styles.liveNavHeroBtn,
                    creatingTrip && styles.heroBtnBusy,
                  ]}
                  disabled={creatingTrip}
                  onPress={handleOpenLiveNavigation}
                >
                  {creatingTrip && creatingSource === 'nav' ? (
                    <View style={styles.heroBtnLoadingRow}>
                      <ActivityIndicator size="small" color="#047857" />
                      <Text style={styles.liveNavHeroBtnText}>Starting...</Text>
                    </View>
                  ) : (
                    <Text style={styles.liveNavHeroBtnText}>
                      Live Navigation
                    </Text>
                  )}
                </Pressable>
                <Pressable
                  style={styles.secondaryButton}
                  onPress={() => navigation.navigate('NightIntelligenceMap')}
                >
                  <Text style={styles.secondaryButtonText}>Explore Safety Map</Text>
                </Pressable>
              </View>
            </View>

            {/* Guardian Connection & Live Location Sharing Card */}
            <View
              style={[
                styles.guardianCard,
                sharingStatus?.sharingActive && styles.guardianCardActive,
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.guardianCardTitle}>
                  {sharingStatus?.sharingActive
                    ? 'Live Location Sharing Active'
                    : (sharingStatus?.acceptedGuardianCount ?? 0) > 0
                      ? `Guardian Linked (${sharingStatus?.acceptedGuardianCount})`
                      : 'Connect with a Guardian'}
                </Text>
                <Text style={styles.guardianCardSub}>
                  {sharingStatus?.sharingActive
                    ? `Sharing GPS with ${sharingStatus.sharedGuardians.map((g) => g.name).join(', ') || 'guardians'}`
                    : (sharingStatus?.acceptedGuardianCount ?? 0) > 0
                      ? 'Share live GPS or generate a new pairing code anytime.'
                      : 'Generate a 10-min pairing code & QR to connect a family guardian.'}
                </Text>
              </View>

              <View style={styles.guardianBtnRow}>
                {(sharingStatus?.acceptedGuardianCount ?? 0) > 0 ? (
                  <Pressable
                    style={[
                      styles.guardianActionPill,
                      sharingStatus?.sharingActive && {
                        backgroundColor: LIGHT_UI_THEME.accentDanger,
                      },
                    ]}
                    disabled={sharingBusy}
                    onPress={() => void handleToggleQuickShare()}
                  >
                    <Text style={styles.guardianActionText}>
                      {sharingBusy
                        ? '...'
                        : sharingStatus?.sharingActive
                          ? 'Stop Share'
                          : 'Share GPS'}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={styles.guardianManagePill}
                  onPress={() => navigation.navigate('Guardians')}
                >
                  <Text style={styles.guardianManageText}>
                    {(sharingStatus?.acceptedGuardianCount ?? 0) > 0
                      ? 'Code / Manage'
                      : 'Pairing Code'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Trip Filter Tabs */}
            <View style={styles.filterRow}>
              <Text style={styles.listHeading}>Your Journeys</Text>
              <View style={styles.filterPills}>
                {(['ALL', 'ACTIVE', 'COMPLETED'] as TripHistoryFilter[]).map(
                  (key) => {
                    const active = tripFilter === key;
                    return (
                      <Pressable
                        key={key}
                        style={[
                          styles.filterPill,
                          active && styles.filterPillActive,
                        ]}
                        onPress={() => setTripFilter(key)}
                      >
                        <Text
                          style={[
                            styles.filterPillText,
                            active && styles.filterPillTextActive,
                          ]}
                        >
                          {key === 'ALL'
                            ? 'All'
                            : key === 'ACTIVE'
                              ? 'Active'
                              : 'Completed'}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>
            </View>
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            No trips match this filter. Tap + New Trip above to plan one.
          </Text>
        }
      />

      <AppDrawer
        visible={drawerVisible}
        onClose={() => setDrawerVisible(false)}
        mapTheme={mapTheme}
        voiceGuidanceEnabled={voiceGuidanceEnabled}
        onToggleMapTheme={toggleMapTheme}
        onToggleVoiceGuidance={toggleVoiceGuidance}
        availableRoleModules={availableRoleModules}
        activeRoleModule={activeRoleModule}
        activeTripFilter={tripFilter}
        hasActiveTrip={Boolean(activeTrip)}
        onStartNewTrip={() => void handleCreateTrip()}
        onOpenLiveNavigation={handleOpenLiveNavigation}
        onSelectTripFilter={setTripFilter}
        onNavigate={(screen, params) => {
          if (screen === 'RoleDashboard') {
            navigation.navigate('RoleDashboard', params);
          } else if (screen === 'NightIntelligenceMap') {
            navigation.navigate('NightIntelligenceMap');
          } else if (screen === 'SafetyBot') {
            navigation.navigate('SafetyBot');
          } else {
            navigation.navigate(screen);
          }
        }}
        onToggleServerSettings={() => setShowServerPanel(true)}
        onSignOut={() => void handleLogout()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
    gap: 10,
  },
  menuBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandWrap: {
    flex: 1,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
  },
  brandSub: {
    fontSize: 11,
    color: LIGHT_UI_THEME.textMuted,
    marginTop: 1,
  },
  sosHeaderBtn: {
    backgroundColor: LIGHT_UI_THEME.accentDanger,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sosHeaderText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  listContent: {
    padding: 16,
  },
  headerStack: {
    gap: 12,
    marginBottom: 8,
  },
  activeTripCard: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  activeTripEyebrow: {
    color: '#047857',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  activeTripTitle: {
    color: '#064E3B',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 2,
  },
  activeTripSub: {
    color: '#065F46',
    fontSize: 12,
    marginTop: 2,
  },
  resumePill: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minHeight: 40,
    justifyContent: 'center',
  },
  resumePillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  heroCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  heroTitle: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  heroSub: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  quickInput: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 13,
    minHeight: 44,
  },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryButton: {
    flexGrow: 1,
    minWidth: 130,
    minHeight: 46,
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  secondaryButton: {
    flexGrow: 1,
    minWidth: 130,
    minHeight: 46,
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  liveNavHeroBtn: {
    flexGrow: 1,
    minWidth: 130,
    minHeight: 46,
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveNavHeroBtnText: {
    color: '#047857',
    fontWeight: '700',
    fontSize: 14,
  },
  heroBtnLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroBtnBusy: {
    opacity: 0.78,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: 8,
  },
  listHeading: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  filterPills: {
    flexDirection: 'row',
    gap: 6,
  },
  filterPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  filterPillActive: {
    borderColor: LIGHT_UI_THEME.accentPrimary,
    backgroundColor: '#EFF6FF',
  },
  filterPillText: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  filterPillTextActive: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
  },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  cardTitle: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
  },
  cardMeta: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 12,
  },
  completedRow: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: LIGHT_UI_THEME.borderSubtle,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  completedMetaText: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  viewMapPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  viewMapPillText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  cardActionPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardNeutralPill: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  cardNeutralPillText: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  cardLiveNavPill: {
    backgroundColor: '#059669',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  cardLiveNavPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  emptyText: {
    color: LIGHT_UI_THEME.textMuted,
    textAlign: 'center',
    marginTop: 28,
    fontSize: 13,
  },
  offlineBanner: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  offlineBannerText: {
    color: '#991B1B',
    fontSize: 12,
    fontWeight: '600',
  },
  serverPanel: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  serverHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  serverTitle: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  dismissText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  serverInput: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 13,
  },
  serverActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  serverChip: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  serverChipText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  serverSaveBtn: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  serverSaveBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  serverStatusText: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 12,
  },
  guardianCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    gap: 10,
  },
  guardianCardActive: {
    backgroundColor: '#ECFDF5',
    borderColor: LIGHT_UI_THEME.accentSafety,
  },
  guardianCardTitle: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  guardianCardSub: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  guardianBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  guardianActionPill: {
    backgroundColor: LIGHT_UI_THEME.accentSafety,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
  },
  guardianActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  guardianManagePill: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
    minHeight: 38,
    justifyContent: 'center',
    alignItems: 'center',
  },
  guardianManageText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
});

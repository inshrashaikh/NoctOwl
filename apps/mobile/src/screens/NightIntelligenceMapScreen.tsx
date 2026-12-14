import {
  Camera,
  CameraRef,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
  MapRef,
} from '@maplibre/maplibre-react-native';
import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import type { RootStackParamList } from '../../App';
import {
  CollectiveCorridorMemoryResponse,
  countActiveFilters,
  DEFAULT_NIGHT_FILTERS,
  FacilityCategoryCode,
  fetchCollectiveRouteMemory,
  fetchNightIntelligenceInsights,
  fetchNightIntelligenceLayers,
  fetchSafeHavens,
  flagCommunityReport,
  IntelligenceMarkerDto,
  MapSearchResultDto,
  NightIntelligenceInsightsDto,
  NightIntelligenceResponseDto,
  NightMapFilters,
  SafeHavenItemDto,
  SafeHavensResponseDto,
  SafetyZoneFeatureDto,
  searchNightMapPlaces,
  TimePresetFilter,
} from '../api/nightIntelligence';
import { createTrip } from '../api/trips';
import { haversineMeters } from '../bot/routeDeviation';
import {
  CompassRecenterIcon,
  LayersStackIcon,
  ThemeToggleIcon,
} from '../components/icons/NavIcons';
import { MapLayerControlSheet } from '../components/map/MapLayerControlSheet';
import {
  MAP_SYMBOL_TEXT_FONT,
  SafetyMapLayers,
} from '../components/map/SafetyMapLayers';
import { SafetyZoneDetailSheet } from '../components/map/SafetyZoneDetailSheet';
import { CommunityReportModal } from '../components/nightMap/CommunityReportModal';
import { MarkerDetailSheet } from '../components/nightMap/MarkerDetailSheet';
import { NightFilterSheet } from '../components/nightMap/NightFilterSheet';
import { NightInsightsSheet } from '../components/nightMap/NightInsightsSheet';
import { getMapOverlayTheme } from '../components/nightMap/nightMapTheme';
import { SafeHavenDiscoverySheet } from '../components/nightMap/SafeHavenDiscoverySheet';
import {
  cacheNightIntelligenceLocally,
  getCachedNightIntelligenceLocally,
} from '../db/queue';
import {
  resolveNightLayersFromPreferences,
  useMapSettingsStore,
} from '../store/mapSettingsStore';
import {
  getMapStyleForTheme,
  NIGHT_LAYER_META,
  NightLayerKey,
} from '../utils/nightMapStyle';

type Props = NativeStackScreenProps<RootStackParamList, 'NightIntelligenceMap'>;

const DEFAULT_COORDS: [number, number] = [75.3433, 19.8762]; // Chhatrapati Sambhajinagar

function isValidCustomDateRange(filters: NightMapFilters): boolean {
  if (filters.timePreset !== 'CUSTOM') return true;
  if (filters.customFrom.trim().length < 10 || filters.customTo.trim().length < 10) {
    return false;
  }
  const from = new Date(filters.customFrom.trim());
  const to = new Date(filters.customTo.trim());
  return !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && from <= to;
}

export function NightIntelligenceMapScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const initialLat = route.params?.initialLat ?? DEFAULT_COORDS[1];
  const initialLon = route.params?.initialLon ?? DEFAULT_COORDS[0];
  const focusLayerParam = route.params?.focusLayer;

  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const fetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef<boolean>(true);
  const fetchSeqRef = useRef<number>(0);
  const lastFetchedRef = useRef<{
    lat: number;
    lon: number;
    filterKey: string;
  } | null>(null);
  const zoomLevelRef = useRef<number>(13);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
      if (fetchTimerRef.current) {
        clearTimeout(fetchTimerRef.current);
      }
    };
  }, []);

  const mapTheme = useMapSettingsStore((s) => s.mapTheme);
  const toggleMapTheme = useMapSettingsStore((s) => s.toggleMapTheme);
  const layerPreferences = useMapSettingsStore((s) => s.layerPreferences);
  const toggleLayerPreference = useMapSettingsStore(
    (s) => s.toggleLayerPreference,
  );
  const setLayerPreference = useMapSettingsStore((s) => s.setLayerPreference);
  const resetLayerPreferences = useMapSettingsStore(
    (s) => s.resetLayerPreferences,
  );
  const clearAllFilterLayers = useMapSettingsStore(
    (s) => s.clearAllFilterLayers,
  );

  const theme = useMemo(() => getMapOverlayTheme(mapTheme), [mapTheme]);
  const insets = useSafeAreaInsets();
  const [styleFallbackTier, setStyleFallbackTier] = useState<0 | 1 | 2>(0);

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lon: number;
  } | null>(null);
  const [viewportCenter, setViewportCenter] = useState<{
    lat: number;
    lon: number;
  }>({ lat: initialLat, lon: initialLon });
  const [zoomLevel, setZoomLevel] = useState<number>(13);

  const [filters, setFilters] = useState<NightMapFilters>(DEFAULT_NIGHT_FILTERS);
  const [intelligence, setIntelligence] =
    useState<NightIntelligenceResponseDto | null>(null);
  const [loadingLayers, setLoadingLayers] = useState<boolean>(false);
  const [usingCachedSnapshot, setUsingCachedSnapshot] = useState<boolean>(false);
  const [cachedIsStale, setCachedIsStale] = useState<boolean>(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<MapSearchResultDto[]>([]);

  // Selection & Sheet states
  const [selectedMarker, setSelectedMarker] =
    useState<IntelligenceMarkerDto | null>(null);
  const [selectedSafetyZone, setSelectedSafetyZone] =
    useState<SafetyZoneFeatureDto | null>(null);
  const [tappedPoint, setTappedPoint] = useState<{
    lat: number;
    lon: number;
    label?: string;
  } | null>(null);
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [showLayers, setShowLayers] = useState<boolean>(false);
  const [showSafeHavens, setShowSafeHavens] = useState<boolean>(false);
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [reportCoords, setReportCoords] = useState<{
    lat: number;
    lon: number;
  }>({ lat: initialLat, lon: initialLon });
  const [showInsights, setShowInsights] = useState<boolean>(false);

  // Safe Havens & Insights payloads
  const [safeHavensData, setSafeHavensData] =
    useState<SafeHavensResponseDto | null>(null);
  const [loadingHavens, setLoadingHavens] = useState<boolean>(false);
  const [insightsData, setInsightsData] =
    useState<NightIntelligenceInsightsDto | null>(null);
  const [collectiveMemoryData, setCollectiveMemoryData] =
    useState<CollectiveCorridorMemoryResponse | null>(null);
  const [loadingInsights, setLoadingInsights] = useState<boolean>(false);
  const [creatingRoute, setCreatingRoute] = useState<boolean>(false);

  const activeMapStyle = useMemo(
    () => getMapStyleForTheme(mapTheme, styleFallbackTier),
    [mapTheme, styleFallbackTier],
  );

  useEffect(() => {
    setStyleFallbackTier(0);
  }, [mapTheme]);

  // Honor focusLayer navigation parameter from RoleDashboard / shortcuts
  useEffect(() => {
    if (!focusLayerParam) return;
    if (focusLayerParam === 'EMERGENCY_FACILITIES') {
      setLayerPreference('hospitals', true);
      setLayerPreference('police', true);
    } else if (focusLayerParam === 'SAFE_HAVEN_POINTS') {
      setLayerPreference('safeFacilities', true);
    } else if (focusLayerParam === 'ROAD_HAZARD_MARKERS') {
      setLayerPreference('blackSpots', true);
    } else if (focusLayerParam === 'PUBLIC_TRANSPORT_POINTS') {
      setLayerPreference('transit', true);
    }
  }, [focusLayerParam, setLayerPreference]);

  const syncedFilters = useMemo<NightMapFilters>(
    () => ({
      ...filters,
      layers: resolveNightLayersFromPreferences(layerPreferences),
    }),
    [filters, layerPreferences],
  );

  const activeFilterCount = useMemo(
    () => countActiveFilters(syncedFilters),
    [syncedFilters],
  );

  // Connectivity listener
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(
        Boolean(state.isConnected && state.isInternetReachable !== false),
      );
    });
    return () => unsub();
  }, []);

  const refreshUserLocation = useCallback(async (recenter: boolean) => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!mountedRef.current) return;
      if (perm.status !== 'granted') {
        setUserLocation(null);
        if (recenter) {
          Alert.alert(
            'Location Permission Needed',
            'Enable location permission to center the map on your current position.',
          );
        }
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (!mountedRef.current) return;
      const coords = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      };
      setUserLocation(coords);
      if (recenter) {
        setViewportCenter(coords);
        cameraRef.current?.easeTo({
          center: [coords.lon, coords.lat],
          zoom: 14.5,
          duration: 450,
        });
      }
    } catch {
      // Keep current viewport gracefully if GPS fix unavailable
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshUserLocation(false);
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          void refreshUserLocation(false);
        }
      });
      return () => sub.remove();
    }, [refreshUserLocation]),
  );

  const loadIntelligence = useCallback(
    async (
      center: { lat: number; lon: number },
      activeFilters: NightMapFilters,
      force = false,
    ) => {
      if (!isValidCustomDateRange(activeFilters)) {
        return;
      }
      const filterKey = JSON.stringify({
        t: activeFilters.timePreset,
        f: activeFilters.customFrom,
        o: activeFilters.customTo,
        d: activeFilters.timeOfDay,
        a: activeFilters.activityLevels,
        on: activeFilters.openNowOnly,
        ic: activeFilters.incidentCategories,
        fc: activeFilters.infrastructureCategories,
        w: activeFilters.workforceContexts,
      });
      const prev = lastFetchedRef.current;
      if (
        !force &&
        prev &&
        prev.filterKey === filterKey &&
        haversineMeters(prev, center) < 750
      ) {
        return;
      }

      const seq = ++fetchSeqRef.current;
      const cacheKey = `night:${center.lat.toFixed(2)}:${center.lon.toFixed(2)}:${activeFilters.timePreset}:${activeFilters.openNowOnly ? 'open' : 'all'}`;
      try {
        setLoadingLayers(true);
        const radiusMeters = zoomLevelRef.current < 12 ? 7500 : 4000;
        const data = await fetchNightIntelligenceLayers(
          { lat: center.lat, lon: center.lon, radiusMeters },
          {
            ...activeFilters,
            // Fetch full layer set cleanly; client layerPreferences handles instant zero-lag toggling
            layers: [
              'NIGHT_ACTIVITY_HEATMAP',
              'INCIDENT_HEATMAP',
              'LIGHTING_COVERAGE',
              'SAFE_HAVEN_POINTS',
              'EMERGENCY_FACILITIES',
              'ROAD_HAZARD_MARKERS',
              'PUBLIC_TRANSPORT_POINTS',
              'COMMUNITY_REPORTS',
            ],
          },
        );
        if (!mountedRef.current || fetchSeqRef.current !== seq) return;
        lastFetchedRef.current = { lat: center.lat, lon: center.lon, filterKey };
        setIntelligence(data);
        setUsingCachedSnapshot(false);
        setCachedIsStale(false);
        setCachedAt(null);
        void cacheNightIntelligenceLocally(cacheKey, data).catch(
          () => undefined,
        );
      } catch {
        if (!mountedRef.current || fetchSeqRef.current !== seq) return;
        const cached =
          await getCachedNightIntelligenceLocally<NightIntelligenceResponseDto>(
            cacheKey,
          ).catch(() => null);
        if (cached && mountedRef.current && fetchSeqRef.current === seq) {
          setIntelligence(cached.data);
          setUsingCachedSnapshot(true);
          setCachedIsStale(cached.isStale);
          setCachedAt(cached.updatedAt);
        }
      } finally {
        if (mountedRef.current && fetchSeqRef.current === seq) {
          setLoadingLayers(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (fetchTimerRef.current) {
      clearTimeout(fetchTimerRef.current);
    }
    fetchTimerRef.current = setTimeout(() => {
      void loadIntelligence(viewportCenter, filters);
    }, 350);

    return () => {
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    };
  }, [viewportCenter, filters, loadIntelligence]);

  const handleSearch = async (): Promise<void> => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    try {
      setSearching(true);
      const hits = await searchNightMapPlaces(
        trimmed,
        userLocation ?? viewportCenter,
      );
      if (!mountedRef.current) return;
      setSearchResults(hits);
      if (hits.length === 0) {
        Alert.alert(
          'No Matches',
          'Try a city landmark, hospital, police station, or "19.8762, 75.3433".',
        );
      }
    } catch {
      if (!mountedRef.current) return;
      Alert.alert(
        'Search Unavailable',
        'Could not search places right now. Check connection or enter coordinates directly.',
      );
    } finally {
      if (mountedRef.current) {
        setSearching(false);
      }
    }
  };

  const handlePickSearchResult = (hit: MapSearchResultDto): void => {
    setSearchResults([]);
    setSearchQuery(hit.label);
    setTappedPoint({ lat: hit.lat, lon: hit.lon, label: hit.label });
    setViewportCenter({ lat: hit.lat, lon: hit.lon });
    cameraRef.current?.easeTo({
      center: [hit.lon, hit.lat],
      zoom: 14.5,
      duration: 500,
    });
  };

  const handleOpenSafeHavens = async (
    openNowOnly: boolean = false,
    categories?: FacilityCategoryCode[],
  ): Promise<void> => {
    setShowSafeHavens(true);
    const target = userLocation ?? viewportCenter;
    try {
      setLoadingHavens(true);
      const res = await fetchSafeHavens({
        lat: target.lat,
        lon: target.lon,
        radiusMeters: 4000,
        openNowOnly,
        categories,
      });
      if (!mountedRef.current) return;
      setSafeHavensData(res);
    } catch {
      if (!mountedRef.current) return;
      Alert.alert(
        'Safe Havens Unavailable',
        'Could not fetch nearby Safe Havens while offline or unreachable.',
      );
    } finally {
      if (mountedRef.current) {
        setLoadingHavens(false);
      }
    }
  };

  const handleOpenInsights = async (
    overridePreset?: TimePresetFilter,
  ): Promise<void> => {
    const nextFilters = overridePreset
      ? { ...filters, timePreset: overridePreset }
      : filters;
    if (overridePreset) {
      setFilters(nextFilters);
    }
    setShowInsights(true);
    try {
      setLoadingInsights(true);
      const [data, collective] = await Promise.all([
        fetchNightIntelligenceInsights(
          {
            lat: viewportCenter.lat,
            lon: viewportCenter.lon,
            radiusMeters: 4500,
          },
          nextFilters,
        ),
        fetchCollectiveRouteMemory({
          lat: viewportCenter.lat,
          lon: viewportCenter.lon,
          radiusMeters: 4500,
        }).catch(() => null),
      ]);
      if (!mountedRef.current) return;
      setInsightsData(data);
      setCollectiveMemoryData(collective);
    } catch {
      if (!mountedRef.current) return;
      setInsightsData(null);
      setCollectiveMemoryData(null);
    } finally {
      if (mountedRef.current) {
        setLoadingInsights(false);
      }
    }
  };

  const handleNavigateSafeRoute = async (
    endLat: number,
    endLon: number,
    label: string,
  ): Promise<void> => {
    if (creatingRoute) return;
    try {
      setCreatingRoute(true);
      const origin = userLocation ?? viewportCenter;
      const trip = await createTrip({
        title: `Safe Route to ${label.slice(0, 36)}`,
        startLat: origin.lat,
        startLon: origin.lon,
        endLat,
        endLon,
      });
      if (!mountedRef.current) return;
      setSelectedMarker(null);
      setShowSafeHavens(false);
      navigation.navigate('TripDetail', { tripId: trip.id });
    } catch {
      if (!mountedRef.current) return;
      Alert.alert(
        'Route Creation Failed',
        'Could not start a protected trip right now. Use External Maps for offline directions.',
      );
    } finally {
      if (mountedRef.current) {
        setCreatingRoute(false);
      }
    }
  };

  const handleFlagReport = async (reportId: string): Promise<void> => {
    try {
      const res = await flagCommunityReport(
        reportId,
        'Flagged by map user as inaccurate or outdated.',
      );
      Alert.alert(
        'Report Flagged',
        `Flag recorded (count: ${res.flagCount}, status: ${res.moderationStatus}).`,
      );
      setSelectedMarker(null);
      void loadIntelligence(viewportCenter, filters);
    } catch (err: unknown) {
      Alert.alert(
        'Cannot Flag',
        err instanceof Error ? err.message : 'Already flagged or unavailable.',
      );
    }
  };

  const handleZoomStep = (delta: number): void => {
    const nextZoom = Math.min(18, Math.max(8, zoomLevel + delta));
    setZoomLevel(nextZoom);
    cameraRef.current?.easeTo({
      center: [viewportCenter.lon, viewportCenter.lat],
      zoom: nextZoom,
      duration: 220,
    });
  };

  const markerCountsByCategory = useMemo(() => {
    const markers = intelligence?.markers ?? [];
    const zones = intelligence?.layers.safetyZones ?? [];
    return {
      highRiskZones: zones.filter((z) => z.zoneLevel === 'HIGH_RISK').length,
      moderateRiskZones: zones.filter((z) => z.zoneLevel === 'MODERATE_RISK')
        .length,
      positiveSafetyZones: zones.filter(
        (z) => z.zoneLevel === 'POSITIVE_INDICATOR',
      ).length,
      unknownDataAreas: zones.filter((z) => z.zoneLevel === 'UNKNOWN_DATA')
        .length,
      hospitals: markers.filter(
        (m) => m.category === 'HOSPITAL' || m.category === 'CLINIC',
      ).length,
      police: markers.filter((m) => m.category === 'POLICE_STATION').length,
      pharmacies: markers.filter((m) => m.category === 'PHARMACY').length,
      petrolPumps: markers.filter((m) => m.category === 'PETROL_PUMP').length,
      publicFacilities: markers.filter((m) => m.category === 'PUBLIC_TOILET')
        .length,
      lighting: markers.filter((m) => m.category === 'STREETLIGHT').length,
      safeFacilities: markers.filter((m) =>
        ['BUSINESS_24_7', 'ASSISTANCE_PARTNER'].includes(m.category),
      ).length,
      transit: markers.filter(
        (m) => m.category === 'BUS_STOP' || m.category === 'RAILWAY_STATION',
      ).length,
      communityReports: markers.filter(
        (m) => m.layerType === 'COMMUNITY_REPORTS',
      ).length,
    };
  }, [intelligence?.markers, intelligence?.layers.safetyZones]);

  const userLocationGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: userLocation
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Point',
                coordinates: [userLocation.lon, userLocation.lat],
              },
            },
          ]
        : [],
    }),
    [userLocation],
  );
  const handlePressMarker = useCallback((found: IntelligenceMarkerDto) => {
    setSelectedSafetyZone(null);
    setSelectedMarker(found);
    setTappedPoint({ lat: found.lat, lon: found.lon, label: found.name });
  }, []);

  const handlePressSafetyZone = useCallback((zone: SafetyZoneFeatureDto) => {
    setSelectedMarker(null);
    setSelectedSafetyZone(zone);
  }, []);

  const handlePressCluster = useCallback((lon: number, lat: number) => {
    const nextZoom = Math.min(16, zoomLevelRef.current + 2);
    zoomLevelRef.current = nextZoom;
    setZoomLevel(nextZoom);
    cameraRef.current?.easeTo({
      center: [lon, lat],
      zoom: nextZoom,
      duration: 300,
    });
  }, []);

  const tappedPointGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: tappedPoint
        ? [
            {
              type: 'Feature',
              properties: {
                label: tappedPoint.label ?? 'Selected Destination',
              },
              geometry: {
                type: 'Point',
                coordinates: [tappedPoint.lon, tappedPoint.lat],
              },
            },
          ]
        : [],
    }),
    [tappedPoint],
  );

  const selectedMarkerDistance = useMemo(() => {
    if (!selectedMarker || !userLocation) return null;
    return Math.round(
      haversineMeters(userLocation, {
        lat: selectedMarker.lat,
        lon: selectedMarker.lon,
      }),
    );
  }, [selectedMarker, userLocation]);

  const handleSelectHaven = (haven: SafeHavenItemDto): void => {
    setShowSafeHavens(false);
    setTappedPoint({ lat: haven.lat, lon: haven.lon, label: haven.name });
    cameraRef.current?.easeTo({
      center: [haven.lon, haven.lat],
      zoom: 15.5,
      duration: 400,
    });
    setSelectedMarker({
      id: haven.id,
      name: haven.name,
      category: haven.category,
      layerType: 'SAFE_HAVEN_POINTS',
      lat: haven.lat,
      lon: haven.lon,
      coordinatePrecision: haven.coordinatePrecision,
      source: haven.source,
      license: haven.license,
      lastUpdatedAt: haven.lastUpdatedAt,
      verificationStatus:
        haven.verificationStatus as IntelligenceMarkerDto['verificationStatus'],
      dataState: haven.dataState as IntelligenceMarkerDto['dataState'],
      openingHours: haven.openingHours,
      isOpenNow: haven.isOpenNow,
      isAssistancePartner: haven.isAssistancePartner,
      confidence: haven.confidence,
      coverageNote: haven.emergencyHelpDisclaimer,
      address: haven.address,
      phone: haven.phone,
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.bgDeep }]}>
      <MapLibreMap
        ref={mapRef}
        style={styles.map}
        mapStyle={activeMapStyle}
        compass
        compassPosition={{ top: 146, left: 12 }}
        onDidFailLoadingMap={() =>
          setStyleFallbackTier((t) => (t < 2 ? ((t + 1) as 0 | 1 | 2) : 2))
        }
        onRegionDidChange={(e) => {
          try {
            const center = e?.nativeEvent?.center;
            const z = e?.nativeEvent?.zoom;
            if (typeof z === 'number' && Number.isFinite(z)) {
              zoomLevelRef.current = z;
              if (Math.abs(z - zoomLevel) >= 0.7) {
                setZoomLevel(z);
              }
            }
            if (Array.isArray(center) && center.length >= 2) {
              const lon = Number(center[0]);
              const lat = Number(center[1]);
              if (
                Number.isFinite(lat) &&
                Number.isFinite(lon) &&
                haversineMeters(viewportCenter, { lat, lon }) >= 400
              ) {
                setViewportCenter({ lat, lon });
              }
            }
          } catch {
            // Ignore malformed region event during screen transitions
          }
        }}
        onPress={(e) => {
          try {
            const coords = e?.nativeEvent?.lngLat;
            if (!Array.isArray(coords) || coords.length < 2) return;
            const lon = Number(coords[0]);
            const lat = Number(coords[1]);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
            setTappedPoint({ lat, lon });
            setSearchResults([]);
          } catch {
            // Ignore transient map tap errors
          }
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [initialLon, initialLat],
            zoom: 13,
          }}
        />

        <SafetyMapLayers
          mapTheme={mapTheme}
          preferences={layerPreferences}
          markers={intelligence?.markers ?? []}
          safetyZones={intelligence?.layers.safetyZones ?? []}
          showHeatmaps
          onPressMarker={handlePressMarker}
          onPressSafetyZone={handlePressSafetyZone}
          onPressCluster={handlePressCluster}
        />

        {/* Selected / Searched Destination Pin */}
        <GeoJSONSource id="tapped-point" data={tappedPointGeoJson}>
          <Layer
            id="tapped-point-halo"
            type="circle"
            paint={{
              'circle-color': '#DC2626',
              'circle-radius': 5.5,
              'circle-opacity': 0.8,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
          <Layer
            id="tapped-point-pin"
            type="symbol"
            layout={{
              'icon-image': 'destination-pin',
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                10,
                0.32,
                13,
                0.40,
                16,
                0.48,
              ],
              'icon-anchor': 'bottom',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'text-field': ['get', 'label'],
              'text-font': MAP_SYMBOL_TEXT_FONT,
              'text-size': 11,
              'text-offset': [0, 0.3],
              'text-anchor': 'top',
              'text-max-width': 12,
              'text-optional': true,
            }}
            paint={{
              'text-color': theme.textPrimary,
              'text-halo-color': theme.bgSurface,
              'text-halo-width': 1.8,
            }}
          />
        </GeoJSONSource>

        {/* Current User Location */}
        <GeoJSONSource id="user-gps" data={userLocationGeoJson}>
          <Layer
            id="user-gps-puck"
            type="circle"
            paint={{
              'circle-color': '#2563EB',
              'circle-radius': 8.5,
              'circle-stroke-width': 3,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
        </GeoJSONSource>
      </MapLibreMap>

      {/* Top Overlay: Search + Quick Controls */}
      <SafeAreaView style={styles.topOverlay} pointerEvents="box-none">
        <View style={styles.searchRow}>
          <Pressable
            style={[
              styles.backBtn,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderStrong,
              },
            ]}
            onPress={() => navigation.goBack()}
            accessibilityLabel="Back to trips"
          >
            <Text style={[styles.backBtnText, { color: theme.textPrimary }]}>
              Back
            </Text>
          </Pressable>
          <TextInput
            style={[
              styles.searchInput,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderStrong,
                color: theme.textPrimary,
              },
            ]}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => void handleSearch()}
            placeholder="Search hospitals, police, locality, or lat, lon"
            placeholderTextColor={theme.textMuted}
            returnKeyType="search"
          />
          <Pressable
            style={[
              styles.searchGoBtn,
              { backgroundColor: theme.accentPrimary },
            ]}
            onPress={() => void handleSearch()}
          >
            {searching ? (
              <ActivityIndicator size="small" color={theme.onPrimary} />
            ) : (
              <Text style={[styles.searchGoText, { color: theme.onPrimary }]}>
                Go
              </Text>
            )}
          </Pressable>
        </View>

        {searchResults.length > 0 && (
          <View
            style={[
              styles.searchDropdown,
              {
                backgroundColor: theme.bgSurface,
                borderColor: theme.borderStrong,
              },
            ]}
          >
            <ScrollView style={{ maxHeight: 190 }}>
              {searchResults.map((hit) => (
                <Pressable
                  key={hit.id}
                  style={[
                    styles.searchHit,
                    { borderBottomColor: theme.borderSubtle },
                  ]}
                  onPress={() => handlePickSearchResult(hit)}
                >
                  <Text
                    style={[styles.searchHitTitle, { color: theme.textPrimary }]}
                  >
                    {hit.label}
                  </Text>
                  <Text
                    style={[styles.searchHitSub, { color: theme.textMuted }]}
                    numberOfLines={1}
                  >
                    {hit.subtitle} · {hit.source}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Freshness & Coverage Strip */}
        <View style={styles.statusStrip}>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: !isOnline
                    ? '#D97706'
                    : usingCachedSnapshot
                      ? '#D97706'
                      : '#059669',
                },
              ]}
            />
            <Text style={[styles.statusText, { color: theme.textSecondary }]}>
              {!isOnline
                ? usingCachedSnapshot && cachedIsStale
                  ? 'Offline · Stale cache (>24h)'
                  : 'Offline · Cached map data'
                : usingCachedSnapshot
                  ? `Cached ${cachedAt ? new Date(cachedAt).toLocaleTimeString() : ''}`
                  : intelligence
                    ? `${intelligence.coverage.cityName} · ${intelligence.markers.length} map points`
                    : 'Loading safety map...'}
            </Text>
          </View>
          {loadingLayers && (
            <ActivityIndicator size="small" color={theme.accentPrimary} />
          )}
        </View>

        {/* Action Chips Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.topChips}
        >
          <Pressable
            style={[
              styles.pillBtn,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderStrong,
              },
            ]}
            onPress={() => setShowLayers(true)}
          >
            <Text style={[styles.pillBtnText, { color: theme.textPrimary }]}>
              Layers ({Object.values(layerPreferences).filter(Boolean).length}/9)
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.pillBtn,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderStrong,
              },
            ]}
            onPress={() => setShowFilters(true)}
          >
            <Text style={[styles.pillBtnText, { color: theme.textPrimary }]}>
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.pillBtn,
              {
                backgroundColor: '#ECFDF5',
                borderColor: '#6EE7B7',
              },
            ]}
            onPress={() => void handleOpenSafeHavens(false)}
          >
            <Text style={[styles.pillBtnText, { color: '#065F46' }]}>
              Safe Havens
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.pillBtn,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderStrong,
              },
            ]}
            onPress={() => void handleOpenInsights()}
          >
            <Text style={[styles.pillBtnText, { color: theme.textPrimary }]}>
              Insights
            </Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>

      {/* Floating Right Rail: Theme Toggle, Layers, Zoom, GPS, Report */}
      <View
        style={[
          styles.rightRail,
          {
            bottom:
              insets.bottom + (tappedPoint && !selectedMarker ? 156 : 82),
          },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: theme.bgGlass,
              borderColor:
                mapTheme === 'night' ? theme.accentSky : theme.borderStrong,
            },
          ]}
          onPress={toggleMapTheme}
          accessibilityLabel={
            mapTheme === 'night' ? 'Switch to Light Map' : 'Switch to Night Map'
          }
        >
          <ThemeToggleIcon mode={mapTheme} size={18} color={theme.textPrimary} />
        </Pressable>
        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: theme.bgGlass,
              borderColor: theme.borderStrong,
            },
          ]}
          onPress={() => setShowLayers(true)}
          accessibilityLabel="Toggle map layers"
        >
          <LayersStackIcon size={18} color={theme.textPrimary} />
        </Pressable>
        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: theme.bgGlass,
              borderColor: theme.borderStrong,
            },
          ]}
          onPress={() => handleZoomStep(1)}
          accessibilityLabel="Zoom in"
        >
          <Text style={[styles.railBtnText, { color: theme.textPrimary }]}>
            +
          </Text>
        </Pressable>
        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: theme.bgGlass,
              borderColor: theme.borderStrong,
            },
          ]}
          onPress={() => handleZoomStep(-1)}
          accessibilityLabel="Zoom out"
        >
          <Text style={[styles.railBtnText, { color: theme.textPrimary }]}>
            -
          </Text>
        </Pressable>
        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: theme.bgGlass,
              borderColor: theme.borderStrong,
            },
          ]}
          onPress={() => void refreshUserLocation(true)}
          accessibilityLabel="Center on current location"
        >
          <CompassRecenterIcon size={18} color={theme.accentPrimary} />
        </Pressable>
        <Pressable
          style={[styles.railBtn, styles.reportRailBtn]}
          onPress={() => {
            setReportCoords(tappedPoint ?? userLocation ?? viewportCenter);
            setShowReportModal(true);
          }}
          accessibilityLabel="Report concern"
        >
          <Text style={styles.reportRailText}>+RPT</Text>
        </Pressable>
      </View>

      {/* Bottom Legend & Coordinate Inspector */}
      <View
        style={[
          styles.bottomDock,
          { bottom: Math.max(12, insets.bottom + 10) },
        ]}
        pointerEvents="box-none"
      >
        {tappedPoint && !selectedMarker && (
          <View
            style={[
              styles.coordCard,
              {
                backgroundColor: theme.bgGlass,
                borderColor: theme.borderStrong,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.coordTitle, { color: theme.textPrimary }]}>
                {tappedPoint.label ?? 'Selected Map Point'}
              </Text>
              <Text style={[styles.coordSub, { color: theme.accentPrimary }]}>
                {tappedPoint.lat.toFixed(5)}, {tappedPoint.lon.toFixed(5)}
              </Text>
            </View>
            <Pressable
              style={[
                styles.coordAction,
                { backgroundColor: theme.accentPrimary },
              ]}
              onPress={() =>
                void handleNavigateSafeRoute(
                  tappedPoint.lat,
                  tappedPoint.lon,
                  tappedPoint.label ?? 'Selected Point',
                )
              }
            >
              <Text style={[styles.coordActionText, { color: theme.onPrimary }]}>
                Safe Route
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.coordActionSecondary,
                {
                  backgroundColor: theme.bgCardElevated,
                  borderColor: theme.borderSubtle,
                },
              ]}
              onPress={() => {
                setReportCoords({
                  lat: tappedPoint.lat,
                  lon: tappedPoint.lon,
                });
                setShowReportModal(true);
              }}
            >
              <Text
                style={[styles.coordActionSecText, { color: theme.textPrimary }]}
              >
                Report
              </Text>
            </Pressable>
            <Pressable
              style={styles.coordDismiss}
              onPress={() => setTappedPoint(null)}
            >
              <Text style={[styles.coordDismissText, { color: theme.textMuted }]}>
                X
              </Text>
            </Pressable>
          </View>
        )}

        <Pressable
          style={[
            styles.legendBar,
            {
              backgroundColor: theme.bgGlass,
              borderColor: theme.borderSubtle,
            },
          ]}
          onPress={() => setShowLayers(true)}
        >
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.legendRow}>
              <View style={styles.legendChip}>
                <View style={[styles.legendSwatch, { backgroundColor: '#DC2626' }]} />
                <Text style={[styles.legendLabel, { color: theme.textSecondary }]}>
                  High Risk
                </Text>
              </View>
              <View style={styles.legendChip}>
                <View style={[styles.legendSwatch, { backgroundColor: '#D97706' }]} />
                <Text style={[styles.legendLabel, { color: theme.textSecondary }]}>
                  Moderate
                </Text>
              </View>
              <View style={styles.legendChip}>
                <View style={[styles.legendSwatch, { backgroundColor: '#059669' }]} />
                <Text style={[styles.legendLabel, { color: theme.textSecondary }]}>
                  Safe Support
                </Text>
              </View>
              <View style={styles.legendChip}>
                <View style={[styles.legendSwatch, { backgroundColor: '#64748B' }]} />
                <Text style={[styles.legendLabel, { color: theme.textSecondary }]}>
                  Unknown
                </Text>
              </View>
              {resolveNightLayersFromPreferences(layerPreferences)
                .filter((l) => l === 'EMERGENCY_FACILITIES' || l === 'SAFE_HAVEN_POINTS' || l === 'PUBLIC_TRANSPORT_POINTS')
                .map((layerKey: NightLayerKey) => {
                  const meta = NIGHT_LAYER_META[layerKey];
                  return (
                    <View key={layerKey} style={styles.legendChip}>
                      <View
                        style={[
                          styles.legendSwatch,
                          { backgroundColor: meta.color },
                        ]}
                      />
                      <Text
                        style={[
                          styles.legendLabel,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {meta.shortLabel}
                      </Text>
                    </View>
                  );
                })}
            </View>
          </ScrollView>
        </Pressable>
      </View>

      {/* Bottom Sheets & Modals */}
      <MapLayerControlSheet
        visible={showLayers}
        mapTheme={mapTheme}
        preferences={layerPreferences}
        counts={markerCountsByCategory}
        onToggleCategory={toggleLayerPreference}
        onToggleMapTheme={toggleMapTheme}
        onResetAll={resetLayerPreferences}
        onClearAll={clearAllFilterLayers}
        onClose={() => setShowLayers(false)}
      />

      {selectedSafetyZone ? (
        <SafetyZoneDetailSheet
          zone={selectedSafetyZone}
          mapTheme={mapTheme}
          onClose={() => setSelectedSafetyZone(null)}
        />
      ) : null}

      <NightFilterSheet
        visible={showFilters}
        filters={filters}
        onChange={setFilters}
        onClose={() => setShowFilters(false)}
      />

      <MarkerDetailSheet
        marker={selectedMarker}
        distanceMeters={selectedMarkerDistance}
        mapTheme={mapTheme}
        onClose={() => setSelectedMarker(null)}
        onNavigateSafeRoute={(lat, lon, label) =>
          void handleNavigateSafeRoute(lat, lon, label)
        }
        onReportAtLocation={(lat, lon) => {
          setSelectedMarker(null);
          setReportCoords({ lat, lon });
          setShowReportModal(true);
        }}
        onFlagReport={(reportId) => void handleFlagReport(reportId)}
      />

      <SafeHavenDiscoverySheet
        visible={showSafeHavens}
        loading={loadingHavens}
        data={safeHavensData}
        onRefresh={(openNow, cats) => void handleOpenSafeHavens(openNow, cats)}
        onSelectHaven={handleSelectHaven}
        onNavigateSafeRoute={(lat, lon, label) =>
          void handleNavigateSafeRoute(lat, lon, label)
        }
        onClose={() => setShowSafeHavens(false)}
      />

      <CommunityReportModal
        visible={showReportModal}
        coords={reportCoords}
        isOnline={isOnline}
        onSubmitted={() => void loadIntelligence(viewportCenter, filters, true)}
        onClose={() => setShowReportModal(false)}
      />

      <NightInsightsSheet
        visible={showInsights}
        loading={loadingInsights}
        insights={insightsData}
        collectiveMemory={collectiveMemoryData}
        activeTimePreset={filters.timePreset}
        onChangeTimePreset={(preset) => void handleOpenInsights(preset)}
        onFocusLocation={(lat, lon) => {
          setShowInsights(false);
          setTappedPoint({ lat, lon, label: 'Insight Cluster' });
          setViewportCenter({ lat, lon });
          cameraRef.current?.easeTo({
            center: [lon, lat],
            zoom: 15,
            duration: 450,
          });
        }}
        onClose={() => setShowInsights(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 44,
    justifyContent: 'center',
  },
  backBtnText: { fontSize: 13, fontWeight: '700' },
  searchInput: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    minHeight: 44,
  },
  searchGoBtn: {
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 11,
    minHeight: 44,
    justifyContent: 'center',
  },
  searchGoText: { fontWeight: '700', fontSize: 13 },
  searchDropdown: {
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 6,
    overflow: 'hidden',
  },
  searchHit: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchHitTitle: { fontSize: 13, fontWeight: '600' },
  searchHitSub: { fontSize: 11, marginTop: 2 },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 11, fontWeight: '600' },
  topChips: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 8,
  },
  pillBtn: {
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderWidth: 1,
    minHeight: 36,
    justifyContent: 'center',
  },
  pillBtnText: { fontSize: 12, fontWeight: '700' },
  rightRail: {
    position: 'absolute',
    right: 12,
    bottom: 100,
    gap: 8,
  },
  railBtn: {
    width: 46,
    height: 46,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  railBtnText: { fontSize: 18, fontWeight: '700' },
  reportRailBtn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#D97706',
  },
  reportRailText: { color: '#B45309', fontSize: 11, fontWeight: '800' },
  bottomDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 14,
    gap: 8,
  },
  coordCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
  },
  coordTitle: { fontSize: 12, fontWeight: '700' },
  coordSub: { fontSize: 11, marginTop: 2, fontWeight: '600' },
  coordAction: {
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  coordActionText: { fontSize: 11, fontWeight: '700' },
  coordActionSecondary: {
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    minHeight: 38,
    justifyContent: 'center',
  },
  coordActionSecText: { fontSize: 11, fontWeight: '600' },
  coordDismiss: { paddingHorizontal: 8, paddingVertical: 6 },
  coordDismissText: { fontWeight: '700', fontSize: 12 },
  legendBar: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  legendChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendSwatch: { width: 9, height: 9, borderRadius: 5 },
  legendLabel: { fontSize: 11, fontWeight: '600' },
});

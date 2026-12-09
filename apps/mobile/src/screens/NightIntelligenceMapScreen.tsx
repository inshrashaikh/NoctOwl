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
import { SafeAreaView } from 'react-native-safe-area-context';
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
  heatmapCellsToGeoJson,
  IntelligenceMarkerDto,
  lightingSegmentsToGeoJson,
  MapSearchResultDto,
  markersToGeoJson,
  NightIntelligenceInsightsDto,
  NightIntelligenceResponseDto,
  NightMapFilters,
  SafeHavenItemDto,
  SafeHavensResponseDto,
  searchNightMapPlaces,
  TimePresetFilter,
} from '../api/nightIntelligence';
import { createTrip } from '../api/trips';
import { haversineMeters } from '../bot/routeDeviation';
import { CommunityReportModal } from '../components/nightMap/CommunityReportModal';
import { MarkerDetailSheet } from '../components/nightMap/MarkerDetailSheet';
import { NIGHT_THEME } from '../components/nightMap/nightMapTheme';
import { NightFilterSheet } from '../components/nightMap/NightFilterSheet';
import { NightInsightsSheet } from '../components/nightMap/NightInsightsSheet';
import { NightLayerLegendSheet } from '../components/nightMap/NightLayerLegendSheet';
import { SafeHavenDiscoverySheet } from '../components/nightMap/SafeHavenDiscoverySheet';
import {
  cacheNightIntelligenceLocally,
  getCachedNightIntelligenceLocally,
} from '../db/queue';
import {
  getNightMapStyle,
  NIGHT_LAYER_META,
  NightLayerKey,
} from '../utils/nightMapStyle';

type Props = NativeStackScreenProps<RootStackParamList, 'NightIntelligenceMap'>;

const DEFAULT_COORDS: [number, number] = [75.3433, 19.8762]; // Chhatrapati Sambhajinagar

export function NightIntelligenceMapScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const initialLat = route.params?.initialLat ?? DEFAULT_COORDS[1];
  const initialLon = route.params?.initialLon ?? DEFAULT_COORDS[0];

  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const fetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const mapStyle = useMemo(() => getNightMapStyle(), []);
  const activeFilterCount = useMemo(
    () => countActiveFilters(filters),
    [filters],
  );

  // Connectivity listener
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(Boolean(state.isConnected && state.isInternetReachable !== false));
    });
    return () => unsub();
  }, []);

  // Battery-friendly focus-aware GPS lookup
  const refreshUserLocation = useCallback(async (recenter: boolean) => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setUserLocation(null);
        if (recenter) {
          Alert.alert(
            'Location Permission Needed',
            'Enable location permission to center the Night Intelligence Map on your current position.',
          );
        }
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      };
      setUserLocation(coords);
      if (recenter) {
        setViewportCenter(coords);
        cameraRef.current?.easeTo({
          center: [coords.lon, coords.lat],
          zoom: 14,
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
    async (center: { lat: number; lon: number }, activeFilters: NightMapFilters) => {
      const cacheKey = `night:${center.lat.toFixed(2)}:${center.lon.toFixed(2)}:${activeFilters.timePreset}`;
      try {
        setLoadingLayers(true);
        const radiusMeters = zoomLevel < 12 ? 7500 : 3500;
        const data = await fetchNightIntelligenceLayers(
          { lat: center.lat, lon: center.lon, radiusMeters },
          activeFilters,
        );
        setIntelligence(data);
        setUsingCachedSnapshot(false);
        setCachedIsStale(false);
        setCachedAt(null);
        void cacheNightIntelligenceLocally(cacheKey, data).catch(
          () => undefined,
        );
      } catch {
        const cached =
          await getCachedNightIntelligenceLocally<NightIntelligenceResponseDto>(
            cacheKey,
          ).catch(() => null);
        if (cached) {
          setIntelligence(cached.data);
          setUsingCachedSnapshot(true);
          setCachedIsStale(cached.isStale);
          setCachedAt(cached.updatedAt);
        }
      } finally {
        setLoadingLayers(false);
      }
    },
    [zoomLevel],
  );

  useEffect(() => {
    if (fetchTimerRef.current) {
      clearTimeout(fetchTimerRef.current);
    }
    fetchTimerRef.current = setTimeout(() => {
      void loadIntelligence(viewportCenter, filters);
    }, 450);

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
      setSearchResults(hits);
      if (hits.length === 0) {
        Alert.alert(
          'No Matches',
          'Try a city, landmark, or coordinates like "19.8762, 75.3433".',
        );
      }
    } catch {
      Alert.alert(
        'Search Unavailable',
        'Could not search places right now. Check connection or enter coordinates directly.',
      );
    } finally {
      setSearching(false);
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
      setSafeHavensData(res);
    } catch {
      Alert.alert(
        'Safe Havens Unavailable',
        'Could not fetch nearby Safe Havens while offline or unreachable.',
      );
    } finally {
      setLoadingHavens(false);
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
          { lat: viewportCenter.lat, lon: viewportCenter.lon, radiusMeters: 4500 },
          nextFilters,
        ),
        fetchCollectiveRouteMemory({
          lat: viewportCenter.lat,
          lon: viewportCenter.lon,
          radiusMeters: 4500,
        }).catch(() => null),
      ]);
      setInsightsData(data);
      setCollectiveMemoryData(collective);
    } catch {
      setInsightsData(null);
      setCollectiveMemoryData(null);
    } finally {
      setLoadingInsights(false);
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
      setSelectedMarker(null);
      setShowSafeHavens(false);
      navigation.navigate('TripDetail', { tripId: trip.id });
    } catch {
      Alert.alert(
        'Route Creation Failed',
        'Could not start a protected trip right now. Use Open Directions for external map navigation.',
      );
    } finally {
      setCreatingRoute(false);
    }
  };

  const handleToggleLayer = (layer: NightLayerKey): void => {
    setFilters((prev) => {
      const exists = prev.layers.includes(layer);
      const layers = exists
        ? prev.layers.filter((l) => l !== layer)
        : [...prev.layers, layer];
      return { ...prev, layers };
    });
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

  const markersGeoJson = useMemo(
    () => markersToGeoJson(intelligence?.markers ?? []),
    [intelligence?.markers],
  );
  const activityHeatmapGeoJson = useMemo(
    () =>
      heatmapCellsToGeoJson(
        intelligence?.layers.nightActivityHeatmap.cells ?? [],
      ),
    [intelligence?.layers.nightActivityHeatmap.cells],
  );
  const incidentHeatmapGeoJson = useMemo(
    () =>
      heatmapCellsToGeoJson(intelligence?.layers.incidentHeatmap.cells ?? []),
    [intelligence?.layers.incidentHeatmap.cells],
  );
  const lightingGeoJson = useMemo(
    () =>
      lightingSegmentsToGeoJson(
        intelligence?.layers.lightingCoverage.segments ?? [],
      ),
    [intelligence?.layers.lightingCoverage.segments],
  );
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
  const tappedPointGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: tappedPoint
        ? [
            {
              type: 'Feature',
              properties: {},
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
    });
  };

  return (
    <View style={styles.container}>
      <MapLibreMap
        ref={mapRef}
        style={styles.map}
        mapStyle={mapStyle}
        preferredFramesPerSecond={60}
        compass
        compassPosition={{ top: 138, left: 12 }}
        onRegionDidChange={(e) => {
          const [lon, lat] = e.nativeEvent.center;
          setZoomLevel(e.nativeEvent.zoom);
          setViewportCenter({ lat, lon });
        }}
        onPress={(e) => {
          const [lon, lat] = e.nativeEvent.lngLat;
          setTappedPoint({ lat, lon });
          setSearchResults([]);
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [initialLon, initialLat],
            zoom: 13,
          }}
        />

        {/* Layer 1: Night Activity Heatmap (Aggregated k>=5) */}
        <GeoJSONSource id="night-activity-cells" data={activityHeatmapGeoJson}>
          <Layer
            id="night-activity-fill"
            type="fill"
            paint={{
              'fill-color': '#06B6D4',
              'fill-opacity': [
                'interpolate',
                ['linear'],
                ['get', 'intensity'],
                0,
                0.14,
                1,
                0.48,
              ],
            }}
          />
        </GeoJSONSource>

        {/* Layer 2: Incident Heatmap */}
        <GeoJSONSource id="incident-heatmap-cells" data={incidentHeatmapGeoJson}>
          <Layer
            id="incident-heatmap-fill"
            type="fill"
            paint={{
              'fill-color': '#F97316',
              'fill-opacity': [
                'interpolate',
                ['linear'],
                ['get', 'intensity'],
                0,
                0.15,
                1,
                0.52,
              ],
            }}
          />
        </GeoJSONSource>

        {/* Layer 3: Lighting Coverage Corridor Proxy */}
        <GeoJSONSource id="lighting-segments" data={lightingGeoJson}>
          <Layer
            id="lighting-lines"
            type="line"
            paint={{
              'line-color': ['get', 'color'],
              'line-width': 4,
              'line-opacity': 0.82,
            }}
          />
        </GeoJSONSource>

        {/* Layers 4-8: Clustered Intelligence Markers */}
        <GeoJSONSource
          id="night-markers"
          data={markersGeoJson}
          cluster
          clusterRadius={48}
          clusterMaxZoom={13}
          onPress={(e) => {
            e.stopPropagation();
            const feature = e.nativeEvent.features?.[0];
            if (!feature) return;
            const props = (feature.properties ?? {}) as Record<string, unknown>;
            if (props.cluster && feature.geometry.type === 'Point') {
              const [lon, lat] = feature.geometry.coordinates;
              cameraRef.current?.easeTo({
                center: [lon, lat],
                zoom: Math.min(16, zoomLevel + 2),
                duration: 300,
              });
              return;
            }
            const id = String(props.id ?? '');
            const found = intelligence?.markers.find((m) => m.id === id);
            if (found) {
              setSelectedMarker(found);
              setTappedPoint({ lat: found.lat, lon: found.lon, label: found.name });
            }
          }}
        >
          <Layer
            id="marker-clusters"
            type="circle"
            filter={['has', 'point_count']}
            paint={{
              'circle-color': '#0EA5E9',
              'circle-radius': [
                'step',
                ['get', 'point_count'],
                16,
                10,
                21,
                30,
                26,
              ],
              'circle-stroke-width': 2,
              'circle-stroke-color': '#E0F2FE',
              'circle-opacity': 0.9,
            }}
          />
          <Layer
            id="cluster-count-text"
            type="symbol"
            filter={['has', 'point_count']}
            layout={{
              'text-field': ['to-string', ['get', 'point_count']],
              'text-size': 12,
            }}
            paint={{
              'text-color': '#040814',
            }}
          />
          <Layer
            id="unclustered-markers"
            type="circle"
            filter={['!', ['has', 'point_count']]}
            paint={{
              'circle-color': ['get', 'color'],
              'circle-radius': 8,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#F8FAFC',
            }}
          />
        </GeoJSONSource>

        {/* Tapped coordinate pin */}
        <GeoJSONSource id="tapped-point" data={tappedPointGeoJson}>
          <Layer
            id="tapped-point-circle"
            type="circle"
            paint={{
              'circle-color': '#22D3EE',
              'circle-radius': 9,
              'circle-stroke-width': 3,
              'circle-stroke-color': '#040814',
            }}
          />
        </GeoJSONSource>

        {/* Current User Location */}
        <GeoJSONSource id="user-gps" data={userLocationGeoJson}>
          <Layer
            id="user-gps-puck"
            type="circle"
            paint={{
              'circle-color': '#38BDF8',
              'circle-radius': 8,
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
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            accessibilityLabel="Back to trips"
          >
            <Text style={styles.backBtnText}>Back</Text>
          </Pressable>
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => void handleSearch()}
            placeholder="City, locality, address, or lat, lon"
            placeholderTextColor={NIGHT_THEME.textMuted}
            returnKeyType="search"
          />
          <Pressable
            style={styles.searchGoBtn}
            onPress={() => void handleSearch()}
          >
            {searching ? (
              <ActivityIndicator size="small" color={NIGHT_THEME.bgDeep} />
            ) : (
              <Text style={styles.searchGoText}>Go</Text>
            )}
          </Pressable>
        </View>

        {searchResults.length > 0 && (
          <View style={styles.searchDropdown}>
            <ScrollView style={{ maxHeight: 190 }}>
              {searchResults.map((hit) => (
                <Pressable
                  key={hit.id}
                  style={styles.searchHit}
                  onPress={() => handlePickSearchResult(hit)}
                >
                  <Text style={styles.searchHitTitle}>{hit.label}</Text>
                  <Text style={styles.searchHitSub} numberOfLines={1}>
                    {hit.subtitle} • {hit.source}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Freshness & Coverage Strip */}
        <View style={styles.statusStrip}>
          <View style={styles.statusPill}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: !isOnline
                    ? '#F59E0B'
                    : usingCachedSnapshot
                      ? '#F59E0B'
                      : '#10B981',
                },
              ]}
            />
            <Text style={styles.statusText}>
              {!isOnline
                ? usingCachedSnapshot && cachedIsStale
                  ? 'OFFLINE • STALE CACHE (>24H)'
                  : 'OFFLINE • CACHED VIEW'
                : usingCachedSnapshot
                  ? `${cachedIsStale ? 'STALE CACHE' : 'CACHED'} ${cachedAt ? new Date(cachedAt).toLocaleTimeString() : ''}`
                  : intelligence
                    ? `${intelligence.coverage.cityName} • OSM ${intelligence.freshness.osmCacheStatus}`
                    : 'Loading Night Intelligence...'}
            </Text>
          </View>
          {loadingLayers && (
            <ActivityIndicator size="small" color={NIGHT_THEME.accentSky} />
          )}
        </View>

        {/* Action Chips Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.topChips}
        >
          <Pressable
            style={styles.pillBtn}
            onPress={() => setShowFilters(true)}
          >
            <Text style={styles.pillBtnText}>
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Text>
          </Pressable>
          <Pressable
            style={styles.pillBtn}
            onPress={() => setShowLayers(true)}
          >
            <Text style={styles.pillBtnText}>
              Layers ({filters.layers.length}/8)
            </Text>
          </Pressable>
          <Pressable
            style={[styles.pillBtn, styles.havenPill]}
            onPress={() => void handleOpenSafeHavens(false)}
          >
            <Text style={styles.pillBtnText}>Safe Havens</Text>
          </Pressable>
          <Pressable
            style={styles.pillBtn}
            onPress={() => void handleOpenInsights()}
          >
            <Text style={styles.pillBtnText}>Insights</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>

      {/* Floating Right Rail: Zoom, GPS, Report */}
      <View style={styles.rightRail} pointerEvents="box-none">
        <Pressable
          style={styles.railBtn}
          onPress={() => handleZoomStep(1)}
          accessibilityLabel="Zoom in"
        >
          <Text style={styles.railBtnText}>+</Text>
        </Pressable>
        <Pressable
          style={styles.railBtn}
          onPress={() => handleZoomStep(-1)}
          accessibilityLabel="Zoom out"
        >
          <Text style={styles.railBtnText}>-</Text>
        </Pressable>
        <Pressable
          style={styles.railBtn}
          onPress={() => void refreshUserLocation(true)}
          accessibilityLabel="Center on current location"
        >
          <Text style={styles.railSmallText}>GPS</Text>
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
      <View style={styles.bottomDock} pointerEvents="box-none">
        {tappedPoint && !selectedMarker && (
          <View style={styles.coordCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.coordTitle}>
                {tappedPoint.label ?? 'Selected Map Point'}
              </Text>
              <Text style={styles.coordSub}>
                {tappedPoint.lat.toFixed(6)}, {tappedPoint.lon.toFixed(6)}
              </Text>
            </View>
            <Pressable
              style={styles.coordAction}
              onPress={() =>
                void handleNavigateSafeRoute(
                  tappedPoint.lat,
                  tappedPoint.lon,
                  tappedPoint.label ?? 'Selected Point',
                )
              }
            >
              <Text style={styles.coordActionText}>Safe Route</Text>
            </Pressable>
            <Pressable
              style={styles.coordActionSecondary}
              onPress={() => {
                setReportCoords({
                  lat: tappedPoint.lat,
                  lon: tappedPoint.lon,
                });
                setShowReportModal(true);
              }}
            >
              <Text style={styles.coordActionSecText}>Report</Text>
            </Pressable>
            <Pressable
              style={styles.coordDismiss}
              onPress={() => setTappedPoint(null)}
            >
              <Text style={styles.coordDismissText}>X</Text>
            </Pressable>
          </View>
        )}

        <Pressable
          style={styles.legendBar}
          onPress={() => setShowLayers(true)}
        >
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.legendRow}>
              {filters.layers.map((layerKey) => {
                const meta = NIGHT_LAYER_META[layerKey];
                return (
                  <View key={layerKey} style={styles.legendChip}>
                    <View
                      style={[
                        styles.legendSwatch,
                        { backgroundColor: meta.color },
                      ]}
                    />
                    <Text style={styles.legendLabel}>{meta.shortLabel}</Text>
                  </View>
                );
              })}
              {intelligence &&
                !intelligence.layers.nightActivityHeatmap.available && (
                  <Text style={styles.unavailableTag}>
                    • Live Crowd: Unavailable
                  </Text>
                )}
            </View>
          </ScrollView>
        </Pressable>
      </View>

      {/* Bottom Sheets & Modals */}
      <NightFilterSheet
        visible={showFilters}
        filters={filters}
        onChange={setFilters}
        onClose={() => setShowFilters(false)}
      />

      <NightLayerLegendSheet
        visible={showLayers}
        enabledLayers={filters.layers}
        intelligence={intelligence}
        onToggleLayer={handleToggleLayer}
        onClose={() => setShowLayers(false)}
      />

      <MarkerDetailSheet
        marker={selectedMarker}
        distanceMeters={selectedMarkerDistance}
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
        onSubmitted={() => void loadIntelligence(viewportCenter, filters)}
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
  container: {
    flex: 1,
    backgroundColor: NIGHT_THEME.bgDeep,
  },
  map: {
    flex: 1,
  },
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
    backgroundColor: NIGHT_THEME.bgGlass,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  backBtnText: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  searchInput: {
    flex: 1,
    backgroundColor: NIGHT_THEME.bgGlass,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    color: NIGHT_THEME.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  searchGoBtn: {
    backgroundColor: NIGHT_THEME.accentSky,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchGoText: {
    color: NIGHT_THEME.bgDeep,
    fontWeight: '700',
    fontSize: 13,
  },
  searchDropdown: {
    backgroundColor: NIGHT_THEME.bgSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    marginTop: 6,
    overflow: 'hidden',
  },
  searchHit: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: NIGHT_THEME.borderSubtle,
  },
  searchHitTitle: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  searchHitSub: {
    color: NIGHT_THEME.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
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
    backgroundColor: NIGHT_THEME.bgGlass,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusText: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  topChips: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 8,
  },
  pillBtn: {
    backgroundColor: NIGHT_THEME.bgGlass,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
  },
  havenPill: {
    borderColor: 'rgba(16, 185, 129, 0.5)',
    backgroundColor: 'rgba(6, 78, 59, 0.85)',
  },
  pillBtnText: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  rightRail: {
    position: 'absolute',
    right: 12,
    bottom: 118,
    gap: 8,
  },
  railBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: NIGHT_THEME.bgGlass,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railBtnText: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  railSmallText: {
    color: NIGHT_THEME.accentSky,
    fontSize: 11,
    fontWeight: '800',
  },
  reportRailBtn: {
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    borderColor: NIGHT_THEME.amber,
  },
  reportRailText: {
    color: '#FCD34D',
    fontSize: 11,
    fontWeight: '800',
  },
  bottomDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 16,
    gap: 8,
  },
  coordCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: NIGHT_THEME.bgGlass,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderStrong,
  },
  coordTitle: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  coordSub: {
    color: NIGHT_THEME.accentCyan,
    fontSize: 11,
    marginTop: 2,
  },
  coordAction: {
    backgroundColor: NIGHT_THEME.accentSky,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  coordActionText: {
    color: NIGHT_THEME.bgDeep,
    fontSize: 11,
    fontWeight: '700',
  },
  coordActionSecondary: {
    backgroundColor: NIGHT_THEME.bgCardElevated,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  coordActionSecText: {
    color: NIGHT_THEME.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  coordDismiss: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  coordDismissText: {
    color: NIGHT_THEME.textMuted,
    fontWeight: '700',
    fontSize: 12,
  },
  legendBar: {
    backgroundColor: NIGHT_THEME.bgGlass,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: NIGHT_THEME.borderSubtle,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendSwatch: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendLabel: {
    color: NIGHT_THEME.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  unavailableTag: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: '600',
  },
});

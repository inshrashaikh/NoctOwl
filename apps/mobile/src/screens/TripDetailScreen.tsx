import {
  Camera,
  CameraRef,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
} from '@maplibre/maplibre-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootStackParamList } from '../../App';
import {
  fetchNightIntelligenceLayers,
  fetchSafeHavens,
  IntelligenceMarkerDto,
  NightIntelligenceResponseDto,
  SafeHavenItemDto,
  SafetyZoneFeatureDto,
  searchNightMapPlaces,
} from '../api/nightIntelligence';
import {
  getLocationSharingStatus,
  startLocationSharingSession,
} from '../api/safety';
import {
  calculateSafeRoute,
  geocodeAddress,
  GeocodeResult,
  getTrip,
  getTripMarkers,
  getTripTrail,
  RouteDetail,
  safeCheck,
  SafeRouteResponse,
  selectTripRoute,
  triggerEmergency,
  updateTripStatus,
} from '../api/trips';
import {
  createSavedPlace,
  deleteSavedPlace,
  listSavedPlaces,
  SavedPlaceCategory,
  SavedPlaceItem,
} from '../api/users';
import { extractRouteCoordinates } from '../bot/routeDeviation';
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
import { MarkerDetailSheet } from '../components/nightMap/MarkerDetailSheet';
import { getMapOverlayTheme } from '../components/nightMap/nightMapTheme';
import { StatusBadge } from '../components/StatusBadge';
import {
  cacheNightIntelligenceLocally,
  cacheTripRouteLocally,
  enqueue,
  getCachedNightIntelligenceLocally,
  getCachedTripRouteLocally,
} from '../db/queue';
import {
  startTripTracking,
  stopTripTracking,
} from '../location/trackingService';
import { socketClient } from '../realtime/socketClient';
import { useMapSettingsStore } from '../store/mapSettingsStore';
import {
  MapLocationPoint,
  TripSummary,
  useTripStore,
} from '../store/tripStore';
import { LIGHT_UI_THEME } from '../theme/noctowlTheme';
import { flush } from '../sync/syncEngine';
import { buildCompletedTripSummary } from '../utils/navigationProgress';
import { getMapStyleForTheme } from '../utils/nightMapStyle';
import { decodePolyline } from '../utils/polyline';

type Props = NativeStackScreenProps<RootStackParamList, 'TripDetail'>;

const ShapeSource = GeoJSONSource;
const LineLayer = Layer;

const SAMBHAJINAGAR_CENTER: [number, number] = [75.3433, 19.8762];
const SAVED_PLACES_CACHE_KEY = 'saved_places:cache';

const SAVED_CATEGORIES: Array<{ value: SavedPlaceCategory; label: string }> = [
  { value: 'HOME', label: 'Home' },
  { value: 'WORK', label: 'Work' },
  { value: 'CAMPUS', label: 'Campus' },
  { value: 'HOSPITAL', label: 'Hospital' },
  { value: 'FAVORITE', label: 'Favorite' },
];

function formatEtaClock(etaMinutes?: number | null): string | null {
  if (!etaMinutes || !Number.isFinite(etaMinutes)) return null;
  const arrival = new Date(Date.now() + Math.max(1, etaMinutes) * 60_000);
  return arrival.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface PlaceOption {
  label: string;
  lat: number;
  lon: number;
  source?: string;
}

function buildRouteGeoJson(route?: RouteDetail | null): GeoJSON.FeatureCollection {
  if (!route?.legs?.length) {
    return { type: 'FeatureCollection', features: [] };
  }
  const coords: [number, number][] = [];
  for (const leg of route.legs) {
    const decoded = decodePolyline(leg.shape);
    if (decoded.length > 0) coords.push(...decoded);
  }
  if (coords.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: {},
      },
    ],
  };
}

export function TripDetailScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const { tripId, initialDestinationQuery } = route.params;
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [recordedTrail, setRecordedTrail] = useState<MapLocationPoint[]>([]);
  const [cachedRouteDistanceKm, setCachedRouteDistanceKm] = useState<
    number | null
  >(null);

  const plannedRouteCoords = useTripStore((state) => state.plannedRouteCoords);
  const activeDeviation = useTripStore((state) => state.activeDeviation);
  const setActiveTrip = useTripStore((state) => state.setActiveTrip);
  const setActiveDeviation = useTripStore((state) => state.setActiveDeviation);
  const setPlannedRouteCoords = useTripStore(
    (state) => state.setPlannedRouteCoords,
  );

  const mapTheme = useMapSettingsStore((s) => s.mapTheme);
  const toggleMapTheme = useMapSettingsStore((s) => s.toggleMapTheme);
  const layerPreferences = useMapSettingsStore((s) => s.layerPreferences);
  const toggleLayerPreference = useMapSettingsStore(
    (s) => s.toggleLayerPreference,
  );
  const resetLayerPreferences = useMapSettingsStore(
    (s) => s.resetLayerPreferences,
  );
  const clearAllFilterLayers = useMapSettingsStore(
    (s) => s.clearAllFilterLayers,
  );
  const insets = useSafeAreaInsets();
  const overlayTheme = useMemo(() => getMapOverlayTheme(mapTheme), [mapTheme]);
  const [styleFallbackTier, setStyleFallbackTier] = useState<0 | 1 | 2>(0);

  const cameraRef = useRef<CameraRef>(null);
  const expandedCameraRef = useRef<CameraRef>(null);
  const mapZoomRef = useRef<number>(12.5);
  const lastPreviewAutoKeyRef = useRef<string | null>(null);

  const [isMapExpanded, setIsMapExpanded] = useState<boolean>(false);
  const [mapTouching, setMapTouching] = useState<boolean>(false);

  // Origin state (GPS + manual fallback)
  const [originCoords, setOriginCoords] = useState<PlaceOption | null>(null);
  const [gpsStatus, setGpsStatus] = useState<
    'CHECKING' | 'LOCKED' | 'DENIED' | 'UNAVAILABLE'
  >('CHECKING');
  const [showManualOrigin, setShowManualOrigin] = useState<boolean>(false);
  const [originQuery, setOriginQuery] = useState<string>('');
  const [originResults, setOriginResults] = useState<PlaceOption[]>([]);
  const [searchingOrigin, setSearchingOrigin] = useState<boolean>(false);

  // Destination & Autocomplete state
  const [destinationQuery, setDestinationQuery] = useState<string>(
    initialDestinationQuery ?? '',
  );
  const [geocoding, setGeocoding] = useState<boolean>(false);
  const [geocodeResults, setGeocodeResults] = useState<PlaceOption[]>([]);
  const [selectedDestination, setSelectedDestination] =
    useState<PlaceOption | null>(null);

  // Map tap selection state
  const [mapPickMode, setMapPickMode] = useState<
    'origin' | 'destination' | null
  >(null);

  // Saved Places state
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceItem[]>([]);
  const [showSavePlaceForm, setShowSavePlaceForm] = useState<boolean>(false);
  const [saveLabel, setSaveLabel] = useState<string>('');
  const [saveCategory, setSaveCategory] =
    useState<SavedPlaceCategory>('FAVORITE');

  // Safe route & alternatives state
  const [loadingRoute, setLoadingRoute] = useState<boolean>(false);
  const [safeRouteData, setSafeRouteData] = useState<SafeRouteResponse | null>(
    null,
  );
  const [selectedAltKind, setSelectedAltKind] =
    useState<string>('safety_prioritized');
  const [nearbySafeHavens, setNearbySafeHavens] = useState<SafeHavenItemDto[]>(
    [],
  );
  const [acceptedGuardianCount, setAcceptedGuardianCount] = useState<number>(0);
  const [shareOnStart, setShareOnStart] = useState<boolean>(true);

  useEffect(() => {
    const syncSharingState = () => {
      void getLocationSharingStatus()
        .then((s) => {
          setAcceptedGuardianCount(s.acceptedGuardianCount);
          setShareOnStart(s.autoShareTrips);
        })
        .catch(() => undefined);
    };
    syncSharingState();
    const unsub = navigation.addListener('focus', syncSharingState);
    return unsub;
  }, [navigation]);

  // Intelligence overlay & sheets
  const [intelligence, setIntelligence] =
    useState<NightIntelligenceResponseDto | null>(null);
  const [selectedMarker, setSelectedMarker] =
    useState<IntelligenceMarkerDto | null>(null);
  const [selectedSafetyZone, setSelectedSafetyZone] =
    useState<SafetyZoneFeatureDto | null>(null);
  const [showLayersSheet, setShowLayersSheet] = useState<boolean>(false);

  // Inactivity & Deviation alerts
  const [deviationAlert, setDeviationAlert] = useState<string | null>(null);
  const [inactivityPrompt, setInactivityPrompt] = useState<string | null>(null);

  const originDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const destDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isCompletedOrCancelled =
    trip?.status === 'COMPLETED' || trip?.status === 'CANCELLED';

  const activeMapStyle = useMemo(
    () => getMapStyleForTheme(mapTheme, styleFallbackTier),
    [mapTheme, styleFallbackTier],
  );

  useEffect(() => {
    setStyleFallbackTier(0);
  }, [mapTheme]);

  const searchPlacesUnified = useCallback(
    async (query: string): Promise<PlaceOption[]> => {
      const trimmed = query.trim();
      if (trimmed.length < 2) return [];
      try {
        const bias = originCoords
          ? { lat: originCoords.lat, lon: originCoords.lon }
          : { lat: SAMBHAJINAGAR_CENTER[1], lon: SAMBHAJINAGAR_CENTER[0] };
        const backendHits = await searchNightMapPlaces(trimmed, bias);
        if (backendHits.length > 0) {
          return backendHits.map((h) => ({
            label: h.label,
            lat: h.lat,
            lon: h.lon,
            source: h.source,
          }));
        }
      } catch {
        // Fallback to direct Nominatim lookup
      }
      const nominatimHits: GeocodeResult[] = await geocodeAddress(trimmed);
      return nominatimHits
        .map((r) => ({
          label: r.display_name,
          lat: parseFloat(r.lat),
          lon: parseFloat(r.lon),
          source: 'Nominatim',
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
    },
    [originCoords],
  );

  const detectGpsOrigin = useCallback(async (forcePrompt: boolean = false) => {
    setGpsStatus('CHECKING');
    try {
      const existing = await Location.getForegroundPermissionsAsync();
      let granted = existing.granted;
      if (!granted && (forcePrompt || existing.canAskAgain)) {
        const req = await Location.requestForegroundPermissionsAsync();
        granted = req.granted;
      }
      if (!granted) {
        setGpsStatus('DENIED');
        setShowManualOrigin(true);
        return;
      }

      const pos =
        (await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }).catch(() => null)) ??
        (await Location.getLastKnownPositionAsync().catch(() => null));

      if (!pos) {
        setGpsStatus('UNAVAILABLE');
        setShowManualOrigin(true);
        return;
      }

      setOriginCoords({
        label: `Current GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        source: 'GPS',
      });
      setGpsStatus('LOCKED');
      setShowManualOrigin(false);
    } catch {
      setGpsStatus('UNAVAILABLE');
      setShowManualOrigin(true);
    }
  }, []);

  const loadSavedPlaces = useCallback(async () => {
    try {
      const places = await listSavedPlaces();
      setSavedPlaces(places);
      await cacheNightIntelligenceLocally(SAVED_PLACES_CACHE_KEY, places);
    } catch {
      const cached = await getCachedNightIntelligenceLocally<SavedPlaceItem[]>(
        SAVED_PLACES_CACHE_KEY,
      ).catch(() => null);
      if (cached?.data) {
        setSavedPlaces(cached.data);
      }
    }
  }, []);

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const data = await getTrip(tripId);
        setTrip(data);
        setActiveTrip(data);

        const markersData = await getTripMarkers(tripId).catch(() => null);
        if (markersData?.start) {
          setOriginCoords({
            label: `Trip Origin (${markersData.start.lat.toFixed(4)}, ${markersData.start.lon.toFixed(4)})`,
            lat: markersData.start.lat,
            lon: markersData.start.lon,
          });
          setGpsStatus('LOCKED');
        } else if (data.startLat != null && data.startLon != null) {
          setOriginCoords({
            label: `Trip Start (${data.startLat.toFixed(4)}, ${data.startLon.toFixed(4)})`,
            lat: data.startLat,
            lon: data.startLon,
          });
          setGpsStatus('LOCKED');
        } else if (
          data.status !== 'COMPLETED' &&
          data.status !== 'CANCELLED'
        ) {
          void detectGpsOrigin(false);
        }

        if (markersData?.end) {
          setSelectedDestination({
            label: `Destination (${markersData.end.lat.toFixed(4)}, ${markersData.end.lon.toFixed(4)})`,
            lat: markersData.end.lat,
            lon: markersData.end.lon,
          });
        } else if (data.endLat != null && data.endLon != null) {
          setSelectedDestination({
            label: `Destination (${data.endLat.toFixed(4)}, ${data.endLon.toFixed(4)})`,
            lat: data.endLat,
            lon: data.endLon,
          });
        }

        if (useTripStore.getState().activeDeviation?.tripId !== tripId) {
          setActiveDeviation(null);
        }
        setPlannedRouteCoords([]);
        try {
          const trailData = await getTripTrail(tripId);
          setRecordedTrail(trailData.locations ?? []);
          if (trailData.route) {
            void cacheTripRouteLocally(tripId, trailData.route).catch(
              () => undefined,
            );
            setPlannedRouteCoords(extractRouteCoordinates(trailData.route));
            const raw = trailData.route as {
              trip?: { summary?: { length?: number } };
              distanceKm?: number;
            };
            const km =
              raw?.distanceKm ??
              (typeof raw?.trip?.summary?.length === 'number'
                ? Number(raw.trip.summary.length.toFixed(2))
                : null);
            setCachedRouteDistanceKm(km);
          }
        } catch {
          const cached = await getCachedTripRouteLocally(tripId).catch(
            () => null,
          );
          if (cached) {
            setPlannedRouteCoords(extractRouteCoordinates(cached));
          }
        }
      } catch {
        Alert.alert('Error', 'Could not load trip details.');
      }
    };
    void load();
    void loadSavedPlaces();
  }, [
    tripId,
    setActiveTrip,
    setActiveDeviation,
    setPlannedRouteCoords,
    detectGpsOrigin,
    loadSavedPlaces,
  ]);

  const getActiveCamera = useCallback(
    () => (isMapExpanded ? expandedCameraRef.current : cameraRef.current),
    [isMapExpanded],
  );

  const fitBoundsOnCamera = useCallback(
    (
      targetCam: CameraRef | null,
      pts: [number, number][],
      padding = { top: 44, right: 44, bottom: 44, left: 44 },
    ) => {
      if (!targetCam || pts.length === 0) return;
      if (pts.length === 1) {
        targetCam.easeTo({
          center: pts[0],
          zoom: 14.2,
          duration: 380,
        });
        return;
      }
      let minLon = Infinity;
      let maxLon = -Infinity;
      let minLat = Infinity;
      let maxLat = -Infinity;
      for (const [lon, lat] of pts) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
      if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return;
      const padLon = Math.max(0.004, (maxLon - minLon) * 0.16);
      const padLat = Math.max(0.004, (maxLat - minLat) * 0.16);
      targetCam.fitBounds(
        [minLon - padLon, minLat - padLat, maxLon + padLon, maxLat + padLat],
        { padding, duration: 420 },
      );
    },
    [],
  );

  const handleRecenterMap = useCallback(
    (preferExpanded?: boolean) => {
      const targetCam =
        preferExpanded ?? isMapExpanded
          ? expandedCameraRef.current
          : cameraRef.current;
      const pts: [number, number][] = [];
      if (originCoords) pts.push([originCoords.lon, originCoords.lat]);
      if (selectedDestination) {
        pts.push([selectedDestination.lon, selectedDestination.lat]);
      }
      for (const p of plannedRouteCoords) pts.push([p.lon, p.lat]);
      for (const t of recordedTrail) pts.push([t.lon, t.lat]);
      if (pts.length > 0) {
        fitBoundsOnCamera(
          targetCam,
          pts,
          preferExpanded ?? isMapExpanded
            ? { top: 120, right: 64, bottom: 230, left: 40 }
            : { top: 36, right: 36, bottom: 36, left: 36 },
        );
      } else {
        targetCam?.easeTo({
          center: SAMBHAJINAGAR_CENTER,
          zoom: 13,
          duration: 380,
        });
      }
    },
    [
      isMapExpanded,
      originCoords,
      selectedDestination,
      plannedRouteCoords,
      recordedTrail,
      fitBoundsOnCamera,
    ],
  );

  const handleZoomDelta = useCallback(
    (delta: number) => {
      const nextZoom = Math.max(9, Math.min(18, mapZoomRef.current + delta));
      mapZoomRef.current = nextZoom;
      getActiveCamera()?.zoomTo(nextZoom, { duration: 240 });
    },
    [getActiveCamera],
  );

  // Fetch nearby map highlights (Hospitals, Police, Black Spots) for preview & completed view
  const mapCenter = useMemo<[number, number]>(() => {
    if (selectedDestination) {
      return [selectedDestination.lon, selectedDestination.lat];
    }
    if (originCoords) {
      return [originCoords.lon, originCoords.lat];
    }
    if (recordedTrail.length > 0) {
      return [recordedTrail[0].lon, recordedTrail[0].lat];
    }
    return SAMBHAJINAGAR_CENTER;
  }, [originCoords, selectedDestination, recordedTrail]);

  useEffect(() => {
    const [lon, lat] = mapCenter;
    void fetchNightIntelligenceLayers(
      { lat, lon, radiusMeters: 4500 },
      {
        timePreset: 'LAST_7D',
        customFrom: '',
        customTo: '',
        timeOfDay: [],
        activityLevels: [],
        openNowOnly: false,
        incidentCategories: [],
        infrastructureCategories: [],
        workforceContexts: [],
        layers: [
          'LIGHTING_COVERAGE',
          'SAFE_HAVEN_POINTS',
          'EMERGENCY_FACILITIES',
          'ROAD_HAZARD_MARKERS',
          'PUBLIC_TRANSPORT_POINTS',
          'COMMUNITY_REPORTS',
        ],
      },
    )
      .then(setIntelligence)
      .catch(() => undefined);
  }, [mapCenter]);

  // Fit bounds when completed trip routes/trail load
  useEffect(() => {
    if (!isCompletedOrCancelled) return;
    const pts: [number, number][] = [];
    if (originCoords) pts.push([originCoords.lon, originCoords.lat]);
    if (selectedDestination) {
      pts.push([selectedDestination.lon, selectedDestination.lat]);
    }
    for (const p of plannedRouteCoords) pts.push([p.lon, p.lat]);
    for (const t of recordedTrail) pts.push([t.lon, t.lat]);
    if (pts.length < 2) return;

    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of pts) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const padLon = Math.max(0.004, (maxLon - minLon) * 0.14);
    const padLat = Math.max(0.004, (maxLat - minLat) * 0.14);
    setTimeout(() => {
      cameraRef.current?.fitBounds(
        [minLon - padLon, minLat - padLat, maxLon + padLon, maxLat + padLat],
        { padding: { top: 28, right: 28, bottom: 28, left: 28 }, duration: 400 },
      );
    }, 220);
  }, [
    isCompletedOrCancelled,
    originCoords,
    selectedDestination,
    plannedRouteCoords,
    recordedTrail,
  ]);

  // Socket listener for deviation and inactivity
  useEffect(() => {
    const socket = socketClient.getSocket();
    if (!socket) return;

    const onDeviation = (data: { distanceMeters?: number; distance?: number }) => {
      const dist = data.distanceMeters ?? data.distance ?? 500;
      setDeviationAlert(
        `Route Deviation Alert! You have deviated ${dist}m from safe route.`,
      );
    };

    const onInactivity = (data: { message: string }) => {
      setInactivityPrompt(data.message || 'Are you safe? No movement detected.');
    };

    socket.on('trip:deviation', onDeviation);
    socket.on('trip:inactivity_check', onInactivity);

    return () => {
      socket.off('trip:deviation', onDeviation);
      socket.off('trip:inactivity_check', onInactivity);
    };
  }, []);

  const handleOriginTextChange = (text: string) => {
    setOriginQuery(text);
    if (originDebounceRef.current) clearTimeout(originDebounceRef.current);
    if (text.trim().length < 2) {
      setOriginResults([]);
      return;
    }
    originDebounceRef.current = setTimeout(() => {
      setSearchingOrigin(true);
      void searchPlacesUnified(text)
        .then(setOriginResults)
        .finally(() => setSearchingOrigin(false));
    }, 350);
  };

  const handleDestinationTextChange = (text: string) => {
    setDestinationQuery(text);
    if (destDebounceRef.current) clearTimeout(destDebounceRef.current);
    if (text.trim().length < 2) {
      setGeocodeResults([]);
      return;
    }
    destDebounceRef.current = setTimeout(() => {
      setGeocoding(true);
      void searchPlacesUnified(text)
        .then(setGeocodeResults)
        .finally(() => setGeocoding(false));
    }, 350);
  };

  const handleSearchDestination = async (): Promise<void> => {
    if (destinationQuery.trim().length < 2) return;
    try {
      setGeocoding(true);
      const results = await searchPlacesUnified(destinationQuery.trim());
      setGeocodeResults(results);
      if (results.length === 0) {
        Alert.alert(
          'No Results',
          'No matching places found. Try another search or tap the map to select.',
        );
      }
    } finally {
      setGeocoding(false);
    }
  };

    const handleSelectOrigin = (item: PlaceOption) => {
    setOriginCoords(item);
    setOriginQuery(item.label);
    setOriginResults([]);
    setShowManualOrigin(false);
    setMapPickMode(null);
    getActiveCamera()?.easeTo({
      center: [item.lon, item.lat],
      zoom: Math.max(13.5, mapZoomRef.current),
      duration: 380,
    });
  };

  const handleSelectDestination = (item: PlaceOption) => {
    setSelectedDestination(item);
    setDestinationQuery(item.label);
    setGeocodeResults([]);
    setMapPickMode(null);
    if (originCoords) {
      fitBoundsOnCamera(getActiveCamera(), [
        [originCoords.lon, originCoords.lat],
        [item.lon, item.lat],
      ]);
    } else {
      getActiveCamera()?.easeTo({
        center: [item.lon, item.lat],
        zoom: 14,
        duration: 380,
      });
    }
  };

  const handleSaveDestinationPlace = async (): Promise<void> => {
    if (!selectedDestination) return;
    const label = saveLabel.trim() || selectedDestination.label.split(',')[0];
    try {
      await createSavedPlace({
        label,
        category: saveCategory,
        address: selectedDestination.label,
        lat: selectedDestination.lat,
        lon: selectedDestination.lon,
      });
      setShowSavePlaceForm(false);
      setSaveLabel('');
      await loadSavedPlaces();
      Alert.alert('Place Saved', `"${label}" added to your Saved Places.`);
    } catch {
      Alert.alert('Save Failed', 'Could not save place while offline.');
    }
  };

  const handleDeleteSavedPlace = async (id: string): Promise<void> => {
    try {
      await deleteSavedPlace(id);
      await loadSavedPlaces();
    } catch {
      Alert.alert('Error', 'Could not remove saved place.');
    }
  };

  const handleMapTap = (event: unknown): void => {
    if (!mapPickMode || isCompletedOrCancelled) return;
    const ev = event as {
      nativeEvent?: { lngLat?: [number, number] };
      geometry?: { coordinates?: [number, number] };
      coordinates?: [number, number];
    };
    const coords =
      ev.nativeEvent?.lngLat ?? ev.geometry?.coordinates ?? ev.coordinates;
    if (!coords || coords.length < 2) return;
    const [lon, lat] = coords;
    const picked: PlaceOption = {
      label: `Map Point (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      lat,
      lon,
      source: 'Map Tap',
    };
    if (mapPickMode === 'origin') {
      handleSelectOrigin(picked);
    } else {
      handleSelectDestination(picked);
    }
  };

  const handleSelectAlternative = async (alt: RouteDetail): Promise<void> => {
    const kind = alt.kind ?? 'safety_prioritized';
    setSelectedAltKind(kind);
    const decoded = alt.legs.flatMap((l) => decodePolyline(l.shape));
    if (decoded.length > 0) {
      setPlannedRouteCoords(decoded.map(([lon, lat]) => ({ lat, lon })));
    }
    const routePayload = {
      trip: {
        summary: alt.routeSummary,
        legs: alt.legs,
      },
    };
    void cacheTripRouteLocally(tripId, routePayload).catch(() => undefined);
    try {
      await selectTripRoute(tripId, {
        routeSummary: alt.routeSummary,
        legs: alt.legs,
      });
    } catch {
      // Non-fatal if offline; local cache & store updated
    }
  };

  const handleFindSafeRoute = async (): Promise<void> => {
    if (!originCoords) {
      Alert.alert(
        'Origin Required',
        'Enable GPS or pick a manual starting point before calculating routes.',
      );
      setShowManualOrigin(true);
      return;
    }
    if (!selectedDestination) {
      Alert.alert(
        'Destination Required',
        'Search, choose a Saved Place, or tap the map to select your destination.',
      );
      return;
    }

    try {
      setLoadingRoute(true);
      const res = await calculateSafeRoute(tripId, {
        startLat: originCoords.lat,
        startLon: originCoords.lon,
        endLat: selectedDestination.lat,
        endLon: selectedDestination.lon,
      });
      setSafeRouteData(res);
      setSelectedAltKind(res.recommended.kind ?? 'safety_prioritized');

      const recDecoded = res.recommended.legs.flatMap((l) =>
        decodePolyline(l.shape),
      );
      if (recDecoded.length > 0) {
        setPlannedRouteCoords(recDecoded.map(([lon, lat]) => ({ lat, lon })));
        fitBoundsOnCamera(
          getActiveCamera(),
          [
            [originCoords.lon, originCoords.lat],
            [selectedDestination.lon, selectedDestination.lat],
            ...recDecoded.filter((_, i) => i % 4 === 0),
          ],
          isMapExpanded
            ? { top: 120, right: 64, bottom: 230, left: 40 }
            : { top: 36, right: 36, bottom: 36, left: 36 },
        );
      } else {
        fitBoundsOnCamera(getActiveCamera(), [
          [originCoords.lon, originCoords.lat],
          [selectedDestination.lon, selectedDestination.lat],
        ]);
      }
      void cacheTripRouteLocally(tripId, {
        trip: {
          summary: res.recommended.routeSummary,
          legs: res.recommended.legs,
        },
      }).catch(() => undefined);

      void fetchSafeHavens({
        lat: selectedDestination.lat,
        lon: selectedDestination.lon,
        radiusMeters: 2000,
      })
        .then((havenRes) => setNearbySafeHavens(havenRes.havens.slice(0, 5)))
        .catch(() => setNearbySafeHavens([]));
    } catch (err) {
      console.warn('Find safe route error:', err);
      Alert.alert(
        'Routing Notice',
        'Could not calculate route. Verify Valhalla routing service or coordinate coverage.',
      );
    } finally {
      setLoadingRoute(false);
    }
  };

  // Auto-calculate Route Preview alternatives when Origin + Destination are chosen (stays in Preview mode; never auto-starts active navigation)
  useEffect(() => {
    if (
      isCompletedOrCancelled ||
      !originCoords ||
      !selectedDestination ||
      loadingRoute
    ) {
      return;
    }
    const key = `${originCoords.lat.toFixed(4)},${originCoords.lon.toFixed(4)}->${selectedDestination.lat.toFixed(4)},${selectedDestination.lon.toFixed(4)}`;
    if (lastPreviewAutoKeyRef.current === key) {
      return;
    }
    lastPreviewAutoKeyRef.current = key;
    void handleFindSafeRoute();
  }, [
    isCompletedOrCancelled,
    originCoords,
    selectedDestination,
    loadingRoute,
    handleFindSafeRoute,
  ]);

  const handleStartNavigation = async (): Promise<void> => {
    if (trip?.status === 'PLANNED' && !selectedDestination) {
      Alert.alert(
        'Destination Required',
        'Search, pick a Saved Place, or tap the map to select your destination before starting navigation.',
      );
      return;
    }
    try {
      if (activeAlternative) {
        await selectTripRoute(tripId, {
          routeSummary: activeAlternative.routeSummary,
          legs: activeAlternative.legs,
        }).catch(() => undefined);
      }
      const updated =
        trip?.status === 'ACTIVE'
          ? trip
          : await updateTripStatus(tripId, 'ACTIVE');
      setTrip(updated);
      setActiveTrip(updated);
      if (shareOnStart && acceptedGuardianCount > 0) {
        await startLocationSharingSession({
          tripId,
          durationMinutes: 180,
        }).catch(() => undefined);
      }
      socketClient.joinTrip(tripId);
      await startTripTracking(tripId);
      navigation.navigate('LiveMap', { tripId });
    } catch {
      await enqueue('TRIP_STATUS', { tripId, status: 'ACTIVE' });
      Alert.alert('Queued Offline', 'Trip start queued for offline sync.');
      navigation.navigate('LiveMap', { tripId });
    }
  };

  const handleStopTrip = async (): Promise<void> => {
    try {
      await stopTripTracking();
      socketClient.leaveTrip(tripId);
      setActiveDeviation(null);
      const updated = await updateTripStatus(tripId, 'COMPLETED');
      setTrip(updated);
      setActiveTrip(updated);
      setDeviationAlert(null);
      setInactivityPrompt(null);
    } catch {
      await enqueue('TRIP_STATUS', { tripId, status: 'COMPLETED' });
      Alert.alert('Queued Offline', 'Trip completion queued for sync.');
    }
  };

  const handleSafeCheckAcknowledge = async (): Promise<void> => {
    try {
      await safeCheck(tripId);
      setInactivityPrompt(null);
      Alert.alert(
        'Safe Confirmed',
        'Inactivity check acknowledged. Escalation cancelled.',
      );
    } catch {
      Alert.alert('Error', 'Could not submit safe check.');
    }
  };

  const handleSos = async (): Promise<void> => {
    try {
      const res = await triggerEmergency(tripId, { source: 'mobile_sos' });
      Alert.alert(
        'SOS Sent',
        `Emergency alert queued (ID: ${res.notificationId.slice(0, 8)}...)`,
      );
    } catch {
      try {
        await enqueue('EMERGENCY', {
          tripId,
          metadata: { source: 'mobile_sos_offline' },
        });
        Alert.alert(
          'Offline SOS Queued',
          'Network unavailable. Emergency alert queued locally and will send once reconnected.',
        );
        void flush();
      } catch {
        Alert.alert('SOS Error', 'Could not trigger emergency alert.');
      }
    }
  };

  const alternativesList = useMemo<RouteDetail[]>(() => {
    if (!safeRouteData) return [];
    if (safeRouteData.alternatives && safeRouteData.alternatives.length > 0) {
      return safeRouteData.alternatives;
    }
    return [
      safeRouteData.recommended,
      ...(safeRouteData.balanced ? [safeRouteData.balanced] : []),
      safeRouteData.shortest,
    ];
  }, [safeRouteData]);

  const activeAlternative = useMemo<RouteDetail | null>(() => {
    if (alternativesList.length === 0) return null;
    return (
      alternativesList.find(
        (a) => (a.kind ?? 'safety_prioritized') === selectedAltKind,
      ) ?? alternativesList[0]
    );
  }, [alternativesList, selectedAltKind]);

  const recommendedGeoJson = useMemo(
    () => buildRouteGeoJson(safeRouteData?.recommended),
    [safeRouteData],
  );
  const balancedGeoJson = useMemo(
    () => buildRouteGeoJson(safeRouteData?.balanced),
    [safeRouteData],
  );
  const shortestGeoJson = useMemo(
    () => buildRouteGeoJson(safeRouteData?.shortest),
    [safeRouteData],
  );

  const storedPlannedRouteGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        !safeRouteData && plannedRouteCoords.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: plannedRouteCoords.map((p) => [p.lon, p.lat]),
                },
              },
            ]
          : [],
    }),
    [safeRouteData, plannedRouteCoords],
  );

  const recordedTrailGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        recordedTrail.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: recordedTrail.map((p) => [p.lon, p.lat]),
                },
              },
            ]
          : [],
    }),
    [recordedTrail],
  );

  const handlePressSafetyMarker = useCallback(
    (m: IntelligenceMarkerDto) => setSelectedMarker(m),
    [],
  );

  const handlePressSafetyZone = useCallback(
    (z: SafetyZoneFeatureDto) => setSelectedSafetyZone(z),
    [],
  );

  const handlePressSafetyCluster = useCallback(
    (lon: number, lat: number) => {
      const targetCam = isMapExpanded
        ? expandedCameraRef.current
        : cameraRef.current;
      targetCam?.easeTo({
        center: [lon, lat],
        zoom: 15,
        duration: 300,
      });
    },
    [isMapExpanded],
  );

  const selectedPointsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (originCoords) {
      features.push({
        type: 'Feature',
        properties: { kind: 'origin', label: 'Origin' },
        geometry: {
          type: 'Point',
          coordinates: [originCoords.lon, originCoords.lat],
        },
      });
    }
    if (selectedDestination) {
      const cleanTripDest =
        trip?.title && !trip.title.startsWith('Night Trip ')
          ? trip.title.replace(/^Safe Route to\s+/i, '')
          : null;
      const destLabel = (
        selectedDestination.label ||
        cleanTripDest ||
        (isCompletedOrCancelled ? 'Destination (Completed)' : 'Destination')
      ).slice(0, 32);
      features.push({
        type: 'Feature',
        properties: { kind: 'destination', label: destLabel },
        geometry: {
          type: 'Point',
          coordinates: [selectedDestination.lon, selectedDestination.lat],
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [originCoords, selectedDestination, trip?.title, isCompletedOrCancelled]);

  useEffect(() => {
    if (!isMapExpanded) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setIsMapExpanded(false);
      return true;
    });
    return () => sub.remove();
  }, [isMapExpanded]);

  const completedSummary = useMemo(
    () =>
      buildCompletedTripSummary({
        trip,
        trail: recordedTrail,
        plannedRouteKm: cachedRouteDistanceKm,
      }),
    [trip, recordedTrail, cachedRouteDistanceKm],
  );

  const renderPreviewMapLayers = (): React.JSX.Element => (
    <>
      <SafetyMapLayers
        mapTheme={mapTheme}
        preferences={layerPreferences}
        markers={intelligence?.markers ?? []}
        safetyZones={intelligence?.layers.safetyZones ?? []}
        showHeatmaps
        onPressMarker={handlePressSafetyMarker}
        onPressSafetyZone={handlePressSafetyZone}
        onPressCluster={handlePressSafetyCluster}
      />

      {storedPlannedRouteGeoJson.features.length > 0 && (
        <ShapeSource id="storedPlannedSource" data={storedPlannedRouteGeoJson}>
          <LineLayer
            id="storedPlannedLine"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': isCompletedOrCancelled ? '#64748B' : '#2563EB',
              'line-width': isCompletedOrCancelled ? 3.5 : 5,
              ...(isCompletedOrCancelled
                ? { 'line-dasharray': [2, 1.5] }
                : {}),
            }}
          />
        </ShapeSource>
      )}

      {recordedTrailGeoJson.features.length > 0 && (
        <ShapeSource id="recordedTrailSource" data={recordedTrailGeoJson}>
          <LineLayer
            id="recordedTrailLine"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': '#059669',
              'line-width': 5,
            }}
          />
        </ShapeSource>
      )}

      {shortestGeoJson.features.length > 0 && (
        <ShapeSource id="shortestSource" data={shortestGeoJson}>
          <LineLayer
            id="shortestLine"
            type="line"
            paint={{
              'line-color': '#64748B',
              'line-width': selectedAltKind === 'shortest' ? 5.5 : 3,
              'line-dasharray': [2, 2],
            }}
          />
        </ShapeSource>
      )}

      {balancedGeoJson.features.length > 0 && (
        <ShapeSource id="balancedSource" data={balancedGeoJson}>
          <LineLayer
            id="balancedLine"
            type="line"
            paint={{
              'line-color': '#D97706',
              'line-width': selectedAltKind === 'balanced' ? 5.5 : 3.5,
            }}
          />
        </ShapeSource>
      )}

      {recommendedGeoJson.features.length > 0 && (
        <ShapeSource id="recommendedSource" data={recommendedGeoJson}>
          <LineLayer
            id="recommendedLine"
            type="line"
            paint={{
              'line-color': '#059669',
              'line-width':
                selectedAltKind === 'safety_prioritized' ? 6 : 3.5,
            }}
          />
        </ShapeSource>
      )}

      {selectedPointsGeoJson.features.length > 0 && (
        <ShapeSource id="selectedEndpoints" data={selectedPointsGeoJson}>
          <Layer
            id="selectedOriginCircle"
            type="circle"
            filter={['==', ['get', 'kind'], 'origin']}
            paint={{
              'circle-radius': 8,
              'circle-color': '#2563EB',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
          <Layer
            id="selectedOriginLabel"
            type="symbol"
            filter={['==', ['get', 'kind'], 'origin']}
            layout={{
              'text-field': ['get', 'label'],
              'text-font': MAP_SYMBOL_TEXT_FONT,
              'text-size': 11,
              'text-offset': [0, -1.4],
              'text-anchor': 'bottom',
              'text-optional': true,
              'text-allow-overlap': false,
            }}
            paint={{
              'text-color': mapTheme === 'night' ? '#BFDBFE' : '#1E3A8A',
              'text-halo-color': mapTheme === 'night' ? '#0F172A' : '#FFFFFF',
              'text-halo-width': 1.8,
            }}
          />
          <Layer
            id="selectedDestinationHalo"
            type="circle"
            filter={['==', ['get', 'kind'], 'destination']}
            paint={{
              'circle-radius': 5.5,
              'circle-color': isCompletedOrCancelled ? '#059669' : '#DC2626',
              'circle-opacity': 0.24,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
          <Layer
            id="selectedDestinationPin"
            type="symbol"
            filter={['==', ['get', 'kind'], 'destination']}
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
              'text-allow-overlap': false,
            }}
            paint={{
              'text-color': mapTheme === 'night' ? '#FECACA' : '#991B1B',
              'text-halo-color': mapTheme === 'night' ? '#0F172A' : '#FFFFFF',
              'text-halo-width': 2,
            }}
          />
        </ShapeSource>
      )}
    </>
  );

  return (
    <View style={styles.screenRoot}>
    <ScrollView
      style={[styles.container, isMapExpanded && styles.hiddenScroll]}
      scrollEnabled={!mapTouching}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(36, insets.bottom + 18) },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      {trip ? (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{trip.title || 'Night Trip'}</Text>
              <Text style={styles.meta}>Trip ID: {trip.id.slice(0, 8)}...</Text>
            </View>
            <StatusBadge status={trip.status} />
          </View>

          {deviationAlert && !isCompletedOrCancelled && (
            <View style={styles.alertBanner}>
              <Text style={styles.alertText}>{deviationAlert}</Text>
            </View>
          )}

          {safeRouteData?.fallback && (
            <View style={styles.fallbackBanner}>
              <Text style={styles.fallbackText}>
                Using previously cached route. Live routing engine unavailable.
              </Text>
            </View>
          )}

          {inactivityPrompt && !isCompletedOrCancelled && (
            <View style={styles.inactivityCard}>
              <Text style={styles.inactivityText}>{inactivityPrompt}</Text>
              <Pressable
                style={styles.safeCheckButton}
                onPress={() => void handleSafeCheckAcknowledge()}
              >
                <Text style={styles.safeCheckButtonText}>
                  I am Safe (Cancel Escalation)
                </Text>
              </Pressable>
            </View>
          )}

          {/* Completed / Cancelled Journey Summary Card */}
          {isCompletedOrCancelled ? (
            <View style={styles.completedSummaryCard}>
              <Text style={styles.cardTitle}>Completed Journey Summary</Text>
              <View style={styles.summaryGrid}>
                <View style={styles.summaryCell}>
                  <Text style={styles.summaryVal}>
                    {completedSummary.distanceKm !== null
                      ? `${completedSummary.distanceKm} km`
                      : '—'}
                  </Text>
                  <Text style={styles.summaryLbl}>
                    {completedSummary.hasReliableTrail
                      ? 'Traveled Dist.'
                      : 'Route Dist.'}
                  </Text>
                </View>
                <View style={styles.summaryCell}>
                  <Text style={styles.summaryVal}>
                    {completedSummary.durationMinutes !== null
                      ? `${completedSummary.durationMinutes} min`
                      : '—'}
                  </Text>
                  <Text style={styles.summaryLbl}>Duration</Text>
                </View>
                <View style={styles.summaryCell}>
                  <Text style={styles.summaryVal}>{trip.status}</Text>
                  <Text style={styles.summaryLbl}>Final Status</Text>
                </View>
              </View>
              {trip.startTime ? (
                <Text style={styles.metaText}>
                  Started: {new Date(trip.startTime).toLocaleString()}
                </Text>
              ) : null}
              {completedSummary.completedAtLabel ? (
                <Text style={styles.metaText}>
                  Completed: {completedSummary.completedAtLabel}
                </Text>
              ) : null}
              {originCoords ? (
                <Text style={styles.metaText}>Origin: {originCoords.label}</Text>
              ) : null}
              {selectedDestination ? (
                <Text style={styles.metaText}>
                  Destination: {selectedDestination.label}
                </Text>
              ) : null}
            </View>
          ) : (
            <>
              {/* 1. Origin Detection & Manual Fallback */}
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>1. Origin Point</Text>
                  <View
                    style={[
                      styles.statusChipWrap,
                      gpsStatus === 'LOCKED'
                        ? styles.statusChipOk
                        : styles.statusChipWarn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusChipText,
                        {
                          color:
                            gpsStatus === 'LOCKED' ? '#047857' : '#B45309',
                        },
                      ]}
                    >
                      {gpsStatus === 'LOCKED'
                        ? 'GPS Ready'
                        : gpsStatus === 'CHECKING'
                          ? 'Locating...'
                          : gpsStatus === 'DENIED'
                            ? 'Permission Denied'
                            : 'GPS Unavailable'}
                    </Text>
                  </View>
                </View>

                <Text style={styles.metaText}>
                  {originCoords
                    ? originCoords.label
                    : 'No starting point selected yet.'}
                </Text>

                <View style={styles.inlineRow}>
                  <Pressable
                    style={styles.chipBtn}
                    onPress={() => void detectGpsOrigin(true)}
                  >
                    <Text style={styles.chipBtnText}>Use Current GPS</Text>
                  </Pressable>
                  <Pressable
                    style={styles.chipBtn}
                    onPress={() => setShowManualOrigin((v) => !v)}
                  >
                    <Text style={styles.chipBtnText}>
                      {showManualOrigin ? 'Hide Search' : 'Manual Origin'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.chipBtn,
                      mapPickMode === 'origin' && styles.chipBtnActive,
                    ]}
                    onPress={() =>
                      setMapPickMode((m) => (m === 'origin' ? null : 'origin'))
                    }
                  >
                    <Text
                      style={[
                        styles.chipBtnText,
                        mapPickMode === 'origin' && styles.chipBtnTextActive,
                      ]}
                    >
                      {mapPickMode === 'origin'
                        ? 'Tap Map Below...'
                        : 'Pick on Map'}
                    </Text>
                  </Pressable>
                </View>

                {showManualOrigin && (
                  <View style={{ gap: 8 }}>
                    <TextInput
                      style={styles.searchInput}
                      placeholder="Search starting point (e.g., Railway Station)"
                      placeholderTextColor={LIGHT_UI_THEME.textMuted}
                      value={originQuery}
                      onChangeText={handleOriginTextChange}
                    />
                    {searchingOrigin && (
                      <ActivityIndicator color={LIGHT_UI_THEME.accentPrimary} />
                    )}
                    {originResults.length > 0 && (
                      <View style={styles.resultsContainer}>
                        {originResults.map((item, idx) => (
                          <Pressable
                            key={`${item.lat}-${idx}`}
                            style={styles.resultItem}
                            onPress={() => handleSelectOrigin(item)}
                          >
                            <Text style={styles.resultText} numberOfLines={2}>
                              {item.label}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </View>

              {/* 2. Destination Search, Autocomplete, Map Pick & Saved Places */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  2. Destination &amp; Saved Places
                </Text>
                <View style={styles.searchRow}>
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search destination (e.g. Kranti Chowk, CIDCO)"
                    placeholderTextColor={LIGHT_UI_THEME.textMuted}
                    value={destinationQuery}
                    onChangeText={handleDestinationTextChange}
                  />
                  <Pressable
                    style={styles.searchButton}
                    onPress={() => void handleSearchDestination()}
                    disabled={geocoding}
                  >
                    {geocoding ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.searchButtonText}>Search</Text>
                    )}
                  </Pressable>
                </View>

                <View style={styles.inlineRow}>
                  <Pressable
                    style={[
                      styles.chipBtn,
                      mapPickMode === 'destination' && styles.chipBtnActive,
                    ]}
                    onPress={() =>
                      setMapPickMode((m) =>
                        m === 'destination' ? null : 'destination',
                      )
                    }
                  >
                    <Text
                      style={[
                        styles.chipBtnText,
                        mapPickMode === 'destination' &&
                          styles.chipBtnTextActive,
                      ]}
                    >
                      {mapPickMode === 'destination'
                        ? 'Tap Map Below...'
                        : 'Pick Destination on Map'}
                    </Text>
                  </Pressable>
                  {selectedDestination && (
                    <Pressable
                      style={styles.chipBtn}
                      onPress={() => setShowSavePlaceForm((v) => !v)}
                    >
                      <Text style={styles.chipBtnText}>Save Place</Text>
                    </Pressable>
                  )}
                </View>

                {showSavePlaceForm && selectedDestination && (
                  <View style={styles.savePlaceBox}>
                    <TextInput
                      style={styles.searchInput}
                      placeholder="Label (e.g., Hostel, Hospital Gate)"
                      placeholderTextColor={LIGHT_UI_THEME.textMuted}
                      value={saveLabel}
                      onChangeText={setSaveLabel}
                    />
                    <View style={styles.inlineRow}>
                      {SAVED_CATEGORIES.map((c) => (
                        <Pressable
                          key={c.value}
                          style={[
                            styles.chipBtn,
                            saveCategory === c.value && styles.chipBtnActive,
                          ]}
                          onPress={() => setSaveCategory(c.value)}
                        >
                          <Text
                            style={[
                              styles.chipBtnText,
                              saveCategory === c.value &&
                                styles.chipBtnTextActive,
                            ]}
                          >
                            {c.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Pressable
                      style={styles.routeButton}
                      onPress={() => void handleSaveDestinationPlace()}
                    >
                      <Text style={styles.routeButtonText}>
                        Confirm Save Place
                      </Text>
                    </Pressable>
                  </View>
                )}

                {geocodeResults.length > 0 && (
                  <View style={styles.resultsContainer}>
                    {geocodeResults.map((item, idx) => (
                      <Pressable
                        key={`${item.lat}-${idx}`}
                        style={styles.resultItem}
                        onPress={() => handleSelectDestination(item)}
                      >
                        <Text style={styles.resultText} numberOfLines={2}>
                          {item.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}

                {savedPlaces.length > 0 && (
                  <View style={{ gap: 6 }}>
                    <Text style={styles.metaText}>Saved Places:</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 8 }}
                    >
                      {savedPlaces.map((sp) => (
                        <View key={sp.id} style={styles.savedChip}>
                          <Pressable
                            onPress={() =>
                              handleSelectDestination({
                                label: `${sp.label} (${sp.address})`,
                                lat: sp.lat,
                                lon: sp.lon,
                                source: 'Saved Place',
                              })
                            }
                            onLongPress={() =>
                              Alert.alert(sp.label, 'Use as Origin or Remove?', [
                                {
                                  text: 'Set as Origin',
                                  onPress: () =>
                                    handleSelectOrigin({
                                      label: sp.label,
                                      lat: sp.lat,
                                      lon: sp.lon,
                                    }),
                                },
                                {
                                  text: 'Delete',
                                  style: 'destructive',
                                  onPress: () => void handleDeleteSavedPlace(sp.id),
                                },
                                { text: 'Cancel', style: 'cancel' },
                              ])
                            }
                          >
                            <Text style={styles.savedChipTitle}>
                              {sp.label} ({sp.category})
                            </Text>
                          </Pressable>
                        </View>
                      ))}
                    </ScrollView>
                  </View>
                )}

                <Pressable
                  style={styles.routeButton}
                  onPress={() => void handleFindSafeRoute()}
                  disabled={loadingRoute}
                >
                  {loadingRoute ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.routeButtonText}>
                      Calculate Routes (Safety vs Balanced vs Shortest)
                    </Text>
                  )}
                </Pressable>
              </View>
            </>
          )}

          {/* Interactive Map Preview (supports Light/Night toggle + POI Highlights + Route Comparison + Completed Journey) */}
          <View style={styles.mapCard}>
            <View style={{ gap: 8 }}>
              <Text style={styles.cardTitle}>
                {isCompletedOrCancelled
                  ? 'Recorded Journey Map'
                  : mapPickMode
                    ? `Tap map to set ${mapPickMode === 'origin' ? 'Origin' : 'Destination'}`
                    : 'Route Preview & Safety Map'}
              </Text>
              <View style={styles.mapToolbar}>
                <Pressable
                  style={styles.mapToolBtn}
                  onPress={toggleMapTheme}
                  accessibilityLabel="Toggle Night Map"
                >
                  <ThemeToggleIcon
                    mode={mapTheme}
                    size={16}
                    color={LIGHT_UI_THEME.textPrimary}
                  />
                  <Text style={styles.mapToolBtnText}>
                    {mapTheme === 'night' ? 'Light' : 'Night'}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.mapToolBtn}
                  onPress={() => setShowLayersSheet(true)}
                  accessibilityLabel="Map layers"
                >
                  <LayersStackIcon
                    size={16}
                    color={LIGHT_UI_THEME.textPrimary}
                  />
                  <Text style={styles.mapToolBtnText}>Filters</Text>
                </Pressable>
                <Pressable
                  style={styles.mapToolBtnExpand}
                  onPress={() => {
                    setIsMapExpanded(true);
                    setTimeout(() => handleRecenterMap(true), 240);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Expand map full screen"
                >
                  <Text style={styles.mapToolBtnExpandText}>Expand Map</Text>
                </Pressable>
              </View>
            </View>

            {safeRouteData?.coverage && !safeRouteData.coverage.supported && (
              <Text style={styles.warnNotice}>
                {safeRouteData.coverage.limitationNotice}
              </Text>
            )}

            <View
              style={styles.mapContainer}
              onTouchStart={() => setMapTouching(true)}
              onTouchEnd={() => setMapTouching(false)}
              onTouchCancel={() => setMapTouching(false)}
            >
              <MapLibreMap
                style={styles.map}
                mapStyle={activeMapStyle}
                onRegionDidChange={(e) => {
                  const z = e?.nativeEvent?.zoom;
                  if (typeof z === 'number' && Number.isFinite(z)) {
                    mapZoomRef.current = z;
                  }
                }}
                onDidFailLoadingMap={() =>
                  setStyleFallbackTier((t) => (t < 2 ? ((t + 1) as 0 | 1 | 2) : 2))
                }
                onPress={handleMapTap}
              >
                <Camera
                  ref={cameraRef}
                  initialViewState={{ center: mapCenter, zoom: 12.5 }}
                />

                {renderPreviewMapLayers()}
              </MapLibreMap>

              {/* Inline Expand Pill + Zoom, Recenter Controls */}
              <Pressable
                style={styles.inlineExpandPill}
                onPress={() => {
                  setIsMapExpanded(true);
                  setTimeout(() => handleRecenterMap(true), 240);
                }}
                accessibilityRole="button"
                accessibilityLabel="Open fullscreen route map"
              >
                <Text style={styles.inlineExpandPillText}>Fullscreen</Text>
              </Pressable>
              <View style={styles.inlineMapControls} pointerEvents="box-none">
                <Pressable
                  style={styles.inlineCtrlBtn}
                  onPress={() => handleZoomDelta(1.2)}
                  accessibilityLabel="Zoom in map"
                >
                  <Text style={styles.inlineCtrlText}>+</Text>
                </Pressable>
                <Pressable
                  style={styles.inlineCtrlBtn}
                  onPress={() => handleZoomDelta(-1.2)}
                  accessibilityLabel="Zoom out map"
                >
                  <Text style={styles.inlineCtrlText}>-</Text>
                </Pressable>
                <Pressable
                  style={styles.inlineCtrlBtn}
                  onPress={() => handleRecenterMap(false)}
                  accessibilityLabel="Recenter map"
                >
                  <CompassRecenterIcon
                    size={18}
                    color={LIGHT_UI_THEME.accentPrimary}
                  />
                </Pressable>
              </View>
            </View>

            {/* Selectable Route Alternatives */}
            {!isCompletedOrCancelled && alternativesList.length > 0 && (
              <View style={styles.legendContainer}>
                <Text style={styles.metaText}>
                  Select a route before starting turn-by-turn navigation:
                </Text>
                {alternativesList.map((alt, idx) => {
                  const kind = alt.kind ?? 'safety_prioritized';
                  const isSelected = selectedAltKind === kind;
                  const dotColor =
                    kind === 'shortest'
                      ? '#64748B'
                      : kind === 'balanced'
                        ? '#D97706'
                        : '#059669';
                  return (
                    <Pressable
                      key={`${kind}-${idx}`}
                      style={[
                        styles.legendItemSelectable,
                        isSelected && styles.legendItemSelected,
                      ]}
                      onPress={() => void handleSelectAlternative(alt)}
                    >
                      <View
                        style={[styles.legendDot, { backgroundColor: dotColor }]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.legendText}>
                          {alt.label ??
                            (alt.recommended ? 'Safest Available' : 'Fastest')}
                          {isSelected ? ' · Selected' : ''}
                        </Text>
                        <Text style={styles.legendDetail}>
                          {alt.distanceKm} km · {alt.etaMinutes} min
                          {formatEtaClock(alt.etaMinutes)
                            ? ` (ETA ${formatEtaClock(alt.etaMinutes)})`
                            : ''}
                          {alt.riskScore !== null && alt.riskScore !== undefined
                            ? ` · Risk ${Math.round(alt.riskScore * 100)}%`
                            : ''}
                          {alt.dataConfidence !== undefined
                            ? ` · Conf ${Math.round(alt.dataConfidence * 100)}%`
                            : ''}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Explainable Risk & Collective Route Intelligence */}
            {!isCompletedOrCancelled && activeAlternative && (
              <View style={styles.riskCard}>
                <Text style={styles.riskHeader}>
                  {activeAlternative.label ?? 'Selected Route'} · Risk{' '}
                  {activeAlternative.riskScore !== null &&
                  activeAlternative.riskScore !== undefined
                    ? `${Math.round(activeAlternative.riskScore * 100)}%`
                    : 'Unavailable'}
                  {activeAlternative.dataConfidence !== undefined
                    ? ` (Confidence ${Math.round(activeAlternative.dataConfidence * 100)}%)`
                    : ''}
                </Text>

                {activeAlternative.publicPresence && (
                  <Text style={styles.riskFactor}>
                    Lighting: {activeAlternative.publicPresence.lightingSummary}{' '}
                    · Visibility:{' '}
                    {Math.round(
                      activeAlternative.publicPresence.visibilityScore * 100,
                    )}
                    % (proxy)
                  </Text>
                )}

                {activeAlternative.blackSpotsOnRoute !== undefined &&
                  activeAlternative.blackSpotsOnRoute > 0 && (
                    <Text style={styles.blackSpotWarn}>
                      {activeAlternative.blackSpotsOnRoute} confirmed accident
                      black spot(s) on route
                    </Text>
                  )}

                {(
                  activeAlternative.riskFactors ??
                  safeRouteData?.riskFactors ??
                  []
                ).map((factor, i) => (
                  <Text key={i} style={styles.riskFactor}>
                    • {factor}
                  </Text>
                ))}

                {activeAlternative.collectiveRouteMemory && (
                  <View style={styles.collectiveBox}>
                    <Text style={styles.collectiveTitle}>
                      Collective Route Intelligence (
                      {activeAlternative.collectiveRouteMemory.timeWindow ??
                        'Window'}
                      )
                    </Text>
                    <Text style={styles.riskFactor}>
                      {activeAlternative.collectiveRouteMemory.available
                        ? `Opted-in contributors: ${activeAlternative.collectiveRouteMemory.distinctUsersBucket} · Freshness: ${Math.round((activeAlternative.collectiveRouteMemory.freshnessWeight ?? 1) * 100)}%`
                        : 'Insufficient community usage evidence for this corridor & time window.'}
                    </Text>
                    <Text style={styles.collectiveDisclaimer}>
                      {activeAlternative.collectiveRouteMemory.note}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Nearby Verified Safe Havens */}
            {!isCompletedOrCancelled && nearbySafeHavens.length > 0 && (
              <View style={styles.riskCard}>
                <Text style={styles.collectiveTitle}>
                  Nearby Verified Safe Havens
                </Text>
                {nearbySafeHavens.map((h) => (
                  <Text key={h.id} style={styles.riskFactor}>
                    • {h.name} ({h.category.replace(/_/g, ' ')}) ·{' '}
                    {Math.round(h.distanceMeters)}m ·{' '}
                    {h.isOpenNow === true ? 'Verified Open' : 'Hours Unknown'}
                  </Text>
                ))}
              </View>
            )}
          </View>

          {/* Action Buttons */}
          <View style={styles.buttons}>
            {isCompletedOrCancelled ? (
              <>
                <Pressable
                  style={styles.startButton}
                  onPress={() => navigation.navigate('LiveMap', { tripId })}
                >
                  <Text style={styles.buttonText}>
                    Open Fullscreen Completed Journey
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.mapButton}
                  onPress={() => navigation.navigate('TripList')}
                >
                  <Text style={styles.mapButtonText}>Back to Trip History</Text>
                </Pressable>
              </>
            ) : (
              <>
                {trip.status === 'PLANNED' || trip.status === 'ACTIVE' ? (
                  <>
                    {acceptedGuardianCount > 0 && (
                      <Pressable
                        style={styles.guardianShareToggle}
                        onPress={() => setShareOnStart((prev) => !prev)}
                      >
                        <Text style={styles.guardianShareToggleText}>
                          {shareOnStart
                            ? `Sharing with ${acceptedGuardianCount} Guardian(s) on Start ✓`
                            : 'Tap to Share Navigation with Guardians'}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      style={styles.startButton}
                      onPress={() => void handleStartNavigation()}
                    >
                      <Text style={styles.buttonText}>
                        {trip.status === 'ACTIVE'
                          ? 'Resume Live Navigation'
                          : 'Start Navigation'}
                      </Text>
                    </Pressable>
                  </>
                ) : null}

                {trip.status === 'ACTIVE' ? (
                  <Pressable
                    style={styles.stopButton}
                    onPress={() => void handleStopTrip()}
                  >
                    <Text style={styles.buttonText}>Complete Trip</Text>
                  </Pressable>
                ) : null}

                <Pressable
                  style={styles.guardianNavButton}
                  onPress={() => navigation.navigate('Guardians')}
                >
                  <Text style={styles.guardianNavButtonText}>
                    Manage Guardians &amp; Escalation
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.botButton}
                  onPress={() => navigation.navigate('SafetyBot', { tripId })}
                  accessibilityRole="button"
                >
                  <Text style={styles.botButtonText}>
                    {activeDeviation
                      ? `NoctOwl Bot (Deviation ~${activeDeviation.distanceMeters}m)`
                      : 'Ask NoctOwl Bot (Offline Assistant)'}
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.sosButton}
                  onPress={() => void handleSos()}
                >
                  <Text style={styles.sosText}>SOS EMERGENCY</Text>
                </Pressable>
              </>
            )}
          </View>
        </>
      ) : (
        <ActivityIndicator
          color={LIGHT_UI_THEME.accentPrimary}
          style={{ marginTop: 40 }}
        />
      )}

      <MapLayerControlSheet
        visible={showLayersSheet}
        mapTheme={mapTheme}
        preferences={layerPreferences}
        onToggleCategory={toggleLayerPreference}
        onToggleMapTheme={toggleMapTheme}
        onResetAll={resetLayerPreferences}
        onClearAll={clearAllFilterLayers}
        onClose={() => setShowLayersSheet(false)}
      />

      {selectedSafetyZone ? (
        <SafetyZoneDetailSheet
          zone={selectedSafetyZone}
          mapTheme={mapTheme}
          onClose={() => setSelectedSafetyZone(null)}
        />
      ) : null}

      {selectedMarker ? (
        <MarkerDetailSheet
          marker={selectedMarker}
          distanceMeters={null}
          mapTheme={mapTheme}
          onClose={() => setSelectedMarker(null)}
          onNavigateSafeRoute={(lat, lon, label) => {
            setSelectedMarker(null);
            if (!isCompletedOrCancelled) {
              handleSelectDestination({ lat, lon, label });
            } else {
              navigation.navigate('NightIntelligenceMap', {
                initialLat: lat,
                initialLon: lon,
              });
            }
          }}
        />
      ) : null}
    </ScrollView>

    {isMapExpanded && (
      <View
        style={[
          styles.expandedOverlay,
          { backgroundColor: overlayTheme.bgDeep },
        ]}
      >
        <MapLibreMap
          style={styles.map}
          mapStyle={activeMapStyle}
          onRegionDidChange={(e) => {
            const z = e?.nativeEvent?.zoom;
            if (typeof z === 'number' && Number.isFinite(z)) {
              mapZoomRef.current = z;
            }
          }}
          onDidFailLoadingMap={() =>
            setStyleFallbackTier((t) => (t < 2 ? ((t + 1) as 0 | 1 | 2) : 2))
          }
          onPress={handleMapTap}
        >
          <Camera
            ref={expandedCameraRef}
            initialViewState={{ center: mapCenter, zoom: mapZoomRef.current }}
          />
          {renderPreviewMapLayers()}
        </MapLibreMap>

        {/* Expanded Top Bar: Collapse + Origin/Dest + Pick Prompt */}
        <View
          style={[
            styles.expandedTopBar,
            { top: Math.max(12, insets.top + 8) },
          ]}
          pointerEvents="box-none"
        >
          <Pressable
            style={[
              styles.expandedCollapseBtn,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
            onPress={() => setIsMapExpanded(false)}
            accessibilityRole="button"
            accessibilityLabel="Collapse expanded map"
          >
            <Text
              style={[
                styles.expandedCollapseText,
                { color: overlayTheme.textPrimary },
              ]}
            >
              Collapse
            </Text>
          </Pressable>
          <View
            style={[
              styles.expandedHeaderPill,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
          >
            <Text
              style={[
                styles.expandedHeaderTitle,
                { color: overlayTheme.textPrimary },
              ]}
              numberOfLines={1}
            >
              {mapPickMode
                ? `Tap map to set ${mapPickMode === 'origin' ? 'Origin' : 'Destination'}`
                : selectedDestination
                  ? `To: ${selectedDestination.label}`
                  : 'Pinch & pan to explore route map'}
            </Text>
          </View>
        </View>

        {/* Expanded Right Rail: Theme, Filters, Zoom +/-, Recenter */}
        <View
          style={[
            styles.expandedRightRail,
            { bottom: Math.max(198, insets.bottom + 188) },
          ]}
          pointerEvents="box-none"
        >
          <Pressable
            style={[
              styles.expandedRailBtn,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
            onPress={toggleMapTheme}
          >
            <ThemeToggleIcon
              mode={mapTheme}
              size={18}
              color={overlayTheme.textPrimary}
            />
          </Pressable>
          <Pressable
            style={[
              styles.expandedRailBtn,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
            onPress={() => setShowLayersSheet(true)}
          >
            <LayersStackIcon size={18} color={overlayTheme.textPrimary} />
          </Pressable>
          <Pressable
            style={[
              styles.expandedRailBtn,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
            onPress={() => handleZoomDelta(1.2)}
            accessibilityLabel="Zoom in expanded map"
          >
            <Text style={[styles.inlineCtrlText, { color: overlayTheme.textPrimary }]}>
              +
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.expandedRailBtn,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
            onPress={() => handleZoomDelta(-1.2)}
            accessibilityLabel="Zoom out expanded map"
          >
            <Text style={[styles.inlineCtrlText, { color: overlayTheme.textPrimary }]}>
              -
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.expandedRailBtn,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderStrong,
              },
            ]}
            onPress={() => handleRecenterMap(true)}
            accessibilityLabel="Recenter expanded map"
          >
            <CompassRecenterIcon
              size={18}
              color={overlayTheme.accentPrimary}
            />
          </Pressable>
        </View>

        {/* Expanded Bottom Dock: Route Alternatives & Start Navigation */}
        {!isCompletedOrCancelled && (
          <View
            style={[
              styles.expandedBottomCard,
              {
                bottom: Math.max(12, insets.bottom + 10),
                backgroundColor: overlayTheme.bgSurface,
                borderColor: overlayTheme.borderSubtle,
              },
            ]}
          >
            {alternativesList.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {alternativesList.map((alt, idx) => {
                  const kind = alt.kind ?? 'safety_prioritized';
                  const isSelected = selectedAltKind === kind;
                  const dotColor =
                    kind === 'shortest'
                      ? '#64748B'
                      : kind === 'balanced'
                        ? '#D97706'
                        : '#059669';
                  return (
                    <Pressable
                      key={`exp-${kind}-${idx}`}
                      style={[
                        styles.expandedAltChip,
                        {
                          borderColor: isSelected
                            ? overlayTheme.accentPrimary
                            : overlayTheme.borderStrong,
                          backgroundColor: isSelected
                            ? '#EFF6FF'
                            : overlayTheme.bgCardElevated,
                        },
                      ]}
                      onPress={() => void handleSelectAlternative(alt)}
                    >
                      <View style={styles.expandedAltRow}>
                        <View
                          style={[styles.legendDot, { backgroundColor: dotColor }]}
                        />
                        <Text
                          style={[
                            styles.expandedAltTitle,
                            {
                              color: isSelected
                                ? '#1D4ED8'
                                : overlayTheme.textPrimary,
                            },
                          ]}
                        >
                          {alt.label ??
                            (alt.recommended ? 'Safest' : 'Alternative')}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.expandedAltMeta,
                          { color: overlayTheme.textMuted },
                        ]}
                      >
                        {alt.distanceKm} km · {alt.etaMinutes} min
                        {alt.riskScore !== null && alt.riskScore !== undefined
                          ? ` · ${Math.round(alt.riskScore * 100)}% risk`
                          : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <Text
                style={[
                  styles.expandedAltMeta,
                  { color: overlayTheme.textSecondary },
                ]}
              >
                {selectedDestination
                  ? 'Tap Calculate Routes below to compare Safest, Balanced & Shortest options.'
                  : 'Collapse to search, or tap Pick Destination to drop a pin on map.'}
              </Text>
            )}

            <View style={styles.expandedActionRow}>
              <Pressable
                style={[
                  styles.expandedSecBtn,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => {
                  if (selectedDestination) {
                    void handleFindSafeRoute();
                  } else {
                    setMapPickMode((m) =>
                      m === 'destination' ? null : 'destination',
                    );
                  }
                }}
              >
                <Text
                  style={[
                    styles.expandedSecBtnText,
                    { color: overlayTheme.textPrimary },
                  ]}
                >
                  {selectedDestination
                    ? loadingRoute
                      ? 'Calculating...'
                      : 'Recalculate'
                    : mapPickMode === 'destination'
                      ? 'Tap Map...'
                      : 'Drop Pin'}
                </Text>
              </Pressable>

              {(trip?.status === 'PLANNED' || trip?.status === 'ACTIVE') && (
                <Pressable
                  style={styles.expandedStartBtn}
                  onPress={() => {
                    setIsMapExpanded(false);
                    void handleStartNavigation();
                  }}
                >
                  <Text style={styles.expandedStartBtnText}>
                    {trip.status === 'ACTIVE'
                      ? 'Resume Navigation'
                      : 'Start Navigation'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </View>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: { flex: 1, backgroundColor: LIGHT_UI_THEME.bgCanvas },
  hiddenScroll: { opacity: 0 },
  container: { flex: 1, backgroundColor: LIGHT_UI_THEME.bgCanvas },
  content: { padding: 16, paddingBottom: 40 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: { color: LIGHT_UI_THEME.textPrimary, fontSize: 21, fontWeight: '800' },
  meta: { color: LIGHT_UI_THEME.textMuted, fontSize: 12, marginTop: 3 },
  metaText: { color: LIGHT_UI_THEME.textSecondary, fontSize: 12 },
  completedSummaryCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    gap: 8,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: 4,
  },
  summaryCell: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 10,
    padding: 10,
  },
  summaryVal: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  summaryLbl: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  statusChipWrap: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusChipText: { fontSize: 11, fontWeight: '700' },
  statusChipOk: { backgroundColor: '#DCFCE7' },
  statusChipWarn: { backgroundColor: '#FEF3C7' },
  inlineRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipBtn: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  chipBtnActive: {
    borderColor: LIGHT_UI_THEME.accentPrimary,
    backgroundColor: LIGHT_UI_THEME.accentPrimarySoft,
  },
  chipBtnText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  chipBtnTextActive: {
    color: LIGHT_UI_THEME.accentPrimary,
  },
  savedChip: {
    backgroundColor: LIGHT_UI_THEME.accentPrimarySoft,
    borderColor: '#93C5FD',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  savedChipTitle: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  savePlaceBox: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 12,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
  },
  alertBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  alertText: { color: '#991B1B', fontWeight: '700', fontSize: 13 },
  fallbackBanner: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  fallbackText: { color: '#92400E', fontWeight: '700', fontSize: 12 },
  inactivityCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  inactivityText: { color: '#92400E', fontWeight: '700', fontSize: 13 },
  safeCheckButton: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  safeCheckButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    marginBottom: 14,
    gap: 10,
  },
  cardTitle: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchInput: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 13,
    minHeight: 44,
  },
  searchButton: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 44,
  },
  searchButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  resultsContainer: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  resultItem: {
    padding: 11,
    borderBottomWidth: 1,
    borderBottomColor: LIGHT_UI_THEME.borderSubtle,
  },
  resultText: { color: LIGHT_UI_THEME.textPrimary, fontSize: 12 },
  routeButton: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
    minHeight: 46,
    justifyContent: 'center',
  },
  routeButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
    textAlign: 'center',
  },
  mapCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    gap: 12,
  },
  mapToolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  mapToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    minHeight: 36,
  },
  mapToolBtnText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  mapToolBtnExpand: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 36,
    justifyContent: 'center',
  },
  mapToolBtnExpandText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  inlineExpandPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(15,23,42,0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 3,
  },
  inlineExpandPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  warnNotice: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '600',
  },
  mapContainer: {
    height: 320,
    borderRadius: 12,
    overflow: 'hidden',
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    position: 'relative',
  },
  inlineMapControls: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    gap: 8,
  },
  inlineCtrlBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
    elevation: 3,
  },
  inlineCtrlText: {
    fontSize: 18,
    fontWeight: '800',
    color: LIGHT_UI_THEME.textPrimary,
  },
  expandedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
  },
  expandedTopBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expandedCollapseBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expandedCollapseText: { fontSize: 13, fontWeight: '700' },
  expandedHeaderPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  expandedHeaderTitle: { fontSize: 13, fontWeight: '700' },
  expandedRightRail: {
    position: 'absolute',
    right: 12,
    gap: 8,
  },
  expandedRailBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedBottomCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 6,
  },
  expandedAltChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minWidth: 135,
  },
  expandedAltRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  expandedAltTitle: { fontSize: 12, fontWeight: '800' },
  expandedAltMeta: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  expandedActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  expandedSecBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expandedSecBtnText: { fontSize: 13, fontWeight: '700' },
  expandedStartBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: LIGHT_UI_THEME.accentSafety,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  expandedStartBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  map: { flex: 1 },
  legendContainer: {
    gap: 8,
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 12,
    padding: 10,
  },
  legendItemSelectable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderSubtle,
  },
  legendItemSelected: {
    borderColor: LIGHT_UI_THEME.accentPrimary,
    backgroundColor: LIGHT_UI_THEME.accentPrimarySoft,
  },
  legendDot: { width: 11, height: 11, borderRadius: 6 },
  legendText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  legendDetail: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  riskCard: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  riskHeader: {
    color: '#B45309',
    fontSize: 13,
    fontWeight: '700',
  },
  riskFactor: { color: LIGHT_UI_THEME.textSecondary, fontSize: 12 },
  blackSpotWarn: {
    color: '#DC2626',
    fontWeight: '700',
    fontSize: 13,
    marginVertical: 2,
  },
  collectiveBox: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: LIGHT_UI_THEME.borderSubtle,
    gap: 2,
  },
  collectiveTitle: {
    color: LIGHT_UI_THEME.accentCyan,
    fontSize: 12,
    fontWeight: '700',
  },
  collectiveDisclaimer: {
    color: LIGHT_UI_THEME.textMuted,
    fontSize: 11,
    fontStyle: 'italic',
  },
  buttons: { gap: 10 },
  startButton: {
    backgroundColor: LIGHT_UI_THEME.accentSafety,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    minHeight: 50,
    justifyContent: 'center',
  },
  stopButton: {
    backgroundColor: '#D97706',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  mapButton: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.accentPrimary,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    minHeight: 46,
    justifyContent: 'center',
  },
  mapButtonText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  guardianNavButton: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderStrong,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  guardianNavButtonText: {
    color: LIGHT_UI_THEME.textPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  guardianShareToggle: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  guardianShareToggleText: {
    color: '#047857',
    fontWeight: '700',
    fontSize: 13,
  },
  botButton: {
    backgroundColor: LIGHT_UI_THEME.accentPrimarySoft,
    borderColor: '#93C5FD',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  botButtonText: {
    color: LIGHT_UI_THEME.accentPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  sosButton: {
    backgroundColor: '#DC2626',
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  sosText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 15,
    letterSpacing: 1,
  },
});

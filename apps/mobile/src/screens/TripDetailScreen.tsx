import {
  Camera,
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
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  fetchSafeHavens,
  SafeHavenItemDto,
  searchNightMapPlaces,
} from '../api/nightIntelligence';
import {
  calculateSafeRoute,
  geocodeAddress,
  GeocodeResult,
  getTrip,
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
import { TripSummary, useTripStore } from '../store/tripStore';
import { flush } from '../sync/syncEngine';
import { decodePolyline } from '../utils/polyline';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'TripDetail'>;

const ShapeSource = GeoJSONSource;
const LineLayer = Layer;

const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/liberty';

const SAMBHAJINAGAR_CENTER: [number, number] = [75.3433, 19.8762];
const SAVED_PLACES_CACHE_KEY = 'saved_places:cache';

const SAVED_CATEGORIES: Array<{ value: SavedPlaceCategory; label: string }> = [
  { value: 'HOME', label: 'Home' },
  { value: 'WORK', label: 'Work' },
  { value: 'CAMPUS', label: 'Campus' },
  { value: 'HOSPITAL', label: 'Hospital' },
  { value: 'FAVORITE', label: 'Favorite' },
];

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
  const { tripId } = route.params;
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const activeDeviation = useTripStore((state) => state.activeDeviation);
  const setActiveTrip = useTripStore((state) => state.setActiveTrip);
  const setActiveDeviation = useTripStore((state) => state.setActiveDeviation);
  const setPlannedRouteCoords = useTripStore(
    (state) => state.setPlannedRouteCoords,
  );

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
  const [destinationQuery, setDestinationQuery] = useState<string>('');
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

  // Inactivity & Deviation alerts
  const [deviationAlert, setDeviationAlert] = useState<string | null>(null);
  const [inactivityPrompt, setInactivityPrompt] = useState<string | null>(null);

  const originDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const destDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
        if (data.startLat != null && data.startLon != null) {
          setOriginCoords({
            label: `Trip Start (${data.startLat.toFixed(4)}, ${data.startLon.toFixed(4)})`,
            lat: data.startLat,
            lon: data.startLon,
          });
          setGpsStatus('LOCKED');
        } else {
          void detectGpsOrigin(false);
        }
        if (data.endLat != null && data.endLon != null) {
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
          if (trailData.route) {
            void cacheTripRouteLocally(tripId, trailData.route).catch(
              () => undefined,
            );
            setPlannedRouteCoords(extractRouteCoordinates(trailData.route));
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

  // Socket listener for deviation and inactivity
  useEffect(() => {
    const socket = socketClient.getSocket();
    if (!socket) return;

    const onDeviation = (data: { distanceMeters?: number; distance?: number }) => {
      const dist = data.distanceMeters ?? data.distance ?? 500;
      setDeviationAlert(
        `Route Deviation Alert! You have deviated ${dist}m from safe route.`,
      );
      Alert.alert(
        'Route Deviation',
        "You've deviated from the safe route. Are you okay?",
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

  // Debounced autocomplete for Origin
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

  // Debounced autocomplete for Destination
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
  };

  const handleSelectDestination = (item: PlaceOption) => {
    setSelectedDestination(item);
    setDestinationQuery(item.label);
    setGeocodeResults([]);
    setMapPickMode(null);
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
    if (!mapPickMode) return;
    const ev = event as {
      geometry?: { coordinates?: [number, number] };
      coordinates?: [number, number];
    };
    const coords = ev.geometry?.coordinates ?? ev.coordinates;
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
      }
      void cacheTripRouteLocally(tripId, {
        trip: {
          summary: res.recommended.routeSummary,
          legs: res.recommended.legs,
        },
      }).catch(() => undefined);

      // Load nearby verified Safe Havens near destination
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

  const handleStartNavigation = async (): Promise<void> => {
    try {
      const updated = await updateTripStatus(tripId, 'ACTIVE');
      setTrip(updated);
      setActiveTrip(updated);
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
      alternativesList.find((a) => (a.kind ?? 'safety_prioritized') === selectedAltKind) ??
      alternativesList[0]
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

  const selectedPointsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (originCoords) {
      features.push({
        type: 'Feature',
        properties: { kind: 'origin' },
        geometry: {
          type: 'Point',
          coordinates: [originCoords.lon, originCoords.lat],
        },
      });
    }
    if (selectedDestination) {
      features.push({
        type: 'Feature',
        properties: { kind: 'destination' },
        geometry: {
          type: 'Point',
          coordinates: [selectedDestination.lon, selectedDestination.lat],
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [originCoords, selectedDestination]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (selectedDestination) {
      return [selectedDestination.lon, selectedDestination.lat];
    }
    if (originCoords) {
      return [originCoords.lon, originCoords.lat];
    }
    return SAMBHAJINAGAR_CENTER;
  }, [originCoords, selectedDestination]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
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

          {deviationAlert && (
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

          {inactivityPrompt && (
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

          {/* 1. Origin Detection & Manual Fallback */}
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>1. Origin Point</Text>
              <Text
                style={[
                  styles.statusChip,
                  gpsStatus === 'LOCKED'
                    ? styles.statusChipOk
                    : styles.statusChipWarn,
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
                  {showManualOrigin ? 'Hide Manual Search' : 'Manual Origin'}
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
                <Text style={styles.chipBtnText}>
                  {mapPickMode === 'origin' ? 'Tap Map Below...' : 'Pick on Map'}
                </Text>
              </Pressable>
            </View>

            {showManualOrigin && (
              <View style={{ gap: 8 }}>
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search starting point (e.g., Railway Station)"
                  placeholderTextColor="#64748B"
                  value={originQuery}
                  onChangeText={handleOriginTextChange}
                />
                {searchingOrigin && <ActivityIndicator color="#38BDF8" />}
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
                placeholder="Autocomplete destination (e.g. Kranti Chowk, CIDCO)"
                placeholderTextColor="#64748B"
                value={destinationQuery}
                onChangeText={handleDestinationTextChange}
              />
              <Pressable
                style={styles.searchButton}
                onPress={() => void handleSearchDestination()}
                disabled={geocoding}
              >
                {geocoding ? (
                  <ActivityIndicator color="#0F172A" />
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
                <Text style={styles.chipBtnText}>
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
                  placeholderTextColor="#64748B"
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
                      <Text style={styles.chipBtnText}>{c.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  style={styles.routeButton}
                  onPress={() => void handleSaveDestinationPlace()}
                >
                  <Text style={styles.routeButtonText}>Confirm Save Place</Text>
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
                <Text style={styles.metaText}>Saved Places (tap to use):</Text>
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
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.routeButtonText}>
                  Find Route Alternatives (Aurangabad Pilot)
                </Text>
              )}
            </Pressable>
          </View>

          {/* Interactive Map Preview (supports tap-to-pick origin/destination + 3 route alternatives) */}
          <View style={styles.mapCard}>
            <Text style={styles.cardTitle}>
              {mapPickMode
                ? `Tap map to set ${mapPickMode === 'origin' ? 'Origin' : 'Destination'}`
                : 'Map Preview & Route Alternatives'}
            </Text>

            {safeRouteData?.coverage && !safeRouteData.coverage.supported && (
              <Text style={{ color: '#FBBF24', fontSize: 12 }}>
                {safeRouteData.coverage.limitationNotice}
              </Text>
            )}

            <View style={styles.mapContainer}>
              <MapLibreMap
                style={styles.map}
                mapStyle={MAP_STYLE_URL}
                onPress={handleMapTap}
              >
                <Camera
                  initialViewState={{ center: mapCenter, zoom: 12 }}
                  center={mapCenter}
                  zoom={12}
                />

                {shortestGeoJson.features.length > 0 && (
                  <ShapeSource id="shortestSource" data={shortestGeoJson}>
                    <LineLayer
                      id="shortestLine"
                      type="line"
                      paint={{
                        'line-color': '#94A3B8',
                        'line-width': selectedAltKind === 'shortest' ? 5 : 3,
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
                        'line-color': '#F59E0B',
                        'line-width': selectedAltKind === 'balanced' ? 5 : 3.5,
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
                        'line-color': '#22C55E',
                        'line-width':
                          selectedAltKind === 'safety_prioritized' ? 6 : 3.5,
                      }}
                    />
                  </ShapeSource>
                )}

                {selectedPointsGeoJson.features.length > 0 && (
                  <ShapeSource
                    id="selectedEndpoints"
                    data={selectedPointsGeoJson}
                  >
                    <Layer
                      id="selectedEndpointsCircle"
                      type="circle"
                      paint={{
                        'circle-radius': 7,
                        'circle-color': [
                          'match',
                          ['get', 'kind'],
                          'origin',
                          '#38BDF8',
                          '#F59E0B',
                        ],
                        'circle-stroke-width': 2,
                        'circle-stroke-color': '#FFFFFF',
                      }}
                    />
                  </ShapeSource>
                )}
              </MapLibreMap>
            </View>

            {/* Selectable Route Alternatives */}
            {alternativesList.length > 0 && (
              <View style={styles.legendContainer}>
                <Text style={styles.metaText}>
                  Tap an alternative to select for turn-by-turn navigation:
                </Text>
                {alternativesList.map((alt, idx) => {
                  const kind = alt.kind ?? 'safety_prioritized';
                  const isSelected = selectedAltKind === kind;
                  const dotColor =
                    kind === 'shortest'
                      ? '#94A3B8'
                      : kind === 'balanced'
                        ? '#F59E0B'
                        : '#22C55E';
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
                          {isSelected ? ' (Selected)' : ''}
                        </Text>
                        <Text style={styles.legendDetail}>
                          {alt.distanceKm} km · {alt.etaMinutes} min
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
            {activeAlternative && (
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
                    Lighting: {activeAlternative.publicPresence.lightingSummary} ·
                    Visibility:{' '}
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

                {(activeAlternative.riskFactors ?? safeRouteData?.riskFactors ?? []).map(
                  (factor, i) => (
                    <Text key={i} style={styles.riskFactor}>
                      • {factor}
                    </Text>
                  ),
                )}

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
            {nearbySafeHavens.length > 0 && (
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
            {trip.status === 'PLANNED' ? (
              <Pressable
                style={styles.startButton}
                onPress={() => void handleStartNavigation()}
              >
                <Text style={styles.buttonText}>Start Live Navigation</Text>
              </Pressable>
            ) : null}

            {trip.status === 'ACTIVE' ? (
              <Pressable
                style={styles.stopButton}
                onPress={() => void handleStopTrip()}
              >
                <Text style={styles.buttonText}>End Trip</Text>
              </Pressable>
            ) : null}

            <Pressable
              style={styles.mapButton}
              onPress={() => navigation.navigate('LiveMap', { tripId })}
            >
              <Text style={styles.mapButtonText}>Full Screen Live Map</Text>
            </Pressable>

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
          </View>
        </>
      ) : (
        <ActivityIndicator color="#38BDF8" style={{ marginTop: 40 }} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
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
  },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800' },
  meta: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  metaText: { color: '#CBD5E1', fontSize: 12 },
  statusChip: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  statusChipOk: { backgroundColor: '#14532D', color: '#86EFAC' },
  statusChipWarn: { backgroundColor: '#78350F', color: '#FDE68A' },
  inlineRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipBtn: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  chipBtnActive: {
    borderColor: '#38BDF8',
    backgroundColor: '#0C4A6E',
  },
  chipBtnText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
  savedChip: {
    backgroundColor: '#0F172A',
    borderColor: '#22D3EE',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  savedChipTitle: { color: '#67E8F9', fontSize: 12, fontWeight: '700' },
  savePlaceBox: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  alertBanner: {
    backgroundColor: '#991B1B',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  alertText: { color: '#FEE2E2', fontWeight: '700', fontSize: 14 },
  fallbackBanner: {
    backgroundColor: '#854D0E',
    borderColor: '#EAB308',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  fallbackText: { color: '#FEF08A', fontWeight: '700', fontSize: 13 },
  inactivityCard: {
    backgroundColor: '#78350F',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  inactivityText: { color: '#FEF3C7', fontWeight: '700', fontSize: 14 },
  safeCheckButton: {
    backgroundColor: '#22C55E',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
  },
  safeCheckButtonText: { color: '#0F172A', fontWeight: '800', fontSize: 14 },
  card: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    gap: 10,
  },
  cardTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: '700' },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchInput: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  searchButton: {
    backgroundColor: '#38BDF8',
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchButtonText: { color: '#0F172A', fontWeight: '800', fontSize: 13 },
  resultsContainer: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  resultItem: {
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  resultText: { color: '#CBD5E1', fontSize: 12 },
  routeButton: {
    backgroundColor: '#38BDF8',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  routeButtonText: { color: '#0F172A', fontWeight: '800', fontSize: 14 },
  mapCard: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    gap: 12,
  },
  mapContainer: {
    height: 240,
    borderRadius: 10,
    overflow: 'hidden',
    borderColor: '#334155',
    borderWidth: 1,
  },
  map: { flex: 1 },
  legendContainer: {
    gap: 8,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
  },
  legendItemSelectable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  legendItemSelected: {
    borderColor: '#38BDF8',
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
  },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { color: '#F8FAFC', fontSize: 12, fontWeight: '700' },
  legendDetail: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  riskCard: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  riskHeader: { color: '#FBBF24', fontSize: 13, fontWeight: '700' },
  riskFactor: { color: '#CBD5E1', fontSize: 12 },
  blackSpotWarn: {
    color: '#EF4444',
    fontWeight: '700',
    fontSize: 13,
    marginVertical: 2,
  },
  collectiveBox: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    gap: 2,
  },
  collectiveTitle: { color: '#22D3EE', fontSize: 12, fontWeight: '700' },
  collectiveDisclaimer: { color: '#94A3B8', fontSize: 11, fontStyle: 'italic' },
  buttons: { gap: 10 },
  startButton: {
    backgroundColor: '#22C55E',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  stopButton: {
    backgroundColor: '#F59E0B',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonText: { color: '#0F172A', fontWeight: '800', fontSize: 15 },
  mapButton: {
    backgroundColor: '#1E293B',
    borderColor: '#38BDF8',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  mapButtonText: { color: '#38BDF8', fontWeight: '700', fontSize: 14 },
  guardianNavButton: {
    backgroundColor: '#1E293B',
    borderColor: '#A855F7',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  guardianNavButtonText: { color: '#C084FC', fontWeight: '700', fontSize: 14 },
  botButton: {
    backgroundColor: '#172554',
    borderColor: '#38BDF8',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  botButtonText: { color: '#E0F2FE', fontWeight: '800', fontSize: 15 },
  sosButton: {
    backgroundColor: '#EF4444',
    borderRadius: 10,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 6,
  },
  sosText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 1,
  },
});

import {
  Camera,
  CameraRef,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
} from '@maplibre/maplibre-react-native';
import NetInfo from '@react-native-community/netinfo';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import type { RootStackParamList } from '../../App';
import {
  fetchNightIntelligenceLayers,
  IntelligenceMarkerDto,
  NightIntelligenceResponseDto,
  SafetyZoneFeatureDto,
} from '../api/nightIntelligence';
import {
  getLocationSharingStatus,
  revokeTripShareApi,
  shareTripWithGuardianApi,
} from '../api/safety';
import { useEmergencyStore } from '../store/emergencyStore';
import {
  calculateSafeRoute,
  getTrip,
  getTripMarkers,
  getTripTrail,
  replanTripRoute,
  RouteManeuver,
  triggerEmergency,
  updateTripDestination,
  updateTripStatus,
} from '../api/trips';
import { GuardianItem, listGuardians } from '../api/users';
import { extractRouteCoordinates, haversineMeters } from '../bot/routeDeviation';
import { openDialer, openOfflineSmsComposer } from '../bot/safetyActions';
import {
  CompassRecenterIcon,
  LayersStackIcon,
  ManeuverArrowIcon,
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
  handleLocationSample,
  stopTripTracking,
} from '../location/trackingService';
import { VoiceGuidanceController } from '../location/voiceGuidance';
import { socketClient } from '../realtime/socketClient';
import { useMapSettingsStore } from '../store/mapSettingsStore';
import { TripSummary, useTripStore } from '../store/tripStore';
import { flush } from '../sync/syncEngine';
import {
  buildCompletedTripSummary,
  computeSmoothedSpeedKmh,
  isArrivalDetected,
  OffRouteMonitor,
  resolveManeuverDirection,
  resolveManeuverText,
  resolveTurnByTurnProgress,
  resolveUserHeadingDegrees,
  safeZoneToGeoJsonFeature,
  splitRouteAtUserPosition,
} from '../utils/navigationProgress';
import { getMapStyleForTheme } from '../utils/nightMapStyle';
import { decodePolyline } from '../utils/polyline';

type Props = NativeStackScreenProps<RootStackParamList, 'LiveMap'>;

const SAMBHAJINAGAR_VIEWPORT: [number, number] = [75.3433, 19.8762];
const GPS_STALE_THRESHOLD_MS = 25_000;
const AUTO_REPLAN_COOLDOWN_MS = 30_000;

function formatTurnDistance(km: number | null): string {
  if (km === null || !Number.isFinite(km)) return 'Ahead';
  if (km < 1) {
    return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function LiveMapScreen({ route, navigation }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trail = useTripStore((state) => state.trail);
  const latestLocation = useTripStore((state) => state.latestLocation);
  const safeZones = useTripStore((state) => state.safeZones);
  const plannedRouteCoords = useTripStore((state) => state.plannedRouteCoords);
  const lastGeofenceEvent = useTripStore((state) => state.lastGeofenceEvent);
  const activeDeviation = useTripStore((state) => state.activeDeviation);
  const acknowledgeDeviation = useTripStore(
    (state) => state.acknowledgeDeviation,
  );
  const setTrail = useTripStore((state) => state.setTrail);
  const setSafeZones = useTripStore((state) => state.setSafeZones);
  const setPlannedRouteCoords = useTripStore(
    (state) => state.setPlannedRouteCoords,
  );
  const setActiveDeviation = useTripStore((state) => state.setActiveDeviation);

  const mapTheme = useMapSettingsStore((state) => state.mapTheme);
  const toggleMapTheme = useMapSettingsStore((state) => state.toggleMapTheme);
  const voiceGuidanceEnabled = useMapSettingsStore(
    (state) => state.voiceGuidanceEnabled,
  );
  const toggleVoiceGuidance = useMapSettingsStore(
    (state) => state.toggleVoiceGuidance,
  );
  const layerPreferences = useMapSettingsStore(
    (state) => state.layerPreferences,
  );
  const toggleLayerPreference = useMapSettingsStore(
    (state) => state.toggleLayerPreference,
  );
  const resetLayerPreferences = useMapSettingsStore(
    (state) => state.resetLayerPreferences,
  );
  const clearAllFilterLayers = useMapSettingsStore(
    (state) => state.clearAllFilterLayers,
  );
  const overlayTheme = useMemo(() => getMapOverlayTheme(mapTheme), [mapTheme]);
  const insets = useSafeAreaInsets();

  const cameraRef = useRef<CameraRef>(null);

  const [trip, setTrip] = useState<TripSummary | null>(null);
  const isCompletedTrip =
    trip?.status === 'COMPLETED' || trip?.status === 'CANCELLED';

  const [styleFallbackTier, setStyleFallbackTier] = useState<0 | 1 | 2>(0);
  const [followUser, setFollowUser] = useState<boolean>(true);
  const [deviceCoords, setDeviceCoords] = useState<[number, number] | null>(
    null,
  );
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(
    null,
  );
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);
  const [userHeadingDeg, setUserHeadingDeg] = useState<number | null>(null);
  const [gpsPermissionDenied, setGpsPermissionDenied] =
    useState<boolean>(false);
  const [gpsStale, setGpsStale] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(true);

  const [startMarker, setStartMarker] = useState<[number, number] | null>(null);
  const [endMarker, setEndMarker] = useState<[number, number] | null>(null);
  const [maneuvers, setManeuvers] = useState<RouteManeuver[]>([]);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeEtaMinutes, setRouteEtaMinutes] = useState<number | null>(null);
  const [showAllSteps, setShowAllSteps] = useState<boolean>(false);

  const [replanning, setReplanning] = useState<boolean>(false);
  const [replanNotice, setReplanNotice] = useState<string | null>(null);
  const [arrivalDismissed, setArrivalDismissed] = useState<boolean>(false);

  // Intelligence layers & sheets
  const [intelligence, setIntelligence] =
    useState<NightIntelligenceResponseDto | null>(null);
  const [selectedMarker, setSelectedMarker] =
    useState<IntelligenceMarkerDto | null>(null);
  const [selectedSafetyZone, setSelectedSafetyZone] =
    useState<SafetyZoneFeatureDto | null>(null);
  const [showLayersSheet, setShowLayersSheet] = useState<boolean>(false);
  const [showGuardianModal, setShowGuardianModal] = useState<boolean>(false);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);
  const [sharedGuardianIds, setSharedGuardianIds] = useState<
    Record<string, boolean>
  >({});

  // Mutable refs preventing duplicate GPS subscriptions & effect restarts
  const lastGpsFixAtRef = useRef<number | null>(null);
  const lastWatchSampleRef = useRef<number>(0);
  const previousFixRef = useRef<{ lat: number; lon: number } | null>(null);
  const compassHeadingRef = useRef<number | null>(null);
  const lastSpeedKmhRef = useRef<number | null>(null);
  const lastHeadingRef = useRef<number | null>(null);
  const lastAutoReplanAtRef = useRef<number>(0);
  const completedFitDoneRef = useRef<boolean>(false);
  const lastIntelCenterRef = useRef<{ lat: number; lon: number } | null>(null);
  const voiceGuidanceRef = useRef<VoiceGuidanceController>(
    new VoiceGuidanceController(),
  );
  const offRouteMonitorRef = useRef<OffRouteMonitor>(
    new OffRouteMonitor(120, 55, 2, 3_000, 25_000),
  );

  const activeMapStyle = useMemo(
    () => getMapStyleForTheme(mapTheme, styleFallbackTier),
    [mapTheme, styleFallbackTier],
  );

  useEffect(() => {
    setStyleFallbackTier(0);
  }, [mapTheme]);

  const applyRouteData = useCallback(
    (routePayload: unknown) => {
      const coords = extractRouteCoordinates(routePayload);
      if (coords.length > 0) {
        setPlannedRouteCoords(coords);
      }
      const raw = routePayload as {
        trip?: {
          summary?: { length?: number; time?: number };
          legs?: Array<{ shape?: string; maneuvers?: RouteManeuver[] }>;
        };
        legs?: Array<{ shape?: string; maneuvers?: RouteManeuver[] }>;
        distanceKm?: number;
        etaMinutes?: number;
      } | null;
      const legs = raw?.trip?.legs ?? raw?.legs ?? [];
      const extractedManeuvers = legs.flatMap((l) => l.maneuvers ?? []);
      if (extractedManeuvers.length > 0) {
        setManeuvers(extractedManeuvers);
      }
      if (raw?.distanceKm !== undefined) {
        setRouteDistanceKm(raw.distanceKm);
      } else if (raw?.trip?.summary?.length !== undefined) {
        setRouteDistanceKm(Number(raw.trip.summary.length.toFixed(2)));
      }
      if (raw?.etaMinutes !== undefined) {
        setRouteEtaMinutes(raw.etaMinutes);
      } else if (raw?.trip?.summary?.time !== undefined) {
        setRouteEtaMinutes(Math.max(1, Math.round(raw.trip.summary.time / 60)));
      }
    },
    [setPlannedRouteCoords],
  );

  // Network loss & reconnect sync
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(
        state.isConnected && state.isInternetReachable !== false,
      );
      setIsOnline(online);
      if (online) {
        void flush().catch(() => undefined);
      }
    });
    return () => unsub();
  }, []);

  // Load Trip metadata, trail, markers, safe zones, guardians
  useEffect(() => {
    completedFitDoneRef.current = false;
    const loadMapData = async (): Promise<void> => {
      try {
        const [tripData, trailData, markersData] = await Promise.all([
          getTrip(tripId),
          getTripTrail(tripId),
          getTripMarkers(tripId),
        ]);
        setTrip(tripData);
        setTrail(trailData.locations);
        setSafeZones(markersData.safeZones);
        if (markersData.start) {
          setStartMarker([markersData.start.lon, markersData.start.lat]);
        }
        if (markersData.end) {
          setEndMarker([markersData.end.lon, markersData.end.lat]);
        }
        if (trailData.route) {
          void cacheTripRouteLocally(tripId, trailData.route).catch(
            () => undefined,
          );
          applyRouteData(trailData.route);
        }
        if (
          tripData.status === 'COMPLETED' ||
          tripData.status === 'CANCELLED'
        ) {
          setFollowUser(false);
          await stopTripTracking().catch(() => undefined);
          socketClient.leaveTrip(tripId);
        }
      } catch (error: unknown) {
        console.warn('Failed to load map trail/markers:', error);
        const cachedRoute = await getCachedTripRouteLocally(tripId).catch(
          () => null,
        );
        if (cachedRoute) {
          applyRouteData(cachedRoute);
        }
      }
    };
    void loadMapData();
    void Promise.all([
      listGuardians(),
      getLocationSharingStatus().catch(() => null),
    ])
      .then(([gList, status]) => {
        setGuardians(gList);
        if (status?.sharingActive && status.activeTripId === tripId) {
          const map: Record<string, boolean> = {};
          for (const sg of status.sharedGuardians) {
            map[sg.guardianContactId] = true;
          }
          setSharedGuardianIds(map);
        }
      })
      .catch(() => undefined);
  }, [tripId, setTrail, setSafeZones, applyRouteData]);

  // Foreground high-frequency GPS + compass heading watch (ONLY active trips, single subscription)
  useEffect(() => {
    if (isCompletedTrip) {
      return;
    }
    let posSub: Location.LocationSubscription | null = null;
    let headingSub: Location.LocationSubscription | null = null;
    let active = true;

    const handleIncomingFix = (pos: Location.LocationObject) => {
      if (!active) return;
      const currentFix = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      };
      setDeviceCoords([currentFix.lon, currentFix.lat]);
      setGpsAccuracyMeters(
        typeof pos.coords.accuracy === 'number'
          ? Math.round(pos.coords.accuracy)
          : null,
      );
      lastGpsFixAtRef.current = Date.now();
      setGpsStale(false);

      const nextSpeed = computeSmoothedSpeedKmh(
        pos.coords.speed,
        lastSpeedKmhRef.current,
        pos.coords.accuracy,
      );
      lastSpeedKmhRef.current = nextSpeed;
      setSpeedKmh(nextSpeed);

      const nextHeading = resolveUserHeadingDegrees({
        gpsHeading: pos.coords.heading,
        speedMs: pos.coords.speed,
        compassHeading: compassHeadingRef.current,
        previousFix: previousFixRef.current,
        currentFix,
        previousHeading: lastHeadingRef.current,
      });
      if (nextHeading !== null) {
        lastHeadingRef.current = nextHeading;
        setUserHeadingDeg(nextHeading);
      }

      if (
        !previousFixRef.current ||
        haversineMeters(previousFixRef.current, currentFix) >= 4
      ) {
        previousFixRef.current = currentFix;
      }

      const now = Date.now();
      if (
        !useTripStore.getState().isTracking &&
        now - lastWatchSampleRef.current >= 4500
      ) {
        lastWatchSampleRef.current = now;
        void handleLocationSample(tripId, {
          lat: currentFix.lat,
          lon: currentFix.lon,
          accuracy: pos.coords.accuracy,
          speed: pos.coords.speed,
          heading: nextHeading ?? pos.coords.heading,
          timestamp: pos.timestamp,
        }).catch(() => undefined);
      }
    };

    const startWatchers = async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!active) return;
        if (!perm.granted) {
          setGpsPermissionDenied(true);
          return;
        }
        setGpsPermissionDenied(false);

        const last = await Location.getLastKnownPositionAsync().catch(
          () => null,
        );
        if (last && active) {
          handleIncomingFix(last);
        }

        posSub?.remove();
        posSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.BestForNavigation,
            timeInterval: 1500,
            distanceInterval: 3,
          },
          handleIncomingFix,
        );

        headingSub?.remove();
        headingSub = await Location.watchHeadingAsync((h) => {
          if (!active) return;
          const deg =
            typeof h.trueHeading === 'number' && h.trueHeading >= 0
              ? h.trueHeading
              : h.magHeading;
          if (typeof deg === 'number' && Number.isFinite(deg)) {
            compassHeadingRef.current = deg;
            // Update stationary rotation smoothly if not currently riding fast
            if ((lastSpeedKmhRef.current ?? 0) < 5) {
              const smooth = resolveUserHeadingDegrees({
                compassHeading: deg,
                previousHeading: lastHeadingRef.current,
              });
              if (smooth !== null) {
                lastHeadingRef.current = smooth;
                setUserHeadingDeg(smooth);
              }
            }
          }
        }).catch(() => null);
      } catch {
        if (active) setGpsStale(true);
      }
    };

    void startWatchers();

    const staleTimer = setInterval(() => {
      if (
        lastGpsFixAtRef.current !== null &&
        Date.now() - lastGpsFixAtRef.current > GPS_STALE_THRESHOLD_MS
      ) {
        setGpsStale(true);
      }
    }, 5000);

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && active) {
        void Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        })
          .then((pos) => handleIncomingFix(pos))
          .catch(() => undefined);
      }
    });

    return () => {
      active = false;
      clearInterval(staleTimer);
      appSub.remove();
      posSub?.remove();
      headingSub?.remove();
      void voiceGuidanceRef.current.stop();
    };
  }, [tripId, isCompletedTrip]);

  useEffect(() => {
    voiceGuidanceRef.current.setMuted(!voiceGuidanceEnabled || isCompletedTrip);
  }, [voiceGuidanceEnabled, isCompletedTrip]);

  // Subscribe to real-time trip room & route-deviation confirmation alerts while active
  useEffect(() => {
    if (isCompletedTrip) return;
    socketClient.joinTrip(tripId);
    const unsubDeviation = socketClient.onDeviation((payload) => {
      if (
        payload.emergencyEventId ||
        payload.state === 'AWAITING_CONFIRMATION' ||
        payload.distanceMeters >= 500
      ) {
        void useEmergencyStore.getState().triggerDeviationConfirmation({
          tripId,
          distanceMeters: payload.distanceMeters,
          lat: payload.lat ?? null,
          lon: payload.lon ?? null,
          serverEventId: payload.emergencyEventId ?? null,
          confirmationDeadlineAt: payload.confirmationDeadlineAt ?? null,
        });
      }
    });
    return () => {
      unsubDeviation();
      socketClient.leaveTrip(tripId);
    };
  }, [tripId, isCompletedTrip]);

  const activeUserPoint = useMemo(() => {
    if (deviceCoords) {
      return { lat: deviceCoords[1], lon: deviceCoords[0] };
    }
    if (latestLocation) {
      return { lat: latestLocation.lat, lon: latestLocation.lon };
    }
    if (trail.length > 0) {
      const last = trail[trail.length - 1];
      return { lat: last.lat, lon: last.lon };
    }
    return null;
  }, [deviceCoords, latestLocation, trail]);

  const centerCoords = useMemo<[number, number]>(() => {
    if (!isCompletedTrip && activeUserPoint) {
      return [activeUserPoint.lon, activeUserPoint.lat];
    }
    if (startMarker) {
      return startMarker;
    }
    if (plannedRouteCoords.length > 0) {
      return [plannedRouteCoords[0].lon, plannedRouteCoords[0].lat];
    }
    return SAMBHAJINAGAR_VIEWPORT;
  }, [isCompletedTrip, activeUserPoint, startMarker, plannedRouteCoords]);

  // Fit bounds smoothly for Completed trips so entire journey origin->destination is visible
  useEffect(() => {
    if (!isCompletedTrip || completedFitDoneRef.current) return;
    const pts: [number, number][] = [];
    if (startMarker) pts.push(startMarker);
    if (endMarker) pts.push(endMarker);
    for (const p of plannedRouteCoords) pts.push([p.lon, p.lat]);
    for (const t of trail) pts.push([t.lon, t.lat]);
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
    if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return;

    completedFitDoneRef.current = true;
    const padLon = Math.max(0.004, (maxLon - minLon) * 0.12);
    const padLat = Math.max(0.004, (maxLat - minLat) * 0.12);
    setTimeout(() => {
      cameraRef.current?.fitBounds(
        [minLon - padLon, minLat - padLat, maxLon + padLon, maxLat + padLat],
        {
          padding: { top: 110, right: 48, bottom: 260, left: 48 },
          duration: 500,
        },
      );
    }, 250);
  }, [isCompletedTrip, startMarker, endMarker, plannedRouteCoords, trail]);

  // Load nearby safety & facility intelligence layers (Hospitals, Police, Black Spots, Safe Havens, Reports)
  const loadMapIntelligence = useCallback(
    async (lat: number, lon: number) => {
      const cacheKey = `livemap:${lat.toFixed(2)}:${lon.toFixed(2)}`;
      try {
        const data = await fetchNightIntelligenceLayers(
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
        setIntelligence(data);
        void cacheNightIntelligenceLocally(cacheKey, data).catch(
          () => undefined,
        );
      } catch {
        const cached =
          await getCachedNightIntelligenceLocally<NightIntelligenceResponseDto>(
            cacheKey,
          ).catch(() => null);
        if (cached?.data) {
          setIntelligence(cached.data);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const [lon, lat] = centerCoords;
    const prev = lastIntelCenterRef.current;
    if (prev && haversineMeters(prev, { lat, lon }) < 900 && intelligence) {
      return;
    }
    lastIntelCenterRef.current = { lat, lon };
    void loadMapIntelligence(lat, lon);
  }, [centerCoords, intelligence, loadMapIntelligence]);

  const handleReplan = useCallback(
    async (reason: 'manual' | 'deviation') => {
      if (replanning || isCompletedTrip) return;
      try {
        setReplanning(true);
        const res = activeUserPoint
          ? await replanTripRoute(tripId, {
              currentLat: activeUserPoint.lat,
              currentLon: activeUserPoint.lon,
            })
          : await calculateSafeRoute(tripId);
        const rec = res.recommended;
        const decoded = rec.legs.flatMap((l) => decodePolyline(l.shape));
        if (decoded.length > 0) {
          setPlannedRouteCoords(decoded.map(([lon, lat]) => ({ lat, lon })));
        }
        const nextManeuvers = rec.legs.flatMap((l) => l.maneuvers ?? []);
        setManeuvers(nextManeuvers);
        setRouteDistanceKm(rec.distanceKm);
        setRouteEtaMinutes(rec.etaMinutes);
        setActiveDeviation(null);
        offRouteMonitorRef.current.markRerouted();
        void cacheTripRouteLocally(tripId, {
          trip: { summary: rec.routeSummary, legs: rec.legs },
        }).catch(() => undefined);
        const noticeText =
          reason === 'deviation'
            ? `Rerouted safely (${rec.distanceKm} km · ${rec.etaMinutes} min)`
            : `Route updated (${rec.distanceKm} km · ${rec.etaMinutes} min)`;
        setReplanNotice(noticeText);
        void voiceGuidanceRef.current.announceReroute(
          nextManeuvers[0]?.instruction ?? null,
        );
      } catch (err) {
        console.warn('Route replanning failed:', err);
        if (reason === 'manual') {
          Alert.alert(
            'Replan Unavailable',
            'Could not reach routing server right now. Cached route remains active.',
          );
        }
      } finally {
        setReplanning(false);
      }
    },
    [
      replanning,
      isCompletedTrip,
      activeUserPoint,
      tripId,
      setPlannedRouteCoords,
      setActiveDeviation,
    ],
  );

  // Automatic accuracy-gated deviation recalculation (matches Google Maps auto-reroute)
  useEffect(() => {
    if (
      isCompletedTrip ||
      !activeDeviation ||
      activeDeviation.acknowledged ||
      replanning ||
      !isOnline
    ) {
      return;
    }
    if (gpsAccuracyMeters !== null && gpsAccuracyMeters > 65) {
      return;
    }
    const now = Date.now();
    if (now - lastAutoReplanAtRef.current < AUTO_REPLAN_COOLDOWN_MS) {
      return;
    }
    lastAutoReplanAtRef.current = now;
    void handleReplan('deviation');
  }, [
    isCompletedTrip,
    activeDeviation,
    replanning,
    isOnline,
    gpsAccuracyMeters,
    handleReplan,
  ]);

  const hasGpsFix = Boolean(activeUserPoint);

  // Fast, accuracy-gated off-route rerouting during active turn-by-turn navigation
  useEffect(() => {
    if (
      isCompletedTrip ||
      !activeUserPoint ||
      plannedRouteCoords.length < 2 ||
      replanning ||
      !isOnline
    ) {
      return;
    }
    const evalRes = offRouteMonitorRef.current.evaluate(
      {
        lat: activeUserPoint.lat,
        lon: activeUserPoint.lon,
        accuracy: gpsAccuracyMeters,
      },
      plannedRouteCoords,
      Date.now(),
    );
    if (!evalRes.shouldReroute) return;

    lastAutoReplanAtRef.current = Date.now();
    offRouteMonitorRef.current.markRerouted();
    setReplanNotice(
      `Off-route by ${evalRes.distanceMeters} m — recalculating safest route...`,
    );
    void handleReplan('deviation');
  }, [
    isCompletedTrip,
    activeUserPoint,
    plannedRouteCoords,
    gpsAccuracyMeters,
    replanning,
    isOnline,
    handleReplan,
  ]);

  const turnProgress = useMemo(
    () =>
      resolveTurnByTurnProgress(
        activeUserPoint,
        plannedRouteCoords,
        maneuvers,
        routeDistanceKm,
        routeEtaMinutes,
      ),
    [
      activeUserPoint,
      plannedRouteCoords,
      maneuvers,
      routeDistanceKm,
      routeEtaMinutes,
    ],
  );

  const arrivedAtDestination = useMemo(() => {
    if (
      isCompletedTrip ||
      arrivalDismissed ||
      !endMarker ||
      !activeUserPoint
    ) {
      return false;
    }
    return isArrivalDetected(
      activeUserPoint,
      { lat: endMarker[1], lon: endMarker[0] },
      50,
      gpsAccuracyMeters,
    );
  }, [
    isCompletedTrip,
    arrivalDismissed,
    endMarker,
    activeUserPoint,
    gpsAccuracyMeters,
  ]);

  // Spoken turn-by-turn announcements + arrival cue
  useEffect(() => {
    if (isCompletedTrip || !hasGpsFix) return;
    if (arrivedAtDestination) {
      void voiceGuidanceRef.current.announceArrival(trip?.title);
      return;
    }
    void voiceGuidanceRef.current.announceProgress(turnProgress);
  }, [
    isCompletedTrip,
    hasGpsFix,
    arrivedAtDestination,
    trip?.title,
    turnProgress,
  ]);

  const completedSummary = useMemo(
    () =>
      buildCompletedTripSummary({
        trip,
        trail,
        plannedRouteKm: routeDistanceKm,
      }),
    [trip, trail, routeDistanceKm],
  );

  // Split route into traveled behind user vs remaining ahead
  const routeSplit = useMemo(() => {
    if (isCompletedTrip) {
      return { traveled: [], remaining: plannedRouteCoords };
    }
    return splitRouteAtUserPosition(
      plannedRouteCoords,
      turnProgress.closestPointIndex,
    );
  }, [isCompletedTrip, plannedRouteCoords, turnProgress.closestPointIndex]);

  const remainingRouteGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        routeSplit.remaining.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: routeSplit.remaining.map((pt) => [
                    pt.lon,
                    pt.lat,
                  ]),
                },
              },
            ]
          : [],
    }),
    [routeSplit.remaining],
  );

  const traveledPlannedGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        routeSplit.traveled.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: routeSplit.traveled.map((pt) => [
                    pt.lon,
                    pt.lat,
                  ]),
                },
              },
            ]
          : [],
    }),
    [routeSplit.traveled],
  );

  const trailFeatureCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        trail.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: trail.map((pt) => [pt.lon, pt.lat]),
                },
              },
            ]
          : [],
    }),
    [trail],
  );

  const safeZonesCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!layerPreferences.safeZones) {
      return { type: 'FeatureCollection', features: [] };
    }
    const features = safeZones
      .map((z) => safeZoneToGeoJsonFeature(z))
      .filter((f): f is GeoJSON.Feature => f !== null);
    return { type: 'FeatureCollection', features };
  }, [safeZones, layerPreferences.safeZones]);

  const markerCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        !isCompletedTrip && activeUserPoint
          ? [
              {
                type: 'Feature',
                properties: {
                  bearing: userHeadingDeg ?? 0,
                  accuracy: gpsAccuracyMeters ?? 15,
                },
                geometry: {
                  type: 'Point',
                  coordinates: [activeUserPoint.lon, activeUserPoint.lat],
                },
              },
            ]
          : [],
    }),
    [isCompletedTrip, activeUserPoint, userHeadingDeg, gpsAccuracyMeters],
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
      cameraRef.current?.easeTo({
        center: [lon, lat],
        zoom: 15.5,
        duration: 300,
      });
    },
    [],
  );

  const endpointsCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (startMarker) {
      features.push({
        type: 'Feature',
        properties: { kind: 'start', label: 'Origin' },
        geometry: { type: 'Point', coordinates: startMarker },
      });
    }
    if (endMarker) {
      const cleanTitle =
        trip?.title && !trip.title.startsWith('Night Trip ')
          ? trip.title.replace(/^Safe Route to\s+/i, '').slice(0, 28)
          : null;
      const destLabel = isCompletedTrip
        ? cleanTitle
          ? `${cleanTitle} (Completed)`
          : 'Destination (Completed)'
        : cleanTitle || 'Destination';
      features.push({
        type: 'Feature',
        properties: {
          kind: 'end',
          label: destLabel,
        },
        geometry: { type: 'Point', coordinates: endMarker },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [startMarker, endMarker, isCompletedTrip, trip?.title]);

  const handleRequestEndNavigation = (): void => {
    if (arrivedAtDestination) {
      void handleEndNavigation();
      return;
    }
    Alert.alert(
      'End Navigation?',
      'Complete this trip and stop live GPS tracking now?',
      [
        { text: 'Keep Navigating', style: 'cancel' },
        {
          text: 'Complete Trip',
          style: 'destructive',
          onPress: () => void handleEndNavigation(),
        },
      ],
    );
  };

  const handleEndNavigation = async (): Promise<void> => {
    voiceGuidanceRef.current.reset();
    await stopTripTracking();
    socketClient.leaveTrip(tripId);
    setActiveDeviation(null);
    setFollowUser(false);
    try {
      const updated = await updateTripStatus(tripId, 'COMPLETED');
      setTrip(updated);
      Alert.alert(
        'Journey Completed',
        'Your trip has been completed safely. Review the full recorded route below.',
      );
    } catch {
      await enqueue('TRIP_STATUS', { tripId, status: 'COMPLETED' });
      setTrip((prev) =>
        prev
          ? { ...prev, status: 'COMPLETED', endTime: new Date().toISOString() }
          : prev,
      );
      Alert.alert(
        'Journey Completed (Offline)',
        'Completion saved locally and will sync when online.',
      );
    }
  };

  const handleSos = async (): Promise<void> => {
    try {
      await triggerEmergency(tripId, { source: 'live_map_hud' });
      Alert.alert('SOS Sent', 'Emergency alerts triggered for your guardians.');
    } catch {
      await enqueue('EMERGENCY', {
        tripId,
        metadata: { source: 'live_map_offline' },
      });
      Alert.alert(
        'Queued Offline',
        'SOS queued locally and will send when connected. You can also Call/SMS a Guardian directly.',
      );
    }
  };

  const handleRerouteToPoi = async (
    lat: number,
    lon: number,
    label: string,
  ): Promise<void> => {
    setSelectedMarker(null);
    if (isCompletedTrip) {
      navigation.navigate('NightIntelligenceMap', {
        initialLat: lat,
        initialLon: lon,
      });
      return;
    }
    try {
      setReplanning(true);
      await updateTripDestination(tripId, lat, lon);
      const res = await replanTripRoute(tripId, {
        currentLat: activeUserPoint?.lat ?? centerCoords[1],
        currentLon: activeUserPoint?.lon ?? centerCoords[0],
      });
      const rec = res.recommended;
      const decoded = rec.legs.flatMap((l) => decodePolyline(l.shape));
      if (decoded.length > 0) {
        setPlannedRouteCoords(decoded.map(([dlon, dlat]) => ({ lat: dlat, lon: dlon })));
      }
      setEndMarker([lon, lat]);
      setManeuvers(rec.legs.flatMap((l) => l.maneuvers ?? []));
      setRouteDistanceKm(rec.distanceKm);
      setRouteEtaMinutes(rec.etaMinutes);
      setReplanNotice(`Destination updated: ${label}`);
    } catch {
      Alert.alert(
        'Destination Update Failed',
        'Could not reroute right now. Try again when online.',
      );
    } finally {
      setReplanning(false);
    }
  };

  const handleRecenter = (): void => {
    setFollowUser(true);
    cameraRef.current?.easeTo({
      center: centerCoords,
      zoom: 16.2,
      pitch: 38,
      bearing: userHeadingDeg ?? 0,
      duration: 450,
    });
  };

  const activeStep = turnProgress.currentManeuver;
  const maneuverDir = resolveManeuverDirection(activeStep);
  const showDeviationPrompt =
    !isCompletedTrip &&
    Boolean(activeDeviation) &&
    !activeDeviation?.acknowledged;

  const etaClockLabel = useMemo(() => {
    const mins = turnProgress.remainingEtaMinutes ?? routeEtaMinutes;
    if (!mins) return null;
    const d = new Date(Date.now() + mins * 60_000);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, [turnProgress.remainingEtaMinutes, routeEtaMinutes]);

  const routeLineColor = isCompletedTrip
    ? '#64748B'
    : mapTheme === 'night'
      ? '#38BDF8'
      : '#2563EB';
  const routeCasingColor = mapTheme === 'night' ? '#0F172A' : '#FFFFFF';

  const selectedMarkerDistance = useMemo(() => {
    if (!selectedMarker || !activeUserPoint) return null;
    return Math.round(
      haversineMeters(activeUserPoint, {
        lat: selectedMarker.lat,
        lon: selectedMarker.lon,
      }),
    );
  }, [selectedMarker, activeUserPoint]);

  return (
    <View style={[styles.container, { backgroundColor: overlayTheme.bgDeep }]}>
      <MapLibreMap
        style={styles.map}
        mapStyle={activeMapStyle}
        compass
        compassPosition={{ top: 150, left: 12 }}
        onDidFailLoadingMap={() =>
          setStyleFallbackTier((tier) => (tier < 2 ? ((tier + 1) as 0 | 1 | 2) : 2))
        }
        onRegionIsChanging={(e) => {
          if (e.nativeEvent.userInteraction && followUser && !isCompletedTrip) {
            setFollowUser(false);
          }
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: centerCoords,
            zoom: isCompletedTrip ? 13 : 16,
          }}
          {...(followUser && !isCompletedTrip
            ? {
                center: centerCoords,
                zoom: 16.2,
                pitch: 38,
                bearing: userHeadingDeg ?? 0,
              }
            : {})}
        />

        {/* Shared Highlighted POIs & Circular Safety, Risk & Unknown-Data Zones */}
        <SafetyMapLayers
          mapTheme={mapTheme}
          preferences={layerPreferences}
          markers={intelligence?.markers ?? []}
          safetyZones={intelligence?.layers.safetyZones ?? []}
          showHeatmaps={!isCompletedTrip}
          onPressMarker={handlePressSafetyMarker}
          onPressSafetyZone={handlePressSafetyZone}
          onPressCluster={handlePressSafetyCluster}
        />

        <GeoJSONSource id="safe-zones" data={safeZonesCollection}>
          <Layer
            id="safe-zones-fill"
            type="fill"
            paint={{
              'fill-color': ['get', 'color'],
              'fill-opacity': 0.18,
            }}
          />
          <Layer
            id="safe-zones-outline"
            type="line"
            paint={{
              'line-color': ['get', 'color'],
              'line-width': 2,
            }}
          />
        </GeoJSONSource>

        {/* Planned Route (Traveled dimmed section during active nav) */}
        <GeoJSONSource id="traveled-planned" data={traveledPlannedGeoJson}>
          <Layer
            id="traveled-planned-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': '#94A3B8',
              'line-width': 5,
              'line-opacity': 0.65,
            }}
          />
        </GeoJSONSource>

        {/* Active Remaining Route (or planned reference dashed in Completed mode) */}
        <GeoJSONSource id="planned-route" data={remainingRouteGeoJson}>
          <Layer
            id="planned-route-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': routeCasingColor,
              'line-width': isCompletedTrip ? 5 : 9,
              'line-opacity': isCompletedTrip ? 0.5 : 0.9,
            }}
          />
          <Layer
            id="planned-route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': routeLineColor,
              'line-width': isCompletedTrip ? 3.5 : 6,
              'line-opacity': isCompletedTrip ? 0.72 : 0.96,
              ...(isCompletedTrip ? { 'line-dasharray': [2, 1.5] } : {}),
            }}
          />
        </GeoJSONSource>

        {/* Actual Recorded GPS Trail */}
        <GeoJSONSource id="trip-trail" data={trailFeatureCollection}>
          <Layer
            id="trail-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': '#FFFFFF',
              'line-width': isCompletedTrip ? 8 : 6,
              'line-opacity': 0.9,
            }}
          />
          <Layer
            id="trail-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': '#059669',
              'line-width': isCompletedTrip ? 5 : 3.8,
              'line-opacity': 0.95,
            }}
          />
        </GeoJSONSource>

        {/* Origin (start circle) & Dedicated Destination Pin + Label */}
        <GeoJSONSource id="trip-endpoints" data={endpointsCollection}>
          <Layer
            id="endpoints-origin-circle"
            type="circle"
            filter={['==', ['get', 'kind'], 'start']}
            paint={{
              'circle-radius': 8.5,
              'circle-color': '#2563EB',
              'circle-stroke-width': 3,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
          <Layer
            id="endpoints-origin-label"
            type="symbol"
            filter={['==', ['get', 'kind'], 'start']}
            layout={{
              'text-field': ['get', 'label'],
              'text-font': MAP_SYMBOL_TEXT_FONT,
              'text-size': 11,
              'text-offset': [0, -1.5],
              'text-anchor': 'bottom',
              'text-optional': true,
              'text-allow-overlap': false,
            }}
            paint={{
              'text-color': overlayTheme.textPrimary,
              'text-halo-color': overlayTheme.bgSurface,
              'text-halo-width': 1.8,
            }}
          />
          <Layer
            id="endpoints-dest-halo"
            type="circle"
            filter={['==', ['get', 'kind'], 'end']}
            paint={{
              'circle-radius': 5.5,
              'circle-color': isCompletedTrip ? '#059669' : '#DC2626',
              'circle-opacity': 0.24,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
          <Layer
            id="endpoints-dest-pin"
            type="symbol"
            filter={['==', ['get', 'kind'], 'end']}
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
              'text-color': overlayTheme.textPrimary,
              'text-halo-color': overlayTheme.bgSurface,
              'text-halo-width': 2,
            }}
          />
        </GeoJSONSource>

        {/* Live GPS User Puck + Heading Direction Arrow */}
        <GeoJSONSource id="live-marker" data={markerCollection}>
          <Layer
            id="live-marker-accuracy"
            type="circle"
            paint={{
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                12,
                10,
                16,
                26,
              ],
              'circle-color': '#2563EB',
              'circle-opacity': 0.16,
              'circle-pitch-alignment': 'map',
            }}
          />
          <Layer
            id="live-marker-arrow"
            type="symbol"
            layout={{
              'icon-image': 'user-arrow',
              'icon-size': 0.56,
              'icon-rotate': ['get', 'bearing'],
              'icon-rotation-alignment': 'map',
              'icon-pitch-alignment': 'map',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
        </GeoJSONSource>
      </MapLibreMap>

      {/* Top Navigation HUD */}
      <SafeAreaView style={styles.hudTop} pointerEvents="box-none">
        {!isOnline && (
          <View style={styles.offlineBanner}>
            <Text style={styles.offlineText}>
              Offline Mode — Cached route &amp; local safety queue active
            </Text>
          </View>
        )}

        {!isCompletedTrip && (gpsPermissionDenied || gpsStale || !hasGpsFix) && (
          <View
            style={[
              styles.gpsWaitBanner,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: gpsPermissionDenied
                  ? overlayTheme.red
                  : overlayTheme.borderStrong,
              },
            ]}
          >
            <Text
              style={[styles.gpsWaitText, { color: overlayTheme.textPrimary }]}
            >
              {gpsPermissionDenied
                ? 'Location permission denied — grant location access for turn-by-turn guidance.'
                : gpsStale
                  ? 'Weak GPS signal — holding last known position.'
                  : 'Acquiring live GPS fix...'}
            </Text>
            {gpsPermissionDenied && (
              <Pressable
                style={styles.settingsChip}
                onPress={() => void Linking.openSettings()}
              >
                <Text style={styles.settingsChipText}>Open Settings</Text>
              </Pressable>
            )}
          </View>
        )}

        {isCompletedTrip ? (
          <View
            style={[
              styles.completedTopCard,
              {
                backgroundColor: overlayTheme.bgGlass,
                borderColor: overlayTheme.borderSubtle,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.completedTopTitle, { color: overlayTheme.textPrimary }]}
                numberOfLines={1}
              >
                {trip?.title || 'Completed Journey'}
              </Text>
              <Text
                style={[styles.completedTopSub, { color: overlayTheme.textMuted }]}
              >
                Full recorded route · Origin to Destination
              </Text>
            </View>
            <StatusBadge status={trip?.status ?? 'COMPLETED'} />
          </View>
        ) : activeStep ? (
          <Pressable
            style={styles.navTurnBanner}
            onPress={() => setShowAllSteps((v) => !v)}
          >
            <View style={styles.turnIconWrap}>
              <ManeuverArrowIcon
                direction={maneuverDir}
                size={30}
                color="#FFFFFF"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.turnDistanceText}>
                {formatTurnDistance(
                  turnProgress.distanceToNextTurnKm ?? activeStep.lengthKm,
                )}
              </Text>
              <Text style={styles.maneuverInstruction} numberOfLines={2}>
                {resolveManeuverText(activeStep)}
              </Text>
              {turnProgress.nextManeuver && (
                <Text style={styles.nextStepMini} numberOfLines={1}>
                  Then: {resolveManeuverText(turnProgress.nextManeuver)}
                </Text>
              )}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Pressable
                onPress={toggleVoiceGuidance}
                hitSlop={8}
                style={styles.voicePill}
                accessibilityRole="button"
                accessibilityLabel={
                  voiceGuidanceEnabled
                    ? 'Mute voice guidance'
                    : 'Unmute voice guidance'
                }
              >
                <Text style={styles.voicePillText}>
                  {voiceGuidanceEnabled ? 'Voice On' : 'Muted'}
                </Text>
              </Pressable>
              <Text style={styles.stepsToggleHint}>
                {turnProgress.activeStepIndex + 1}/{maneuvers.length}
              </Text>
            </View>
          </Pressable>
        ) : (
          <View style={styles.navTurnBanner}>
            <View style={styles.turnIconWrap}>
              <ManeuverArrowIcon
                direction="straight"
                size={28}
                color="#FFFFFF"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.maneuverInstruction}>
                Active Safe Navigation
              </Text>
              <Text style={styles.nextStepMini}>
                {routeDistanceKm !== null && routeEtaMinutes !== null
                  ? `${routeDistanceKm} km · Est. ${routeEtaMinutes} min`
                  : 'Tracking GPS & nearby safety facilities'}
              </Text>
            </View>
          </View>
        )}

        {showAllSteps && maneuvers.length > 1 && !isCompletedTrip && (
          <ScrollView
            style={[
              styles.stepsList,
              {
                backgroundColor: overlayTheme.bgSurface,
                borderColor: overlayTheme.borderSubtle,
              },
            ]}
          >
            {maneuvers
              .slice(turnProgress.activeStepIndex)
              .map((m, i) => (
                <Text
                  key={i}
                  style={[
                    styles.stepRowText,
                    { color: overlayTheme.textPrimary },
                  ]}
                >
                  {turnProgress.activeStepIndex + i + 1}.{' '}
                  {resolveManeuverText(m)} ({formatTurnDistance(m.lengthKm)})
                </Text>
              ))}
          </ScrollView>
        )}

        {replanNotice && !isCompletedTrip && (
          <Pressable
            style={styles.replanBanner}
            onPress={() => setReplanNotice(null)}
          >
            <Text style={styles.replanBannerText}>{replanNotice}</Text>
          </Pressable>
        )}

        {lastGeofenceEvent && !isCompletedTrip && (
          <View
            style={[
              styles.banner,
              lastGeofenceEvent.eventType === 'EXIT'
                ? styles.exitBanner
                : styles.enterBanner,
            ]}
          >
            <Text style={styles.bannerText}>
              {lastGeofenceEvent.eventType === 'EXIT'
                ? `Exited Safe Zone: ${lastGeofenceEvent.zoneName}`
                : `Entered Safe Zone: ${lastGeofenceEvent.zoneName}`}
            </Text>
          </View>
        )}

        {showDeviationPrompt && activeDeviation && (
          <View style={styles.deviationBanner}>
            <Text style={styles.deviationBannerTitle}>
              Off Route ({Math.round(activeDeviation.distanceMeters)}m) —
              Recalculate safer route?
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                style={styles.confirmReplanBtn}
                onPress={() => void handleReplan('deviation')}
                disabled={replanning}
              >
                <Text style={styles.confirmBtnText}>
                  {replanning ? 'Recalculating...' : 'Reroute Now'}
                </Text>
              </Pressable>
              <Pressable
                style={styles.keepRouteBtn}
                onPress={() => acknowledgeDeviation()}
              >
                <Text style={styles.keepBtnText}>Dismiss</Text>
              </Pressable>
            </View>
          </View>
        )}

        {arrivedAtDestination && (
          <View style={styles.arrivalCard}>
            <Text style={styles.arrivalTitle}>
              You have arrived at your destination!
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                style={styles.arrivalCompleteBtn}
                onPress={() => void handleEndNavigation()}
              >
                <Text style={styles.confirmBtnText}>Finish &amp; Complete</Text>
              </Pressable>
              <Pressable
                style={styles.keepRouteBtn}
                onPress={() => setArrivalDismissed(true)}
              >
                <Text style={styles.keepBtnText}>Keep Open</Text>
              </Pressable>
            </View>
          </View>
        )}
      </SafeAreaView>

      {/* Compact Right Rail: Night Map Toggle, Filters, Recenter (safe above bottom HUD) */}
      <View
        style={[
          styles.rightRail,
          { bottom: Math.max(196, insets.bottom + 188) },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: overlayTheme.bgGlass,
              borderColor:
                mapTheme === 'night'
                  ? overlayTheme.accentSky
                  : overlayTheme.borderStrong,
            },
          ]}
          onPress={toggleMapTheme}
          accessibilityRole="button"
          accessibilityLabel={
            mapTheme === 'night' ? 'Switch to Light Map' : 'Switch to Night Map'
          }
        >
          <ThemeToggleIcon
            mode={mapTheme}
            size={19}
            color={overlayTheme.textPrimary}
          />
          <Text
            style={[styles.railTinyLabel, { color: overlayTheme.textPrimary }]}
          >
            {mapTheme === 'night' ? 'Light' : 'Night'}
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.railBtn,
            {
              backgroundColor: overlayTheme.bgGlass,
              borderColor: overlayTheme.borderStrong,
            },
          ]}
          onPress={() => setShowLayersSheet(true)}
          accessibilityRole="button"
          accessibilityLabel="Toggle map layers"
        >
          <LayersStackIcon size={18} color={overlayTheme.textPrimary} />
          <Text
            style={[styles.railTinyLabel, { color: overlayTheme.textPrimary }]}
          >
            Filters
          </Text>
        </Pressable>

        {!isCompletedTrip && (
          <Pressable
            style={[
              styles.railBtn,
              {
                backgroundColor: followUser
                  ? overlayTheme.accentPrimary
                  : overlayTheme.bgGlass,
                borderColor: followUser
                  ? overlayTheme.accentPrimary
                  : overlayTheme.borderStrong,
              },
            ]}
            onPress={handleRecenter}
            accessibilityRole="button"
            accessibilityLabel="Recenter map on current location"
          >
            <CompassRecenterIcon
              size={18}
              color={followUser ? '#FFFFFF' : overlayTheme.accentPrimary}
            />
            <Text
              style={[
                styles.railTinyLabel,
                { color: followUser ? '#FFFFFF' : overlayTheme.textPrimary },
              ]}
            >
              {followUser ? 'Locked' : 'Center'}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Bottom Dock: Active Navigation Telemetry OR Completed Journey Summary */}
      <View
        style={[
          styles.hudBottom,
          { bottom: Math.max(12, insets.bottom + 10) },
        ]}
      >
        {isCompletedTrip ? (
          <View
            style={[
              styles.bottomPanel,
              {
                backgroundColor: overlayTheme.bgSurface,
                borderColor: overlayTheme.borderSubtle,
              },
            ]}
          >
            <View style={styles.metricsRow}>
              <View style={styles.metricCell}>
                <Text
                  style={[styles.metricValue, { color: overlayTheme.textPrimary }]}
                >
                  {completedSummary.distanceKm !== null
                    ? `${completedSummary.distanceKm} km`
                    : '—'}
                </Text>
                <Text style={[styles.metricLabel, { color: overlayTheme.textMuted }]}>
                  {completedSummary.hasReliableTrail
                    ? 'Traveled'
                    : 'Planned Dist.'}
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text
                  style={[styles.metricValue, { color: overlayTheme.textPrimary }]}
                >
                  {completedSummary.durationMinutes !== null
                    ? `${completedSummary.durationMinutes} min`
                    : '—'}
                </Text>
                <Text style={[styles.metricLabel, { color: overlayTheme.textMuted }]}>
                  Duration
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text
                  style={[
                    styles.metricValueSmall,
                    { color: overlayTheme.emerald },
                  ]}
                  numberOfLines={1}
                >
                  {trip?.status ?? 'COMPLETED'}
                </Text>
                <Text style={[styles.metricLabel, { color: overlayTheme.textMuted }]}>
                  {completedSummary.completedAtLabel ?? 'Recorded'}
                </Text>
              </View>
            </View>
            <View style={styles.controlRow}>
              <Pressable
                style={[
                  styles.ctrlBtn,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => navigation.navigate('TripDetail', { tripId })}
              >
                <Text
                  style={[styles.ctrlBtnText, { color: overlayTheme.textPrimary }]}
                >
                  Trip Details
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.primaryActionBtn,
                  { backgroundColor: overlayTheme.accentPrimary },
                ]}
                onPress={() => navigation.navigate('TripList')}
              >
                <Text
                  style={[styles.primaryActionText, { color: overlayTheme.onPrimary }]}
                >
                  Trip History
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View
            style={[
              styles.bottomPanel,
              {
                backgroundColor: overlayTheme.bgSurface,
                borderColor: overlayTheme.borderSubtle,
              },
            ]}
          >
            {/* Telemetry Strip: ETA, Remaining Distance, Arrival Time & Subtle Speed Pill */}
            <View style={styles.metricsRow}>
              <View style={styles.metricCell}>
                <Text
                  style={[
                    styles.metricValue,
                    { color: overlayTheme.emerald },
                  ]}
                >
                  {turnProgress.remainingEtaMinutes ?? routeEtaMinutes ?? '—'}{' '}
                  min
                </Text>
                <Text style={[styles.metricLabel, { color: overlayTheme.textMuted }]}>
                  {etaClockLabel ? `ETA ${etaClockLabel}` : 'Remaining'}
                </Text>
              </View>

              <View style={styles.metricCell}>
                <Text
                  style={[styles.metricValue, { color: overlayTheme.textPrimary }]}
                >
                  {turnProgress.remainingDistanceKm ?? routeDistanceKm ?? '—'}{' '}
                  km
                </Text>
                <Text style={[styles.metricLabel, { color: overlayTheme.textMuted }]}>
                  Distance left
                </Text>
              </View>

              <View
                style={[
                  styles.speedPill,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[styles.speedValue, { color: overlayTheme.textPrimary }]}
                >
                  {speedKmh !== null ? `${speedKmh}` : '—'}
                </Text>
                <Text style={[styles.speedUnit, { color: overlayTheme.textMuted }]}>
                  km/h
                </Text>
              </View>
            </View>

            {/* Progress Bar */}
            <View
              style={[
                styles.progressTrack,
                { backgroundColor: overlayTheme.bgCardElevated },
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(4, Math.min(100, Math.round(turnProgress.completionRatio * 100)))}%`,
                    backgroundColor: overlayTheme.accentPrimary,
                  },
                ]}
              />
            </View>

            {/* Primary Action Row */}
            <View style={styles.controlRow}>
              <Pressable
                style={[
                  styles.ctrlBtn,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => void handleReplan('manual')}
                disabled={replanning}
              >
                {replanning ? (
                  <ActivityIndicator
                    size="small"
                    color={overlayTheme.accentPrimary}
                  />
                ) : (
                  <Text
                    style={[
                      styles.ctrlBtnText,
                      { color: overlayTheme.textPrimary },
                    ]}
                  >
                    Replan
                  </Text>
                )}
              </Pressable>

              <Pressable
                style={[
                  styles.ctrlBtn,
                  {
                    backgroundColor: Object.values(sharedGuardianIds).some(Boolean)
                      ? '#ECFDF5'
                      : overlayTheme.bgCardElevated,
                    borderColor: Object.values(sharedGuardianIds).some(Boolean)
                      ? overlayTheme.emerald
                      : overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => setShowGuardianModal(true)}
              >
                <Text
                  style={[
                    styles.ctrlBtnText,
                    {
                      color: Object.values(sharedGuardianIds).some(Boolean)
                        ? overlayTheme.emerald
                        : overlayTheme.textPrimary,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {Object.values(sharedGuardianIds).some(Boolean)
                    ? 'Sharing ✓'
                    : 'Trusted'}
                </Text>
              </Pressable>

              <Pressable
                style={[
                  styles.ctrlBtn,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => navigation.navigate('SafetyBot', { tripId })}
              >
                <Text
                  style={[styles.ctrlBtnText, { color: overlayTheme.textPrimary }]}
                >
                  Bot
                </Text>
              </Pressable>

              <Pressable style={styles.sosBtn} onPress={() => void handleSos()}>
                <Text style={styles.sosBtnText}>SOS</Text>
              </Pressable>

              <Pressable
                style={[
                  styles.endBtn,
                  arrivedAtDestination && styles.endBtnArrived,
                ]}
                onPress={handleRequestEndNavigation}
              >
                <Text style={styles.endBtnText}>
                  {arrivedAtDestination ? 'Finish' : 'End'}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Layers & Filter Bottom Sheet */}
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

      {/* Selected Circular Safety Zone Sheet */}
      {selectedSafetyZone ? (
        <SafetyZoneDetailSheet
          zone={selectedSafetyZone}
          mapTheme={mapTheme}
          onClose={() => setSelectedSafetyZone(null)}
        />
      ) : null}

      {/* Selected POI / Black Spot / Facility Detail Sheet */}
      {selectedMarker ? (
        <MarkerDetailSheet
          marker={selectedMarker}
          distanceMeters={selectedMarkerDistance}
          mapTheme={mapTheme}
          onClose={() => setSelectedMarker(null)}
          onNavigateSafeRoute={(lat, lon, label) =>
            void handleRerouteToPoi(lat, lon, label)
          }
        />
      ) : null}

      {/* In-Navigation Guardian Quick Access Modal */}
      <Modal
        visible={showGuardianModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowGuardianModal(false)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: overlayTheme.scrim }]}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: overlayTheme.bgSurface,
                borderColor: overlayTheme.borderSubtle,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: overlayTheme.textPrimary }]}>
              Guardian Quick Access
            </Text>
            <Text style={[styles.modalSub, { color: overlayTheme.textMuted }]}>
              Call, send offline GPS SMS, or dial 112 without leaving live
              navigation.
            </Text>

            <Pressable
              style={styles.call112Btn}
              onPress={() => void openDialer('112', 'Emergency 112')}
            >
              <Text style={styles.sosBtnText}>Call Emergency 112</Text>
            </Pressable>

            {guardians.length === 0 ? (
              <Text style={[styles.modalSub, { color: overlayTheme.textMuted }]}>
                No trusted guardians added yet. Add up to 3 guardians in
                Guardians &amp; Escalation.
              </Text>
            ) : (
              guardians.map((g) => (
                <View
                  key={g.id}
                  style={[
                    styles.guardianRow,
                    { backgroundColor: overlayTheme.bgCardElevated },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.guardianName,
                        { color: overlayTheme.textPrimary },
                      ]}
                    >
                      {g.name}
                    </Text>
                    <Text
                      style={[
                        styles.guardianPhone,
                        { color: overlayTheme.textMuted },
                      ]}
                    >
                      {g.phone} · {g.status}
                    </Text>
                  </View>
                  {g.status === 'ACCEPTED' && (
                    <Pressable
                      style={[
                        styles.guardianActionBtn,
                        {
                          backgroundColor: sharedGuardianIds[g.id]
                            ? overlayTheme.amber
                            : overlayTheme.bgSurface,
                          borderWidth: 1,
                          borderColor: overlayTheme.borderStrong,
                        },
                      ]}
                      onPress={() => {
                        const currentlyShared = Boolean(sharedGuardianIds[g.id]);
                        void (currentlyShared
                          ? revokeTripShareApi(tripId, g.id)
                          : shareTripWithGuardianApi(tripId, g.id, 180)
                        )
                          .then(() => {
                            setSharedGuardianIds((prev) => ({
                              ...prev,
                              [g.id]: !currentlyShared,
                            }));
                          })
                          .catch(() => {
                            Alert.alert(
                              'Share Failed',
                              'Could not update guardian trip share right now.',
                            );
                          });
                      }}
                    >
                      <Text
                        style={[
                          styles.ctrlBtnText,
                          {
                            color: sharedGuardianIds[g.id]
                              ? '#FFFFFF'
                              : overlayTheme.textPrimary,
                          },
                        ]}
                      >
                        {sharedGuardianIds[g.id] ? 'Stop' : 'Share'}
                      </Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={[
                      styles.guardianActionBtn,
                      { backgroundColor: overlayTheme.accentPrimary },
                    ]}
                    onPress={() => void openDialer(g.phone, g.name)}
                  >
                    <Text style={[styles.ctrlBtnText, { color: '#FFFFFF' }]}>
                      Call
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.guardianActionBtn,
                      { backgroundColor: overlayTheme.emerald },
                    ]}
                    onPress={() =>
                      void openOfflineSmsComposer(
                        { name: g.name, phone: g.phone },
                        activeUserPoint
                          ? {
                              lat: activeUserPoint.lat,
                              lon: activeUserPoint.lon,
                              timestamp:
                                latestLocation?.timestamp ??
                                new Date().toISOString(),
                            }
                          : null,
                        tripId,
                      )
                    }
                  >
                    <Text style={[styles.ctrlBtnText, { color: '#FFFFFF' }]}>
                      SMS
                    </Text>
                  </Pressable>
                </View>
              ))
            )}

            <View style={styles.confirmRow}>
              <Pressable
                style={[
                  styles.keepRouteBtn,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => {
                  setShowGuardianModal(false);
                  navigation.navigate('Guardians');
                }}
              >
                <Text
                  style={[styles.keepBtnText, { color: overlayTheme.textPrimary }]}
                >
                  Manage Guardians
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.keepRouteBtn,
                  {
                    backgroundColor: overlayTheme.bgCardElevated,
                    borderColor: overlayTheme.borderStrong,
                  },
                ]}
                onPress={() => setShowGuardianModal(false)}
              >
                <Text
                  style={[styles.keepBtnText, { color: overlayTheme.textPrimary }]}
                >
                  Close
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  hudTop: {
    position: 'absolute',
    top: 8,
    left: 12,
    right: 12,
    gap: 8,
  },
  offlineBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  offlineText: {
    color: '#92400E',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  gpsWaitBanner: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  gpsWaitText: { fontSize: 12, fontWeight: '600', flex: 1 },
  settingsChip: {
    backgroundColor: '#2563EB',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  settingsChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  navTurnBanner: {
    backgroundColor: '#0F172A',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 5,
  },
  turnIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  turnDistanceText: {
    color: '#93C5FD',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  maneuverInstruction: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 1,
  },
  nextStepMini: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 2,
  },
  stepsToggleHint: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
  },
  voicePill: {
    backgroundColor: 'rgba(6, 78, 59, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  voicePillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  completedTopCard: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  completedTopTitle: { fontSize: 15, fontWeight: '700' },
  completedTopSub: { fontSize: 12, marginTop: 2 },
  stepsList: {
    maxHeight: 150,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
  },
  stepRowText: { fontSize: 12, marginBottom: 6, fontWeight: '500' },
  replanBanner: {
    backgroundColor: '#047857',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  replanBannerText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  banner: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  enterBanner: { backgroundColor: '#059669' },
  exitBanner: { backgroundColor: '#DC2626' },
  bannerText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  deviationBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#DC2626',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  deviationBannerTitle: { color: '#991B1B', fontWeight: '700', fontSize: 13 },
  arrivalCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#059669',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  arrivalTitle: { color: '#065F46', fontWeight: '700', fontSize: 14 },
  confirmRow: { flexDirection: 'row', gap: 8 },
  confirmReplanBtn: {
    flex: 1,
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  arrivalCompleteBtn: {
    flex: 1,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  confirmBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  keepRouteBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  keepBtnText: { fontWeight: '700', fontSize: 12 },
  rightRail: {
    position: 'absolute',
    right: 12,
    bottom: 158,
    gap: 8,
  },
  railBtn: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  railTinyLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  hudBottom: {
    position: 'absolute',
    bottom: 14,
    left: 12,
    right: 12,
  },
  bottomPanel: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 6,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  metricCell: { flex: 1 },
  metricValue: { fontSize: 18, fontWeight: '800' },
  metricValueSmall: { fontSize: 13, fontWeight: '800' },
  metricLabel: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  speedPill: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    minWidth: 66,
  },
  speedValue: { fontSize: 16, fontWeight: '800', lineHeight: 18 },
  speedUnit: { fontSize: 10, fontWeight: '700' },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  controlRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  ctrlBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    minHeight: 44,
  },
  ctrlBtnText: { fontWeight: '700', fontSize: 12 },
  primaryActionBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  primaryActionText: { fontWeight: '700', fontSize: 13 },
  sosBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 44,
    justifyContent: 'center',
  },
  sosBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  endBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 44,
    justifyContent: 'center',
  },
  endBtnArrived: {
    backgroundColor: '#059669',
  },
  endBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    gap: 12,
    borderTopWidth: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  modalSub: { fontSize: 12 },
  call112Btn: {
    backgroundColor: '#DC2626',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    minHeight: 46,
    justifyContent: 'center',
  },
  guardianRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    padding: 12,
  },
  guardianName: { fontSize: 14, fontWeight: '700' },
  guardianPhone: { fontSize: 12 },
  guardianActionBtn: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minHeight: 40,
    justifyContent: 'center',
  },
});

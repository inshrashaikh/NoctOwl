import {
  Camera,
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
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  calculateSafeRoute,
  getTripMarkers,
  getTripTrail,
  RouteManeuver,
  triggerEmergency,
  updateTripStatus,
} from '../api/trips';
import { GuardianItem, listGuardians } from '../api/users';
import { extractRouteCoordinates } from '../bot/routeDeviation';
import { openDialer, openOfflineSmsComposer } from '../bot/safetyActions';
import {
  cacheTripRouteLocally,
  enqueue,
  getCachedTripRouteLocally,
} from '../db/queue';
import {
  handleLocationSample,
  stopTripTracking,
} from '../location/trackingService';
import { socketClient } from '../realtime/socketClient';
import { useTripStore } from '../store/tripStore';
import { flush } from '../sync/syncEngine';
import {
  isArrivalDetected,
  resolveTurnByTurnProgress,
} from '../utils/navigationProgress';
import { decodePolyline } from '../utils/polyline';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'LiveMap'>;

const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/liberty';

const SAMBHAJINAGAR_VIEWPORT: [number, number] = [75.3433, 19.8762];
const GPS_STALE_THRESHOLD_MS = 25_000;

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

  const [followUser, setFollowUser] = useState<boolean>(true);
  const [deviceCoords, setDeviceCoords] = useState<[number, number] | null>(
    null,
  );
  const [gpsPermissionDenied, setGpsPermissionDenied] =
    useState<boolean>(false);
  const [lastGpsFixAt, setLastGpsFixAt] = useState<number | null>(null);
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

  const [showGuardianModal, setShowGuardianModal] = useState<boolean>(false);
  const [guardians, setGuardians] = useState<GuardianItem[]>([]);

  const lastWatchSampleRef = useRef<number>(0);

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

  // Network loss & reconnect handling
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

  // Foreground GPS watch for smooth live turn-by-turn + GPS loss detection
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let active = true;

    const startWatch = async () => {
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
          setDeviceCoords([last.coords.longitude, last.coords.latitude]);
          setLastGpsFixAt(Date.now());
        }

        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 5000,
            distanceInterval: 10,
          },
          (pos) => {
            if (!active) return;
            setDeviceCoords([pos.coords.longitude, pos.coords.latitude]);
            setLastGpsFixAt(Date.now());
            setGpsStale(false);
            const now = Date.now();
            if (now - lastWatchSampleRef.current >= 8000) {
              lastWatchSampleRef.current = now;
              void handleLocationSample(tripId, {
                lat: pos.coords.latitude,
                lon: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
                speed: pos.coords.speed,
                heading: pos.coords.heading,
                timestamp: pos.timestamp,
              }).catch(() => undefined);
            }
          },
        );
      } catch {
        if (active) setGpsStale(true);
      }
    };

    void startWatch();

    const staleTimer = setInterval(() => {
      if (
        lastGpsFixAt !== null &&
        Date.now() - lastGpsFixAt > GPS_STALE_THRESHOLD_MS
      ) {
        setGpsStale(true);
      }
    }, 5000);

    return () => {
      active = false;
      clearInterval(staleTimer);
      sub?.remove();
    };
  }, [tripId, lastGpsFixAt]);

  useEffect(() => {
    const loadMapData = async (): Promise<void> => {
      try {
        const [trailData, markersData] = await Promise.all([
          getTripTrail(tripId),
          getTripMarkers(tripId),
        ]);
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
    void listGuardians()
      .then(setGuardians)
      .catch(() => undefined);
  }, [tripId, setTrail, setSafeZones, applyRouteData]);

  const activeUserPoint = useMemo(() => {
    if (latestLocation) {
      return { lat: latestLocation.lat, lon: latestLocation.lon };
    }
    if (deviceCoords) {
      return { lat: deviceCoords[1], lon: deviceCoords[0] };
    }
    if (trail.length > 0) {
      const last = trail[trail.length - 1];
      return { lat: last.lat, lon: last.lon };
    }
    return null;
  }, [latestLocation, deviceCoords, trail]);

  const handleReplan = useCallback(
    async (reason: 'manual' | 'deviation') => {
      if (replanning) return;
      try {
        setReplanning(true);
        const replanOrigin = activeUserPoint
          ? { startLat: activeUserPoint.lat, startLon: activeUserPoint.lon }
          : undefined;
        const safe = await calculateSafeRoute(tripId, replanOrigin);
        const rec = safe.recommended;
        const decoded = rec.legs.flatMap((l) => decodePolyline(l.shape));
        if (decoded.length > 0) {
          setPlannedRouteCoords(decoded.map(([lon, lat]) => ({ lat, lon })));
        }
        setManeuvers(rec.legs.flatMap((l) => l.maneuvers ?? []));
        setRouteDistanceKm(rec.distanceKm);
        setRouteEtaMinutes(rec.etaMinutes);
        setActiveDeviation(null);
        void cacheTripRouteLocally(tripId, {
          trip: { summary: rec.routeSummary, legs: rec.legs },
        }).catch(() => undefined);
        setReplanNotice(
          reason === 'deviation'
            ? `Replanned safety-prioritized route (${rec.distanceKm} km, ${rec.etaMinutes} min).`
            : `Route updated (${rec.distanceKm} km, ${rec.etaMinutes} min).`,
        );
      } catch (err) {
        console.warn('Route replanning failed:', err);
        Alert.alert(
          'Replan Unavailable',
          'Could not reach routing server right now. Cached route remains active.',
        );
      } finally {
        setReplanning(false);
      }
    },
    [
      replanning,
      activeUserPoint,
      tripId,
      setPlannedRouteCoords,
      setActiveDeviation,
    ],
  );

  const centerCoords = useMemo<[number, number]>(() => {
    if (activeUserPoint) {
      return [activeUserPoint.lon, activeUserPoint.lat];
    }
    if (startMarker) {
      return startMarker;
    }
    if (plannedRouteCoords.length > 0) {
      return [plannedRouteCoords[0].lon, plannedRouteCoords[0].lat];
    }
    return SAMBHAJINAGAR_VIEWPORT;
  }, [activeUserPoint, startMarker, plannedRouteCoords]);

  const hasGpsFix = Boolean(activeUserPoint);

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
    if (arrivalDismissed || !endMarker || !activeUserPoint) return false;
    return isArrivalDetected(activeUserPoint, {
      lat: endMarker[1],
      lon: endMarker[0],
    });
  }, [arrivalDismissed, endMarker, activeUserPoint]);

  const plannedRouteGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features:
        plannedRouteCoords.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: plannedRouteCoords.map((pt) => [pt.lon, pt.lat]),
                },
              },
            ]
          : [],
    }),
    [plannedRouteCoords],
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

  const safeZonesCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: safeZones
        .filter((z) => z.geometry?.coordinates?.length > 0)
        .map((zone) => ({
          type: 'Feature',
          properties: { name: zone.name, color: zone.color },
          geometry: {
            type: 'Polygon',
            coordinates: zone.geometry.coordinates,
          },
        })),
    }),
    [safeZones],
  );

  const markerCollection = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: activeUserPoint
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Point',
                coordinates: [activeUserPoint.lon, activeUserPoint.lat],
              },
            },
          ]
        : [],
    }),
    [activeUserPoint],
  );

  const endpointsCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (startMarker) {
      features.push({
        type: 'Feature',
        properties: { kind: 'start' },
        geometry: { type: 'Point', coordinates: startMarker },
      });
    }
    if (endMarker) {
      features.push({
        type: 'Feature',
        properties: { kind: 'end' },
        geometry: { type: 'Point', coordinates: endMarker },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [startMarker, endMarker]);

  const handleEndNavigation = async (): Promise<void> => {
    await stopTripTracking();
    socketClient.leaveTrip(tripId);
    setActiveDeviation(null);
    try {
      await updateTripStatus(tripId, 'COMPLETED');
      Alert.alert('Journey Completed', 'Your trip has been completed safely.');
    } catch {
      await enqueue('TRIP_STATUS', { tripId, status: 'COMPLETED' });
      Alert.alert(
        'Journey Completed (Offline)',
        'Completion saved locally and will sync when online.',
      );
    }
    navigation.navigate('TripList');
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

  const activeStep = turnProgress.currentManeuver;
  const showDeviationPrompt =
    Boolean(activeDeviation) && !activeDeviation?.acknowledged;

  return (
    <View style={styles.container}>
      <MapLibreMap style={styles.map} mapStyle={MAP_STYLE_URL}>
        <Camera
          initialViewState={{ center: centerCoords, zoom: 14 }}
          {...(followUser ? { center: centerCoords, zoom: 15 } : {})}
        />

        <GeoJSONSource id="safe-zones" data={safeZonesCollection}>
          <Layer
            id="safe-zones-fill"
            type="fill"
            paint={{
              'fill-color': ['get', 'color'],
              'fill-opacity': 0.22,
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

        <GeoJSONSource id="planned-route" data={plannedRouteGeoJson}>
          <Layer
            id="planned-route-line"
            type="line"
            paint={{
              'line-color': '#38BDF8',
              'line-width': 5,
              'line-opacity': 0.85,
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="trip-trail" data={trailFeatureCollection}>
          <Layer
            id="trail-line"
            type="line"
            paint={{
              'line-color': '#22C55E',
              'line-width': 4,
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="trip-endpoints" data={endpointsCollection}>
          <Layer
            id="endpoints-circle"
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-color': [
                'match',
                ['get', 'kind'],
                'end',
                '#F59E0B',
                '#94A3B8',
              ],
              'circle-stroke-width': 2,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="live-marker" data={markerCollection}>
          <Layer
            id="live-marker-circle"
            type="circle"
            paint={{
              'circle-radius': 8,
              'circle-color': '#22C55E',
              'circle-stroke-width': 3,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
        </GeoJSONSource>
      </MapLibreMap>

      {/* Top Navigation HUD */}
      <View style={styles.hudTop}>
        {!isOnline && (
          <View style={styles.offlineBanner}>
            <Text style={styles.offlineText}>
              Offline Mode — GPS trail, arrival &amp; SOS queued locally
            </Text>
          </View>
        )}

        {(gpsPermissionDenied || gpsStale || !hasGpsFix) && (
          <View style={styles.gpsWaitBanner}>
            <Text style={styles.gpsWaitText}>
              {gpsPermissionDenied
                ? 'GPS permission denied — enable location or use Guardians/SOS.'
                : gpsStale
                  ? 'GPS signal weak/lost — holding last known position.'
                  : 'Waiting for GPS fix (centered on Chhatrapati Sambhajinagar)'}
            </Text>
          </View>
        )}

        {activeStep ? (
          <Pressable
            style={styles.maneuverCard}
            onPress={() => setShowAllSteps((v) => !v)}
          >
            <Text style={styles.maneuverInstruction}>
              Step {turnProgress.activeStepIndex + 1}/{maneuvers.length}:{' '}
              {activeStep.instruction}
            </Text>
            <Text style={styles.maneuverMeta}>
              In{' '}
              {turnProgress.distanceToNextTurnKm ?? activeStep.lengthKm} km
              {turnProgress.remainingDistanceKm !== null &&
              turnProgress.remainingEtaMinutes !== null
                ? ` · Remaining: ${turnProgress.remainingDistanceKm} km (${turnProgress.remainingEtaMinutes} min)`
                : ''}
              {turnProgress.nextManeuver
                ? ` · Next: ${turnProgress.nextManeuver.instruction}`
                : ''}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.maneuverCard}>
            <Text style={styles.maneuverInstruction}>
              Active Trip Navigation
            </Text>
            <Text style={styles.maneuverMeta}>
              {routeDistanceKm !== null && routeEtaMinutes !== null
                ? `Route: ${routeDistanceKm} km · Est. ${routeEtaMinutes} min`
                : 'Tracking GPS & Safe Zones'}
            </Text>
          </View>
        )}

        {showAllSteps && maneuvers.length > 1 && (
          <ScrollView style={styles.stepsList}>
            {maneuvers
              .slice(turnProgress.activeStepIndex)
              .map((m, i) => (
                <Text key={i} style={styles.stepRowText}>
                  {turnProgress.activeStepIndex + i + 1}. {m.instruction} (
                  {m.lengthKm} km)
                </Text>
              ))}
          </ScrollView>
        )}

        {replanNotice && (
          <View style={styles.replanBanner}>
            <Text style={styles.replanBannerText}>{replanNotice}</Text>
          </View>
        )}

        {lastGeofenceEvent && (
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
                ? 'Exited Safe Zone'
                : 'Entered Safe Zone'}
            </Text>
          </View>
        )}

        {/* Live Deviation Detection & User-Confirmed Replanning */}
        {showDeviationPrompt && activeDeviation && (
          <View style={styles.deviationBanner}>
            <Text style={styles.deviationBannerTitle}>
              Off Route ({Math.round(activeDeviation.distanceMeters)}m) —
              Replan safer route from current GPS?
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                style={styles.confirmReplanBtn}
                onPress={() => void handleReplan('deviation')}
                disabled={replanning}
              >
                <Text style={styles.confirmBtnText}>
                  {replanning ? 'Replanning...' : 'Confirm Replan'}
                </Text>
              </Pressable>
              <Pressable
                style={styles.keepRouteBtn}
                onPress={() => acknowledgeDeviation()}
              >
                <Text style={styles.keepBtnText}>Keep Route</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Arrival Detection & Journey Completion */}
        {arrivedAtDestination && (
          <View style={styles.arrivalCard}>
            <Text style={styles.arrivalTitle}>
              You have arrived near your destination!
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                style={styles.arrivalCompleteBtn}
                onPress={() => void handleEndNavigation()}
              >
                <Text style={styles.confirmBtnText}>Confirm Safe Arrival</Text>
              </Pressable>
              <Pressable
                style={styles.keepRouteBtn}
                onPress={() => setArrivalDismissed(true)}
              >
                <Text style={styles.keepBtnText}>Keep Navigating</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Bottom Controls */}
      <View style={styles.hudBottom}>
        <View style={styles.controlRow}>
          <Pressable
            style={[styles.ctrlBtn, followUser && styles.ctrlBtnActive]}
            onPress={() => setFollowUser((v) => !v)}
          >
            <Text style={styles.ctrlBtnText}>
              {followUser ? 'GPS Lock' : 'Free Pan'}
            </Text>
          </Pressable>

          <Pressable
            style={styles.ctrlBtn}
            onPress={() => void handleReplan('manual')}
            disabled={replanning}
          >
            {replanning ? (
              <ActivityIndicator size="small" color="#F8FAFC" />
            ) : (
              <Text style={styles.ctrlBtnText}>Replan</Text>
            )}
          </Pressable>

          <Pressable
            style={styles.ctrlBtn}
            onPress={() => setShowGuardianModal(true)}
          >
            <Text style={styles.ctrlBtnText}>Guardians</Text>
          </Pressable>

          <Pressable style={styles.sosBtn} onPress={() => void handleSos()}>
            <Text style={styles.sosBtnText}>SOS</Text>
          </Pressable>

          <Pressable
            style={styles.endBtn}
            onPress={() => void handleEndNavigation()}
          >
            <Text style={styles.endBtnText}>End</Text>
          </Pressable>
        </View>
      </View>

      <Pressable
        style={styles.nightMapFab}
        onPress={() =>
          navigation.navigate('NightIntelligenceMap', {
            initialLat: centerCoords[1],
            initialLon: centerCoords[0],
          })
        }
        accessibilityRole="button"
        accessibilityLabel="Open Night Intelligence Map"
      >
        <Text style={styles.botFabTitle}>Night Map</Text>
      </Pressable>

      <Pressable
        style={styles.botFab}
        onPress={() => navigation.navigate('SafetyBot', { tripId })}
        accessibilityRole="button"
        accessibilityLabel="Open NoctOwl Safety Bot"
      >
        <Text style={styles.botFabTitle}>NoctOwl Bot</Text>
      </Pressable>

      {/* In-Navigation Guardian Quick Access Modal */}
      <Modal
        visible={showGuardianModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowGuardianModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Guardian Quick Access</Text>
            <Text style={styles.modalSub}>
              Call, send offline GPS SMS, or trigger emergency 112 without
              leaving active navigation.
            </Text>

            <Pressable
              style={styles.call112Btn}
              onPress={() => void openDialer('112', 'Emergency 112')}
            >
              <Text style={styles.sosBtnText}>Call Emergency 112</Text>
            </Pressable>

            {guardians.length === 0 ? (
              <Text style={styles.modalSub}>
                No trusted guardians added yet. Add up to 3 guardians in
                Guardians &amp; Escalation.
              </Text>
            ) : (
              guardians.map((g) => (
                <View key={g.id} style={styles.guardianRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.guardianName}>{g.name}</Text>
                    <Text style={styles.guardianPhone}>{g.phone}</Text>
                  </View>
                  <Pressable
                    style={styles.guardianActionBtn}
                    onPress={() => void openDialer(g.phone, g.name)}
                  >
                    <Text style={styles.ctrlBtnText}>Call</Text>
                  </Pressable>
                  <Pressable
                    style={styles.guardianActionBtn}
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
                    <Text style={styles.ctrlBtnText}>SMS</Text>
                  </Pressable>
                </View>
              ))
            )}

            <View style={styles.confirmRow}>
              <Pressable
                style={styles.keepRouteBtn}
                onPress={() => {
                  setShowGuardianModal(false);
                  navigation.navigate('Guardians');
                }}
              >
                <Text style={styles.keepBtnText}>Manage Guardians</Text>
              </Pressable>
              <Pressable
                style={styles.keepRouteBtn}
                onPress={() => setShowGuardianModal(false)}
              >
                <Text style={styles.keepBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  map: { flex: 1 },
  hudTop: { position: 'absolute', top: 12, left: 12, right: 12, gap: 8 },
  offlineBanner: {
    backgroundColor: 'rgba(120, 53, 15, 0.94)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  offlineText: { color: '#FEF3C7', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  gpsWaitBanner: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#475569',
  },
  gpsWaitText: { color: '#CBD5E1', fontSize: 12, textAlign: 'center' },
  maneuverCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#38BDF8',
  },
  maneuverInstruction: { color: '#F8FAFC', fontSize: 15, fontWeight: '700' },
  maneuverMeta: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  stepsList: {
    maxHeight: 140,
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#334155',
  },
  stepRowText: { color: '#CBD5E1', fontSize: 12, marginBottom: 4 },
  replanBanner: {
    backgroundColor: 'rgba(14, 116, 144, 0.92)',
    borderRadius: 8,
    padding: 8,
  },
  replanBannerText: { color: '#F8FAFC', fontSize: 12, fontWeight: '600' },
  banner: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  enterBanner: { backgroundColor: 'rgba(34, 197, 94, 0.9)' },
  exitBanner: { backgroundColor: 'rgba(239, 68, 68, 0.9)' },
  bannerText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  deviationBanner: {
    backgroundColor: 'rgba(127, 29, 29, 0.96)',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  deviationBannerTitle: { color: '#FDE68A', fontWeight: '700', fontSize: 12 },
  arrivalCard: {
    backgroundColor: 'rgba(6, 78, 59, 0.96)',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  arrivalTitle: { color: '#D1FAE5', fontWeight: '700', fontSize: 13 },
  confirmRow: { flexDirection: 'row', gap: 8 },
  confirmReplanBtn: {
    flex: 1,
    backgroundColor: '#F59E0B',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  arrivalCompleteBtn: {
    flex: 1,
    backgroundColor: '#10B981',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  confirmBtnText: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  keepRouteBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#475569',
  },
  keepBtnText: { color: '#E2E8F0', fontWeight: '700', fontSize: 12 },
  hudBottom: { position: 'absolute', bottom: 20, left: 12, right: 12 },
  controlRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  ctrlBtn: {
    flex: 1,
    backgroundColor: 'rgba(30, 41, 59, 0.94)',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#475569',
  },
  ctrlBtnActive: { borderColor: '#38BDF8' },
  ctrlBtnText: { color: '#F8FAFC', fontWeight: '700', fontSize: 11 },
  sosBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  sosBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  endBtn: {
    backgroundColor: '#334155',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  endBtnText: { color: '#F8FAFC', fontWeight: '700', fontSize: 12 },
  nightMapFab: {
    position: 'absolute',
    left: 16,
    bottom: 78,
    backgroundColor: '#0C1732',
    borderColor: '#22D3EE',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  botFab: {
    position: 'absolute',
    right: 16,
    bottom: 78,
    backgroundColor: '#1E293B',
    borderColor: '#38BDF8',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  botFabTitle: { color: '#F8FAFC', fontWeight: '700', fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 18,
    gap: 12,
    borderTopWidth: 1,
    borderColor: '#334155',
  },
  modalTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: '800' },
  modalSub: { color: '#94A3B8', fontSize: 12 },
  call112Btn: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  guardianRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 10,
  },
  guardianName: { color: '#F8FAFC', fontSize: 14, fontWeight: '700' },
  guardianPhone: { color: '#94A3B8', fontSize: 12 },
  guardianActionBtn: {
    backgroundColor: '#0C4A6E',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});

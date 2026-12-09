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
import { extractRouteCoordinates } from '../bot/routeDeviation';
import {
  cacheTripRouteLocally,
  enqueue,
  getCachedTripRouteLocally,
} from '../db/queue';
import { stopTripTracking } from '../location/trackingService';
import { socketClient } from '../realtime/socketClient';
import { useTripStore } from '../store/tripStore';
import { decodePolyline } from '../utils/polyline';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'LiveMap'>;

const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/liberty';

const SAMBHAJINAGAR_VIEWPORT: [number, number] = [75.3433, 19.8762];

export function LiveMapScreen({ route, navigation }: Props): React.JSX.Element {
  const { tripId } = route.params;
  const trail = useTripStore((state) => state.trail);
  const latestLocation = useTripStore((state) => state.latestLocation);
  const safeZones = useTripStore((state) => state.safeZones);
  const plannedRouteCoords = useTripStore((state) => state.plannedRouteCoords);
  const lastGeofenceEvent = useTripStore((state) => state.lastGeofenceEvent);
  const activeDeviation = useTripStore((state) => state.activeDeviation);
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
  const [startMarker, setStartMarker] = useState<[number, number] | null>(null);
  const [endMarker, setEndMarker] = useState<[number, number] | null>(null);
  const [maneuvers, setManeuvers] = useState<RouteManeuver[]>([]);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeEtaMinutes, setRouteEtaMinutes] = useState<number | null>(null);
  const [replanning, setReplanning] = useState<boolean>(false);
  const [replanNotice, setReplanNotice] = useState<string | null>(null);
  const lastAutoReplanAtRef = useRef<number>(0);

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

  const handleReplan = useCallback(
    async (reason: 'manual' | 'deviation') => {
      if (replanning) return;
      try {
        setReplanning(true);
        const safe = await calculateSafeRoute(tripId);
        const rec = safe.recommended;
        const decoded = rec.legs.flatMap((l) => decodePolyline(l.shape));
        if (decoded.length > 0) {
          setPlannedRouteCoords(decoded.map(([lon, lat]) => ({ lat, lon })));
        }
        setManeuvers(rec.legs.flatMap((l) => l.maneuvers ?? []));
        setRouteDistanceKm(rec.distanceKm);
        setRouteEtaMinutes(rec.etaMinutes);
        setActiveDeviation(null);
        setReplanNotice(
          reason === 'deviation'
            ? 'Route deviated — updated safety-prioritized route loaded.'
            : 'Route replanned with latest road conditions.',
        );
      } catch (err) {
        console.warn('Route replanning failed:', err);
      } finally {
        setReplanning(false);
      }
    },
    [replanning, tripId, setPlannedRouteCoords, setActiveDeviation],
  );

  useEffect(() => {
    void Location.getLastKnownPositionAsync()
      .then((pos) => {
        if (pos) {
          setDeviceCoords([pos.coords.longitude, pos.coords.latitude]);
        }
      })
      .catch(() => undefined);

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
  }, [tripId, setTrail, setSafeZones, applyRouteData]);

  useEffect(() => {
    if (!activeDeviation) return;
    const now = Date.now();
    if (now - lastAutoReplanAtRef.current > 30_000) {
      lastAutoReplanAtRef.current = now;
      void handleReplan('deviation');
    }
  }, [activeDeviation, handleReplan]);

  const centerCoords = useMemo<[number, number]>(() => {
    if (latestLocation) {
      return [latestLocation.lon, latestLocation.lat];
    }
    if (trail.length > 0) {
      const last = trail[trail.length - 1];
      return [last.lon, last.lat];
    }
    if (deviceCoords) {
      return deviceCoords;
    }
    if (startMarker) {
      return startMarker;
    }
    if (plannedRouteCoords.length > 0) {
      return [plannedRouteCoords[0].lon, plannedRouteCoords[0].lat];
    }
    return SAMBHAJINAGAR_VIEWPORT;
  }, [
    latestLocation,
    trail,
    deviceCoords,
    startMarker,
    plannedRouteCoords,
  ]);

  const hasGpsFix = Boolean(latestLocation || trail.length > 0 || deviceCoords);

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
      features: latestLocation
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Point',
                coordinates: [latestLocation.lon, latestLocation.lat],
              },
            },
          ]
        : [],
    }),
    [latestLocation],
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
    try {
      await updateTripStatus(tripId, 'COMPLETED');
    } catch {
      await enqueue('TRIP_STATUS', { tripId, status: 'COMPLETED' });
    }
    navigation.navigate('TripList');
  };

  const handleSos = async (): Promise<void> => {
    try {
      await triggerEmergency(tripId, { source: 'live_map_hud' });
      Alert.alert('SOS Sent', 'Emergency alerts triggered for your guardians.');
    } catch {
      await enqueue('EMERGENCY', { tripId, source: 'live_map_offline' });
      Alert.alert('Queued Offline', 'SOS queued and will send when connected.');
    }
  };

  const nextManeuver = maneuvers[0];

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
        {!hasGpsFix && (
          <View style={styles.gpsWaitBanner}>
            <Text style={styles.gpsWaitText}>
              Waiting for GPS fix (viewport centered on Chhatrapati Sambhajinagar)
            </Text>
          </View>
        )}

        {nextManeuver ? (
          <View style={styles.maneuverCard}>
            <Text style={styles.maneuverInstruction}>
              {nextManeuver.instruction}
            </Text>
            <Text style={styles.maneuverMeta}>
              Next step: {nextManeuver.lengthKm} km
              {routeDistanceKm !== null && routeEtaMinutes !== null
                ? ` · Total: ${routeDistanceKm} km (${routeEtaMinutes} min)`
                : ''}
            </Text>
          </View>
        ) : (
          <View style={styles.maneuverCard}>
            <Text style={styles.maneuverInstruction}>Active Trip Navigation</Text>
            <Text style={styles.maneuverMeta}>
              {routeDistanceKm !== null && routeEtaMinutes !== null
                ? `Route: ${routeDistanceKm} km · Est. ${routeEtaMinutes} min`
                : 'Tracking GPS & Safe Zones'}
            </Text>
          </View>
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

        {activeDeviation && (
          <View style={styles.deviationBanner}>
            <Text style={styles.deviationBannerTitle}>
              Route Deviation ({Math.round(activeDeviation.distanceMeters)}m off
              route)
            </Text>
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
              {followUser ? 'Following GPS' : 'Free Pan'}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  map: { flex: 1 },
  hudTop: { position: 'absolute', top: 12, left: 12, right: 12, gap: 8 },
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
    backgroundColor: 'rgba(127, 29, 29, 0.94)',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  deviationBannerTitle: { color: '#FDE68A', fontWeight: '700', fontSize: 12 },
  hudBottom: { position: 'absolute', bottom: 20, left: 12, right: 12 },
  controlRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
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
  ctrlBtnText: { color: '#F8FAFC', fontWeight: '700', fontSize: 12 },
  sosBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  sosBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  endBtn: {
    backgroundColor: '#334155',
    borderRadius: 10,
    paddingHorizontal: 16,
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
});

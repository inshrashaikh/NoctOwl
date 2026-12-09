import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
} from '@maplibre/maplibre-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  calculateSafeRoute,
  createTrip,
  geocodeAddress,
  GeocodeResult,
  getTrip,
  getTripTrail,
  safeCheck,
  SafeRouteResponse,
  triggerEmergency,
  updateTripStatus,
} from '../api/trips';
import { extractRouteCoordinates } from '../bot/routeDeviation';
import { StatusBadge } from '../components/StatusBadge';
import {
  cacheTripRouteLocally,
  enqueue,
  getCachedTripRouteLocally,
} from '../db/queue';
import { flush } from '../sync/syncEngine';
import {
  startTripTracking,
  stopTripTracking,
} from '../location/trackingService';
import { socketClient } from '../realtime/socketClient';
import { TripSummary, useTripStore } from '../store/tripStore';
import { decodePolyline } from '../utils/polyline';
import type { RootStackParamList } from '../../App';

type Props = NativeStackScreenProps<RootStackParamList, 'TripDetail'>;

const ShapeSource = GeoJSONSource;
const LineLayer = Layer;

const MAP_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/liberty';

export function TripDetailScreen({
  route,
  navigation,
}: Props): React.JSX.Element {
  const { tripId } = route.params;
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const isTracking = useTripStore((state) => state.isTracking);
  const activeDeviation = useTripStore((state) => state.activeDeviation);
  const setActiveTrip = useTripStore((state) => state.setActiveTrip);
  const setActiveDeviation = useTripStore((state) => state.setActiveDeviation);
  const setPlannedRouteCoords = useTripStore(
    (state) => state.setPlannedRouteCoords,
  );

  // Destination & Geocoding state
  const [destinationQuery, setDestinationQuery] = useState<string>('');
  const [geocoding, setGeocoding] = useState<boolean>(false);
  const [geocodeResults, setGeocodeResults] = useState<GeocodeResult[]>([]);
  const [selectedDestination, setSelectedDestination] = useState<GeocodeResult | null>(null);

  // Safe route state
  const [loadingRoute, setLoadingRoute] = useState<boolean>(false);
  const [safeRouteData, setSafeRouteData] = useState<SafeRouteResponse | null>(null);

  // Inactivity & Deviation alerts
  const [deviationAlert, setDeviationAlert] = useState<string | null>(null);
  const [inactivityPrompt, setInactivityPrompt] = useState<string | null>(null);

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const data = await getTrip(tripId);
        setTrip(data);
        setActiveTrip(data);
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
  }, [tripId, setActiveTrip, setActiveDeviation, setPlannedRouteCoords]);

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

  const handleSearchDestination = async (): Promise<void> => {
    if (!destinationQuery.trim()) return;
    try {
      setGeocoding(true);
      const results = await geocodeAddress(destinationQuery.trim());
      setGeocodeResults(results);
      if (results.length === 0) {
        Alert.alert('No Results', 'No destinations found. Please try another search.');
      }
    } catch {
      Alert.alert('Error', 'Failed to search destination.');
    } finally {
      setGeocoding(false);
    }
  };

  const handleSelectDestination = (item: GeocodeResult) => {
    setSelectedDestination(item);
    setDestinationQuery(item.display_name);
    setGeocodeResults([]);
  };

  const handleFindSafeRoute = async (): Promise<void> => {
    try {
      setLoadingRoute(true);
      const destPayload = selectedDestination
        ? {
            endLat: parseFloat(selectedDestination.lat),
            endLon: parseFloat(selectedDestination.lon),
          }
        : undefined;
      const res = await calculateSafeRoute(tripId, destPayload);
      setSafeRouteData(res);
    } catch (err) {
      console.warn('Find safe route error:', err);
      Alert.alert(
        'Routing Notice',
        'Safe route calculation requested. Please verify trip start and end coordinates.',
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
      Alert.alert('Safe Confirmed', 'Inactivity check acknowledged. Escalation cancelled.');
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
          'Network unavailable. Emergency alert queued locally and will be sent automatically once reconnected.',
        );
        void flush();
      } catch {
        Alert.alert('SOS Error', 'Could not trigger emergency alert.');
      }
    }
  };

  // Convert decoded shapes into GeoJSON features
  const recommendedGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!safeRouteData?.recommended?.legs) {
      return { type: 'FeatureCollection', features: [] };
    }
    const coords: [number, number][] = [];
    for (const leg of safeRouteData.recommended.legs) {
      const decoded = decodePolyline(leg.shape);
      if (decoded.length > 0) coords.push(...decoded);
    }
    if (coords.length < 2) return { type: 'FeatureCollection', features: [] };

    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: coords,
          },
          properties: {},
        },
      ],
    };
  }, [safeRouteData]);

  const shortestGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!safeRouteData?.shortest?.legs) {
      return { type: 'FeatureCollection', features: [] };
    }
    const coords: [number, number][] = [];
    for (const leg of safeRouteData.shortest.legs) {
      const decoded = decodePolyline(leg.shape);
      if (decoded.length > 0) coords.push(...decoded);
    }
    if (coords.length < 2) return { type: 'FeatureCollection', features: [] };

    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: coords,
          },
          properties: {},
        },
      ],
    };
  }, [safeRouteData]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (
      recommendedGeoJson.features[0]?.geometry &&
      'coordinates' in recommendedGeoJson.features[0].geometry
    ) {
      const first = (recommendedGeoJson.features[0].geometry.coordinates as [number, number][])[0];
      if (first) return first;
    }
    return [75.3433, 19.8762]; // Aurangabad default center
  }, [recommendedGeoJson]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {trip ? (
        <>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{trip.title || 'Night Trip'}</Text>
              <Text style={styles.meta}>Trip ID: {trip.id.slice(0, 8)}...</Text>
            </View>
            <StatusBadge status={trip.status} />
          </View>

          {/* Active Alerts */}
          {deviationAlert && (
            <View style={styles.alertBanner}>
              <Text style={styles.alertText}>⚠️ {deviationAlert}</Text>
            </View>
          )}

          {safeRouteData?.fallback && (
            <View style={styles.fallbackBanner}>
              <Text style={styles.fallbackText}>
                ⚠️ Using previously calculated route. Routing engine unavailable.
              </Text>
            </View>
          )}

          {inactivityPrompt && (
            <View style={styles.inactivityCard}>
              <Text style={styles.inactivityText}>⏰ {inactivityPrompt}</Text>
              <Pressable
                style={styles.safeCheckButton}
                onPress={() => void handleSafeCheckAcknowledge()}
              >
                <Text style={styles.safeCheckButtonText}>I am Safe (Cancel Escalation)</Text>
              </Pressable>
            </View>
          )}

          {/* Destination Geocoding Input */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Destination (Nominatim Geocoding)</Text>
            <View style={styles.searchRow}>
              <TextInput
                style={styles.searchInput}
                placeholder="Enter destination (e.g. Kranti Chowk, CIDCO)"
                placeholderTextColor="#64748B"
                value={destinationQuery}
                onChangeText={setDestinationQuery}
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

            {/* Geocode Search Results */}
            {geocodeResults.length > 0 && (
              <View style={styles.resultsContainer}>
                {geocodeResults.map((item, idx) => (
                  <Pressable
                    key={idx}
                    style={styles.resultItem}
                    onPress={() => handleSelectDestination(item)}
                  >
                    <Text style={styles.resultText} numberOfLines={2}>
                      📍 {item.display_name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            {/* Find Safe Route button */}
            <Pressable
              style={styles.routeButton}
              onPress={() => void handleFindSafeRoute()}
              disabled={loadingRoute}
            >
              {loadingRoute ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.routeButtonText}>🛡️ Find Safe Route</Text>
              )}
            </Pressable>
          </View>

          {/* Map Display when route exists */}
          {safeRouteData && (
            <View style={styles.mapCard}>
              <Text style={styles.cardTitle}>
                Route Alternatives (Safety · Balanced · Shortest)
              </Text>

              {safeRouteData.coverage && !safeRouteData.coverage.supported && (
                <Text style={{ color: '#FBBF24', fontSize: 12, marginBottom: 8 }}>
                  {safeRouteData.coverage.limitationNotice}
                </Text>
              )}

              {/* Map Preview */}
              <View style={styles.mapContainer}>
                <MapLibreMap style={styles.map} mapStyle={MAP_STYLE_URL}>
                  <Camera
                    initialViewState={{ center: mapCenter, zoom: 12 }}
                    center={mapCenter}
                    zoom={12}
                  />

                  {/* Shortest route: Grey dashed */}
                  {shortestGeoJson.features.length > 0 && (
                    <ShapeSource id="shortestSource" data={shortestGeoJson}>
                      <LineLayer
                        id="shortestLine"
                        type="line"
                        paint={{
                          'line-color': '#9CA3AF',
                          'line-width': 3,
                          'line-dasharray': [2, 2],
                        }}
                      />
                    </ShapeSource>
                  )}

                  {/* Recommended route: Green solid */}
                  {recommendedGeoJson.features.length > 0 && (
                    <ShapeSource id="recommendedSource" data={recommendedGeoJson}>
                      <LineLayer
                        id="recommendedLine"
                        type="line"
                        paint={{
                          'line-color': '#22C55E',
                          'line-width': 5,
                        }}
                      />
                    </ShapeSource>
                  )}
                </MapLibreMap>
              </View>

              {/* Route Alternatives Legend */}
              <View style={styles.legendContainer}>
                {(safeRouteData.alternatives && safeRouteData.alternatives.length > 0
                  ? safeRouteData.alternatives
                  : [safeRouteData.recommended, safeRouteData.shortest]
                ).map((alt, idx) => {
                  const dotColor =
                    alt.kind === 'shortest'
                      ? '#9CA3AF'
                      : alt.kind === 'balanced'
                        ? '#F59E0B'
                        : '#22C55E';
                  return (
                    <View key={`${alt.kind ?? idx}`} style={styles.legendItem}>
                      <View
                        style={[styles.legendDot, { backgroundColor: dotColor }]}
                      />
                      <Text style={styles.legendText}>
                        {alt.label ?? (alt.recommended ? 'Safety-Prioritized' : 'Shortest')}
                        {alt.riskScore !== null && alt.riskScore !== undefined
                          ? ` · Risk ${Math.round(alt.riskScore * 100)}%`
                          : ''}
                        {alt.dataConfidence !== undefined
                          ? ` · Conf ${Math.round(alt.dataConfidence * 100)}%`
                          : ''}
                      </Text>
                      <Text style={styles.legendDetail}>
                        {alt.distanceKm} km · {alt.etaMinutes} min
                      </Text>
                    </View>
                  );
                })}
              </View>

              {/* Risk Assessment Summary */}
              <View style={styles.riskCard}>
                <Text style={styles.riskHeader}>
                  Estimated Risk: {Math.round(safeRouteData.riskScore * 100)}%
                  {safeRouteData.dataConfidence !== undefined
                    ? ` (Confidence ${Math.round(safeRouteData.dataConfidence * 100)}%)`
                    : ''}
                </Text>
                {safeRouteData.recommended.publicPresence && (
                  <Text style={styles.riskFactor}>
                    Lighting: {safeRouteData.recommended.publicPresence.lightingSummary} · Visibility:{' '}
                    {Math.round(
                      safeRouteData.recommended.publicPresence.visibilityScore * 100,
                    )}
                    % (proxy)
                  </Text>
                )}
                {safeRouteData.blackSpotsOnRoute !== undefined &&
                  safeRouteData.blackSpotsOnRoute > 0 && (
                    <Text
                      style={{
                        color: '#EF4444',
                        fontWeight: '700',
                        fontSize: 13,
                        marginBottom: 4,
                      }}
                    >
                      ⚠️ {safeRouteData.blackSpotsOnRoute} confirmed accident black spot(s) on route
                    </Text>
                  )}
                {safeRouteData.riskFactors.map((factor, i) => (
                  <Text key={i} style={styles.riskFactor}>
                    • {factor}
                  </Text>
                ))}
              </View>
            </View>
          )}

          {/* Action Buttons */}
          <View style={styles.buttons}>
            {trip.status === 'PLANNED' ? (
              <Pressable
                style={styles.startButton}
                onPress={() => void handleStartNavigation()}
              >
                <Text style={styles.buttonText}>🚀 Start Navigation</Text>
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
              <Text style={styles.guardianNavButtonText}>🛡️ Manage Guardians & Escalation</Text>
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
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '800',
  },
  meta: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 4,
  },
  alertBanner: {
    backgroundColor: '#991B1B',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  alertText: {
    color: '#FEE2E2',
    fontWeight: '700',
    fontSize: 14,
  },
  fallbackBanner: {
    backgroundColor: '#854D0E',
    borderColor: '#EAB308',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  fallbackText: {
    color: '#FEF08A',
    fontWeight: '700',
    fontSize: 13,
  },
  inactivityCard: {
    backgroundColor: '#78350F',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  inactivityText: {
    color: '#FEF3C7',
    fontWeight: '700',
    fontSize: 14,
  },
  safeCheckButton: {
    backgroundColor: '#22C55E',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
  },
  safeCheckButtonText: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 14,
  },
  card: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    gap: 10,
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
  },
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
  searchButtonText: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 13,
  },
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
  resultText: {
    color: '#CBD5E1',
    fontSize: 12,
  },
  routeButton: {
    backgroundColor: '#38BDF8',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  routeButtonText: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 14,
  },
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
  map: {
    flex: 1,
  },
  legendContainer: {
    gap: 8,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendBar: {
    width: 24,
    borderRadius: 2,
  },
  legendText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  legendDetail: {
    color: '#94A3B8',
    fontSize: 12,
  },
  riskCard: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  riskHeader: {
    color: '#FBBF24',
    fontSize: 13,
    fontWeight: '700',
  },
  riskFactor: {
    color: '#94A3B8',
    fontSize: 12,
  },
  buttons: {
    gap: 10,
  },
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
  buttonText: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 15,
  },
  mapButton: {
    backgroundColor: '#1E293B',
    borderColor: '#38BDF8',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  mapButtonText: {
    color: '#38BDF8',
    fontWeight: '700',
    fontSize: 14,
  },
  guardianNavButton: {
    backgroundColor: '#1E293B',
    borderColor: '#A855F7',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  guardianNavButtonText: {
    color: '#C084FC',
    fontWeight: '700',
    fontSize: 14,
  },
  botButton: {
    backgroundColor: '#172554',
    borderColor: '#38BDF8',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  botButtonText: {
    color: '#E0F2FE',
    fontWeight: '800',
    fontSize: 15,
  },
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

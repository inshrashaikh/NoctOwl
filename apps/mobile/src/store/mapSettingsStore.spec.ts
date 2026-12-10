import * as SecureStore from 'expo-secure-store';
import {
  DEFAULT_MAP_LAYER_PREFERENCES,
  filterMarkersByPreferences,
  filterSafetyZonesByPreferences,
  resolveNightLayersFromPreferences,
  useMapSettingsStore,
} from './mapSettingsStore';
import { getMapStyleForTheme } from '../utils/nightMapStyle';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
}));

describe('mapSettingsStore & Night Map Styles', () => {
  beforeEach(() => {
    useMapSettingsStore.setState({
      mapTheme: 'light',
      layerPreferences: { ...DEFAULT_MAP_LAYER_PREFERENCES },
      hydrated: true,
    });
    jest.clearAllMocks();
  });

  it('defaults to light theme and preserves layer toggles across light/night switching', () => {
    const store = useMapSettingsStore.getState();
    expect(store.mapTheme).toBe('light');

    store.setLayerPreference('transit', false);
    store.toggleMapTheme();
    expect(useMapSettingsStore.getState().mapTheme).toBe('night');
    expect(useMapSettingsStore.getState().layerPreferences.transit).toBe(false);
    expect(useMapSettingsStore.getState().layerPreferences.hospitals).toBe(true);

    useMapSettingsStore.getState().toggleMapTheme();
    expect(useMapSettingsStore.getState().mapTheme).toBe('light');
    expect(useMapSettingsStore.getState().layerPreferences.transit).toBe(false);
    expect(SecureStore.setItemAsync).toHaveBeenCalled();
  });

  it('provides distinct real vector styles and graceful fallbacks for light and night modes', () => {
    expect(getMapStyleForTheme('light', 0)).toContain('liberty');
    expect(getMapStyleForTheme('light', 1)).toContain('positron');
    expect(typeof getMapStyleForTheme('light', 2)).toBe('object');

    expect(getMapStyleForTheme('night', 0)).toContain('dark');
    expect(typeof getMapStyleForTheme('night', 1)).toBe('object');
    expect(typeof getMapStyleForTheme('night', 2)).toBe('object');
  });

  it('filters hospitals, police stations, black spots, and transit independently', () => {
    const sample = [
      {
        id: 'h1',
        name: 'GMCH Hospital',
        category: 'HOSPITAL',
        layerType: 'EMERGENCY_FACILITIES' as const,
        lat: 19.88,
        lon: 75.32,
        coordinatePrecision: 'EXACT_GPS',
        source: 'OSM',
        license: 'ODbL-1.0',
        lastUpdatedAt: '2026-12-10T00:00:00Z',
        verificationStatus: 'VERIFIED' as const,
        dataState: 'HISTORICAL' as const,
        openingHours: null,
        isOpenNow: null,
        isAssistancePartner: false,
        confidence: 0.78,
        coverageNote: 'OSM',
      },
      {
        id: 'p1',
        name: 'Osmanpura Police Station',
        category: 'POLICE_STATION',
        layerType: 'EMERGENCY_FACILITIES' as const,
        lat: 19.865,
        lon: 75.325,
        coordinatePrecision: 'EXACT_GPS',
        source: 'OSM',
        license: 'ODbL-1.0',
        lastUpdatedAt: '2026-12-10T00:00:00Z',
        verificationStatus: 'VERIFIED' as const,
        dataState: 'HISTORICAL' as const,
        openingHours: null,
        isOpenNow: null,
        isAssistancePartner: false,
        confidence: 0.78,
        coverageNote: 'OSM',
      },
      {
        id: 'b1',
        name: 'Waluj Black Spot',
        category: 'ACCIDENT_BLACK_SPOT',
        layerType: 'ROAD_HAZARD_MARKERS' as const,
        lat: 19.82,
        lon: 75.24,
        coordinatePrecision: 'APPROXIMATE_JUNCTION',
        source: 'Lokmat',
        license: 'Internal',
        lastUpdatedAt: '2026-12-10T00:00:00Z',
        verificationStatus: 'PARTIAL' as const,
        dataState: 'HISTORICAL' as const,
        openingHours: null,
        isOpenNow: null,
        isAssistancePartner: false,
        confidence: 0.62,
        coverageNote: 'Lokmat',
      },
    ];

    const onlyPolice = filterMarkersByPreferences(sample, {
      ...DEFAULT_MAP_LAYER_PREFERENCES,
      hospitals: false,
      blackSpots: false,
      police: true,
    });
    expect(onlyPolice.map((m) => m.id)).toEqual(['p1']);

    const layers = resolveNightLayersFromPreferences({
      ...DEFAULT_MAP_LAYER_PREFERENCES,
      blackSpots: false,
      transit: false,
    });
    expect(layers).not.toContain('ROAD_HAZARD_MARKERS');
    expect(layers).not.toContain('PUBLIC_TRANSPORT_POINTS');
    expect(layers).toContain('EMERGENCY_FACILITIES');
  });

  it('filters circular safety zones and clears/resets preferences cleanly', () => {
    const zones = [
      {
        id: 'z-high',
        name: 'Beed Bypass',
        zoneLevel: 'HIGH_RISK' as const,
        lat: 19.846,
        lon: 75.345,
        radiusMeters: 280,
        severity: 'CRITICAL' as const,
        source: 'Seed',
        verificationStatus: 'PARTIAL' as const,
        dataState: 'HISTORICAL',
        coordinatePrecision: 'STREET_SEGMENT',
        lastUpdatedAt: '2026-12-10T00:00:00Z',
        explanation: 'High risk corridor',
      },
      {
        id: 'z-unk',
        name: 'Sparse Coverage',
        zoneLevel: 'UNKNOWN_DATA' as const,
        lat: 19.89,
        lon: 75.38,
        radiusMeters: 400,
        severity: 'UNKNOWN' as const,
        source: 'Audit',
        verificationStatus: 'UNVERIFIED' as const,
        dataState: 'UNAVAILABLE',
        coordinatePrecision: 'GRID_CELL_500M',
        lastUpdatedAt: '2026-12-10T00:00:00Z',
        explanation: 'Missing data is not safe',
      },
    ];

    const filtered = filterSafetyZonesByPreferences(zones, {
      ...DEFAULT_MAP_LAYER_PREFERENCES,
      unknownDataAreas: false,
    });
    expect(filtered.map((z) => z.id)).toEqual(['z-high']);

    useMapSettingsStore.getState().clearAllFilterLayers();
    expect(useMapSettingsStore.getState().layerPreferences.hospitals).toBe(false);
    expect(useMapSettingsStore.getState().layerPreferences.highRiskZones).toBe(false);
    useMapSettingsStore.getState().resetLayerPreferences();
    expect(useMapSettingsStore.getState().layerPreferences.hospitals).toBe(true);
    expect(useMapSettingsStore.getState().layerPreferences.unknownDataAreas).toBe(true);
  });
});

import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import type {
  IntelligenceMarkerDto,
  SafetyZoneFeatureDto,
} from '../api/nightIntelligence';
import type { NightLayerKey } from '../utils/nightMapStyle';
import type { MapThemeMode } from '../components/nightMap/nightMapTheme';

const MAP_SETTINGS_STORAGE_KEY = 'noctowl_map_settings_v2';

export interface MapLayerPreferences {
  // Safety zones & reports
  highRiskZones: boolean;
  moderateRiskZones: boolean;
  positiveSafetyZones: boolean;
  unknownDataAreas: boolean;
  communityReports: boolean;
  blackSpots: boolean;
  // Emergency facilities
  hospitals: boolean;
  police: boolean;
  pharmacies: boolean;
  safeFacilities: boolean;
  // Infrastructure
  lighting: boolean;
  transit: boolean;
  petrolPumps: boolean;
  publicFacilities: boolean;
  // Personal & display controls
  safeZones: boolean;
  activityHeatmap: boolean;
  showLabels: boolean;
}

export const DEFAULT_MAP_LAYER_PREFERENCES: MapLayerPreferences = {
  highRiskZones: true,
  moderateRiskZones: true,
  positiveSafetyZones: true,
  unknownDataAreas: true,
  communityReports: true,
  blackSpots: true,
  hospitals: true,
  police: true,
  pharmacies: true,
  safeFacilities: true,
  lighting: true,
  transit: true,
  petrolPumps: true,
  publicFacilities: true,
  safeZones: true,
  activityHeatmap: false,
  showLabels: true,
};

export type MapLayerCategoryKey = keyof MapLayerPreferences;

export type MapFilterSection =
  | 'SAFETY'
  | 'EMERGENCY'
  | 'INFRASTRUCTURE'
  | 'DISPLAY';

export const MAP_LAYER_CONTROL_ITEMS: Array<{
  key: MapLayerCategoryKey;
  section: MapFilterSection;
  label: string;
  subtitle: string;
  swatch: string;
}> = [
  {
    key: 'highRiskZones',
    section: 'SAFETY',
    label: 'High-Risk Zones',
    subtitle: 'Verified corridors & severe accident/hazard zones',
    swatch: '#DC2626',
  },
  {
    key: 'moderateRiskZones',
    section: 'SAFETY',
    label: 'Moderate-Risk Zones',
    subtitle: 'Partially verified corridors & moderate risk spots',
    swatch: '#D97706',
  },
  {
    key: 'positiveSafetyZones',
    section: 'SAFETY',
    label: 'Positive Safety Indicators',
    subtitle: 'Areas backed by emergency clusters or mapped lighting',
    swatch: '#059669',
  },
  {
    key: 'unknownDataAreas',
    section: 'SAFETY',
    label: 'Unknown-Data Areas',
    subtitle: 'Coverage gaps where safety data is unavailable',
    swatch: '#64748B',
  },
  {
    key: 'communityReports',
    section: 'SAFETY',
    label: 'Community Hazards',
    subtitle: 'User-submitted reports (verified & unverified)',
    swatch: '#EA580C',
  },
  {
    key: 'hospitals',
    section: 'EMERGENCY',
    label: 'Hospitals & Clinics',
    subtitle: 'OpenStreetMap hospitals and medical clinics',
    swatch: '#059669',
  },
  {
    key: 'police',
    section: 'EMERGENCY',
    label: 'Police Stations',
    subtitle: 'Local police chowkies & stations',
    swatch: '#2563EB',
  },
  {
    key: 'pharmacies',
    section: 'EMERGENCY',
    label: 'Pharmacies',
    subtitle: 'Medical stores & medical supply shops',
    swatch: '#0D9488',
  },
  {
    key: 'safeFacilities',
    section: 'EMERGENCY',
    label: 'Emergency & 24/7 Havens',
    subtitle: 'Contracted safe hubs & emergency facilities',
    swatch: '#0284C7',
  },
  {
    key: 'lighting',
    section: 'INFRASTRUCTURE',
    label: 'Street Lighting (OSM)',
    subtitle: 'Mapped street_lamp nodes & lit=yes corridors',
    swatch: '#CA8A04',
  },
  {
    key: 'transit',
    section: 'INFRASTRUCTURE',
    label: 'Public Transport',
    subtitle: 'Bus stands, bus stops & railway stations',
    swatch: '#7C3AED',
  },
  {
    key: 'petrolPumps',
    section: 'INFRASTRUCTURE',
    label: 'Petrol Pumps',
    subtitle: 'Fuel stations across Chhatrapati Sambhajinagar',
    swatch: '#0F766E',
  },
  {
    key: 'publicFacilities',
    section: 'INFRASTRUCTURE',
    label: 'Public Facilities',
    subtitle: 'Public toilets & publicly accessible venues',
    swatch: '#475569',
  },
  {
    key: 'safeZones',
    section: 'DISPLAY',
    label: 'Personal Safe Zones',
    subtitle: 'Your geofenced personal circles',
    swatch: '#0891B2',
  },
  {
    key: 'showLabels',
    section: 'DISPLAY',
    label: 'Map Place Labels',
    subtitle: 'Show or hide POI name labels when zoomed in',
    swatch: '#334155',
  },
];

interface MapSettingsState {
  mapTheme: MapThemeMode;
  layerPreferences: MapLayerPreferences;
  voiceGuidanceEnabled: boolean;
  hydrated: boolean;
  hydrateMapSettings: () => Promise<void>;
  setMapTheme: (mode: MapThemeMode) => void;
  toggleMapTheme: () => void;
  setVoiceGuidanceEnabled: (enabled: boolean) => void;
  toggleVoiceGuidance: () => void;
  setLayerPreference: (key: MapLayerCategoryKey, value: boolean) => void;
  toggleLayerPreference: (key: MapLayerCategoryKey) => void;
  resetLayerPreferences: () => void;
  clearAllFilterLayers: () => void;
}

function persistSettings(
  mapTheme: MapThemeMode,
  layerPreferences: MapLayerPreferences,
  voiceGuidanceEnabled: boolean,
): void {
  void SecureStore.setItemAsync(
    MAP_SETTINGS_STORAGE_KEY,
    JSON.stringify({ mapTheme, layerPreferences, voiceGuidanceEnabled }),
  ).catch(() => undefined);
}

export const useMapSettingsStore = create<MapSettingsState>((set, get) => ({
  mapTheme: 'light',
  layerPreferences: { ...DEFAULT_MAP_LAYER_PREFERENCES },
  voiceGuidanceEnabled: true,
  hydrated: false,

  hydrateMapSettings: async () => {
    try {
      const raw = await SecureStore.getItemAsync(MAP_SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          mapTheme?: MapThemeMode;
          layerPreferences?: Partial<MapLayerPreferences>;
          voiceGuidanceEnabled?: boolean;
        };
        set({
          mapTheme: parsed.mapTheme === 'night' ? 'night' : 'light',
          layerPreferences: {
            ...DEFAULT_MAP_LAYER_PREFERENCES,
            ...(parsed.layerPreferences ?? {}),
          },
          voiceGuidanceEnabled: parsed.voiceGuidanceEnabled !== false,
          hydrated: true,
        });
        return;
      }
    } catch {
      // Ignore malformed stored preferences and fall back to Light theme defaults
    }
    set({ hydrated: true });
  },

  setMapTheme: (mapTheme) => {
    set({ mapTheme });
    persistSettings(mapTheme, get().layerPreferences, get().voiceGuidanceEnabled);
  },

  toggleMapTheme: () => {
    const next: MapThemeMode = get().mapTheme === 'light' ? 'night' : 'light';
    set({ mapTheme: next });
    persistSettings(next, get().layerPreferences, get().voiceGuidanceEnabled);
  },

  setVoiceGuidanceEnabled: (voiceGuidanceEnabled) => {
    set({ voiceGuidanceEnabled });
    persistSettings(get().mapTheme, get().layerPreferences, voiceGuidanceEnabled);
  },

  toggleVoiceGuidance: () => {
    const next = !get().voiceGuidanceEnabled;
    set({ voiceGuidanceEnabled: next });
    persistSettings(get().mapTheme, get().layerPreferences, next);
  },

  setLayerPreference: (key, value) => {
    const next = { ...get().layerPreferences, [key]: value };
    if (key === 'blackSpots') {
      next.highRiskZones = value;
      next.moderateRiskZones = value;
    } else if (key === 'highRiskZones' || key === 'moderateRiskZones') {
      next.blackSpots = next.highRiskZones || next.moderateRiskZones;
    }
    set({ layerPreferences: next });
    persistSettings(get().mapTheme, next, get().voiceGuidanceEnabled);
  },

  toggleLayerPreference: (key) => {
    const curr = get().layerPreferences;
    get().setLayerPreference(key, !curr[key]);
  },

  resetLayerPreferences: () => {
    const next = { ...DEFAULT_MAP_LAYER_PREFERENCES };
    set({ layerPreferences: next });
    persistSettings(get().mapTheme, next, get().voiceGuidanceEnabled);
  },

  clearAllFilterLayers: () => {
    const next: MapLayerPreferences = {
      highRiskZones: false,
      moderateRiskZones: false,
      positiveSafetyZones: false,
      unknownDataAreas: false,
      communityReports: false,
      blackSpots: false,
      hospitals: false,
      police: false,
      pharmacies: false,
      safeFacilities: false,
      lighting: false,
      transit: false,
      petrolPumps: false,
      publicFacilities: false,
      safeZones: false,
      activityHeatmap: false,
      showLabels: get().layerPreferences.showLabels,
    };
    set({ layerPreferences: next });
    persistSettings(get().mapTheme, next, get().voiceGuidanceEnabled);
  },
}));

/**
 * Maps fine-grained UI category toggles to backend NightLayerKey values.
 */
export function resolveNightLayersFromPreferences(
  prefs: MapLayerPreferences,
): NightLayerKey[] {
  const layers: NightLayerKey[] = [];
  if (prefs.activityHeatmap) layers.push('NIGHT_ACTIVITY_HEATMAP');
  if (prefs.blackSpots && (prefs.highRiskZones || prefs.moderateRiskZones)) {
    layers.push('INCIDENT_HEATMAP', 'ROAD_HAZARD_MARKERS');
  }
  if (prefs.lighting || prefs.positiveSafetyZones) {
    layers.push('LIGHTING_COVERAGE');
  }
  if (
    prefs.safeFacilities ||
    prefs.pharmacies ||
    prefs.petrolPumps ||
    prefs.publicFacilities ||
    prefs.positiveSafetyZones
  ) {
    layers.push('SAFE_HAVEN_POINTS');
  }
  if (prefs.hospitals || prefs.police || prefs.positiveSafetyZones) {
    layers.push('EMERGENCY_FACILITIES');
  }
  if (prefs.transit) layers.push('PUBLIC_TRANSPORT_POINTS');
  if (prefs.communityReports) layers.push('COMMUNITY_REPORTS');
  return layers;
}

/**
 * Filters circular safety zones cleanly according to user-selected filters.
 */
export function filterSafetyZonesByPreferences(
  zones: SafetyZoneFeatureDto[],
  prefs: MapLayerPreferences,
): SafetyZoneFeatureDto[] {
  return zones.filter((z) => {
    if (z.zoneLevel === 'HIGH_RISK') return prefs.highRiskZones;
    if (z.zoneLevel === 'MODERATE_RISK') return prefs.moderateRiskZones;
    if (z.zoneLevel === 'POSITIVE_INDICATOR') return prefs.positiveSafetyZones;
    if (z.zoneLevel === 'UNKNOWN_DATA') return prefs.unknownDataAreas;
    return true;
  });
}

/**
 * Filters markers strictly on client side so UI category toggles take effect
 * immediately (and separate Hospitals, Police, Pharmacies, Petrol Pumps, Public Facilities).
 */
export function filterMarkersByPreferences(
  markers: IntelligenceMarkerDto[],
  prefs: MapLayerPreferences,
): IntelligenceMarkerDto[] {
  return markers.filter((m) => {
    if (m.category === 'HOSPITAL' || m.category === 'CLINIC') {
      return prefs.hospitals;
    }
    if (m.category === 'POLICE_STATION') {
      return prefs.police;
    }
    if (m.category === 'PHARMACY') {
      return prefs.pharmacies;
    }
    if (m.category === 'PETROL_PUMP') {
      return prefs.petrolPumps;
    }
    if (m.category === 'PUBLIC_TOILET') {
      return prefs.publicFacilities;
    }
    if (m.category === 'BUSINESS_24_7' || m.category === 'ASSISTANCE_PARTNER') {
      return prefs.safeFacilities;
    }
    if (m.category === 'BUS_STOP' || m.category === 'RAILWAY_STATION') {
      return prefs.transit;
    }
    if (m.category === 'STREETLIGHT') {
      return prefs.lighting;
    }
    if (m.category === 'ACCIDENT_BLACK_SPOT' || m.category === 'ROAD_HAZARD') {
      return (
        prefs.blackSpots && (prefs.highRiskZones || prefs.moderateRiskZones)
      );
    }
    if (m.layerType === 'COMMUNITY_REPORTS' || m.id.startsWith('report:')) {
      return prefs.communityReports;
    }
    return true;
  });
}

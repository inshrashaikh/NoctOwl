import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import type { MapThemeMode } from '../components/nightMap/nightMapTheme';

export type NightLayerKey =
  | 'NIGHT_ACTIVITY_HEATMAP'
  | 'INCIDENT_HEATMAP'
  | 'LIGHTING_COVERAGE'
  | 'SAFE_HAVEN_POINTS'
  | 'EMERGENCY_FACILITIES'
  | 'ROAD_HAZARD_MARKERS'
  | 'PUBLIC_TRANSPORT_POINTS'
  | 'COMMUNITY_REPORTS';

export type MapIconKey =
  | 'user-arrow'
  | 'poi-hospital'
  | 'poi-police'
  | 'poi-pharmacy'
  | 'poi-fuel'
  | 'poi-transit'
  | 'poi-hazard'
  | 'poi-report'
  | 'poi-haven';

export interface LayerLegendMeta {
  key: NightLayerKey;
  label: string;
  shortLabel: string;
  color: string;
  borderColor: string;
  glyph: string;
  description: string;
}

export const NIGHT_LAYER_META: Record<NightLayerKey, LayerLegendMeta> = {
  NIGHT_ACTIVITY_HEATMAP: {
    key: 'NIGHT_ACTIVITY_HEATMAP',
    label: 'Night Activity Heatmap',
    shortLabel: 'Activity',
    color: '#0891B2',
    borderColor: '#22D3EE',
    glyph: 'ACT',
    description: 'Aggregated NoctOwl trip telemetry (k >= 5 distinct users/cell).',
  },
  INCIDENT_HEATMAP: {
    key: 'INCIDENT_HEATMAP',
    label: 'Incident Heatmap',
    shortLabel: 'Incidents',
    color: '#F97316',
    borderColor: '#FB923C',
    glyph: 'INC',
    description: 'Aggregated reported incidents & historical black-spot density.',
  },
  LIGHTING_COVERAGE: {
    key: 'LIGHTING_COVERAGE',
    label: 'Lighting Coverage Map',
    shortLabel: 'Lighting',
    color: '#EAB308',
    borderColor: '#FDE047',
    glyph: 'LIT',
    description: 'Corridor lighting proxy (good/poor/none) + OSM street_lamp nodes.',
  },
  SAFE_HAVEN_POINTS: {
    key: 'SAFE_HAVEN_POINTS',
    label: 'Safe Haven Points',
    shortLabel: 'Safe Havens',
    color: '#0D9488',
    borderColor: '#2DD4BF',
    glyph: 'SH',
    description: 'Pharmacies, fuel stations, 24/7 POIs, toilets & Assistance Partners.',
  },
  EMERGENCY_FACILITIES: {
    key: 'EMERGENCY_FACILITIES',
    label: 'Emergency Facilities',
    shortLabel: 'Emergency',
    color: '#2563EB',
    borderColor: '#60A5FA',
    glyph: 'ER',
    description: 'OpenStreetMap hospitals, clinics & police stations.',
  },
  ROAD_HAZARD_MARKERS: {
    key: 'ROAD_HAZARD_MARKERS',
    label: 'Black Spots & Road Hazards',
    shortLabel: 'Black Spots',
    color: '#DC2626',
    borderColor: '#F87171',
    glyph: 'HZ',
    description: 'Historical black spots & tagged road construction/hazards.',
  },
  PUBLIC_TRANSPORT_POINTS: {
    key: 'PUBLIC_TRANSPORT_POINTS',
    label: 'Public Transport Points',
    shortLabel: 'Transit',
    color: '#7C3AED',
    borderColor: '#A78BFA',
    glyph: 'TR',
    description: 'Bus stops, platforms & railway stations from OpenStreetMap.',
  },
  COMMUNITY_REPORTS: {
    key: 'COMMUNITY_REPORTS',
    label: 'Community-Reported Concerns',
    shortLabel: 'Reports',
    color: '#EA580C',
    borderColor: '#FB923C',
    glyph: 'RPT',
    description: 'User-submitted concerns (clearly tagged verified vs unverified).',
  },
};

export const LIGHT_MAP_STYLE_PRIMARY =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/liberty';

export const LIGHT_MAP_STYLE_FALLBACK_URL =
  'https://tiles.openfreemap.org/styles/positron';

export const NIGHT_MAP_STYLE_VECTOR_URL =
  process.env.EXPO_PUBLIC_NIGHT_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/dark';

export const NIGHT_MAP_STYLE: StyleSpecification = {
  version: 8,
  name: 'NoctOwl Night Intelligence',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    'carto-dark': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors © CARTO',
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: 'night-background',
      type: 'background',
      paint: {
        'background-color': '#040814',
      },
    },
    {
      id: 'carto-dark-tiles',
      type: 'raster',
      source: 'carto-dark',
      minzoom: 0,
      maxzoom: 20,
      paint: {
        'raster-opacity': 0.94,
        'raster-brightness-min': 0.04,
        'raster-brightness-max': 0.88,
        'raster-contrast': 0.12,
      },
    },
  ],
};

export const LIGHT_LOCAL_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  name: 'NoctOwl Offline Light Canvas',
  sources: {},
  layers: [
    {
      id: 'light-background',
      type: 'background',
      paint: {
        'background-color': '#EFF4FA',
      },
    },
  ],
};

export const NIGHT_LOCAL_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  name: 'NoctOwl Offline Night Canvas',
  sources: {},
  layers: [
    {
      id: 'night-background',
      type: 'background',
      paint: {
        'background-color': '#040814',
      },
    },
  ],
};

export function getNightMapStyle(): string | StyleSpecification {
  const customDarkUrl = process.env.EXPO_PUBLIC_NIGHT_MAP_STYLE_URL;
  if (customDarkUrl && customDarkUrl.trim().length > 0) {
    return customDarkUrl.trim();
  }
  return NIGHT_MAP_STYLE;
}

/**
 * Returns crisp vector MapLibre style for both Light and Night modes, with
 * deterministic fallback levels on style-load failure without faking overlays.
 */
export function getMapStyleForTheme(
  mode: MapThemeMode,
  fallbackTier: 0 | 1 | 2 = 0,
): string | StyleSpecification {
  if (mode === 'night') {
    if (fallbackTier === 0) return NIGHT_MAP_STYLE_VECTOR_URL;
    if (fallbackTier === 1) return NIGHT_MAP_STYLE;
    return NIGHT_LOCAL_FALLBACK_STYLE;
  }

  if (fallbackTier === 0) return LIGHT_MAP_STYLE_PRIMARY;
  if (fallbackTier === 1) return LIGHT_MAP_STYLE_FALLBACK_URL;
  return LIGHT_LOCAL_FALLBACK_STYLE;
}

export function getMarkerColor(
  category: string,
  layerType: NightLayerKey,
): string {
  if (category === 'ASSISTANCE_PARTNER') return '#0891B2';
  if (category === 'POLICE_STATION') return '#2563EB';
  if (category === 'HOSPITAL' || category === 'CLINIC') return '#059669';
  if (category === 'PHARMACY') return '#0D9488';
  if (category === 'PETROL_PUMP' || category === 'BUSINESS_24_7') return '#D97706';
  if (category === 'BUS_STOP' || category === 'RAILWAY_STATION') return '#7C3AED';
  if (category === 'PUBLIC_TOILET') return '#0284C7';
  if (category === 'STREETLIGHT') return '#EAB308';
  if (category === 'ACCIDENT_BLACK_SPOT' || category === 'ROAD_HAZARD') {
    return '#DC2626';
  }
  return NIGHT_LAYER_META[layerType]?.color ?? '#EA580C';
}

export function getMarkerIconKey(
  category: string,
  layerType: NightLayerKey,
): MapIconKey {
  if (category === 'HOSPITAL' || category === 'CLINIC') return 'poi-hospital';
  if (category === 'POLICE_STATION') return 'poi-police';
  if (category === 'PHARMACY') return 'poi-pharmacy';
  if (category === 'PETROL_PUMP') return 'poi-fuel';
  if (category === 'BUS_STOP' || category === 'RAILWAY_STATION') {
    return 'poi-transit';
  }
  if (category === 'ACCIDENT_BLACK_SPOT' || category === 'ROAD_HAZARD') {
    return 'poi-hazard';
  }
  if (layerType === 'COMMUNITY_REPORTS') return 'poi-report';
  return 'poi-haven';
}

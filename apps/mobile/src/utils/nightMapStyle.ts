import type { StyleSpecification } from '@maplibre/maplibre-react-native';

export type NightLayerKey =
  | 'NIGHT_ACTIVITY_HEATMAP'
  | 'INCIDENT_HEATMAP'
  | 'LIGHTING_COVERAGE'
  | 'SAFE_HAVEN_POINTS'
  | 'EMERGENCY_FACILITIES'
  | 'ROAD_HAZARD_MARKERS'
  | 'PUBLIC_TRANSPORT_POINTS'
  | 'COMMUNITY_REPORTS';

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
    color: '#06B6D4',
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
    color: '#FACC15',
    borderColor: '#FEF08A',
    glyph: 'LIT',
    description: 'Corridor lighting proxy (good/poor/none) + OSM street_lamp nodes.',
  },
  SAFE_HAVEN_POINTS: {
    key: 'SAFE_HAVEN_POINTS',
    label: 'Safe Haven Points',
    shortLabel: 'Safe Havens',
    color: '#10B981',
    borderColor: '#34D399',
    glyph: 'SH',
    description: 'Hospitals, police, pharmacies, fuel, 24/7 POIs & Assistance Partners.',
  },
  EMERGENCY_FACILITIES: {
    key: 'EMERGENCY_FACILITIES',
    label: 'Emergency Facilities',
    shortLabel: 'Emergency',
    color: '#3B82F6',
    borderColor: '#60A5FA',
    glyph: 'ER',
    description: 'Verified emergency medical & police facilities.',
  },
  ROAD_HAZARD_MARKERS: {
    key: 'ROAD_HAZARD_MARKERS',
    label: 'Road Hazard Markers',
    shortLabel: 'Hazards',
    color: '#EF4444',
    borderColor: '#F87171',
    glyph: 'HZ',
    description: 'Historical black spots & tagged road construction/hazards.',
  },
  PUBLIC_TRANSPORT_POINTS: {
    key: 'PUBLIC_TRANSPORT_POINTS',
    label: 'Public Transport Points',
    shortLabel: 'Transit',
    color: '#8B5CF6',
    borderColor: '#A78BFA',
    glyph: 'TR',
    description: 'Bus stops, platforms & railway stations from OpenStreetMap.',
  },
  COMMUNITY_REPORTS: {
    key: 'COMMUNITY_REPORTS',
    label: 'Community-Reported Concerns',
    shortLabel: 'Reports',
    color: '#F59E0B',
    borderColor: '#FCD34D',
    glyph: 'RPT',
    description: 'User-submitted concerns (clearly tagged verified vs unverified).',
  },
};

export const NIGHT_MAP_STYLE: StyleSpecification = {
  version: 8,
  name: 'NoctOwl Night Intelligence',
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

export function getNightMapStyle(): string | StyleSpecification {
  const customDarkUrl = process.env.EXPO_PUBLIC_NIGHT_MAP_STYLE_URL;
  if (customDarkUrl && customDarkUrl.trim().length > 0) {
    return customDarkUrl.trim();
  }
  return NIGHT_MAP_STYLE;
}

export function getMarkerColor(category: string, layerType: NightLayerKey): string {
  if (category === 'ASSISTANCE_PARTNER') return '#22D3EE';
  if (category === 'POLICE_STATION') return '#3B82F6';
  if (category === 'HOSPITAL' || category === 'CLINIC') return '#10B981';
  if (category === 'PHARMACY') return '#34D399';
  if (category === 'PETROL_PUMP' || category === 'BUSINESS_24_7') return '#14B8A6';
  if (category === 'BUS_STOP' || category === 'RAILWAY_STATION') return '#8B5CF6';
  if (category === 'STREETLIGHT') return '#FACC15';
  if (category === 'ACCIDENT_BLACK_SPOT' || category === 'ROAD_HAZARD') {
    return '#EF4444';
  }
  return NIGHT_LAYER_META[layerType]?.color ?? '#F59E0B';
}

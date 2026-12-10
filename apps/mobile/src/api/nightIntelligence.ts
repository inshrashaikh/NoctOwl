import { apiClient } from './client';
import {
  getMarkerColor,
  getMarkerIconKey,
  NightLayerKey,
} from '../utils/nightMapStyle';

export type TimePresetFilter =
  | 'LIVE'
  | 'LAST_24H'
  | 'LAST_7D'
  | 'LAST_30D'
  | 'CUSTOM';

export type TimeOfDayFilter = 'EVENING' | 'LATE_NIGHT' | 'EARLY_MORNING';

export type ActivityLevelFilter =
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | 'CROWDED'
  | 'ISOLATED';

export type ReportCategoryCode =
  | 'POOR_LIGHTING'
  | 'ROAD_HAZARD'
  | 'BROKEN_STREETLIGHT'
  | 'UNSAFE_INFRASTRUCTURE'
  | 'VEHICLE_BREAKDOWN'
  | 'NEAR_MISS'
  | 'EMERGENCY_FACILITY_UNAVAILABLE'
  | 'ROAD_ACCIDENT'
  | 'HARASSMENT'
  | 'THEFT_ROBBERY'
  | 'ROAD_OBSTRUCTION'
  | 'MEDICAL_EMERGENCY'
  | 'OTHER';

export type FacilityCategoryCode =
  | 'HOSPITAL'
  | 'CLINIC'
  | 'POLICE_STATION'
  | 'PHARMACY'
  | 'PETROL_PUMP'
  | 'BUSINESS_24_7'
  | 'BUS_STOP'
  | 'RAILWAY_STATION'
  | 'PUBLIC_TOILET'
  | 'STREETLIGHT'
  | 'ROAD_HAZARD'
  | 'ASSISTANCE_PARTNER';

export type WorkforceContextCode =
  | 'DRIVER'
  | 'DELIVERY_PARTNER'
  | 'HEALTHCARE'
  | 'NIGHT_SHIFT_WORKER';

export interface NightMapFilters {
  timePreset: TimePresetFilter;
  customFrom: string;
  customTo: string;
  timeOfDay: TimeOfDayFilter[];
  activityLevels: ActivityLevelFilter[];
  openNowOnly: boolean;
  incidentCategories: ReportCategoryCode[];
  infrastructureCategories: FacilityCategoryCode[];
  workforceContexts: WorkforceContextCode[];
  layers: NightLayerKey[];
}

export const DEFAULT_LAYERS: NightLayerKey[] = [
  'NIGHT_ACTIVITY_HEATMAP',
  'INCIDENT_HEATMAP',
  'LIGHTING_COVERAGE',
  'SAFE_HAVEN_POINTS',
  'EMERGENCY_FACILITIES',
  'ROAD_HAZARD_MARKERS',
  'PUBLIC_TRANSPORT_POINTS',
  'COMMUNITY_REPORTS',
];

export const DEFAULT_NIGHT_FILTERS: NightMapFilters = {
  timePreset: 'LAST_7D',
  customFrom: '',
  customTo: '',
  timeOfDay: [],
  activityLevels: [],
  openNowOnly: false,
  incidentCategories: [],
  infrastructureCategories: [],
  workforceContexts: [],
  layers: [...DEFAULT_LAYERS],
};

export interface IntelligenceMarkerDto {
  id: string;
  name: string;
  category: string;
  layerType: NightLayerKey;
  lat: number;
  lon: number;
  coordinatePrecision: string;
  source: string;
  license: string;
  lastUpdatedAt: string;
  verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'PARTIAL' | 'DISPUTED';
  dataState:
    | 'LIVE'
    | 'AGGREGATED'
    | 'HISTORICAL'
    | 'REPORTED'
    | 'ESTIMATED'
    | 'UNAVAILABLE';
  openingHours: string | null;
  isOpenNow: boolean | null;
  isAssistancePartner: boolean;
  confidence: number | null;
  coverageNote: string;
  address?: string | null;
  phone?: string | null;
  description?: string;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  moderationStatus?: string;
  confirmationCount?: number;
  imageUrl?: string | null;
  distanceMeters?: number;
}

export interface AggregatedGridCellDto {
  cellId: string;
  centerLat: number;
  centerLon: number;
  bounds: {
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
  };
  densityLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  crowdClassification: 'CROWDED' | 'MODERATE' | 'ISOLATED';
  aggregatedCount: number;
  distinctUsersBucket: string;
  intensity: number;
  dataState: string;
  coordinatePrecision: string;
  source: string;
  lastUpdatedAt: string;
  note: string;
}

export interface LightingSegmentDto {
  id: string;
  name: string;
  coordinates: [number, number][];
  lighting: 'good' | 'poor' | 'none' | 'unknown';
  riskLevel: number;
  nightRisk: boolean;
  source: string;
  dataState: string;
  verificationStatus: string;
  coordinatePrecision: string;
  lastUpdatedAt: string;
}

export type SafetyZoneLevelDto =
  | 'HIGH_RISK'
  | 'MODERATE_RISK'
  | 'POSITIVE_INDICATOR'
  | 'UNKNOWN_DATA';

export interface SafetyZoneFeatureDto {
  id: string;
  name: string;
  zoneLevel: SafetyZoneLevelDto;
  lat: number;
  lon: number;
  radiusMeters: number;
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN';
  source: string;
  verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'PARTIAL' | 'DISPUTED';
  dataState: string;
  coordinatePrecision: string;
  lastUpdatedAt: string;
  explanation: string;
  lightingStatus?: 'good' | 'poor' | 'none' | 'unknown';
  accidentCount?: number;
  supportingCount?: number;
}

export interface ProvenanceSummaryDto {
  code: string;
  name: string;
  source: string;
  license: string;
  usageRestrictions: string;
  verificationStatus: string;
  dataState: string;
  coordinatePrecision: string;
  confidence: number;
  limitations: string;
  refreshPolicy: string;
  lastUpdatedAt: string | null;
}

export interface NightIntelligenceResponseDto {
  bbox: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  epistemicBanner: {
    missingDataNotice: string;
    densitySafetyNotice: string;
    liveCrowdNotice: string;
  };
  coverage: {
    withinPrimaryCityBounds: boolean;
    cityName: string;
    insufficientCoverageAreas: Array<{
      area: string;
      reason: string;
      dataState: 'UNAVAILABLE';
    }>;
  };
  freshness: {
    generatedAt: string;
    osmCacheStatus: 'HIT' | 'FRESH' | 'STALE_FALLBACK' | 'UNAVAILABLE';
    osmLastSyncedAt: string | null;
  };
  layers: {
    nightActivityHeatmap: {
      available: boolean;
      dataState: string;
      liveFootfallAvailable: false;
      availabilityReason: string;
      minimumAggregationThreshold: number;
      suppressedCellsCount: number;
      cells: AggregatedGridCellDto[];
      source: string;
    };
    incidentHeatmap: {
      available: boolean;
      dataState: string;
      availabilityReason: string;
      minimumAggregationThreshold: number;
      suppressedCellsCount: number;
      cells: AggregatedGridCellDto[];
      source: string;
    };
    lightingCoverage: {
      available: boolean;
      dataState: string;
      proxyNotice: string;
      segments: LightingSegmentDto[];
      osmStreetlightsCount: number;
      municipalStreetlightGpsAvailable: false;
      source: string;
    };
    safetyZones?: SafetyZoneFeatureDto[];
  };
  markers: IntelligenceMarkerDto[];
  provenance: ProvenanceSummaryDto[];
}

export interface SafeHavenItemDto {
  id: string;
  name: string;
  category: FacilityCategoryCode;
  lat: number;
  lon: number;
  distanceMeters: number;
  verificationStatus: string;
  dataState: string;
  openingHours: string | null;
  isOpenNow: boolean | null;
  isAssistancePartner: boolean;
  emergencyHelpDisclaimer: string;
  source: string;
  license: string;
  lastUpdatedAt: string;
  confidence: number;
  coordinatePrecision: string;
  address?: string | null;
  phone?: string | null;
}

export interface SafeHavensResponseDto {
  origin: { lat: number; lon: number };
  radiusMeters: number;
  partnerDisclaimer: string;
  freshness: { generatedAt: string; osmCacheStatus: string };
  havens: SafeHavenItemDto[];
}

export interface MapSearchResultDto {
  id: string;
  label: string;
  subtitle: string;
  kind: 'COORDINATE' | 'LOCAL_POI' | 'RISK_ZONE' | 'NOMINATIM';
  lat: number;
  lon: number;
  source: string;
  verificationStatus: string;
  dataState: string;
  coordinatePrecision: string;
}

export interface NightIntelligenceInsightsDto {
  generatedAt: string;
  minimumAggregationThreshold: number;
  topReportedLocations: Array<{
    gridCellId: string;
    centerLat: number;
    centerLon: number;
    reportCount: number;
    topCategory: ReportCategoryCode;
    verificationSummary: string;
  }>;
  activityByHour: Array<{
    hour: number;
    label: string;
    aggregatedTrips: number | null;
    suppressedForPrivacy: boolean;
    dataState: string;
  }>;
  incidentTrendsByCategory: Array<{
    category: ReportCategoryCode;
    count: number;
    verifiedCount: number;
    unverifiedCount: number;
    dataState: string;
  }>;
  infrastructureCoverage: Array<{
    category: FacilityCategoryCode;
    verifiedCount: number;
    dataState: string;
    source: string;
    limitation: string;
  }>;
  topRecurringHazards: Array<{
    id: string;
    name: string;
    kind: string;
    count: number;
    lighting: string | null;
    lat: number;
    lon: number;
    verificationStatus: string;
    source: string;
  }>;
  insufficientDataAreas: Array<{
    id: string;
    area: string;
    gap: string;
    impact: string;
  }>;
  historicalComparison: {
    available: boolean;
    currentWindowCount: number;
    previousWindowCount: number | null;
    deltaPercent: number | null;
    note: string;
  };
}

export interface CreateCommunityReportPayload {
  lat: number;
  lon: number;
  category: ReportCategoryCode;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  imageUrl?: string;
  consentGranted: boolean;
  occurredAt?: string;
}

export interface CreateCommunityReportResult {
  deduplicated: boolean;
  report: {
    id: string;
    category: ReportCategoryCode;
    moderationStatus: string;
    confirmationCount: number;
    expiresAt: string;
  };
  notice: string;
}

export function buildIntelligenceQueryParams(
  coords: { lat: number; lon: number; radiusMeters?: number },
  filters: NightMapFilters,
): Record<string, string> {
  const params: Record<string, string> = {
    lat: coords.lat.toFixed(5),
    lon: coords.lon.toFixed(5),
    radiusMeters: String(coords.radiusMeters ?? 3500),
    timePreset: filters.timePreset,
  };
  if (filters.timePreset === 'CUSTOM' && filters.customFrom && filters.customTo) {
    params.from = filters.customFrom;
    params.to = filters.customTo;
  }
  if (filters.timeOfDay.length > 0) {
    params.timeOfDay = filters.timeOfDay.join(',');
  }
  if (filters.activityLevels.length > 0) {
    params.activityLevels = filters.activityLevels.join(',');
  }
  if (filters.openNowOnly) {
    params.openNowOnly = 'true';
  }
  if (filters.incidentCategories.length > 0) {
    params.incidentCategories = filters.incidentCategories.join(',');
  }
  if (filters.infrastructureCategories.length > 0) {
    params.infrastructureCategories = filters.infrastructureCategories.join(',');
  }
  if (filters.workforceContexts.length > 0) {
    params.workforceContexts = filters.workforceContexts.join(',');
  }
  if (filters.layers.length > 0 && filters.layers.length < DEFAULT_LAYERS.length) {
    params.layers = filters.layers.join(',');
  }
  return params;
}

export function countActiveFilters(filters: NightMapFilters): number {
  let count = 0;
  if (filters.timePreset !== 'LAST_7D') count += 1;
  count += filters.timeOfDay.length;
  count += filters.activityLevels.length;
  if (filters.openNowOnly) count += 1;
  count += filters.incidentCategories.length;
  count += filters.infrastructureCategories.length;
  count += filters.workforceContexts.length;
  return count;
}

export function markersToGeoJson(
  markers: IntelligenceMarkerDto[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: markers.map((m) => ({
      type: 'Feature',
      id: m.id,
      properties: {
        id: m.id,
        name: m.name,
        category: m.category,
        layerType: m.layerType,
        color: getMarkerColor(m.category, m.layerType),
        icon: getMarkerIconKey(m.category, m.layerType),
        verificationStatus: m.verificationStatus,
        isAssistancePartner: m.isAssistancePartner,
        isBlackSpot:
          m.category === 'ACCIDENT_BLACK_SPOT' || m.category === 'ROAD_HAZARD',
        priority:
          m.category === 'HOSPITAL' ||
          m.category === 'POLICE_STATION' ||
          m.category === 'ACCIDENT_BLACK_SPOT'
            ? 1
            : 2,
      },
      geometry: {
        type: 'Point',
        coordinates: [m.lon, m.lat],
      },
    })),
  };
}

export function heatmapCellsToGeoJson(
  cells: AggregatedGridCellDto[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: cells.map((c) => ({
      type: 'Feature',
      id: c.cellId,
      properties: {
        cellId: c.cellId,
        intensity: c.intensity,
        densityLevel: c.densityLevel,
        aggregatedCount: c.aggregatedCount,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [c.bounds.minLon, c.bounds.minLat],
            [c.bounds.maxLon, c.bounds.minLat],
            [c.bounds.maxLon, c.bounds.maxLat],
            [c.bounds.minLon, c.bounds.maxLat],
            [c.bounds.minLon, c.bounds.minLat],
          ],
        ],
      },
    })),
  };
}

export function lightingSegmentsToGeoJson(
  segments: LightingSegmentDto[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: segments
      .filter((s) => s.coordinates.length >= 2)
      .map((s) => ({
        type: 'Feature',
        id: s.id,
        properties: {
          id: s.id,
          name: s.name,
          lighting: s.lighting,
          color:
            s.lighting === 'good'
              ? '#22C55E'
              : s.lighting === 'poor'
                ? '#F59E0B'
                : s.lighting === 'none'
                  ? '#EF4444'
                  : '#64748B',
        },
        geometry: {
          type: 'LineString',
          coordinates: s.coordinates,
        },
      })),
  };
}

export function safetyZonesToGeoJson(
  zones: SafetyZoneFeatureDto[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: zones.map((z) => ({
      type: 'Feature',
      id: z.id,
      properties: {
        id: z.id,
        name: z.name,
        zoneLevel: z.zoneLevel,
        radiusMeters: z.radiusMeters,
        severity: z.severity,
        verificationStatus: z.verificationStatus,
        color:
          z.zoneLevel === 'HIGH_RISK'
            ? '#DC2626'
            : z.zoneLevel === 'MODERATE_RISK'
              ? '#D97706'
              : z.zoneLevel === 'POSITIVE_INDICATOR'
                ? '#059669'
                : '#64748B',
        fillOpacity:
          z.zoneLevel === 'HIGH_RISK'
            ? 0.14
            : z.zoneLevel === 'MODERATE_RISK'
              ? 0.12
              : z.zoneLevel === 'POSITIVE_INDICATOR'
                ? 0.1
                : 0.08,
        strokeOpacity:
          z.zoneLevel === 'HIGH_RISK'
            ? 0.68
            : z.zoneLevel === 'MODERATE_RISK'
              ? 0.58
              : z.zoneLevel === 'POSITIVE_INDICATOR'
                ? 0.54
                : 0.38,
        radiusScale: Number(
          Math.max(0.65, Math.min(1.8, z.radiusMeters / 260)).toFixed(2),
        ),
      },
      geometry: {
        type: 'Point',
        coordinates: [z.lon, z.lat],
      },
    })),
  };
}

export async function fetchNightIntelligenceLayers(
  coords: { lat: number; lon: number; radiusMeters?: number },
  filters: NightMapFilters,
): Promise<NightIntelligenceResponseDto> {
  const params = buildIntelligenceQueryParams(coords, filters);
  const res = await apiClient.get<NightIntelligenceResponseDto>(
    '/maps/intelligence/layers',
    { params },
  );
  return res.data;
}

export async function fetchSafeHavens(params: {
  lat: number;
  lon: number;
  radiusMeters?: number;
  openNowOnly?: boolean;
  categories?: FacilityCategoryCode[];
}): Promise<SafeHavensResponseDto> {
  const res = await apiClient.get<SafeHavensResponseDto>(
    '/maps/intelligence/safe-havens',
    {
      params: {
        lat: params.lat.toFixed(5),
        lon: params.lon.toFixed(5),
        radiusMeters: params.radiusMeters ?? 3500,
        ...(params.openNowOnly ? { openNowOnly: 'true' } : {}),
        ...(params.categories && params.categories.length > 0
          ? { categories: params.categories.join(',') }
          : {}),
      },
    },
  );
  return res.data;
}

export async function searchNightMapPlaces(
  query: string,
  bias?: { lat: number; lon: number },
): Promise<MapSearchResultDto[]> {
  const res = await apiClient.get<MapSearchResultDto[]>(
    '/maps/intelligence/search',
    {
      params: {
        q: query,
        ...(bias ? { lat: bias.lat.toFixed(5), lon: bias.lon.toFixed(5) } : {}),
      },
    },
  );
  return res.data;
}

export async function fetchNightIntelligenceInsights(
  coords: { lat: number; lon: number; radiusMeters?: number },
  filters: NightMapFilters,
): Promise<NightIntelligenceInsightsDto> {
  const params = buildIntelligenceQueryParams(coords, filters);
  const res = await apiClient.get<NightIntelligenceInsightsDto>(
    '/maps/intelligence/insights',
    { params },
  );
  return res.data;
}

export async function submitCommunityReport(
  payload: CreateCommunityReportPayload,
): Promise<CreateCommunityReportResult> {
  const res = await apiClient.post<CreateCommunityReportResult>(
    '/maps/intelligence/reports',
    payload,
  );
  return res.data;
}

export async function flagCommunityReport(
  reportId: string,
  reason: string,
): Promise<{ flagged: true; flagCount: number; moderationStatus: string }> {
  const res = await apiClient.post<{
    flagged: true;
    flagCount: number;
    moderationStatus: string;
  }>(`/maps/intelligence/reports/${reportId}/flag`, { reason });
  return res.data;
}

export async function deleteMyCommunityReport(
  reportId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await apiClient.delete<{ deleted: true; id: string }>(
    `/maps/intelligence/reports/${reportId}`,
  );
  return res.data;
}

export interface CollectiveCorridorMemoryResponse {
  timeWindow: 'EVENING' | 'LATE_NIGHT' | 'EARLY_MORNING' | 'DAYTIME';
  minimumThreshold: number;
  available: boolean;
  suppressedSegmentsCount: number;
  verifiedReportsCount: number;
  disclaimer: string;
  insufficientEvidenceMessage: string | null;
  segments: Array<{
    segmentKey: string;
    segmentName: string;
    timeWindow: string;
    centerLat: number;
    centerLon: number;
    distinctUsersBucket: string;
    weightedEvidenceScore: number;
    freshnessLabel: 'FRESH' | 'AGING' | 'STALE_DECAYED';
    lastContributedAt: string;
    expiresAt: string;
    note: string;
  }>;
}

export async function fetchCollectiveRouteMemory(params: {
  lat: number;
  lon: number;
  radiusMeters?: number;
  timeWindow?: 'EVENING' | 'LATE_NIGHT' | 'EARLY_MORNING' | 'DAYTIME';
}): Promise<CollectiveCorridorMemoryResponse> {
  const res = await apiClient.get<CollectiveCorridorMemoryResponse>(
    '/maps/intelligence/collective-routes',
    { params },
  );
  return res.data;
}

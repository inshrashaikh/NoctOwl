import {
  CoordinatePrecision,
  FacilityCategory,
  IntelligenceDataState,
  ReportCategory,
  ReportModerationStatus,
  ReportSeverity,
  VerificationStatus,
} from '@prisma/client';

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

export type WorkforceContextFilter =
  | 'DRIVER'
  | 'DELIVERY_PARTNER'
  | 'HEALTHCARE'
  | 'NIGHT_SHIFT_WORKER';

export type IntelligenceLayerKey =
  | 'NIGHT_ACTIVITY_HEATMAP'
  | 'INCIDENT_HEATMAP'
  | 'LIGHTING_COVERAGE'
  | 'SAFE_HAVEN_POINTS'
  | 'EMERGENCY_FACILITIES'
  | 'ROAD_HAZARD_MARKERS'
  | 'PUBLIC_TRANSPORT_POINTS'
  | 'COMMUNITY_REPORTS';

export interface IntelligenceBoundingBox {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface AggregatedGridCell {
  cellId: string;
  centerLat: number;
  centerLon: number;
  bounds: IntelligenceBoundingBox;
  densityLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  crowdClassification: 'CROWDED' | 'MODERATE' | 'ISOLATED';
  aggregatedCount: number;
  distinctUsersBucket: string;
  intensity: number;
  dataState: IntelligenceDataState;
  coordinatePrecision: CoordinatePrecision;
  source: string;
  lastUpdatedAt: string;
  note: string;
}

export interface LightingSegmentFeature {
  id: string;
  name: string;
  coordinates: [number, number][];
  lighting: 'good' | 'poor' | 'none' | 'unknown';
  riskLevel: number;
  nightRisk: boolean;
  source: string;
  dataState: IntelligenceDataState;
  verificationStatus: VerificationStatus;
  coordinatePrecision: CoordinatePrecision;
  lastUpdatedAt: string;
}

export type SafetyZoneLevel =
  | 'HIGH_RISK'
  | 'MODERATE_RISK'
  | 'POSITIVE_INDICATOR'
  | 'UNKNOWN_DATA';

export interface SafetyZoneFeature {
  id: string;
  name: string;
  zoneLevel: SafetyZoneLevel;
  lat: number;
  lon: number;
  radiusMeters: number;
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN';
  source: string;
  verificationStatus: VerificationStatus;
  dataState: IntelligenceDataState;
  coordinatePrecision: CoordinatePrecision;
  lastUpdatedAt: string;
  explanation: string;
  lightingStatus?: 'good' | 'poor' | 'none' | 'unknown';
  accidentCount?: number;
  supportingCount?: number;
}

export interface IntelligenceMarker {
  id: string;
  name: string;
  category: string;
  layerType: IntelligenceLayerKey;
  lat: number;
  lon: number;
  coordinatePrecision: CoordinatePrecision;
  source: string;
  license: string;
  lastUpdatedAt: string;
  verificationStatus: VerificationStatus;
  dataState: IntelligenceDataState;
  openingHours: string | null;
  isOpenNow: boolean | null;
  isAssistancePartner: boolean;
  confidence: number | null;
  coverageNote: string;
  address?: string | null;
  phone?: string | null;
  description?: string;
  severity?: ReportSeverity;
  moderationStatus?: ReportModerationStatus;
  confirmationCount?: number;
  imageUrl?: string | null;
  distanceMeters?: number;
}

export interface ProvenanceSummary {
  code: string;
  name: string;
  source: string;
  license: string;
  usageRestrictions: string;
  verificationStatus: VerificationStatus;
  dataState: IntelligenceDataState;
  coordinatePrecision: CoordinatePrecision;
  confidence: number;
  limitations: string;
  refreshPolicy: string;
  lastUpdatedAt: string | null;
}

export interface NightIntelligenceResponse {
  bbox: IntelligenceBoundingBox;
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
      dataState: IntelligenceDataState;
      liveFootfallAvailable: false;
      availabilityReason: string;
      minimumAggregationThreshold: number;
      suppressedCellsCount: number;
      cells: AggregatedGridCell[];
      source: string;
    };
    incidentHeatmap: {
      available: boolean;
      dataState: IntelligenceDataState;
      availabilityReason: string;
      minimumAggregationThreshold: number;
      suppressedCellsCount: number;
      cells: AggregatedGridCell[];
      source: string;
    };
    lightingCoverage: {
      available: boolean;
      dataState: IntelligenceDataState;
      proxyNotice: string;
      segments: LightingSegmentFeature[];
      osmStreetlightsCount: number;
      municipalStreetlightGpsAvailable: false;
      source: string;
    };
    safetyZones: SafetyZoneFeature[];
  };
  markers: IntelligenceMarker[];
  provenance: ProvenanceSummary[];
}

export interface SafeHavenItem {
  id: string;
  name: string;
  category: FacilityCategory;
  lat: number;
  lon: number;
  distanceMeters: number;
  verificationStatus: VerificationStatus;
  dataState: IntelligenceDataState;
  openingHours: string | null;
  isOpenNow: boolean | null;
  isAssistancePartner: boolean;
  emergencyHelpDisclaimer: string;
  source: string;
  license: string;
  lastUpdatedAt: string;
  confidence: number;
  coordinatePrecision: CoordinatePrecision;
  address?: string | null;
  phone?: string | null;
}

export interface SafeHavensResponse {
  origin: { lat: number; lon: number };
  radiusMeters: number;
  partnerDisclaimer: string;
  freshness: {
    generatedAt: string;
    osmCacheStatus: 'HIT' | 'FRESH' | 'STALE_FALLBACK' | 'UNAVAILABLE';
  };
  havens: SafeHavenItem[];
}

export interface MapSearchResultItem {
  id: string;
  label: string;
  subtitle: string;
  kind: 'COORDINATE' | 'LOCAL_POI' | 'RISK_ZONE' | 'NOMINATIM';
  lat: number;
  lon: number;
  source: string;
  verificationStatus: VerificationStatus;
  dataState: IntelligenceDataState;
  coordinatePrecision: CoordinatePrecision;
}

export interface NightIntelligenceInsightsResponse {
  generatedAt: string;
  minimumAggregationThreshold: number;
  topReportedLocations: Array<{
    gridCellId: string;
    centerLat: number;
    centerLon: number;
    reportCount: number;
    topCategory: ReportCategory;
    verificationSummary: string;
  }>;
  activityByHour: Array<{
    hour: number;
    label: string;
    aggregatedTrips: number | null;
    suppressedForPrivacy: boolean;
    dataState: IntelligenceDataState;
  }>;
  incidentTrendsByCategory: Array<{
    category: ReportCategory;
    count: number;
    verifiedCount: number;
    unverifiedCount: number;
    dataState: IntelligenceDataState;
  }>;
  infrastructureCoverage: Array<{
    category: FacilityCategory;
    verifiedCount: number;
    dataState: IntelligenceDataState;
    source: string;
    limitation: string;
  }>;
  topRecurringHazards: Array<{
    id: string;
    name: string;
    kind: 'RISK_SEGMENT' | 'COMMUNITY_CLUSTER';
    count: number;
    lighting: string | null;
    lat: number;
    lon: number;
    verificationStatus: VerificationStatus;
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

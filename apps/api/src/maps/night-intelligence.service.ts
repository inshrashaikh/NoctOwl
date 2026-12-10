import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AppRoleCode,
  CachedMapFeature,
  CommunityReport,
  CoordinatePrecision,
  FacilityCategory,
  IntelligenceDataState,
  ReportCategory,
  ReportModerationStatus,
  TripStatus,
  VerificationStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CHHATRAPATI_SAMBHAJINAGAR_BOUNDS,
  isWithinSupportedCoverage,
} from '../routing/geography.util';
import {
  QueryIntelligenceLayersDto,
  QuerySafeHavensDto,
} from './dto/night-intelligence.dto';
import type {
  ActivityLevelFilter,
  AggregatedGridCell,
  IntelligenceBoundingBox,
  IntelligenceLayerKey,
  IntelligenceMarker,
  LightingSegmentFeature,
  NightIntelligenceInsightsResponse,
  NightIntelligenceResponse,
  ProvenanceSummary,
  SafeHavenItem,
  SafeHavensResponse,
  SafetyZoneFeature,
  TimeOfDayFilter,
  TimePresetFilter,
  WorkforceContextFilter,
} from './night-intelligence.types';
import { evaluateOpeningHours } from './opening-hours.util';
import { OsmIntelligenceService } from './osm-intelligence.service';
import {
  DEFAULT_RADIUS_METERS,
  gridCellBounds,
  haversineMeters,
  resolveBoundingBox,
  toGridCellId,
} from './spatial-grid.util';

export const MIN_AGGREGATION_THRESHOLD = 5;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

const EMERGENCY_CATEGORIES: FacilityCategory[] = [
  FacilityCategory.HOSPITAL,
  FacilityCategory.CLINIC,
  FacilityCategory.POLICE_STATION,
];

const SAFE_HAVEN_POI_CATEGORIES: FacilityCategory[] = [
  FacilityCategory.PHARMACY,
  FacilityCategory.PETROL_PUMP,
  FacilityCategory.BUSINESS_24_7,
  FacilityCategory.ASSISTANCE_PARTNER,
  FacilityCategory.PUBLIC_TOILET,
];

const SAFE_HAVEN_CATEGORIES: FacilityCategory[] = [
  ...EMERGENCY_CATEGORIES,
  ...SAFE_HAVEN_POI_CATEGORIES,
];

const TRANSIT_CATEGORIES: FacilityCategory[] = [
  FacilityCategory.BUS_STOP,
  FacilityCategory.RAILWAY_STATION,
];

const WORKFORCE_ROLE_MAP: Record<WorkforceContextFilter, AppRoleCode[]> = {
  DRIVER: [AppRoleCode.DRIVER],
  DELIVERY_PARTNER: [AppRoleCode.DELIVERY_PARTNER],
  HEALTHCARE: [
    AppRoleCode.NURSE,
    AppRoleCode.DOCTOR,
    AppRoleCode.HOSPITAL_STAFF,
  ],
  NIGHT_SHIFT_WORKER: [AppRoleCode.NIGHT_SHIFT_WORKER],
};

const ALL_LAYERS: IntelligenceLayerKey[] = [
  'NIGHT_ACTIVITY_HEATMAP',
  'INCIDENT_HEATMAP',
  'LIGHTING_COVERAGE',
  'SAFE_HAVEN_POINTS',
  'EMERGENCY_FACILITIES',
  'ROAD_HAZARD_MARKERS',
  'PUBLIC_TRANSPORT_POINTS',
  'COMMUNITY_REPORTS',
];

@Injectable()
export class NightIntelligenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly osmService: OsmIntelligenceService,
  ) {}

  async getIntelligenceLayers(
    query: QueryIntelligenceLayersDto,
  ): Promise<NightIntelligenceResponse> {
    const now = new Date();
    const bbox = resolveBoundingBox(query);
    const { from, to } = this.resolveTimeRange(query, now);
    const enabledLayers = new Set<IntelligenceLayerKey>(
      query.layers && query.layers.length > 0 ? query.layers : ALL_LAYERS,
    );

    const [osmResult, reports, riskSegments, provenanceRows] =
      await Promise.all([
        this.osmService.getFeaturesInBbox(bbox),
        this.queryFilteredReports(bbox, from, to, query, now),
        this.prisma.aurangabadRiskSegment.findMany(),
        this.prisma.dataProvenanceRecord.findMany({
          where: { active: true },
          orderBy: { code: 'asc' },
        }),
      ]);

    const activityHeatmap = enabledLayers.has('NIGHT_ACTIVITY_HEATMAP')
      ? await this.buildActivityHeatmap(bbox, from, to, query, now)
      : {
          available: false,
          dataState: IntelligenceDataState.UNAVAILABLE,
          liveFootfallAvailable: false as const,
          availabilityReason: 'Layer disabled by active map layer selection.',
          minimumAggregationThreshold: MIN_AGGREGATION_THRESHOLD,
          suppressedCellsCount: 0,
          cells: [],
          source: 'NoctOwl Aggregated Trip Telemetry',
        };

    const incidentHeatmap = enabledLayers.has('INCIDENT_HEATMAP')
      ? await this.buildIncidentHeatmap(
          bbox,
          from,
          to,
          reports,
          riskSegments,
          query,
          now,
        )
      : {
          available: false,
          dataState: IntelligenceDataState.UNAVAILABLE,
          availabilityReason: 'Layer disabled by active map layer selection.',
          minimumAggregationThreshold: MIN_AGGREGATION_THRESHOLD,
          suppressedCellsCount: 0,
          cells: [],
          source: 'NoctOwl Reports & Historical Incidents',
        };

    const lightingSegments = this.extractLightingSegments(bbox, riskSegments);
    const osmStreetlightsCount = osmResult.features.filter(
      (f) => f.category === FacilityCategory.STREETLIGHT,
    ).length;

    const markers = this.buildMarkers({
      bbox,
      osmFeatures: osmResult.features,
      reports,
      riskSegments,
      enabledLayers,
      query,
      now,
    });

    const safetyZones = this.buildSafetyZones({
      bbox,
      osmFeatures: osmResult.features,
      reports,
      riskSegments,
      now,
    });

    const centerLat = (bbox.minLat + bbox.maxLat) / 2;
    const centerLon = (bbox.minLon + bbox.maxLon) / 2;
    const withinPrimaryCityBounds = isWithinSupportedCoverage(
      centerLat,
      centerLon,
    );

    const insufficientCoverageAreas = [
      {
        area: 'Municipal Ward & Zone Crosswalk (CSMC 2019 / 2025-26)',
        reason:
          'Verified ward boundary crosswalks (WR-01..WR-10) are unavailable; ward-level municipal counts cannot be projected onto map polygons.',
        dataState: 'UNAVAILABLE' as const,
      },
      {
        area: 'Live City Crowd / Footfall Sensors',
        reason:
          'No municipal pedestrian/footfall sensor feed exists. Activity heatmap only shows consent-gated NoctOwl trip aggregates above k >= 5.',
        dataState: 'UNAVAILABLE' as const,
      },
      {
        area: 'Municipal Streetlight Pole GPS',
        reason:
          'CSMC D24 streetlight totals lack verified GPS coordinates; lighting coverage uses corridor attributes and available OSM street_lamp tags.',
        dataState: 'UNAVAILABLE' as const,
      },
    ];
    if (!withinPrimaryCityBounds) {
      insufficientCoverageAreas.unshift({
        area: 'Outside Chhatrapati Sambhajinagar Corridor Baseline',
        reason:
          'Viewport lies outside local Chhatrapati Sambhajinagar corridor/black-spot coverage; only OpenStreetMap & community reports apply.',
        dataState: 'UNAVAILABLE' as const,
      });
    }

    const provenance: ProvenanceSummary[] = provenanceRows.map((row) => ({
      code: row.code,
      name: row.name,
      source: row.source,
      license: row.license,
      usageRestrictions: row.usageRestrictions,
      verificationStatus: row.verificationStatus,
      dataState: row.dataState,
      coordinatePrecision: row.coordinatePrecision,
      confidence: row.confidence,
      limitations: row.limitations,
      refreshPolicy: row.refreshPolicy,
      lastUpdatedAt: row.lastUpdatedAt ? row.lastUpdatedAt.toISOString() : null,
    }));

    return {
      bbox,
      epistemicBanner: {
        missingDataNotice:
          'Insufficient or missing data does not indicate that an area is safe or dangerous.',
        densitySafetyNotice:
          'High activity density does not automatically mean safe, and low activity does not automatically mean dangerous.',
        liveCrowdNotice:
          'Live municipal crowd counts are unavailable. Night activity reflects aggregated NoctOwl trip telemetry (k >= 5 distinct users) only.',
      },
      coverage: {
        withinPrimaryCityBounds,
        cityName: withinPrimaryCityBounds
          ? 'Chhatrapati Sambhajinagar'
          : 'Outside Primary Corridor Coverage',
        insufficientCoverageAreas,
      },
      freshness: {
        generatedAt: now.toISOString(),
        osmCacheStatus: osmResult.cacheStatus,
        osmLastSyncedAt: osmResult.lastSyncedAt,
      },
      layers: {
        nightActivityHeatmap: activityHeatmap,
        incidentHeatmap,
        lightingCoverage: {
          available:
            enabledLayers.has('LIGHTING_COVERAGE') &&
            (lightingSegments.length > 0 || osmStreetlightsCount > 0),
          dataState:
            lightingSegments.length > 0 || osmStreetlightsCount > 0
              ? IntelligenceDataState.ESTIMATED
              : IntelligenceDataState.UNAVAILABLE,
          proxyNotice:
            'Infrastructure proxy from corridor lighting tags and OSM street_lamp nodes; municipal pole-level streetlight GIS is unavailable.',
          segments: enabledLayers.has('LIGHTING_COVERAGE')
            ? lightingSegments
            : [],
          osmStreetlightsCount: enabledLayers.has('LIGHTING_COVERAGE')
            ? osmStreetlightsCount
            : 0,
          municipalStreetlightGpsAvailable: false,
          source:
            'NoctOwl Corridor Lighting Seed + OpenStreetMap (Infrastructure Proxy)',
        },
        safetyZones,
      },
      markers,
      provenance,
    };
  }

  async getSafeHavens(query: QuerySafeHavensDto): Promise<SafeHavensResponse> {
    const now = new Date();
    const radiusMeters = query.radiusMeters ?? DEFAULT_RADIUS_METERS;
    const bbox = resolveBoundingBox({
      lat: query.lat,
      lon: query.lon,
      radiusMeters,
    });
    const osmResult = await this.osmService.getFeaturesInBbox(bbox);

    const requestedCats = new Set<FacilityCategory>(
      query.categories && query.categories.length > 0
        ? query.categories
        : SAFE_HAVEN_CATEGORIES,
    );

    const havens: SafeHavenItem[] = [];
    for (const feature of osmResult.features) {
      if (!SAFE_HAVEN_CATEGORIES.includes(feature.category)) continue;
      if (!requestedCats.has(feature.category)) continue;

      const distanceMeters = haversineMeters(
        query.lat,
        query.lon,
        feature.lat,
        feature.lon,
      );
      if (distanceMeters > radiusMeters) continue;

      const isOpenNow = evaluateOpeningHours(feature.openingHours, now);
      if (query.openNowOnly && isOpenNow !== true) continue;

      const { address, phone } = this.extractTagDetails(feature.rawTags);
      havens.push({
        id: feature.id,
        name: feature.name,
        category: feature.category,
        lat: feature.lat,
        lon: feature.lon,
        distanceMeters,
        verificationStatus: feature.verificationStatus,
        dataState: feature.dataState,
        openingHours: feature.openingHours,
        isOpenNow,
        isAssistancePartner: feature.isAssistancePartner,
        emergencyHelpDisclaimer: feature.isAssistancePartner
          ? 'Verified NoctOwl Assistance Partner with active support agreement.'
          : 'Public/commercial POI from OpenStreetMap; has NOT agreed to provide NoctOwl emergency assistance.',
        source: feature.source,
        license: feature.license,
        lastUpdatedAt: feature.collectedAt.toISOString(),
        confidence: feature.confidence,
        coordinatePrecision: feature.coordinatePrecision,
        ...(address ? { address } : {}),
        ...(phone ? { phone } : {}),
      });
    }

    havens.sort((a, b) => a.distanceMeters - b.distanceMeters);

    return {
      origin: { lat: query.lat, lon: query.lon },
      radiusMeters,
      partnerDisclaimer:
        'Commercial POIs (pharmacies, fuel pumps, 24/7 businesses) are shown for navigation context only and are not emergency assistance partners unless explicitly badged.',
      freshness: {
        generatedAt: now.toISOString(),
        osmCacheStatus: osmResult.cacheStatus,
      },
      havens: havens.slice(0, 60),
    };
  }

  async getInsights(
    query: QueryIntelligenceLayersDto,
  ): Promise<NightIntelligenceInsightsResponse> {
    const now = new Date();
    const bbox = resolveBoundingBox(query);
    const { from, to } = this.resolveTimeRange(query, now);

    const [reports, osmResult, riskSegments, tripLocations] = await Promise.all(
      [
        this.queryFilteredReports(bbox, from, to, query, now),
        this.osmService.getFeaturesInBbox(bbox),
        this.prisma.aurangabadRiskSegment.findMany(),
        this.queryTripLocationsForAggregation(bbox, from, to, query),
      ],
    );

    // 1. Top reported grid cells (aggregated, excludes DISPUTED/REJECTED/EXPIRED, no userId)
    const nonDisputedReports = reports.filter(
      (r) => r.moderationStatus !== ReportModerationStatus.DISPUTED,
    );
    const cellGroups = new Map<
      string,
      {
        count: number;
        categories: Map<ReportCategory, number>;
        verified: number;
      }
    >();
    for (const r of nonDisputedReports) {
      const entry = cellGroups.get(r.gridCellId) ?? {
        count: 0,
        categories: new Map<ReportCategory, number>(),
        verified: 0,
      };
      entry.count += r.confirmationCount;
      entry.categories.set(
        r.category,
        (entry.categories.get(r.category) ?? 0) + 1,
      );
      if (r.moderationStatus === ReportModerationStatus.VERIFIED) {
        entry.verified += 1;
      }
      cellGroups.set(r.gridCellId, entry);
    }

    const topReportedLocations = Array.from(cellGroups.entries())
      .map(([gridCellId, stats]) => {
        const bounds = gridCellBounds(gridCellId);
        let topCat: ReportCategory = ReportCategory.OTHER;
        let maxCatCount = -1;
        for (const [cat, cnt] of stats.categories.entries()) {
          if (cnt > maxCatCount) {
            maxCatCount = cnt;
            topCat = cat;
          }
        }
        return {
          gridCellId,
          centerLat: bounds.centerLat,
          centerLon: bounds.centerLon,
          reportCount: stats.count,
          topCategory: topCat,
          verificationSummary: `${stats.verified} verified / ${stats.count} total reports`,
        };
      })
      .sort((a, b) => b.reportCount - a.reportCount)
      .slice(0, 6);

    // 2. Activity density by hour (IST) with k >= 5 distinct user threshold
    const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      users: new Set<string>(),
      samples: 0,
    }));
    for (const loc of tripLocations) {
      const istHour = this.getIstHour(loc.timestamp);
      const bucket = hourBuckets[istHour];
      if (bucket) {
        bucket.users.add(loc.trip.userId);
        bucket.samples += 1;
      }
    }
    const activityByHour = hourBuckets.map((b) => {
      const meetsThreshold = b.users.size >= MIN_AGGREGATION_THRESHOLD;
      return {
        hour: b.hour,
        label: `${String(b.hour).padStart(2, '0')}:00`,
        aggregatedTrips: meetsThreshold ? b.users.size : null,
        suppressedForPrivacy: b.users.size > 0 && !meetsThreshold,
        dataState: meetsThreshold
          ? IntelligenceDataState.AGGREGATED
          : IntelligenceDataState.UNAVAILABLE,
      };
    });

    // 3. Incident trends by category (excludes DISPUTED)
    const trendMap = new Map<
      ReportCategory,
      { count: number; verified: number; unverified: number }
    >();
    for (const r of nonDisputedReports) {
      const cur = trendMap.get(r.category) ?? {
        count: 0,
        verified: 0,
        unverified: 0,
      };
      cur.count += r.confirmationCount;
      if (r.moderationStatus === ReportModerationStatus.VERIFIED) {
        cur.verified += 1;
      } else {
        cur.unverified += 1;
      }
      trendMap.set(r.category, cur);
    }
    const incidentTrendsByCategory = Array.from(trendMap.entries())
      .map(([category, vals]) => ({
        category,
        count: vals.count,
        verifiedCount: vals.verified,
        unverifiedCount: vals.unverified,
        dataState: IntelligenceDataState.REPORTED,
      }))
      .sort((a, b) => b.count - a.count);

    // 4. Infrastructure coverage
    const infraCounts = new Map<FacilityCategory, number>();
    for (const f of osmResult.features) {
      if (
        query.infrastructureCategories &&
        query.infrastructureCategories.length > 0 &&
        !query.infrastructureCategories.includes(f.category)
      ) {
        continue;
      }
      infraCounts.set(f.category, (infraCounts.get(f.category) ?? 0) + 1);
    }
    const infrastructureCoverage = Array.from(infraCounts.entries())
      .map(([category, verifiedCount]) => ({
        category,
        verifiedCount,
        dataState: IntelligenceDataState.HISTORICAL,
        source: 'OpenStreetMap Overpass API (ODbL-1.0)',
        limitation:
          category === FacilityCategory.STREETLIGHT
            ? 'Volunteer OSM street_lamp nodes only; incomplete compared to municipal inventory.'
            : 'Community-mapped OSM inventory; verify opening hours on arrival.',
      }))
      .sort((a, b) => b.verifiedCount - a.verifiedCount);

    // 5. Top recurring hazards (segments + community clusters)
    const topRecurringHazards = this.extractRecurringHazards(
      bbox,
      riskSegments,
      topReportedLocations,
    );

    // 6. Historical comparison (compare current window vs equal prior window)
    const windowMs = Math.max(60 * 60 * 1000, to.getTime() - from.getTime());
    const prevFrom = new Date(from.getTime() - windowMs);
    const prevTo = from;
    const prevCount = await this.prisma.communityReport.count({
      where: {
        deletedAt: null,
        moderationStatus: {
          notIn: [
            ReportModerationStatus.REJECTED,
            ReportModerationStatus.EXPIRED,
            ReportModerationStatus.DISPUTED,
          ],
        },
        occurredAt: { gte: prevFrom, lt: prevTo },
        lat: { gte: bbox.minLat, lte: bbox.maxLat },
        lon: { gte: bbox.minLon, lte: bbox.maxLon },
        ...(query.incidentCategories && query.incidentCategories.length > 0
          ? { category: { in: query.incidentCategories } }
          : {}),
      },
    });
    const currentCount = nonDisputedReports.length;
    const hasHistoricalBaseline = prevCount > 0;
    const deltaPercent = hasHistoricalBaseline
      ? Number((((currentCount - prevCount) / prevCount) * 100).toFixed(1))
      : null;

    return {
      generatedAt: now.toISOString(),
      minimumAggregationThreshold: MIN_AGGREGATION_THRESHOLD,
      topReportedLocations,
      activityByHour,
      incidentTrendsByCategory,
      infrastructureCoverage,
      topRecurringHazards,
      insufficientDataAreas: [
        {
          id: 'ward-crosswalk',
          area: 'CSMC 2019 (115 wards) vs 2025-26 (29 wards)',
          gap: 'No verified boundary polygon crosswalk (WR-01..WR-10).',
          impact: 'Ward-level municipal data cannot be rendered as spatial polygons.',
        },
        {
          id: 'live-footfall',
          area: 'City-wide Night Crowd Density',
          gap: 'No live municipal pedestrian or traffic sensor feed.',
          impact: 'Live crowd density is unavailable; only k>=5 NoctOwl trip aggregates are shown.',
        },
        {
          id: 'streetlight-gis',
          area: 'Municipal Streetlight Pole GIS',
          gap: 'CSMC D24 streetlight totals lack verified coordinates.',
          impact: 'Lighting coverage relies on corridor tags and partial OSM street_lamp nodes.',
        },
      ],
      historicalComparison: {
        available: hasHistoricalBaseline,
        currentWindowCount: currentCount,
        previousWindowCount: hasHistoricalBaseline ? prevCount : null,
        deltaPercent,
        note: hasHistoricalBaseline
          ? `Compared ${currentCount} reports in selected window against ${prevCount} in prior equal window.`
          : 'No verified historical community-report baseline exists for the prior comparison window.',
      },
    };
  }

  async getOrganizationAnalytics(
    query: QueryIntelligenceLayersDto,
  ): Promise<{
    privacyNotice: string;
    aggregationThreshold: number;
    insights: NightIntelligenceInsightsResponse;
    workforceCoverageSummary: Array<{
      workforce: WorkforceContextFilter;
      eligibleCells: number;
      suppressedCells: number;
      available: boolean;
    }>;
  }> {
    const insights = await this.getInsights(query);
    const now = new Date();
    const bbox = resolveBoundingBox(query);
    const { from, to } = this.resolveTimeRange(query, now);

    const workforces: WorkforceContextFilter[] = [
      'DRIVER',
      'DELIVERY_PARTNER',
      'HEALTHCARE',
      'NIGHT_SHIFT_WORKER',
    ];

    const workforceCoverageSummary = await Promise.all(
      workforces.map(async (wf) => {
        const heatmap = await this.buildActivityHeatmap(
          bbox,
          from,
          to,
          { ...query, workforceContexts: [wf] },
          now,
        );
        return {
          workforce: wf,
          eligibleCells: heatmap.cells.length,
          suppressedCells: heatmap.suppressedCellsCount,
          available: heatmap.cells.length > 0,
        };
      }),
    );

    return {
      privacyNotice:
        'Organization dashboard exposes strictly aggregated spatial cells (k >= 5 distinct users). Individual workers, trips, and home/hospital histories are never exposed.',
      aggregationThreshold: MIN_AGGREGATION_THRESHOLD,
      insights,
      workforceCoverageSummary,
    };
  }

  private resolveTimeRange(
    query: QueryIntelligenceLayersDto,
    now: Date,
  ): { from: Date; to: Date; preset: TimePresetFilter } {
    const preset: TimePresetFilter = query.timePreset ?? 'LAST_7D';
    if (preset === 'CUSTOM') {
      if (!query.from || !query.to) {
        throw new BadRequestException(
          'Custom date range requires both from and to ISO timestamps.',
        );
      }
      const from = new Date(query.from);
      const to = new Date(query.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
        throw new BadRequestException('Invalid custom date range.');
      }
      return { from, to, preset };
    }

    const hoursByPreset: Record<Exclude<TimePresetFilter, 'CUSTOM'>, number> = {
      LIVE: 1,
      LAST_24H: 24,
      LAST_7D: 24 * 7,
      LAST_30D: 24 * 30,
    };
    const hours = hoursByPreset[preset];
    return {
      from: new Date(now.getTime() - hours * 60 * 60 * 1000),
      to: now,
      preset,
    };
  }

  private async queryFilteredReports(
    bbox: IntelligenceBoundingBox,
    from: Date,
    to: Date,
    query: QueryIntelligenceLayersDto,
    now: Date,
  ): Promise<CommunityReport[]> {
    const rows = await this.prisma.communityReport.findMany({
      where: {
        deletedAt: null,
        expiresAt: { gt: now },
        moderationStatus: {
          notIn: [ReportModerationStatus.REJECTED, ReportModerationStatus.EXPIRED],
        },
        occurredAt: { gte: from, lte: to },
        lat: { gte: bbox.minLat, lte: bbox.maxLat },
        lon: { gte: bbox.minLon, lte: bbox.maxLon },
        ...(query.incidentCategories && query.incidentCategories.length > 0
          ? { category: { in: query.incidentCategories } }
          : {}),
      },
      orderBy: { occurredAt: 'desc' },
      take: 300,
    });

    if (!query.timeOfDay || query.timeOfDay.length === 0) {
      return rows;
    }
    return rows.filter((r) =>
      this.matchesTimeOfDay(r.occurredAt, query.timeOfDay!),
    );
  }

  private async queryTripLocationsForAggregation(
    bbox: IntelligenceBoundingBox,
    from: Date,
    to: Date,
    query: QueryIntelligenceLayersDto,
  ): Promise<Array<{ lat: number; lon: number; timestamp: Date; trip: { userId: string } }>> {
    const roleFilterCodes = (query.workforceContexts ?? []).flatMap(
      (ctx) => WORKFORCE_ROLE_MAP[ctx] ?? [],
    );

    const rows = await this.prisma.tripLocation.findMany({
      where: {
        timestamp: { gte: from, lte: to },
        lat: { gte: bbox.minLat, lte: bbox.maxLat },
        lon: { gte: bbox.minLon, lte: bbox.maxLon },
        trip: {
          status: TripStatus.COMPLETED,
          user: {
            active: true,
            consents: {
              some: {
                consentType: 'PATTERN_ANALYSIS',
                granted: true,
                revokedAt: null,
              },
            },
            ...(roleFilterCodes.length > 0
              ? {
                  OR: [
                    { activeRoleCode: { in: roleFilterCodes } },
                    {
                      userRoles: {
                        some: {
                          isActive: true,
                          role: { code: { in: roleFilterCodes } },
                        },
                      },
                    },
                  ],
                }
              : {}),
          },
        },
      },
      select: {
        lat: true,
        lon: true,
        timestamp: true,
        trip: { select: { userId: true } },
      },
      take: 5000,
    });

    if (!query.timeOfDay || query.timeOfDay.length === 0) {
      return rows;
    }
    return rows.filter((r) =>
      this.matchesTimeOfDay(r.timestamp, query.timeOfDay!),
    );
  }

  private async buildActivityHeatmap(
    bbox: IntelligenceBoundingBox,
    from: Date,
    to: Date,
    query: QueryIntelligenceLayersDto,
    now: Date,
  ): Promise<NightIntelligenceResponse['layers']['nightActivityHeatmap']> {
    const locations = await this.queryTripLocationsForAggregation(
      bbox,
      from,
      to,
      query,
    );

    const cellUsers = new Map<string, Set<string>>();
    const cellCounts = new Map<string, number>();

    for (const loc of locations) {
      const cellId = toGridCellId(loc.lat, loc.lon);
      let users = cellUsers.get(cellId);
      if (!users) {
        users = new Set<string>();
        cellUsers.set(cellId, users);
      }
      users.add(loc.trip.userId);
      cellCounts.set(cellId, (cellCounts.get(cellId) ?? 0) + 1);
    }

    let suppressedCellsCount = 0;
    const rawCells: AggregatedGridCell[] = [];

    for (const [cellId, users] of cellUsers.entries()) {
      if (users.size < MIN_AGGREGATION_THRESHOLD) {
        suppressedCellsCount += 1;
        continue;
      }

      const distinctCount = users.size;
      const densityLevel: AggregatedGridCell['densityLevel'] =
        distinctCount >= 20 ? 'HIGH' : distinctCount >= 10 ? 'MEDIUM' : 'LOW';
      const crowdClassification: AggregatedGridCell['crowdClassification'] =
        distinctCount >= 20
          ? 'CROWDED'
          : distinctCount >= 10
            ? 'MODERATE'
            : 'ISOLATED';

      if (
        query.activityLevels &&
        query.activityLevels.length > 0 &&
        !this.matchesActivityFilter(
          densityLevel,
          crowdClassification,
          query.activityLevels,
        )
      ) {
        continue;
      }

      const bounds = gridCellBounds(cellId);
      rawCells.push({
        cellId,
        centerLat: bounds.centerLat,
        centerLon: bounds.centerLon,
        bounds: bounds.bounds,
        densityLevel,
        crowdClassification,
        aggregatedCount: cellCounts.get(cellId) ?? distinctCount,
        distinctUsersBucket: `${Math.floor(distinctCount / 5) * 5}+`,
        intensity: Number(Math.min(1, distinctCount / 25).toFixed(2)),
        dataState: IntelligenceDataState.AGGREGATED,
        coordinatePrecision: CoordinatePrecision.GRID_CELL_500M,
        source: 'NoctOwl Aggregated Trip Telemetry (k >= 5)',
        lastUpdatedAt: now.toISOString(),
        note: 'Platform trip activity only — not total street footfall. High activity does not imply safe.',
      });
    }

    const available = rawCells.length > 0;
    const availabilityReason = available
      ? `${rawCells.length} 500m grid cell(s) met privacy threshold (k >= ${MIN_AGGREGATION_THRESHOLD} distinct users).`
      : query.timePreset === 'LIVE'
        ? `Live crowd counts are unavailable, and ${suppressedCellsCount} cell(s) had fewer than ${MIN_AGGREGATION_THRESHOLD} distinct NoctOwl users.`
        : `Insufficient aggregated telemetry meeting the k >= ${MIN_AGGREGATION_THRESHOLD} distinct-user privacy threshold (${suppressedCellsCount} low-count cell(s) suppressed).`;

    return {
      available,
      dataState: available
        ? IntelligenceDataState.AGGREGATED
        : IntelligenceDataState.UNAVAILABLE,
      liveFootfallAvailable: false,
      availabilityReason,
      minimumAggregationThreshold: MIN_AGGREGATION_THRESHOLD,
      suppressedCellsCount,
      cells: rawCells,
      source: 'NoctOwl Aggregated Trip Telemetry (k >= 5)',
    };
  }

  private async buildIncidentHeatmap(
    bbox: IntelligenceBoundingBox,
    from: Date,
    to: Date,
    reports: CommunityReport[],
    riskSegments: Array<{
      id: string;
      name: string;
      geometry: unknown;
      riskLevel: number;
      nightRisk: boolean;
      accidentCount: number;
      lighting: string | null;
      createdAt: Date;
    }>,
    query: QueryIntelligenceLayersDto,
    now: Date,
  ): Promise<NightIntelligenceResponse['layers']['incidentHeatmap']> {
    const cellStats = new Map<
      string,
      { count: number; historicalWeight: number; reporters: Set<string> }
    >();

    for (const r of reports) {
      if (r.moderationStatus === ReportModerationStatus.DISPUTED) {
        continue;
      }
      const cellId = r.gridCellId;
      const entry = cellStats.get(cellId) ?? {
        count: 0,
        historicalWeight: 0,
        reporters: new Set<string>(),
      };
      entry.count += r.confirmationCount;
      entry.reporters.add(r.userId);
      cellStats.set(cellId, entry);
    }

    // Add historical black spot / risk segment incident density unless filtered purely to non-accident report types
    const includeHistoricalAccidents =
      !query.incidentCategories ||
      query.incidentCategories.length === 0 ||
      query.incidentCategories.includes(ReportCategory.ROAD_ACCIDENT) ||
      query.incidentCategories.includes(ReportCategory.POOR_LIGHTING);

    if (includeHistoricalAccidents) {
      for (const seg of riskSegments) {
        const pt = this.extractRepresentativePoint(seg.geometry);
        if (!pt || !this.pointInBbox(pt.lat, pt.lon, bbox)) continue;
        const cellId = toGridCellId(pt.lat, pt.lon);
        const entry = cellStats.get(cellId) ?? {
          count: 0,
          historicalWeight: 0,
          reporters: new Set<string>(),
        };
        entry.historicalWeight += Math.max(1, seg.accidentCount);
        cellStats.set(cellId, entry);
      }
    }

    // Also incorporate k-anonymized harsh driving events
    const harshEvents = await this.prisma.harshEvent.findMany({
      where: {
        timestamp: { gte: from, lte: to },
        lat: { gte: bbox.minLat, lte: bbox.maxLat },
        lon: { gte: bbox.minLon, lte: bbox.maxLon },
      },
      select: { lat: true, lon: true, trip: { select: { userId: true } } },
      take: 1000,
    });
    const harshUsersByCell = new Map<string, Set<string>>();
    const harshCountByCell = new Map<string, number>();
    for (const ev of harshEvents) {
      const cid = toGridCellId(ev.lat, ev.lon);
      let s = harshUsersByCell.get(cid);
      if (!s) {
        s = new Set<string>();
        harshUsersByCell.set(cid, s);
      }
      s.add(ev.trip.userId);
      harshCountByCell.set(cid, (harshCountByCell.get(cid) ?? 0) + 1);
    }
    let suppressedHarshCells = 0;
    for (const [cid, users] of harshUsersByCell.entries()) {
      if (users.size >= MIN_AGGREGATION_THRESHOLD) {
        const entry = cellStats.get(cid) ?? {
          count: 0,
          historicalWeight: 0,
          reporters: new Set<string>(),
        };
        entry.count += harshCountByCell.get(cid) ?? 0;
        cellStats.set(cid, entry);
      } else {
        suppressedHarshCells += 1;
      }
    }

    const cells: AggregatedGridCell[] = [];
    for (const [cellId, stats] of cellStats.entries()) {
      const totalWeight = stats.count + stats.historicalWeight;
      if (totalWeight <= 0) continue;
      const bounds = gridCellBounds(cellId);
      const densityLevel: AggregatedGridCell['densityLevel'] =
        totalWeight >= 10 ? 'HIGH' : totalWeight >= 4 ? 'MEDIUM' : 'LOW';
      cells.push({
        cellId,
        centerLat: bounds.centerLat,
        centerLon: bounds.centerLon,
        bounds: bounds.bounds,
        densityLevel,
        crowdClassification:
          totalWeight >= 10
            ? 'CROWDED'
            : totalWeight >= 4
              ? 'MODERATE'
              : 'ISOLATED',
        aggregatedCount: totalWeight,
        distinctUsersBucket:
          stats.historicalWeight > 0 ? 'HISTORICAL+REPORTED' : 'COMMUNITY',
        intensity: Number(Math.min(1, totalWeight / 15).toFixed(2)),
        dataState:
          stats.historicalWeight > 0
            ? IntelligenceDataState.HISTORICAL
            : IntelligenceDataState.REPORTED,
        coordinatePrecision: CoordinatePrecision.GRID_CELL_500M,
        source: 'Community Reports + Historical Black Spots',
        lastUpdatedAt: now.toISOString(),
        note: 'Combines verified historical black-spot counts with community-reported incidents.',
      });
    }

    return {
      available: cells.length > 0,
      dataState:
        cells.length > 0
          ? IntelligenceDataState.AGGREGATED
          : IntelligenceDataState.UNAVAILABLE,
      availabilityReason:
        cells.length > 0
          ? `${cells.length} grid cell(s) with historical or reported incident records.`
          : 'No incident reports or historical black-spot records inside this viewport and time filter.',
      minimumAggregationThreshold: MIN_AGGREGATION_THRESHOLD,
      suppressedCellsCount: suppressedHarshCells,
      cells,
      source: 'NoctOwl Community Reports + Aurangabad Historical Black Spots',
    };
  }

  private buildMarkers(params: {
    bbox: IntelligenceBoundingBox;
    osmFeatures: CachedMapFeature[];
    reports: CommunityReport[];
    riskSegments: Array<{
      id: string;
      name: string;
      geometry: unknown;
      riskLevel: number;
      nightRisk: boolean;
      accidentCount: number;
      lighting: string | null;
      createdAt: Date;
    }>;
    enabledLayers: Set<IntelligenceLayerKey>;
    query: QueryIntelligenceLayersDto;
    now: Date;
  }): IntelligenceMarker[] {
    const markers: IntelligenceMarker[] = [];
    const infraFilter =
      params.query.infrastructureCategories &&
      params.query.infrastructureCategories.length > 0
        ? new Set(params.query.infrastructureCategories)
        : null;

    // 1. OSM & Partner POIs
    for (const f of params.osmFeatures) {
      if (infraFilter && !infraFilter.has(f.category)) continue;

      const isOpenNow = evaluateOpeningHours(f.openingHours, params.now);
      if (params.query.openNowOnly && isOpenNow !== true) continue;

      let layerType: IntelligenceLayerKey | null = null;
      if (EMERGENCY_CATEGORIES.includes(f.category)) {
        if (params.enabledLayers.has('EMERGENCY_FACILITIES')) {
          layerType = 'EMERGENCY_FACILITIES';
        }
      } else if (SAFE_HAVEN_POI_CATEGORIES.includes(f.category)) {
        if (params.enabledLayers.has('SAFE_HAVEN_POINTS')) {
          layerType = 'SAFE_HAVEN_POINTS';
        }
      } else if (
        TRANSIT_CATEGORIES.includes(f.category) &&
        params.enabledLayers.has('PUBLIC_TRANSPORT_POINTS')
      ) {
        layerType = 'PUBLIC_TRANSPORT_POINTS';
      } else if (
        f.category === FacilityCategory.ROAD_HAZARD &&
        params.enabledLayers.has('ROAD_HAZARD_MARKERS')
      ) {
        layerType = 'ROAD_HAZARD_MARKERS';
      } else if (
        f.category === FacilityCategory.STREETLIGHT &&
        params.enabledLayers.has('LIGHTING_COVERAGE')
      ) {
        layerType = 'LIGHTING_COVERAGE';
      }

      if (!layerType) continue;

      const { address, phone } = this.extractTagDetails(f.rawTags);
      markers.push({
        id: f.id,
        name: f.name,
        category: f.category,
        layerType,
        lat: f.lat,
        lon: f.lon,
        coordinatePrecision: f.coordinatePrecision,
        source: f.source,
        license: f.license,
        lastUpdatedAt: f.collectedAt.toISOString(),
        verificationStatus: f.verificationStatus,
        dataState: f.dataState,
        openingHours: f.openingHours,
        isOpenNow,
        isAssistancePartner: f.isAssistancePartner,
        confidence: f.confidence,
        coverageNote:
          f.limitations ||
          'OpenStreetMap POI; verify opening hours on site.',
        ...(address ? { address } : {}),
        ...(phone ? { phone } : {}),
      });
    }

    // 2. Historical Black Spots (Point geometry in AurangabadRiskSegment)
    if (params.enabledLayers.has('ROAD_HAZARD_MARKERS')) {
      for (const seg of params.riskSegments) {
        const geo = seg.geometry as {
          type?: string;
          coordinates?: unknown;
        } | null;
        if (!geo || geo.type !== 'Point' || !Array.isArray(geo.coordinates)) {
          continue;
        }
        const lon = Number(geo.coordinates[0]);
        const lat = Number(geo.coordinates[1]);
        if (!this.pointInBbox(lat, lon, params.bbox)) continue;

        markers.push({
          id: `blackspot:${seg.id}`,
          name: seg.name,
          category: 'ACCIDENT_BLACK_SPOT',
          layerType: 'ROAD_HAZARD_MARKERS',
          lat,
          lon,
          coordinatePrecision: CoordinatePrecision.APPROXIMATE_JUNCTION,
          source: 'Lokmat Times / NoctOwl Chhatrapati Sambhajinagar Seed',
          license: 'Internal / Public Reference',
          lastUpdatedAt: seg.createdAt.toISOString(),
          verificationStatus: VerificationStatus.PARTIAL,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: null,
          isOpenNow: null,
          isAssistancePartner: false,
          confidence: 0.62,
          coverageNote: `Historical accident black spot (${seg.accidentCount} recorded incidents; lighting: ${seg.lighting ?? 'unknown'}). Approximate junction precision.`,
        });
      }
    }

    // 3. Community-Reported Concerns
    if (params.enabledLayers.has('COMMUNITY_REPORTS')) {
      for (const r of params.reports) {
        markers.push({
          id: `report:${r.id}`,
          name: r.category.replace(/_/g, ' '),
          category: r.category,
          layerType: 'COMMUNITY_REPORTS',
          lat: r.lat,
          lon: r.lon,
          coordinatePrecision: r.coordinatePrecision,
          source: r.source,
          license: 'NoctOwl User-Contributed Safety Data',
          lastUpdatedAt: r.updatedAt.toISOString(),
          verificationStatus:
            r.moderationStatus === ReportModerationStatus.VERIFIED
              ? VerificationStatus.VERIFIED
              : r.moderationStatus === ReportModerationStatus.DISPUTED
                ? VerificationStatus.DISPUTED
                : VerificationStatus.UNVERIFIED,
          dataState: IntelligenceDataState.REPORTED,
          openingHours: null,
          isOpenNow: null,
          isAssistancePartner: false,
          confidence:
            r.moderationStatus === ReportModerationStatus.VERIFIED ? 0.85 : 0.45,
          coverageNote:
            r.moderationStatus === ReportModerationStatus.VERIFIED
              ? `Moderator-verified community report (${r.confirmationCount} confirmation(s)).`
              : r.moderationStatus === ReportModerationStatus.DISPUTED
                ? `DISPUTED community report (${r.flagCount} abuse/inaccuracy flag(s)); excluded from heatmaps & insights pending review.`
                : `UNVERIFIED community report (${r.confirmationCount} confirmation(s)). Expires ${r.expiresAt.toISOString().slice(0, 10)}.`,
          description: r.description,
          severity: r.severity,
          moderationStatus: r.moderationStatus,
          confirmationCount: r.confirmationCount,
          imageUrl: r.imageUrl,
        });
      }
    }

    return markers.slice(0, 350);
  }

  private extractLightingSegments(
    bbox: IntelligenceBoundingBox,
    riskSegments: Array<{
      id: string;
      name: string;
      geometry: unknown;
      riskLevel: number;
      nightRisk: boolean;
      lighting: string | null;
      createdAt: Date;
    }>,
  ): LightingSegmentFeature[] {
    const out: LightingSegmentFeature[] = [];
    for (const seg of riskSegments) {
      const geo = seg.geometry as {
        type?: string;
        coordinates?: unknown;
      } | null;
      if (
        !geo ||
        geo.type !== 'LineString' ||
        !Array.isArray(geo.coordinates)
      ) {
        continue;
      }
      const coords = geo.coordinates
        .filter((pair): pair is [number, number] => Array.isArray(pair) && pair.length >= 2)
        .map((pair): [number, number] => [Number(pair[0]), Number(pair[1])]);

      const touchesBbox = coords.some(([lon, lat]) =>
        this.pointInBbox(lat, lon, bbox),
      );
      if (!touchesBbox) continue;

      const lighting =
        seg.lighting === 'good' ||
        seg.lighting === 'poor' ||
        seg.lighting === 'none'
          ? seg.lighting
          : 'unknown';

      out.push({
        id: seg.id,
        name: seg.name,
        coordinates: coords,
        lighting,
        riskLevel: seg.riskLevel,
        nightRisk: seg.nightRisk,
        source: 'NoctOwl Chhatrapati Sambhajinagar Corridor Seed',
        dataState: IntelligenceDataState.ESTIMATED,
        verificationStatus: VerificationStatus.PARTIAL,
        coordinatePrecision: CoordinatePrecision.STREET_SEGMENT,
        lastUpdatedAt: seg.createdAt.toISOString(),
      });
    }
    return out;
  }

  private extractRecurringHazards(
    bbox: IntelligenceBoundingBox,
    riskSegments: Array<{
      id: string;
      name: string;
      geometry: unknown;
      accidentCount: number;
      lighting: string | null;
    }>,
    topLocations: NightIntelligenceInsightsResponse['topReportedLocations'],
  ): NightIntelligenceInsightsResponse['topRecurringHazards'] {
    const hazards: NightIntelligenceInsightsResponse['topRecurringHazards'] = [];
    for (const seg of riskSegments) {
      const pt = this.extractRepresentativePoint(seg.geometry);
      if (!pt || !this.pointInBbox(pt.lat, pt.lon, bbox)) continue;
      hazards.push({
        id: `seg:${seg.id}`,
        name: seg.name,
        kind: 'RISK_SEGMENT',
        count: seg.accidentCount,
        lighting: seg.lighting,
        lat: pt.lat,
        lon: pt.lon,
        verificationStatus: VerificationStatus.PARTIAL,
        source: 'NoctOwl Risk Corridor Seed',
      });
    }
    for (const loc of topLocations.slice(0, 3)) {
      hazards.push({
        id: `cluster:${loc.gridCellId}`,
        name: `Reported ${loc.topCategory.replace(/_/g, ' ')} Cluster`,
        kind: 'COMMUNITY_CLUSTER',
        count: loc.reportCount,
        lighting: null,
        lat: loc.centerLat,
        lon: loc.centerLon,
        verificationStatus: VerificationStatus.UNVERIFIED,
        source: 'Community Reports (Aggregated)',
      });
    }
    return hazards.sort((a, b) => b.count - a.count).slice(0, 8);
  }

  private extractTagDetails(rawTags: unknown): {
    address: string | null;
    phone: string | null;
  } {
    if (!rawTags || typeof rawTags !== 'object' || Array.isArray(rawTags)) {
      return { address: null, phone: null };
    }
    const tags = rawTags as Record<string, unknown>;
    const full = tags['addr:full'];
    if (typeof full === 'string' && full.trim().length > 0) {
      const phone =
        (typeof tags['contact:phone'] === 'string' && tags['contact:phone']) ||
        (typeof tags.phone === 'string' && tags.phone) ||
        null;
      return { address: full.trim(), phone: phone?.trim() || null };
    }
    const parts = [
      tags['addr:housename'],
      tags['addr:housenumber'],
      tags['addr:street'],
      tags['addr:suburb'] ?? tags['addr:neighbourhood'],
      tags['addr:city'],
    ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    const phone =
      (typeof tags['contact:phone'] === 'string' && tags['contact:phone']) ||
      (typeof tags.phone === 'string' && tags.phone) ||
      null;
    return {
      address: parts.length > 0 ? parts.join(', ') : null,
      phone: phone?.trim() || null,
    };
  }

  private extractRepresentativePoint(
    geometry: unknown,
  ): { lat: number; lon: number } | null {
    const geo = geometry as { type?: string; coordinates?: unknown } | null;
    if (!geo) return null;
    if (geo.type === 'Point' && Array.isArray(geo.coordinates)) {
      return {
        lon: Number(geo.coordinates[0]),
        lat: Number(geo.coordinates[1]),
      };
    }
    if (
      geo.type === 'LineString' &&
      Array.isArray(geo.coordinates) &&
      geo.coordinates.length > 0 &&
      Array.isArray(geo.coordinates[0])
    ) {
      const mid =
        geo.coordinates[Math.floor(geo.coordinates.length / 2)] as number[];
      return { lon: Number(mid[0]), lat: Number(mid[1]) };
    }
    return null;
  }

  private pointInBbox(
    lat: number,
    lon: number,
    bbox: IntelligenceBoundingBox,
  ): boolean {
    return (
      lat >= bbox.minLat &&
      lat <= bbox.maxLat &&
      lon >= bbox.minLon &&
      lon <= bbox.maxLon
    );
  }

  private getIstHour(date: Date): number {
    const ist = new Date(date.getTime() + IST_OFFSET_MS);
    return ist.getUTCHours();
  }

  private buildSafetyZones(params: {
    bbox: IntelligenceBoundingBox;
    osmFeatures: CachedMapFeature[];
    reports: CommunityReport[];
    riskSegments: Array<{
      id: string;
      name: string;
      geometry: unknown;
      riskLevel: number;
      nightRisk: boolean;
      accidentCount: number;
      lighting: string | null;
      createdAt: Date;
    }>;
    now: Date;
  }): SafetyZoneFeature[] {
    const zones: SafetyZoneFeature[] = [];
    const { bbox, osmFeatures, reports, riskSegments, now } = params;

    const addIfSpaced = (
      candidate: SafetyZoneFeature,
      minSpacingMeters: number,
    ): boolean => {
      const tooClose = zones.some(
        (z) =>
          z.zoneLevel === candidate.zoneLevel &&
          haversineMeters(z.lat, z.lon, candidate.lat, candidate.lon) <
            minSpacingMeters,
      );
      if (tooClose) return false;
      zones.push(candidate);
      return true;
    };

    const normalizeLighting = (
      val: string | null | undefined,
    ): 'good' | 'poor' | 'none' | 'unknown' => {
      if (val === 'good' || val === 'poor' || val === 'none') return val;
      return 'unknown';
    };

    // 1. Seeded Risk Corridors & Black Spots -> Circular High / Moderate Risk Zones
    for (const seg of riskSegments) {
      const geo = seg.geometry as {
        type?: string;
        coordinates?: unknown;
      } | null;
      if (!geo || !Array.isArray(geo.coordinates)) continue;

      const isHigh = seg.riskLevel >= 4;
      const zoneLevel = isHigh ? 'HIGH_RISK' : 'MODERATE_RISK';
      const lightingStatus = normalizeLighting(seg.lighting);

      if (geo.type === 'Point') {
        const lon = Number(geo.coordinates[0]);
        const lat = Number(geo.coordinates[1]);
        if (!this.pointInBbox(lat, lon, bbox)) continue;
        addIfSpaced(
          {
            id: `zone:blackspot:${seg.id}`,
            name: seg.name,
            zoneLevel,
            lat,
            lon,
            radiusMeters: isHigh ? 260 : 220,
            severity: seg.riskLevel >= 5 ? 'CRITICAL' : isHigh ? 'HIGH' : 'MODERATE',
            source: 'Aurangabad Risk & Black Spot Baseline',
            verificationStatus: VerificationStatus.PARTIAL,
            dataState: IntelligenceDataState.HISTORICAL,
            coordinatePrecision: CoordinatePrecision.APPROXIMATE_JUNCTION,
            lastUpdatedAt: seg.createdAt.toISOString(),
            explanation: `Historical incident zone (${seg.accidentCount} recorded incidents; lighting: ${lightingStatus}). Approximate junction radius.`,
            lightingStatus,
            accidentCount: seg.accidentCount,
          },
          220,
        );
      } else if (geo.type === 'LineString') {
        const coords = geo.coordinates
          .filter(
            (pair): pair is [number, number] =>
              Array.isArray(pair) && pair.length >= 2,
          )
          .map((pair): [number, number] => [Number(pair[0]), Number(pair[1])]);

        const inBoxPoints = coords.filter(([lon, lat]) =>
          this.pointInBbox(lat, lon, bbox),
        );
        if (inBoxPoints.length === 0) continue;

        inBoxPoints.forEach(([lon, lat], idx) => {
          addIfSpaced(
            {
              id: `zone:corridor:${seg.id}:${idx}`,
              name: seg.name,
              zoneLevel,
              lat,
              lon,
              radiusMeters: isHigh ? 280 : 240,
              severity:
                seg.riskLevel >= 5 ? 'CRITICAL' : isHigh ? 'HIGH' : 'MODERATE',
              source: 'NoctOwl Chhatrapati Sambhajinagar Corridor Seed',
              verificationStatus: VerificationStatus.PARTIAL,
              dataState: IntelligenceDataState.HISTORICAL,
              coordinatePrecision: CoordinatePrecision.STREET_SEGMENT,
              lastUpdatedAt: seg.createdAt.toISOString(),
              explanation: `Corridor risk baseline (${seg.accidentCount} recorded incidents; lighting: ${lightingStatus}). Represented as a circular zone over corridor nodes.`,
              lightingStatus,
              accidentCount: seg.accidentCount,
            },
            300,
          );
        });
      }
    }

    // 2. Non-Disputed Community Reports -> Anonymized High / Moderate Zones
    for (const r of reports) {
      if (r.moderationStatus === ReportModerationStatus.DISPUTED) continue;
      const isHigh = r.severity === 'CRITICAL' || r.severity === 'HIGH';
      const categoryLabel = r.category.replace(/_/g, ' ');
      addIfSpaced(
        {
          id: `zone:report:${r.id}`,
          name: `Reported ${categoryLabel}`,
          zoneLevel: isHigh ? 'HIGH_RISK' : 'MODERATE_RISK',
          lat: r.lat,
          lon: r.lon,
          radiusMeters: isHigh ? 220 : 180,
          severity: r.severity === 'MEDIUM' ? 'MODERATE' : r.severity,
          source: r.source,
          verificationStatus:
            r.moderationStatus === ReportModerationStatus.VERIFIED
              ? VerificationStatus.VERIFIED
              : VerificationStatus.UNVERIFIED,
          dataState: IntelligenceDataState.REPORTED,
          coordinatePrecision: r.coordinatePrecision,
          lastUpdatedAt: r.updatedAt.toISOString(),
          explanation: `${r.moderationStatus === ReportModerationStatus.VERIFIED ? 'Verified' : 'Unverified'} community safety report (${r.confirmationCount} confirmation(s)). Reporter details are withheld.`,
          supportingCount: r.confirmationCount,
        },
        180,
      );
    }

    // 3. OSM Road Hazards (construction / lit=no) -> Risk Zones
    for (const f of osmFeatures) {
      if (f.category !== FacilityCategory.ROAD_HAZARD) continue;
      const tags = (f.rawTags ?? {}) as Record<string, unknown>;
      const isUnlit = tags.lit === 'no';
      addIfSpaced(
        {
          id: `zone:hazard:${f.id}`,
          name: f.name,
          zoneLevel: isUnlit ? 'HIGH_RISK' : 'MODERATE_RISK',
          lat: f.lat,
          lon: f.lon,
          radiusMeters: 180,
          severity: isUnlit ? 'HIGH' : 'MODERATE',
          source: f.source,
          verificationStatus: f.verificationStatus,
          dataState: f.dataState,
          coordinatePrecision: f.coordinatePrecision,
          lastUpdatedAt: f.collectedAt.toISOString(),
          explanation:
            f.limitations ||
            'OpenStreetMap road hazard / unlit tag; corridor vigilance advised.',
          lightingStatus: isUnlit ? 'none' : 'unknown',
        },
        200,
      );
    }

    // 4. Positive Safety Indicators (Strictly data-backed by emergency POIs / OSM lit=yes)
    const positiveAnchors = osmFeatures.filter(
      (f) =>
        EMERGENCY_CATEGORIES.includes(f.category) ||
        SAFE_HAVEN_POI_CATEGORIES.includes(f.category) ||
        f.category === FacilityCategory.STREETLIGHT,
    );
    const byCell = new Map<string, CachedMapFeature[]>();
    for (const f of positiveAnchors) {
      const cid = toGridCellId(f.lat, f.lon);
      const list = byCell.get(cid) ?? [];
      list.push(f);
      byCell.set(cid, list);
    }

    for (const [cid, list] of byCell.entries()) {
      const hasEmergencyPresence = list.some(
        (f) =>
          f.category === FacilityCategory.POLICE_STATION ||
          f.category === FacilityCategory.HOSPITAL ||
          f.category === FacilityCategory.STREETLIGHT,
      );
      if (!hasEmergencyPresence || list.length < 3) continue;

      const avgLat =
        list.reduce((acc, item) => acc + item.lat, 0) / list.length;
      const avgLon =
        list.reduce((acc, item) => acc + item.lon, 0) / list.length;

      const overlapsHighRisk = zones.some(
        (z) =>
          z.zoneLevel === 'HIGH_RISK' &&
          haversineMeters(z.lat, z.lon, avgLat, avgLon) < 250,
      );
      if (overlapsHighRisk) continue;

      const emergencyCount = list.filter((f) =>
        EMERGENCY_CATEGORIES.includes(f.category),
      ).length;
      const anchorName = list[0]?.name || 'Emergency & 24/7 Support Cluster';

      addIfSpaced(
        {
          id: `zone:positive:${cid}`,
          name: `Support Cluster (${anchorName})`,
          zoneLevel: 'POSITIVE_INDICATOR',
          lat: Number(avgLat.toFixed(6)),
          lon: Number(avgLon.toFixed(6)),
          radiusMeters: 260,
          severity: 'LOW',
          source: 'OpenStreetMap Verified Facility Cluster',
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.AGGREGATED,
          coordinatePrecision: CoordinatePrecision.GRID_CELL_500M,
          lastUpdatedAt: now.toISOString(),
          explanation: `Positive support indicator backed by ${list.length} OpenStreetMap facilities (${emergencyCount} emergency). Presence of facilities reduces response time but does not guarantee zero risk.`,
          lightingStatus: list.some(
            (f) => f.category === FacilityCategory.STREETLIGHT,
          )
            ? 'good'
            : 'unknown',
          supportingCount: list.length,
        },
        360,
      );
    }

    for (const f of osmFeatures) {
      if (f.category !== FacilityCategory.STREETLIGHT) continue;
      const nearRisk = zones.some(
        (z) =>
          z.zoneLevel === 'HIGH_RISK' &&
          haversineMeters(z.lat, z.lon, f.lat, f.lon) < 240,
      );
      if (nearRisk) continue;
      addIfSpaced(
        {
          id: `zone:lit:${f.id}`,
          name: f.name || 'Lit Corridor Indicator',
          zoneLevel: 'POSITIVE_INDICATOR',
          lat: f.lat,
          lon: f.lon,
          radiusMeters: 170,
          severity: 'LOW',
          source: f.source,
          verificationStatus: f.verificationStatus,
          dataState: f.dataState,
          coordinatePrecision: f.coordinatePrecision,
          lastUpdatedAt: f.collectedAt.toISOString(),
          explanation:
            'OpenStreetMap lit=yes / street_lamp tag indicating mapped lighting.',
          lightingStatus: 'good',
          supportingCount: 1,
        },
        260,
      );
    }

    // 5. Unknown-Data Areas (Missing data != Safe; never label empty coverage safe)
    const minLat = Math.max(bbox.minLat, CHHATRAPATI_SAMBHAJINAGAR_BOUNDS.minLat);
    const maxLat = Math.min(bbox.maxLat, CHHATRAPATI_SAMBHAJINAGAR_BOUNDS.maxLat);
    const minLon = Math.max(bbox.minLon, CHHATRAPATI_SAMBHAJINAGAR_BOUNDS.minLon);
    const maxLon = Math.min(bbox.maxLon, CHHATRAPATI_SAMBHAJINAGAR_BOUNDS.maxLon);

    if (maxLat > minLat && maxLon > minLon) {
      const stepDeg = 0.011;
      let unknownAdded = 0;
      for (
        let lat = minLat + stepDeg * 0.45;
        lat <= maxLat - stepDeg * 0.25 && unknownAdded < 14;
        lat += stepDeg
      ) {
        for (
          let lon = minLon + stepDeg * 0.45;
          lon <= maxLon - stepDeg * 0.25 && unknownAdded < 14;
          lon += stepDeg
        ) {
          const hasNearbyZone = zones.some(
            (z) =>
              z.zoneLevel !== 'UNKNOWN_DATA' &&
              haversineMeters(z.lat, z.lon, lat, lon) < 550,
          );
          if (hasNearbyZone) continue;

          const hasNearbySupport = positiveAnchors.some(
            (p) => haversineMeters(p.lat, p.lon, lat, lon) < 420,
          );
          if (hasNearbySupport) continue;

          if (
            addIfSpaced(
              {
                id: `zone:unknown:${lat.toFixed(4)}:${lon.toFixed(4)}`,
                name: 'Unverified / Sparse Safety Coverage',
                zoneLevel: 'UNKNOWN_DATA',
                lat: Number(lat.toFixed(6)),
                lon: Number(lon.toFixed(6)),
                radiusMeters: 400,
                severity: 'UNKNOWN',
                source: 'NoctOwl Coverage Audit',
                verificationStatus: VerificationStatus.UNVERIFIED,
                dataState: IntelligenceDataState.UNAVAILABLE,
                coordinatePrecision: CoordinatePrecision.GRID_CELL_500M,
                lastUpdatedAt: now.toISOString(),
                explanation:
                  'Insufficient data: no audited corridors, community reports, or dense emergency facilities are verified here yet. Missing data is not safe.',
              },
              850,
            )
          ) {
            unknownAdded += 1;
          }
        }
      }
    }

    return zones;
  }

  private matchesTimeOfDay(date: Date, filters: TimeOfDayFilter[]): boolean {
    const hour = this.getIstHour(date);
    for (const f of filters) {
      if (f === 'EVENING' && hour >= 17 && hour < 22) return true;
      if (f === 'LATE_NIGHT' && (hour >= 22 || hour < 2)) return true;
      if (f === 'EARLY_MORNING' && hour >= 2 && hour < 6) return true;
    }
    return false;
  }

  private matchesActivityFilter(
    density: AggregatedGridCell['densityLevel'],
    crowd: AggregatedGridCell['crowdClassification'],
    filters: ActivityLevelFilter[],
  ): boolean {
    return filters.some((f) => {
      if (f === 'HIGH' || f === 'MEDIUM' || f === 'LOW') {
        return density === f;
      }
      if (f === 'CROWDED') return crowd === 'CROWDED';
      if (f === 'ISOLATED') return crowd === 'ISOLATED';
      return false;
    });
  }
}

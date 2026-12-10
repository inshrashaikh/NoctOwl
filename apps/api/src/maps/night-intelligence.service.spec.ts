import { Test } from '@nestjs/testing';
import {
  CoordinatePrecision,
  FacilityCategory,
  IntelligenceDataState,
  ReportCategory,
  ReportModerationStatus,
  ReportSeverity,
  VerificationStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  MIN_AGGREGATION_THRESHOLD,
  NightIntelligenceService,
} from './night-intelligence.service';
import { evaluateOpeningHours } from './opening-hours.util';
import { OsmIntelligenceService } from './osm-intelligence.service';

describe('NightIntelligenceService', () => {
  let service: NightIntelligenceService;
  let prisma: {
    communityReport: { findMany: jest.Mock; count: jest.Mock };
    aurangabadRiskSegment: { findMany: jest.Mock };
    dataProvenanceRecord: { findMany: jest.Mock };
    tripLocation: { findMany: jest.Mock };
    harshEvent: { findMany: jest.Mock };
  };
  let osmService: { getFeaturesInBbox: jest.Mock };

  beforeEach(async () => {
    prisma = {
      communityReport: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      aurangabadRiskSegment: { findMany: jest.fn().mockResolvedValue([]) },
      dataProvenanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
      tripLocation: { findMany: jest.fn().mockResolvedValue([]) },
      harshEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };
    osmService = {
      getFeaturesInBbox: jest.fn().mockResolvedValue({
        features: [],
        cacheStatus: 'HIT',
        lastSyncedAt: '2026-12-09T00:00:00.000Z',
      }),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        NightIntelligenceService,
        { provide: PrismaService, useValue: prisma },
        { provide: OsmIntelligenceService, useValue: osmService },
      ],
    }).compile();

    service = moduleRef.get(NightIntelligenceService);
  });

  it('enforces k >= 5 distinct-user privacy threshold on activity heatmap and workforce filters', async () => {
    const now = new Date('2026-12-09T18:00:00.000Z'); // 23:30 IST (LATE_NIGHT)
    // Cell A has 5 distinct users -> included
    // Cell B has 3 distinct users -> suppressed
    const cellALocations = ['u1', 'u2', 'u3', 'u4', 'u5'].map((userId) => ({
      lat: 19.876,
      lon: 75.343,
      timestamp: now,
      trip: { userId },
    }));
    const cellBLocations = ['u1', 'u2', 'u3'].map((userId) => ({
      lat: 19.895,
      lon: 75.365,
      timestamp: now,
      trip: { userId },
    }));
    prisma.tripLocation.findMany.mockResolvedValue([
      ...cellALocations,
      ...cellBLocations,
    ]);

    const res = await service.getIntelligenceLayers({
      lat: 19.8762,
      lon: 75.3433,
      timePreset: 'LAST_24H',
      workforceContexts: ['DELIVERY_PARTNER'],
    });

    expect(res.layers.nightActivityHeatmap.liveFootfallAvailable).toBe(false);
    expect(res.layers.nightActivityHeatmap.minimumAggregationThreshold).toBe(
      MIN_AGGREGATION_THRESHOLD,
    );
    expect(res.layers.nightActivityHeatmap.available).toBe(true);
    expect(res.layers.nightActivityHeatmap.cells).toHaveLength(1);
    expect(res.layers.nightActivityHeatmap.suppressedCellsCount).toBe(1);
    expect(
      JSON.stringify(res.layers.nightActivityHeatmap.cells),
    ).not.toContain('u1');
    expect(res.epistemicBanner.densitySafetyNotice).toContain(
      'High activity density does not automatically mean safe',
    );
  });

  it('marks activity heatmap unavailable when no cells meet k >= 5', async () => {
    prisma.tripLocation.findMany.mockResolvedValue([
      {
        lat: 19.876,
        lon: 75.343,
        timestamp: new Date(),
        trip: { userId: 'only-one' },
      },
    ]);

    const res = await service.getIntelligenceLayers({
      lat: 19.8762,
      lon: 75.3433,
      timePreset: 'LIVE',
    });

    expect(res.layers.nightActivityHeatmap.available).toBe(false);
    expect(res.layers.nightActivityHeatmap.dataState).toBe(
      IntelligenceDataState.UNAVAILABLE,
    );
    expect(res.layers.nightActivityHeatmap.suppressedCellsCount).toBe(1);
    expect(res.layers.nightActivityHeatmap.cells).toEqual([]);
  });

  it('builds markers from OSM, black spots, and community reports with openNowOnly verified filter', async () => {
    const now = new Date();
    osmService.getFeaturesInBbox.mockResolvedValue({
      features: [
        {
          id: 'osm-1',
          externalId: 'osm:node:1',
          category: FacilityCategory.HOSPITAL,
          name: 'MGM Hospital',
          lat: 19.88,
          lon: 75.35,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: '24/7',
          isOpen24x7: true,
          isAssistancePartner: false,
          confidence: 0.78,
          limitations: null,
          collectedAt: now,
        },
        {
          id: 'osm-2',
          externalId: 'osm:node:2',
          category: FacilityCategory.PHARMACY,
          name: 'Unverified Hours Pharmacy',
          lat: 19.875,
          lon: 75.342,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: null,
          isOpen24x7: null,
          isAssistancePartner: false,
          confidence: 0.78,
          limitations: null,
          collectedAt: now,
        },
      ],
      cacheStatus: 'FRESH',
      lastSyncedAt: now.toISOString(),
    });

    prisma.aurangabadRiskSegment.findMany.mockResolvedValue([
      {
        id: 'seg-1',
        name: 'Kranti Chowk Corridor',
        geometry: {
          type: 'LineString',
          coordinates: [
            [75.33, 19.87],
            [75.34, 19.876],
          ],
        },
        riskLevel: 4,
        nightRisk: true,
        accidentCount: 6,
        lighting: 'poor',
        createdAt: now,
      },
      {
        id: 'spot-1',
        name: 'Waluj Black Spot',
        geometry: { type: 'Point', coordinates: [75.343, 19.876] },
        riskLevel: 4,
        nightRisk: true,
        accidentCount: 8,
        lighting: 'none',
        createdAt: now,
      },
    ]);

    prisma.communityReport.findMany.mockResolvedValue([
      {
        id: 'rep-1',
        userId: 'u1',
        category: ReportCategory.POOR_LIGHTING,
        severity: ReportSeverity.HIGH,
        description: 'Broken lights near junction',
        lat: 19.877,
        lon: 75.344,
        gridCellId: 'g:4417:16742',
        coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        imageUrl: null,
        consentGranted: true,
        consentVersion: '1.0',
        moderationStatus: ReportModerationStatus.UNVERIFIED,
        confirmationCount: 2,
        flagCount: 0,
        source: 'COMMUNITY_USER_REPORT',
        dataState: IntelligenceDataState.REPORTED,
        occurredAt: now,
        expiresAt: new Date(now.getTime() + 86400000),
        updatedAt: now,
      },
    ]);

    const res = await service.getIntelligenceLayers({
      lat: 19.8762,
      lon: 75.3433,
      openNowOnly: true,
    });

    // Unverified-hours pharmacy excluded when openNowOnly=true
    const names = res.markers.map((m) => m.name);
    expect(names).toContain('MGM Hospital');
    expect(names).not.toContain('Unverified Hours Pharmacy');
    expect(names).toContain('Waluj Black Spot');

    const reportMarker = res.markers.find((m) => m.id === 'report:rep-1');
    expect(reportMarker?.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
    expect(res.layers.lightingCoverage.available).toBe(true);
    expect(res.layers.lightingCoverage.municipalStreetlightGpsAvailable).toBe(
      false,
    );
  });

  it('distinguishes commercial POIs from contracted Assistance Partners in Safe Havens', async () => {
    const now = new Date();
    osmService.getFeaturesInBbox.mockResolvedValue({
      features: [
        {
          id: 'p1',
          category: FacilityCategory.PHARMACY,
          name: 'City Pharmacy',
          lat: 19.8765,
          lon: 75.3435,
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: null,
          isAssistancePartner: false,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          collectedAt: now,
          confidence: 0.78,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        },
        {
          id: 'p2',
          category: FacilityCategory.ASSISTANCE_PARTNER,
          name: 'NoctOwl Safe Hub',
          lat: 19.88,
          lon: 75.35,
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.LIVE,
          openingHours: '24/7',
          isAssistancePartner: true,
          source: 'NoctOwl Partner Registry',
          license: 'Partner Agreement',
          collectedAt: now,
          confidence: 0.95,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        },
      ],
      cacheStatus: 'HIT',
    });

    const result = await service.getSafeHavens({
      lat: 19.8762,
      lon: 75.3433,
      radiusMeters: 3500,
    });

    expect(result.havens).toHaveLength(2);
    expect(result.havens[0].name).toBe('City Pharmacy');
    expect(result.havens[0].isAssistancePartner).toBe(false);
    expect(result.havens[0].isOpenNow).toBeNull();
    expect(result.havens[0].emergencyHelpDisclaimer).toContain('NOT agreed');
    expect(result.havens[1].isAssistancePartner).toBe(true);
    expect(result.havens[1].isOpenNow).toBe(true);
  });

  it('returns honest insights with suppressed low-k hours and unavailable historical comparison when empty', async () => {
    prisma.communityReport.count.mockResolvedValue(0);
    prisma.tripLocation.findMany.mockResolvedValue([
      {
        lat: 19.876,
        lon: 75.343,
        timestamp: new Date('2026-12-09T18:00:00.000Z'), // 23:30 IST
        trip: { userId: 'u1' },
      },
    ]);

    const insights = await service.getInsights({
      lat: 19.8762,
      lon: 75.3433,
      timePreset: 'LAST_7D',
    });

    const hour23 = insights.activityByHour.find((h) => h.hour === 23);
    expect(hour23?.suppressedForPrivacy).toBe(true);
    expect(hour23?.aggregatedTrips).toBeNull();
    expect(insights.historicalComparison.available).toBe(false);
    expect(insights.historicalComparison.deltaPercent).toBeNull();
    expect(insights.insufficientDataAreas.length).toBeGreaterThanOrEqual(3);
  });

  it('evaluates OSM opening_hours accurately without guessing', () => {
    const noonIst = new Date('2026-12-09T06:30:00.000Z'); // 12:00 IST Wed
    const midnightIst = new Date('2026-12-09T18:30:00.000Z'); // 00:00 IST Thu
    expect(evaluateOpeningHours('24/7', midnightIst)).toBe(true);
    expect(evaluateOpeningHours('Mo-Fr 09:00-18:00', noonIst)).toBe(true);
    expect(evaluateOpeningHours('Mo-Fr 09:00-18:00', midnightIst)).toBe(false);
    expect(evaluateOpeningHours('20:00-04:00', midnightIst)).toBe(true);
    expect(evaluateOpeningHours(null, noonIst)).toBeNull();
    expect(evaluateOpeningHours('PH off; Mo-Sa 10:00-20:00', noonIst)).toBeNull();
  });

  it('supports CUSTOM date ranges, timeOfDay filters, activityLevels, transit/hazard markers, and organization analytics', async () => {
    const now = new Date('2026-12-09T18:00:00.000Z'); // 23:30 IST (LATE_NIGHT)
    osmService.getFeaturesInBbox.mockResolvedValue({
      features: [
        {
          id: 'bus-1',
          category: FacilityCategory.BUS_STOP,
          name: 'CBS Bus Stop',
          lat: 19.876,
          lon: 75.343,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: null,
          isAssistancePartner: false,
          confidence: 0.78,
          collectedAt: now,
        },
        {
          id: 'haz-1',
          category: FacilityCategory.ROAD_HAZARD,
          name: 'Flyover Construction',
          lat: 19.877,
          lon: 75.344,
          coordinatePrecision: CoordinatePrecision.APPROXIMATE_JUNCTION,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: null,
          isAssistancePartner: false,
          confidence: 0.78,
          collectedAt: now,
        },
      ],
      cacheStatus: 'HIT',
      lastSyncedAt: now.toISOString(),
    });

    const users = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10'];
    prisma.tripLocation.findMany.mockResolvedValue(
      users.map((userId) => ({
        lat: 19.876,
        lon: 75.343,
        timestamp: now,
        trip: { userId },
      })),
    );
    prisma.communityReport.count.mockResolvedValue(4);

    const res = await service.getIntelligenceLayers({
      minLat: 19.86,
      maxLat: 19.89,
      minLon: 75.32,
      maxLon: 75.36,
      timePreset: 'CUSTOM',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-10T00:00:00.000Z',
      timeOfDay: ['LATE_NIGHT'],
      activityLevels: ['MEDIUM'],
    });
    expect(res.layers.nightActivityHeatmap.cells).toHaveLength(1);
    expect(res.markers.map((m) => m.layerType)).toEqual(
      expect.arrayContaining(['PUBLIC_TRANSPORT_POINTS', 'ROAD_HAZARD_MARKERS']),
    );

    const org = await service.getOrganizationAnalytics({
      lat: 19.8762,
      lon: 75.3433,
      timePreset: 'LAST_30D',
    });
    expect(org.aggregationThreshold).toBe(MIN_AGGREGATION_THRESHOLD);
    expect(org.workforceCoverageSummary).toHaveLength(4);
    expect(org.workforceCoverageSummary.map((w) => w.workforce)).toEqual([
      'DRIVER',
      'DELIVERY_PARTNER',
      'HEALTHCARE',
      'NIGHT_SHIFT_WORKER',
    ]);
    expect(org.insights.historicalComparison.available).toBe(true);
  });

  it('excludes DISPUTED reports from heatmaps and insights while labeling them DISPUTED in markers', async () => {
    const now = new Date();
    prisma.communityReport.findMany.mockResolvedValue([
      {
        id: 'rep-disputed',
        userId: 'u1',
        category: ReportCategory.HARASSMENT,
        severity: ReportSeverity.HIGH,
        description: 'Disputed report flagged 3 times',
        lat: 19.8762,
        lon: 75.3433,
        gridCellId: 'g:4417:16742',
        coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        imageUrl: null,
        consentGranted: true,
        consentVersion: '1.0',
        moderationStatus: ReportModerationStatus.DISPUTED,
        confirmationCount: 1,
        flagCount: 3,
        source: 'COMMUNITY_USER_REPORT',
        dataState: IntelligenceDataState.REPORTED,
        occurredAt: now,
        expiresAt: new Date(now.getTime() + 86400000),
        updatedAt: now,
      },
    ]);

    const layers = await service.getIntelligenceLayers({
      lat: 19.8762,
      lon: 75.3433,
    });
    expect(layers.layers.incidentHeatmap.cells).toHaveLength(0);
    expect(layers.markers).toHaveLength(1);
    expect(layers.markers[0].verificationStatus).toBe(
      VerificationStatus.DISPUTED,
    );
    expect(layers.markers[0].coverageNote).toContain('excluded from heatmaps');

    const insights = await service.getInsights({
      lat: 19.8762,
      lon: 75.3433,
    });
    expect(insights.topReportedLocations).toHaveLength(0);
    expect(insights.incidentTrendsByCategory).toHaveLength(0);
  });

  it('emits circular HIGH_RISK, MODERATE_RISK, POSITIVE_INDICATOR (data-backed), and UNKNOWN_DATA zones', async () => {
    const now = new Date();
    osmService.getFeaturesInBbox.mockResolvedValue({
      features: [
        {
          id: 'hosp-1',
          category: FacilityCategory.HOSPITAL,
          name: 'City Hospital',
          lat: 19.882,
          lon: 75.352,
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: '24/7',
          isAssistancePartner: false,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          collectedAt: now,
          confidence: 0.78,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        },
        {
          id: 'pol-1',
          category: FacilityCategory.POLICE_STATION,
          name: 'CIDCO Chowki',
          lat: 19.8822,
          lon: 75.3522,
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: '24/7',
          isAssistancePartner: false,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          collectedAt: now,
          confidence: 0.78,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        },
        {
          id: 'phar-1',
          category: FacilityCategory.PHARMACY,
          name: '24h Medical',
          lat: 19.8824,
          lon: 75.3524,
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.HISTORICAL,
          openingHours: '24/7',
          isAssistancePartner: false,
          source: 'OpenStreetMap',
          license: 'ODbL-1.0',
          collectedAt: now,
          confidence: 0.78,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        },
      ],
      cacheStatus: 'HIT',
    });

    prisma.aurangabadRiskSegment.findMany.mockResolvedValue([
      {
        id: 'seg-high',
        name: 'CBS Dark Alley',
        geometry: {
          type: 'LineString',
          coordinates: [
            [75.326, 19.8805],
            [75.329, 19.882],
          ],
        },
        riskLevel: 5,
        nightRisk: true,
        accidentCount: 12,
        lighting: 'none',
        createdAt: now,
      },
      {
        id: 'seg-mod',
        name: 'Jalna Road Transition',
        geometry: {
          type: 'Point',
          coordinates: [75.362, 19.874],
        },
        riskLevel: 3,
        nightRisk: true,
        accidentCount: 6,
        lighting: 'good',
        createdAt: now,
      },
    ]);

    const res = await service.getIntelligenceLayers({
      lat: 19.8762,
      lon: 75.3433,
      radiusMeters: 3500,
    });

    const levels = new Set(res.layers.safetyZones.map((z) => z.zoneLevel));
    expect(levels.has('HIGH_RISK')).toBe(true);
    expect(levels.has('MODERATE_RISK')).toBe(true);
    expect(levels.has('POSITIVE_INDICATOR')).toBe(true);
    expect(levels.has('UNKNOWN_DATA')).toBe(true);
    const unknownZone = res.layers.safetyZones.find(
      (z) => z.zoneLevel === 'UNKNOWN_DATA',
    );
    expect(unknownZone?.explanation).toContain('not safe');
  });
});

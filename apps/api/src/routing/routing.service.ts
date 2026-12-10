import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  GatewayTimeoutException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { RequestError, RequestTimeoutError } from '@iwpnd/rip-ts';
import type {
  Leg,
  Trip as ValhallaTrip,
  TurnByTurnRouteRequest,
} from '@iwpnd/valhalla-ts/dist/types';
import {
  booleanIntersects,
  length,
  lineString,
  point,
  pointToLineDistance,
} from '@turf/turf';
import {
  Prisma,
  Profession,
  ReportModerationStatus,
  Trip,
  TripStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CollectiveRouteMemorySummary,
  CollectiveRouteService,
  resolveCollectiveTimeWindow,
} from './collective-route.service';
import { CoverageStatus, evaluateTripCoverage } from './geography.util';
import { decodePolyline } from './polyline.util';

export const VALHALLA_CLIENT = Symbol('VALHALLA_CLIENT');

const ROUTE_CACHE_TTL_MS = 60 * 60 * 1000;

export interface ValhallaClient {
  route(query: TurnByTurnRouteRequest): Promise<ValhallaTrip<Leg>>;
}

export interface TrimmedRouteSummary {
  length: number;
  time: number;
}

export interface TrimmedManeuver {
  instruction: string;
  lengthKm: number;
  timeSeconds: number;
  type: number;
  streetNames?: string[];
  beginShapeIndex?: number;
  endShapeIndex?: number;
}

export interface TrimmedRouteLeg {
  summary: TrimmedRouteSummary;
  shape: string;
  maneuvers?: TrimmedManeuver[];
}

export interface TrimmedRouteData {
  trip: {
    summary: TrimmedRouteSummary;
    legs: TrimmedRouteLeg[];
  };
}

export interface PublicPresenceSummary {
  method: 'INFRASTRUCTURE_PROXY';
  visibilityScore: number;
  lightingSummary: 'GOOD' | 'MIXED' | 'POOR' | 'UNKNOWN';
  safeZonesNearby: number;
  limitation: string;
}

export type { CollectiveRouteMemorySummary } from './collective-route.service';

export interface RouteScoringDetail {
  scoringVersion: string;
  riskScore: number | null;
  dataConfidence: number;
  riskFactors: string[];
  blackSpotsOnRoute: number;
  publicPresence: PublicPresenceSummary;
  collectiveRouteMemory?: CollectiveRouteMemorySummary;
  scoringFactors: {
    accidentRisk: number;
    verifiedHazard: number;
    lightingDeficiency: number;
    isolationEstimate: number;
    userHarshPenalty: number;
    emergencyAccessBonus: number;
  };
}

export type RouteAlternativeKind =
  | 'safety_prioritized'
  | 'balanced'
  | 'shortest';

export interface RouteCalculationResult {
  tripId: string;
  kind?: RouteAlternativeKind;
  label?: string;
  distanceKm: number;
  etaMinutes: number;
  routeSummary: TrimmedRouteSummary;
  legs: TrimmedRouteLeg[];
  cached: boolean;
  recommended?: boolean;
  riskScore?: number | null;
  dataConfidence?: number;
  riskFactors?: string[];
  blackSpotsOnRoute?: number;
  publicPresence?: PublicPresenceSummary;
  collectiveRouteMemory?: CollectiveRouteMemorySummary;
  scoringVersion?: string;
  scoringFactors?: RouteScoringDetail['scoringFactors'];
}

export interface SafeRouteResult {
  tripId: string;
  recommended: RouteCalculationResult;
  shortest: RouteCalculationResult;
  balanced?: RouteCalculationResult;
  alternatives: RouteCalculationResult[];
  coverage: CoverageStatus;
  riskScore: number;
  dataConfidence: number;
  scoringVersion: string;
  riskFactors: string[];
  blackSpotsOnRoute?: number;
  publicPresence: PublicPresenceSummary;
  collectiveRouteMemory?: CollectiveRouteMemorySummary;
  fallback?: boolean;
  reason?: string;
}

export interface EtaResult {
  distanceKm: number;
  etaMinutes: number;
  routeSummary: TrimmedRouteSummary;
}

@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VALHALLA_CLIENT) private readonly valhalla: ValhallaClient,
    @Optional() private readonly collectiveRouteService?: CollectiveRouteService,
  ) {}

  async calculateRoute(
    tripId: string,
    userId: string,
  ): Promise<RouteCalculationResult> {
    const trip = await this.findOwnedTrip(tripId, userId);

    if (
      trip.status !== TripStatus.PLANNED &&
      trip.status !== TripStatus.ACTIVE
    ) {
      throw new BadRequestException(
        'Routes can only be calculated for PLANNED or ACTIVE trips',
      );
    }

    if (
      trip.startLat === null ||
      trip.startLon === null ||
      trip.endLat === null ||
      trip.endLon === null
    ) {
      throw new BadRequestException(
        'Trip must include start and end coordinates',
      );
    }

    const existingCache = await this.prisma.routeCache.findUnique({
      where: { tripId },
    });

    if (
      existingCache &&
      Date.now() - existingCache.updatedAt.getTime() < ROUTE_CACHE_TTL_MS
    ) {
      const cachedData = existingCache.routeData as unknown as TrimmedRouteData;
      this.logger.log(`Serving cached route for trip=${tripId}`);
      return this.formatResult(tripId, cachedData, true);
    }

    const valhallaTrip = await this.fetchValhallaRoute(
      trip.startLat,
      trip.startLon,
      trip.endLat,
      trip.endLon,
    );

    const trimmedRoute = this.trimValhallaTrip(valhallaTrip);

    await this.prisma.routeCache.upsert({
      where: { tripId },
      create: {
        tripId,
        routeData: trimmedRoute as unknown as Prisma.InputJsonValue,
      },
      update: {
        routeData: trimmedRoute as unknown as Prisma.InputJsonValue,
      },
    });

    this.logger.log(`Calculated and cached Valhalla route for trip=${tripId}`);
    return this.formatResult(tripId, trimmedRoute, false);
  }

  async getEta(tripId: string, userId: string): Promise<EtaResult> {
    const route = await this.calculateRoute(tripId, userId);
    return {
      distanceKm: route.distanceKm,
      etaMinutes: route.etaMinutes,
      routeSummary: route.routeSummary,
    };
  }

  async replanRouteFromPosition(
    tripId: string,
    userId: string,
    currentLat: number,
    currentLon: number,
    selectedKind?: RouteAlternativeKind,
  ): Promise<SafeRouteResult> {
    const result = await this.calculateSafeRoute(
      tripId,
      userId,
      { startLat: currentLat, startLon: currentLon },
      { preserveTripOrigin: true },
    );

    const chosen =
      (selectedKind
        ? result.alternatives.find((a) => a.kind === selectedKind)
        : undefined) ?? result.recommended;

    if (chosen && chosen !== result.recommended) {
      await this.selectRouteAlternative(
        tripId,
        userId,
        chosen.legs,
        chosen.routeSummary,
      );
      return {
        ...result,
        recommended: chosen,
      };
    }

    return result;
  }

  async calculateSafeRoute(
    param1: string,
    param2: string,
    routeCoords?: {
      startLat?: number;
      startLon?: number;
      endLat?: number;
      endLon?: number;
    },
    options?: {
      preserveTripOrigin?: boolean;
    },
  ): Promise<SafeRouteResult> {
    let trip = await this.prisma.trip.findUnique({ where: { id: param1 } });
    let tripId = param1;
    let userId = param2;

    if (!trip) {
      trip = await this.prisma.trip.findUnique({ where: { id: param2 } });
      if (trip) {
        tripId = param2;
        userId = param1;
      } else {
        trip = await this.findOwnedTrip(param1, param2);
      }
    }

    trip = await this.findOwnedTrip(tripId, userId);

    const hasStartOverride =
      routeCoords?.startLat !== undefined &&
      routeCoords?.startLon !== undefined;
    const hasEndOverride =
      routeCoords?.endLat !== undefined && routeCoords?.endLon !== undefined;

    if (
      (hasStartOverride && !options?.preserveTripOrigin) ||
      hasEndOverride
    ) {
      trip = await this.prisma.trip.update({
        where: { id: tripId },
        data: {
          ...(hasStartOverride && !options?.preserveTripOrigin
            ? {
                startLat: routeCoords!.startLat,
                startLon: routeCoords!.startLon,
              }
            : {}),
          ...(hasEndOverride
            ? {
                endLat: routeCoords!.endLat,
                endLon: routeCoords!.endLon,
              }
            : {}),
        },
      });
    }

    const originLat = hasStartOverride ? routeCoords!.startLat! : trip.startLat;
    const originLon = hasStartOverride ? routeCoords!.startLon! : trip.startLon;

    if (
      trip.status !== TripStatus.PLANNED &&
      trip.status !== TripStatus.ACTIVE
    ) {
      throw new BadRequestException(
        'Routes can only be calculated for PLANNED or ACTIVE trips',
      );
    }

    if (
      originLat === null ||
      originLon === null ||
      trip.endLat === null ||
      trip.endLon === null
    ) {
      throw new BadRequestException(
        'Trip must include start and end coordinates',
      );
    }

    const coverage = evaluateTripCoverage(
      originLat,
      originLon,
      trip.endLat,
      trip.endLon,
    );

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    const routePrefs =
      ((user as { routePreferences?: Record<string, unknown> } | null)
        ?.routePreferences as Record<string, unknown> | undefined) ?? {};
    const preferWellLit = routePrefs.preferWellLit !== false;
    const preferPublicRoads = routePrefs.preferPublicRoads !== false;
    const womenFocusedSafety = routePrefs.womenFocusedSafety === true;

    let costing = 'auto';
    const costingOptions: Record<string, Record<string, unknown>> = {
      pedestrian: {
        use_lit: preferWellLit ? 0.95 : 0.6,
        alley_factor: preferPublicRoads ? 3.5 : 2.0,
        walking_speed: 4.5,
      },
      bicycle: {
        use_roads: preferPublicRoads ? 0.35 : 0.1,
        avoid_bad_surfaces: 0.8,
        cycling_speed: 12,
        bicycle_type: 'hybrid',
      },
      auto: {
        use_distance: 0.15,
        use_highways: preferPublicRoads ? 0.65 : 0.4,
      },
    };

    const activeRoleCode = (user as { activeRoleCode?: string | null } | null)
      ?.activeRoleCode;
    if (
      user?.profession === Profession.DELIVERY ||
      activeRoleCode === 'DELIVERY_PARTNER'
    ) {
      costing = 'bicycle';
    } else if (
      user?.profession === Profession.WOMEN_SAFETY ||
      womenFocusedSafety
    ) {
      costing = 'pedestrian';
    } else {
      costing = 'auto';
    }

    const recommendedCostingOptions = {
      [costing]: costingOptions[costing] ?? costingOptions.auto,
    };

    const shortestCostingOptions: Record<string, unknown> = {
      [costing]: {
        use_distance: 1.0,
        only_consider_quasi_shortest: true,
      },
    };

    const balancedCostingOptions: Record<string, unknown> = {
      [costing]:
        costing === 'auto'
          ? { use_distance: 0.5, use_highways: 0.45 }
          : costing === 'bicycle'
            ? { use_roads: 0.4, avoid_bad_surfaces: 0.5, cycling_speed: 14 }
            : { use_lit: 0.7, alley_factor: 1.8, walking_speed: 4.8 },
    };

    let trimmedRecommended: TrimmedRouteData;
    let trimmedShortest: TrimmedRouteData;
    let trimmedBalanced: TrimmedRouteData | undefined;
    let isFallback = false;

    try {
      const [recommendedTrip, shortestTrip, balancedTrip] = await Promise.all([
        this.fetchValhallaRoute(
          originLat,
          originLon,
          trip.endLat,
          trip.endLon,
          costing,
          recommendedCostingOptions,
        ),
        this.fetchValhallaRoute(
          originLat,
          originLon,
          trip.endLat,
          trip.endLon,
          costing,
          shortestCostingOptions,
        ),
        this.fetchValhallaRoute(
          originLat,
          originLon,
          trip.endLat,
          trip.endLon,
          costing,
          balancedCostingOptions,
        ).catch(() => null),
      ]);

      trimmedRecommended = this.trimValhallaTrip(recommendedTrip);
      trimmedShortest = this.trimValhallaTrip(shortestTrip);
      if (balancedTrip) {
        const candidateBalanced = this.trimValhallaTrip(balancedTrip);
        const recShape = trimmedRecommended.trip.legs[0]?.shape ?? '';
        const shortShape = trimmedShortest.trip.legs[0]?.shape ?? '';
        const balShape = candidateBalanced.trip.legs[0]?.shape ?? '';
        if (balShape && balShape !== recShape && balShape !== shortShape) {
          trimmedBalanced = candidateBalanced;
        }
      }

      await this.prisma.routeCache.upsert({
        where: { tripId },
        create: {
          tripId,
          routeData: trimmedRecommended as unknown as Prisma.InputJsonValue,
        },
        update: {
          routeData: trimmedRecommended as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Valhalla routing error/timeout during safe route calculation: ${
          error instanceof Error ? error.message : error
        }`,
      );
      const cached = await this.prisma.routeCache.findUnique({
        where: { tripId },
      });
      if (cached?.routeData) {
        const raw = cached.routeData as unknown as {
          trip?: TrimmedRouteData['trip'];
          routeSummary?: TrimmedRouteSummary;
          distanceKm?: number;
          etaMinutes?: number;
          legs?: TrimmedRouteLeg[];
        };
        if (raw.trip) {
          trimmedRecommended = raw as TrimmedRouteData;
          trimmedShortest = raw as TrimmedRouteData;
        } else {
          trimmedRecommended = {
            trip: {
              summary: raw.routeSummary ?? {
                length: raw.distanceKm ?? 0,
                time: (raw.etaMinutes ?? 0) * 60,
              },
              legs: raw.legs ?? [],
            },
          };
          trimmedShortest = trimmedRecommended;
        }
        isFallback = true;
      } else {
        throw new ServiceUnavailableException('Routing unavailable');
      }
    }

    const [recScore, shortScore, balScore] = await Promise.all([
      this.scoreRouteRisk(
        originLat,
        originLon,
        trip.endLat,
        trip.endLon,
        trimmedRecommended,
        userId,
        coverage.supported,
      ),
      this.scoreRouteRisk(
        originLat,
        originLon,
        trip.endLat,
        trip.endLon,
        trimmedShortest,
        userId,
        coverage.supported,
      ),
      trimmedBalanced
        ? this.scoreRouteRisk(
            originLat,
            originLon,
            trip.endLat,
            trip.endLon,
            trimmedBalanced,
            userId,
            coverage.supported,
          )
        : Promise.resolve(null),
    ]);

    const recommendedResult: RouteCalculationResult = {
      ...this.formatResult(tripId, trimmedRecommended, isFallback, true),
      kind: 'safety_prioritized',
      label: 'Safety-Prioritized Route',
      ...recScore,
    };
    const shortestResult: RouteCalculationResult = {
      ...this.formatResult(tripId, trimmedShortest, isFallback, false),
      kind: 'shortest',
      label: 'Shortest Route',
      ...shortScore,
    };
    const balancedResult: RouteCalculationResult | undefined =
      trimmedBalanced && balScore
        ? {
            ...this.formatResult(tripId, trimmedBalanced, isFallback, false),
            kind: 'balanced',
            label: 'Balanced Route',
            ...balScore,
          }
        : undefined;

    const alternatives: RouteCalculationResult[] = [recommendedResult];
    if (balancedResult) {
      alternatives.push(balancedResult);
    }
    const recShape = trimmedRecommended.trip.legs[0]?.shape ?? '';
    const shortShape = trimmedShortest.trip.legs[0]?.shape ?? '';
    if (shortShape !== recShape || alternatives.length === 1) {
      alternatives.push(shortestResult);
    }

    return {
      tripId,
      recommended: recommendedResult,
      shortest: shortestResult,
      ...(balancedResult ? { balanced: balancedResult } : {}),
      alternatives,
      coverage,
      riskScore: recScore.riskScore ?? 0.5,
      dataConfidence: recScore.dataConfidence,
      scoringVersion: recScore.scoringVersion,
      riskFactors: recScore.riskFactors,
      blackSpotsOnRoute: recScore.blackSpotsOnRoute,
      publicPresence: recScore.publicPresence,
      collectiveRouteMemory: recScore.collectiveRouteMemory,
      ...(isFallback ? { fallback: true, reason: 'valhalla_timeout' } : {}),
    };
  }

  private async scoreRouteRisk(
    startLat: number,
    startLon: number,
    endLat: number,
    endLon: number,
    routeData: TrimmedRouteData,
    userId?: string,
    coverageSupported: boolean = true,
  ): Promise<RouteScoringDetail> {
    let scoringVersion = 'v1.0.0';
    try {
      if (this.prisma.scoringConfig?.findFirst) {
        const activeConfig = await this.prisma.scoringConfig.findFirst({
          where: { active: true },
          orderBy: { createdAt: 'desc' },
        });
        if (activeConfig?.version) {
          scoringVersion = activeConfig.version;
        }
      }
    } catch {
      // Fallback to default version
    }

    if (!coverageSupported) {
      return {
        scoringVersion,
        riskScore: null,
        dataConfidence: 0,
        riskFactors: [
          'Coordinates outside Chhatrapati Sambhajinagar coverage area; safety intelligence unavailable.',
        ],
        blackSpotsOnRoute: 0,
        publicPresence: {
          method: 'INFRASTRUCTURE_PROXY',
          visibilityScore: 0,
          lightingSummary: 'UNKNOWN',
          safeZonesNearby: 0,
          limitation:
            'Route is outside initial Chhatrapati Sambhajinagar coverage; local visibility and lighting data unavailable.',
        },
        scoringFactors: {
          accidentRisk: 0,
          verifiedHazard: 0,
          lightingDeficiency: 0,
          isolationEstimate: 0,
          userHarshPenalty: 0,
          emergencyAccessBonus: 0,
        },
      };
    }

    let coordinates: [number, number][] = [];
    for (const leg of routeData.trip.legs) {
      const decoded = decodePolyline(leg.shape);
      if (decoded.length > 0) {
        coordinates.push(...decoded);
      }
    }

    if (coordinates.length < 2) {
      coordinates = [
        [startLon, startLat],
        [endLon, endLat],
      ];
    }

    const routeLine = lineString(coordinates);
    const totalRouteKm = Math.max(
      routeData.trip.summary?.length ?? length(routeLine, { units: 'kilometers' }),
      0.1,
    );

    interface MatchedSegment {
      name: string;
      riskLevel: number;
      lighting: string | null;
      nightRisk: boolean;
      lengthKm: number;
    }

    const intersectingSegments: MatchedSegment[] = [];

    // Attempt PostGIS ST_Intersects if running against PostgreSQL
    let postgisSucceeded = false;
    try {
      if (this.prisma.$queryRaw) {
        const geojson = JSON.stringify(routeLine.geometry);
        const rows = await this.prisma.$queryRaw<
          Array<{
            id: string;
            name: string;
            riskLevel: number;
            lighting: string | null;
            nightRisk: boolean;
            geometry: unknown;
          }>
        >`
          SELECT id, name, "riskLevel", lighting, "nightRisk", geometry
          FROM "AurangabadRiskSegment"
          WHERE ST_Intersects(
            ST_SetSRID(ST_GeomFromGeoJSON(geometry::text), 4326),
            ST_SetSRID(ST_GeomFromGeoJSON(${geojson}), 4326)
          );
        `;
        if (Array.isArray(rows)) {
          postgisSucceeded = true;
          for (const row of rows) {
            let segLengthKm = 0.5;
            try {
              const segGeom =
                typeof row.geometry === 'string'
                  ? JSON.parse(row.geometry)
                  : (row.geometry as { coordinates: [number, number][] });
              if (segGeom?.coordinates && segGeom.coordinates.length >= 2) {
                segLengthKm = length(lineString(segGeom.coordinates), {
                  units: 'kilometers',
                });
              }
            } catch {}
            intersectingSegments.push({
              name: row.name,
              riskLevel: row.riskLevel,
              lighting: row.lighting,
              nightRisk: row.nightRisk,
              lengthKm: segLengthKm,
            });
          }
        }
      }
    } catch {
      // Fall back to in-memory Turf intersection
    }

    if (!postgisSucceeded) {
      try {
        const riskSegments = await this.prisma.aurangabadRiskSegment.findMany();
        for (const seg of riskSegments) {
          const segGeom = seg.geometry as {
            type: string;
            coordinates: [number, number][];
          };
          if (
            segGeom &&
            segGeom.type === 'LineString' &&
            Array.isArray(segGeom.coordinates) &&
            segGeom.coordinates.length >= 2
          ) {
            const segLine = lineString(segGeom.coordinates);
            if (booleanIntersects(routeLine, segLine)) {
              let segLengthKm = 0.5;
              try {
                segLengthKm = length(segLine, { units: 'kilometers' });
              } catch {}
              intersectingSegments.push({
                name: seg.name,
                riskLevel: seg.riskLevel,
                lighting: seg.lighting,
                nightRisk: seg.nightRisk,
                lengthKm: segLengthKm,
              });
            }
          }
        }
      } catch (e) {
        this.logger.warn(`Failed to intersect risk segments: ${e}`);
      }
    }

    let baseRiskScore = 0.05;
    const riskFactors: string[] = [];

    if (intersectingSegments.length > 0) {
      // M20 formula: riskScore = 1 - ∏(1 - segmentRisk_i * lengthWeight_i)
      let product = 1.0;
      const istHour = new Date(Date.now() + 330 * 60 * 1000).getUTCHours();
      const isNightHours = istHour >= 18 || istHour < 6;
      for (const seg of intersectingSegments) {
        const nightBoost = isNightHours && seg.nightRisk ? 0.08 : 0;
        const segmentRisk = Math.min(
          1.0,
          Math.max(0.1, seg.riskLevel / 5.0) + nightBoost,
        );
        const lengthWeight = Math.min(
          1.0,
          Math.max(0.05, seg.lengthKm / totalRouteKm),
        );
        product *= 1.0 - segmentRisk * lengthWeight;
        riskFactors.push(
          `${seg.name} (Risk Level: ${seg.riskLevel}/5, Lighting: ${seg.lighting ?? 'unknown'}, Night Risk: ${seg.nightRisk ? 'Yes' : 'No'}${nightBoost > 0 ? ' · Active night weighting' : ''})`,
        );
      }
      baseRiskScore = Number((1.0 - product).toFixed(3));
    }

    // Step 3: Check black spots (riskLevel >= 3) passing within 200m of route
    let blackSpotsOnRouteCount = 0;
    let blackSpotPenalty = 0;

    try {
      const blackSpots = await this.prisma.aurangabadRiskSegment.findMany({
        where: { riskLevel: { gte: 3 } },
      });

      for (const spot of blackSpots) {
        const geom = spot.geometry as {
          type: string;
          coordinates: any;
        };
        let isNear = false;

        if (geom && geom.type === 'Point' && Array.isArray(geom.coordinates)) {
          const pt = point(geom.coordinates as [number, number]);
          const distance = pointToLineDistance(pt, routeLine, {
            units: 'meters',
          });
          if (distance < 200) {
            isNear = true;
          }
        } else if (
          geom &&
          geom.type === 'LineString' &&
          Array.isArray(geom.coordinates) &&
          geom.coordinates.length >= 2
        ) {
          const segLine = lineString(geom.coordinates as [number, number][]);
          if (booleanIntersects(routeLine, segLine)) {
            isNear = true;
          } else {
            const startPt = point(geom.coordinates[0]);
            const endPt = point(geom.coordinates[geom.coordinates.length - 1]);
            const d1 = pointToLineDistance(startPt, routeLine, {
              units: 'meters',
            });
            const d2 = pointToLineDistance(endPt, routeLine, {
              units: 'meters',
            });
            if (d1 < 200 || d2 < 200) {
              isNear = true;
            }
          }
        }

        if (isNear) {
          blackSpotsOnRouteCount++;
          blackSpotPenalty += spot.riskLevel * 0.05; // 0.15-0.25 per spot
          const factor = `${spot.name} (Black Spot, Risk Level: ${spot.riskLevel}/5)`;
          if (!riskFactors.includes(factor)) {
            riskFactors.push(factor);
          }
        }
      }
    } catch (e) {
      this.logger.warn(`Failed to score black spots near route: ${e}`);
    }

    // Check user's previous harsh events on similar segments (within 500m of route)
    let userHarshPenalty = 0;
    if (userId) {
      try {
        const pastHarshEvents = await this.prisma.harshEvent.findMany({
          where: { trip: { userId } },
          take: 50,
          orderBy: { timestamp: 'desc' },
        });

        let nearbyHarshCount = 0;
        for (const he of pastHarshEvents) {
          const pt = point([he.lon, he.lat]);
          const d = pointToLineDistance(pt, routeLine, { units: 'meters' });
          if (d <= 500) {
            nearbyHarshCount++;
          }
        }

        if (nearbyHarshCount > 0) {
          userHarshPenalty = Math.min(0.2, nearbyHarshCount * 0.04);
          riskFactors.push(
            `User had ${nearbyHarshCount} previous harsh event(s) along this corridor`,
          );
        }
      } catch (err) {
        this.logger.warn(`Failed to inspect user harsh event history: ${err}`);
      }
    }

    // Check time-aware community incident reports (verified weighted higher than unverified)
    let communityHazardPenalty = 0;
    let verifiedCommunityReports = 0;
    let unverifiedCommunityReports = 0;
    try {
      if (this.prisma.communityReport?.findMany) {
        const minLat = Math.min(startLat, endLat) - 0.015;
        const maxLat = Math.max(startLat, endLat) + 0.015;
        const minLon = Math.min(startLon, endLon) - 0.015;
        const maxLon = Math.max(startLon, endLon) + 0.015;
        const reports = await this.prisma.communityReport.findMany({
          where: {
            deletedAt: null,
            expiresAt: { gt: new Date() },
            moderationStatus: {
              in: [
                ReportModerationStatus.VERIFIED,
                ReportModerationStatus.UNVERIFIED,
              ],
            },
            lat: { gte: minLat, lte: maxLat },
            lon: { gte: minLon, lte: maxLon },
          },
          select: {
            lat: true,
            lon: true,
            moderationStatus: true,
          },
          take: 200,
        });

        for (const r of reports) {
          const d = pointToLineDistance(point([r.lon, r.lat]), routeLine, {
            units: 'meters',
          });
          if (d <= 250) {
            if (r.moderationStatus === ReportModerationStatus.VERIFIED) {
              verifiedCommunityReports++;
            } else {
              unverifiedCommunityReports++;
            }
          }
        }
        if (verifiedCommunityReports > 0) {
          communityHazardPenalty += Math.min(
            0.25,
            verifiedCommunityReports * 0.08,
          );
          riskFactors.push(
            `${verifiedCommunityReports} verified community incident report(s) within 250m`,
          );
        }
        if (unverifiedCommunityReports > 0) {
          communityHazardPenalty += Math.min(
            0.08,
            unverifiedCommunityReports * 0.025,
          );
          riskFactors.push(
            `${unverifiedCommunityReports} unverified community report(s) within 250m`,
          );
        }
      }
    } catch {
      // Non-fatal community report lookup
    }

    // Collective Route Memory: time-window-separated, decayed, distinct-contributor (k >= 5)
    let collectiveRouteMemory: CollectiveRouteMemorySummary;
    if (this.collectiveRouteService) {
      collectiveRouteMemory =
        await this.collectiveRouteService.evaluateCorridorMemory(
          coordinates,
          verifiedCommunityReports,
        );
    } else {
      const timeWindow = resolveCollectiveTimeWindow();
      collectiveRouteMemory = {
        available: false,
        minimumThreshold: 5,
        timeWindow,
        distinctUsersBucket: 'SUPPRESSED',
        freshnessWeight: 0,
        staleContributorsReduced: 0,
        verifiedCommunityReports,
        method: 'CONSENTED_COMPLETED_JOURNEYS',
        disclaimer:
          'Community usage reflects opted-in completed journeys in this time window only. Route popularity is NOT proof of safety.',
        note: `Insufficient consented community route evidence for the ${timeWindow.replace('_', ' ')} window (k < 5 privacy threshold). Limited evidence is never treated as safety.`,
      };
    }

    const finalRiskScore = Math.min(
      1.0,
      Number(
        (
          baseRiskScore +
          blackSpotPenalty +
          communityHazardPenalty +
          userHarshPenalty
        ).toFixed(3),
      ),
    );

    let safeZonesNearby = 0;
    if (userId && this.prisma.safeZone?.findMany) {
      try {
        const zones = await this.prisma.safeZone.findMany({
          where: { userId, active: true },
          select: { centerLat: true, centerLon: true },
        });
        for (const z of zones) {
          if (z.centerLat !== null && z.centerLon !== null) {
            const d = pointToLineDistance(
              point([z.centerLon, z.centerLat]),
              routeLine,
              { units: 'meters' },
            );
            if (d <= 500) {
              safeZonesNearby++;
            }
          }
        }
      } catch {
        // Ignore safe zone lookup error
      }
    }

    const streetNames = (routeData.trip.legs ?? [])
      .flatMap((l) => l.maneuvers ?? [])
      .flatMap((m) => m.streetNames ?? []);
    const hasMajorCorridor = streetNames.some((s) =>
      /NH-|SH-|Road|Marg|Highway|Station|Chowk|CIDCO|Jalna/i.test(s),
    );
    const dataConfidence = Number(
      Math.min(
        1,
        (intersectingSegments.length > 0 ? 0.35 + 0.45 : 0.2) +
          (streetNames.length > 0 ? 0.15 : 0) +
          (verifiedCommunityReports > 0 ? 0.05 : 0),
      ).toFixed(2),
    );
    if (intersectingSegments.length === 0 && verifiedCommunityReports === 0) {
      riskFactors.push(
        'Sparse corridor intelligence in database; limited evidence does not indicate zero risk.',
      );
    }
    const lightingDeficiency =
      intersectingSegments.length === 0
        ? 0.5
        : Number(
            (
              intersectingSegments.filter((s) =>
                /poor|none|unlit|dark/i.test(s.lighting ?? ''),
              ).length / intersectingSegments.length
            ).toFixed(2),
          );
    const lightingSummary: PublicPresenceSummary['lightingSummary'] =
      intersectingSegments.length === 0
        ? 'UNKNOWN'
        : lightingDeficiency >= 0.5
          ? 'POOR'
          : lightingDeficiency > 0.15
            ? 'MIXED'
            : 'GOOD';
    const visibilityScore = Number(
      Math.max(
        0.1,
        Math.min(
          1.0,
          0.5 +
            (hasMajorCorridor ? 0.2 : 0) +
            Math.min(0.2, safeZonesNearby * 0.1) -
            lightingDeficiency * 0.3,
        ),
      ).toFixed(2),
    );

    return {
      scoringVersion,
      riskScore: finalRiskScore,
      dataConfidence,
      riskFactors:
        riskFactors.length > 0
          ? riskFactors
          : ['No high-risk segments identified along recommended route'],
      blackSpotsOnRoute: blackSpotsOnRouteCount,
      publicPresence: {
        method: 'INFRASTRUCTURE_PROXY',
        visibilityScore,
        lightingSummary,
        safeZonesNearby,
        limitation:
          'Real-time crowd density is unavailable; visibility is estimated from road class, street-lighting records, and nearby safe zones. Missing data is never treated as zero risk.',
      },
      collectiveRouteMemory,
      scoringFactors: {
        accidentRisk: Number(baseRiskScore.toFixed(3)),
        verifiedHazard: Number(
          (blackSpotPenalty + communityHazardPenalty).toFixed(3),
        ),
        lightingDeficiency,
        isolationEstimate: Number((1 - visibilityScore).toFixed(2)),
        userHarshPenalty: Number(userHarshPenalty.toFixed(3)),
        emergencyAccessBonus: Number(
          Math.min(0.15, safeZonesNearby * 0.05).toFixed(2),
        ),
      },
    };
  }

  async selectRouteAlternative(
    tripId: string,
    userId: string,
    legs: TrimmedRouteLeg[],
    routeSummary: TrimmedRouteSummary,
  ): Promise<{ cached: true; tripId: string }> {
    const trip = await this.findOwnedTrip(tripId, userId);
    if (
      trip.status !== TripStatus.PLANNED &&
      trip.status !== TripStatus.ACTIVE
    ) {
      throw new BadRequestException(
        'Selected route can only be updated for PLANNED or ACTIVE trips',
      );
    }

    const trimmedRoute: TrimmedRouteData = {
      trip: {
        summary: routeSummary,
        legs,
      },
    };

    await this.prisma.routeCache.upsert({
      where: { tripId },
      create: {
        tripId,
        routeData: trimmedRoute as unknown as Prisma.InputJsonValue,
      },
      update: {
        routeData: trimmedRoute as unknown as Prisma.InputJsonValue,
      },
    });

    return { cached: true, tripId };
  }

  private async findOwnedTrip(tripId: string, userId: string): Promise<Trip> {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    if (trip.userId !== userId) {
      this.logger.warn(
        `Unauthorized routing access by user=${userId} for trip=${tripId}`,
      );
      throw new ForbiddenException('You do not have access to this trip');
    }

    return trip;
  }

  private async fetchValhallaRoute(
    startLat: number,
    startLon: number,
    endLat: number,
    endLon: number,
    costing: string = 'auto',
    costingOptions?: Record<string, unknown>,
  ): Promise<ValhallaTrip<Leg>> {
    try {
      const result = await this.valhalla.route({
        locations: [
          { lat: startLat, lon: startLon },
          { lat: endLat, lon: endLon },
        ],
        costing: costing as any,
        directions_type: 'instructions' as any,
        directions_options: { units: 'kilometers', language: 'en-US' } as any,
        ...(costingOptions ? { costing_options: costingOptions as any } : {}),
      });

      if (!result || !result.summary) {
        throw new UnprocessableEntityException('No route found');
      }

      return result;
    } catch (error: unknown) {
      if (error instanceof UnprocessableEntityException) {
        throw error;
      }

      if (this.isTimeoutError(error)) {
        this.logger.error('Valhalla routing request timed out');
        throw new GatewayTimeoutException('Routing service timed out');
      }

      if (this.isNoRouteError(error)) {
        this.logger.warn('Valhalla could not find a route for coordinates');
        throw new UnprocessableEntityException(
          'No valid route found between the specified coordinates',
        );
      }

      this.logger.error(
        `Valhalla routing error: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
      throw new BadGatewayException('Routing service unavailable');
    }
  }

  private isTimeoutError(error: unknown): boolean {
    if (error instanceof RequestTimeoutError) {
      return true;
    }
    if (error instanceof Error) {
      const code = (error as Error & { code?: string }).code;
      if (
        code === 'ETIMEDOUT' ||
        code === 'UND_ERR_CONNECT_TIMEOUT' ||
        error.name === 'AbortError'
      ) {
        return true;
      }
      return /timeout|timed out/i.test(error.message);
    }
    return false;
  }

  private isNoRouteError(error: unknown): boolean {
    if (error instanceof RequestError) {
      if (error.status === 400 || error.status === 404 || error.status === 422) {
        return true;
      }
      const bodyStr = error.body ? JSON.stringify(error.body) : '';
      return /no route|no path|failed to find/i.test(bodyStr);
    }
    if (error instanceof Error) {
      return /no route|no path|failed to find/i.test(error.message);
    }
    return false;
  }

  private trimValhallaTrip(valhallaTrip: ValhallaTrip<Leg>): TrimmedRouteData {
    return {
      trip: {
        summary: {
          length: valhallaTrip.summary.length,
          time: valhallaTrip.summary.time,
        },
        legs: (valhallaTrip.legs ?? []).map((leg) => {
          const rawManeuvers = (
            leg as unknown as {
              maneuvers?: Array<{
                instruction?: string;
                length?: number;
                time?: number;
                type?: number;
                street_names?: string[];
                begin_shape_index?: number;
                end_shape_index?: number;
              }>;
            }
          ).maneuvers;

          return {
            summary: {
              length: leg.summary.length,
              time: leg.summary.time,
            },
            shape: leg.shape,
            ...(Array.isArray(rawManeuvers) && rawManeuvers.length > 0
              ? {
                  maneuvers: rawManeuvers.map((m) => ({
                    instruction: m.instruction ?? '',
                    lengthKm: Number((m.length ?? 0).toFixed(3)),
                    timeSeconds: Math.round(m.time ?? 0),
                    type: m.type ?? 0,
                    ...(m.street_names ? { streetNames: m.street_names } : {}),
                    ...(m.begin_shape_index !== undefined
                      ? { beginShapeIndex: m.begin_shape_index }
                      : {}),
                    ...(m.end_shape_index !== undefined
                      ? { endShapeIndex: m.end_shape_index }
                      : {}),
                  })),
                }
              : {}),
          };
        }),
      },
    };
  }

  private formatResult(
    tripId: string,
    data: TrimmedRouteData,
    cached: boolean,
    recommended?: boolean,
  ): RouteCalculationResult {
    const distanceKm = Number(data.trip.summary.length.toFixed(2));
    const etaMinutes = Math.max(1, Math.round(data.trip.summary.time / 60));

    return {
      tripId,
      distanceKm,
      etaMinutes,
      routeSummary: data.trip.summary,
      legs: data.trip.legs,
      cached,
      ...(recommended !== undefined ? { recommended } : {}),
    };
  }
}

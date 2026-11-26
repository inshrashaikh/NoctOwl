import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  GatewayTimeoutException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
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
import { Prisma, Profession, Trip, TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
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

export interface TrimmedRouteLeg {
  summary: TrimmedRouteSummary;
  shape: string;
}

export interface TrimmedRouteData {
  trip: {
    summary: TrimmedRouteSummary;
    legs: TrimmedRouteLeg[];
  };
}

export interface RouteCalculationResult {
  tripId: string;
  distanceKm: number;
  etaMinutes: number;
  routeSummary: TrimmedRouteSummary;
  legs: TrimmedRouteLeg[];
  cached: boolean;
  recommended?: boolean;
}

export interface SafeRouteResult {
  tripId: string;
  recommended: RouteCalculationResult;
  shortest: RouteCalculationResult;
  riskScore: number;
  riskFactors: string[];
  blackSpotsOnRoute?: number;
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

    const trimmedRoute: TrimmedRouteData = {
      trip: {
        summary: {
          length: valhallaTrip.summary.length,
          time: valhallaTrip.summary.time,
        },
        legs: (valhallaTrip.legs ?? []).map((leg) => ({
          summary: {
            length: leg.summary.length,
            time: leg.summary.time,
          },
          shape: leg.shape,
        })),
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

  async calculateSafeRoute(
    param1: string,
    param2: string,
    destinationCoords?: { endLat?: number; endLon?: number },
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

    if (
      destinationCoords?.endLat !== undefined &&
      destinationCoords?.endLon !== undefined
    ) {
      trip = await this.prisma.trip.update({
        where: { id: tripId },
        data: {
          endLat: destinationCoords.endLat,
          endLon: destinationCoords.endLon,
        },
      });
    }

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

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    let costing = 'auto';
    const costingOptions: Record<string, Record<string, unknown>> = {
      pedestrian: {
        use_lit: 0.9, // strongly prefer lit streets / avoid unlit
        alley_factor: 3.0, // penalize alleys at night
        walking_speed: 4.5, // slower at night (default 5.1)
      },
      bicycle: {
        use_roads: 0.1, // strongly prefer bike paths/avoid main roads
        avoid_bad_surfaces: 0.8, // avoid poor surfaces
        cycling_speed: 12, // slower at night
        bicycle_type: 'hybrid',
      },
      auto: {
        use_distance: 0.3, // favor time/safety over pure shortest
      },
    };

    if (user?.profession === Profession.DELIVERY) {
      costing = 'bicycle';
    } else if (user?.profession === Profession.WOMEN_SAFETY) {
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

    let trimmedRecommended: TrimmedRouteData;
    let trimmedShortest: TrimmedRouteData;
    let isFallback = false;

    try {
      const [recommendedTrip, shortestTrip] = await Promise.all([
        this.fetchValhallaRoute(
          trip.startLat,
          trip.startLon,
          trip.endLat,
          trip.endLon,
          costing,
          recommendedCostingOptions,
        ),
        this.fetchValhallaRoute(
          trip.startLat,
          trip.startLon,
          trip.endLat,
          trip.endLon,
          costing,
          shortestCostingOptions,
        ),
      ]);

      trimmedRecommended = {
        trip: {
          summary: {
            length: recommendedTrip.summary.length,
            time: recommendedTrip.summary.time,
          },
          legs: (recommendedTrip.legs ?? []).map((leg) => ({
            summary: {
              length: leg.summary.length,
              time: leg.summary.time,
            },
            shape: leg.shape,
          })),
        },
      };

      trimmedShortest = {
        trip: {
          summary: {
            length: shortestTrip.summary.length,
            time: shortestTrip.summary.time,
          },
          legs: (shortestTrip.legs ?? []).map((leg) => ({
            summary: {
              length: leg.summary.length,
              time: leg.summary.time,
            },
            shape: leg.shape,
          })),
        },
      };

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

    const riskAssessment = await this.scoreRouteRisk(
      trip.startLat,
      trip.startLon,
      trip.endLat,
      trip.endLon,
      trimmedRecommended,
      userId,
    );

    return {
      tripId,
      recommended: this.formatResult(
        tripId,
        trimmedRecommended,
        isFallback,
        true,
      ),
      shortest: this.formatResult(tripId, trimmedShortest, isFallback, false),
      riskScore: riskAssessment.riskScore,
      riskFactors: riskAssessment.riskFactors,
      blackSpotsOnRoute: riskAssessment.blackSpotsOnRoute,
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
  ): Promise<{
    riskScore: number;
    riskFactors: string[];
    blackSpotsOnRoute: number;
  }> {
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
      for (const seg of intersectingSegments) {
        const segmentRisk = Math.min(1.0, Math.max(0.1, seg.riskLevel / 5.0));
        const lengthWeight = Math.min(
          1.0,
          Math.max(0.05, seg.lengthKm / totalRouteKm),
        );
        product *= 1.0 - segmentRisk * lengthWeight;
        riskFactors.push(
          `${seg.name} (Risk Level: ${seg.riskLevel}/5, Lighting: ${seg.lighting ?? 'unknown'}, Night Risk: ${seg.nightRisk ? 'Yes' : 'No'})`,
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

    const finalRiskScore = Math.min(
      1.0,
      Number((baseRiskScore + blackSpotPenalty + userHarshPenalty).toFixed(3)),
    );

    return {
      riskScore: finalRiskScore,
      riskFactors:
        riskFactors.length > 0
          ? riskFactors
          : ['No high-risk segments identified along recommended route'],
      blackSpotsOnRoute: blackSpotsOnRouteCount,
    };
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

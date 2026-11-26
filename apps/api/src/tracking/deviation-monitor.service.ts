import { Injectable, Logger } from '@nestjs/common';
import { EscalationTrigger } from '@prisma/client';
import { lineString, point, pointToLineDistance } from '@turf/turf';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import { decodePolyline } from '../routing/polyline.util';
import { TrimmedRouteData } from '../routing/routing.service';

export const DEVIATION_THRESHOLD_METERS = 500;
export const CONSECUTIVE_DEVIATIONS_REQUIRED = 3;

export interface DeviationCheckResult {
  distanceMeters: number;
  consecutiveDeviations: number;
  escalated: boolean;
}

@Injectable()
export class DeviationMonitorService {
  private readonly logger = new Logger(DeviationMonitorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly trackingGateway: TrackingGateway,
    private readonly escalationService: GuardianEscalationService,
  ) {}

  async check(
    tripId: string,
    lat: number,
    lon: number,
    userId?: string,
  ): Promise<DeviationCheckResult> {
    const routeCache = await this.prisma.routeCache.findUnique({
      where: { tripId },
    });

    if (!routeCache || !routeCache.routeData) {
      return { distanceMeters: 0, consecutiveDeviations: 0, escalated: false };
    }

    const routeData = routeCache.routeData as unknown as TrimmedRouteData;
    let coords: [number, number][] = [];
    if (routeData.trip?.legs) {
      for (const leg of routeData.trip.legs) {
        const decoded = decodePolyline(leg.shape);
        if (decoded.length > 0) {
          coords.push(...decoded);
        }
      }
    }

    if (coords.length < 2) {
      return { distanceMeters: 0, consecutiveDeviations: 0, escalated: false };
    }

    const pt = point([lon, lat]);
    const line = lineString(coords);
    const distanceKm = pointToLineDistance(pt, line, { units: 'kilometers' });
    const distanceMeters = Math.round(distanceKm * 1000);

    const redisKey = `deviation:${tripId}`;
    try {
      await this.redis.lpush(redisKey, distanceMeters.toString());
      await this.redis.ltrim(redisKey, 0, 4);
    } catch (e) {
      this.logger.warn(`Failed to push deviation to Redis: ${e}`);
    }

    let entries: string[] = [];
    try {
      entries = await this.redis.lrange(redisKey, 0, 4);
    } catch (e) {
      this.logger.warn(`Failed to read deviation history from Redis: ${e}`);
    }

    let escalated = false;
    let consecutiveCount = 0;
    for (const entry of entries) {
      if (parseFloat(entry) > DEVIATION_THRESHOLD_METERS) {
        consecutiveCount++;
      } else {
        break;
      }
    }

    if (consecutiveCount >= CONSECUTIVE_DEVIATIONS_REQUIRED) {
      this.logger.warn(
        `Route deviation detected for trip=${tripId} (distance=${distanceMeters}m, consecutive=${consecutiveCount})`,
      );

      // Check Redis key deviation:triggered:{tripId} — if not set, set with TTL 30min
      const triggerKey = `deviation:triggered:${tripId}`;
      let canTrigger = true;
      try {
        canTrigger = await this.redis.setIfNotExists(triggerKey, '1', 30 * 60);
      } catch (err) {
        this.logger.warn(`Failed to check/set deviation:triggered in Redis: ${err}`);
      }

      if (canTrigger) {
        escalated = true;
        let targetUserId = userId;
        if (!targetUserId) {
          const trip = await this.prisma.trip.findUnique({
            where: { id: tripId },
            select: { userId: true },
          });
          targetUserId = trip?.userId;
        }

        if (targetUserId) {
          try {
            await this.escalationService.escalate(
              targetUserId,
              tripId,
              EscalationTrigger.ROUTE_DEVIATION,
            );
          } catch (err) {
            this.logger.error(`Failed to trigger route deviation escalation: ${err}`);
          }
        }
      } else {
        this.logger.log(
          `Deviation escalation already triggered recently for trip=${tripId}. Deduplicating.`,
        );
      }
    }

    this.trackingGateway.broadcastDeviation(tripId, {
      distanceMeters,
      thresholdMeters: DEVIATION_THRESHOLD_METERS,
      lat,
      lon,
      timestamp: new Date(),
    });

    return {
      distanceMeters,
      consecutiveDeviations: consecutiveCount,
      escalated,
    };
  }

  async checkDeviation(
    tripId: string,
    userId: string,
    lat: number,
    lon: number,
  ): Promise<DeviationCheckResult> {
    return this.check(tripId, lat, lon, userId);
  }
}

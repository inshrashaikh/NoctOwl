import { Injectable, Logger, Optional } from '@nestjs/common';
import { EmergencyEventSource, EscalationTrigger } from '@prisma/client';
import { lineString, point, pointToLineDistance } from '@turf/turf';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import { decodePolyline } from '../routing/polyline.util';
import { TrimmedRouteData } from '../routing/routing.service';
import { EmergencyEventService } from '../safety/emergency-event.service';

export const DEVIATION_THRESHOLD_METERS = 500;
export const CONSECUTIVE_DEVIATIONS_REQUIRED = 3;
export const MAX_DEVIATION_ACCURACY_METERS = 75;

export interface DeviationCheckResult {
  distanceMeters: number;
  consecutiveDeviations: number;
  escalated: boolean;
  emergencyEventId?: string;
  state?: string;
  confirmationDeadlineAt?: string | null;
}

@Injectable()
export class DeviationMonitorService {
  private readonly logger = new Logger(DeviationMonitorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly trackingGateway: TrackingGateway,
    private readonly escalationService: GuardianEscalationService,
    @Optional() private readonly emergencyEventService?: EmergencyEventService,
  ) {}

  async check(
    tripId: string,
    lat: number,
    lon: number,
    userId?: string,
    accuracyMeters?: number,
  ): Promise<DeviationCheckResult> {
    if (
      typeof accuracyMeters === 'number' &&
      Number.isFinite(accuracyMeters) &&
      accuracyMeters > MAX_DEVIATION_ACCURACY_METERS
    ) {
      this.logger.debug(
        `Skipping route deviation evaluation for noisy GPS fix (accuracy=${accuracyMeters}m)`,
      );
      return { distanceMeters: 0, consecutiveDeviations: 0, escalated: false };
    }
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
      if (typeof this.redis.expire === 'function') {
        await this.redis.expire(redisKey, 3600);
      }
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
    let emergencyEventId: string | undefined;
    let emergencyState: string | undefined;
    let confirmationDeadlineAt: string | null | undefined;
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

      // Check Redis key deviation:triggered:{tripId} — if not set, set with TTL 10min
      const triggerKey = `deviation:triggered:${tripId}`;
      let canTrigger = true;
      try {
        canTrigger = await this.redis.setIfNotExists(triggerKey, '1', 10 * 60);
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
          if (this.emergencyEventService) {
            try {
              const ev = await this.emergencyEventService.reportDetectedEvent(
                targetUserId,
                {
                  source: EmergencyEventSource.ROUTE_DEVIATION,
                  tripId,
                  lat,
                  lon,
                  accuracyMeters,
                  confidenceScore: Math.min(
                    1,
                    Number((distanceMeters / 800).toFixed(2)),
                  ),
                  sensorSummary: {
                    distanceMeters,
                    thresholdMeters: DEVIATION_THRESHOLD_METERS,
                    consecutiveDeviations: consecutiveCount,
                  },
                  countdownSeconds: 45,
                },
              );
              emergencyEventId = ev?.id;
              emergencyState = ev?.state;
              confirmationDeadlineAt =
                ev?.confirmationDeadlineAt?.toISOString() ?? null;
            } catch (err) {
              this.logger.error(
                `Failed to create unified route deviation event: ${err}`,
              );
            }
          } else {
            try {
              await this.escalationService.escalate(
                targetUserId,
                tripId,
                EscalationTrigger.ROUTE_DEVIATION,
              );
            } catch (err) {
              this.logger.error(
                `Failed to trigger route deviation escalation: ${err}`,
              );
            }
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
      ...(emergencyEventId ? { emergencyEventId } : {}),
      ...(emergencyState ? { state: emergencyState } : {}),
      ...(confirmationDeadlineAt !== undefined
        ? { confirmationDeadlineAt }
        : {}),
    });

    return {
      distanceMeters,
      consecutiveDeviations: consecutiveCount,
      escalated,
      ...(emergencyEventId ? { emergencyEventId } : {}),
      ...(emergencyState ? { state: emergencyState } : {}),
      ...(confirmationDeadlineAt !== undefined
        ? { confirmationDeadlineAt }
        : {}),
    };
  }

  async checkDeviation(
    tripId: string,
    userId: string,
    lat: number,
    lon: number,
    accuracyMeters?: number,
  ): Promise<DeviationCheckResult> {
    return this.check(tripId, lat, lon, userId, accuracyMeters);
  }
}

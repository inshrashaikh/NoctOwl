import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { EscalationTrigger, NotificationType, TripStatus } from '@prisma/client';
import { Job, Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';

export const INACTIVITY_QUEUE = 'inactivity-queue';

export interface InactivityJobData {
  tripId: string;
  userId: string;
}

@Processor(INACTIVITY_QUEUE)
export class InactivityProcessor extends WorkerHost {
  private readonly logger = new Logger(InactivityProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly trackingGateway: TrackingGateway,
    private readonly escalationService: GuardianEscalationService,
    private readonly notificationService: NotificationService,
    @InjectQueue(INACTIVITY_QUEUE)
    private readonly inactivityQueue: Queue<InactivityJobData>,
  ) {
    super();
  }

  async process(job: Job<InactivityJobData>): Promise<void> {
    const { tripId, userId } = job.data;

    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
    });

    if (!trip || trip.status !== TripStatus.ACTIVE) {
      this.logger.log(
        `Skipping inactivity job for trip=${tripId} (status=${trip?.status ?? 'missing'})`,
      );
      return;
    }

    const isSafe =
      (await this.redis.get(`safe-check:${tripId}`)) ||
      (await this.redis.get(`inactivity:safe:${tripId}`));
    if (isSafe) {
      this.logger.log(`Trip ${tripId} already marked safe. Skipping.`);
      return;
    }

    if (
      job.name === 'inactivity-check-10m' ||
      job.name === 'inactivity-check'
    ) {
      const recentLocations = await this.prisma.tripLocation.findMany({
        where: { tripId },
        orderBy: { timestamp: 'desc' },
        take: 3,
      });

      const now = Date.now();
      let isInactive = false;

      if (recentLocations.length === 0) {
        if (
          trip.startTime &&
          now - trip.startTime.getTime() >= 10 * 60 * 1000
        ) {
          isInactive = true;
        }
      } else {
        const latest = recentLocations[0];
        const timeDiffMs = now - latest.timestamp.getTime();
        if (timeDiffMs >= 10 * 60 * 1000) {
          isInactive = true;
        } else {
          // Check only readings with valid numeric speed; null speed is unknown, not stationary
          const withSpeed = recentLocations.filter(
            (loc) => typeof loc.speed === 'number' && Number.isFinite(loc.speed),
          );
          const allLowSpeed =
            withSpeed.length >= 1 && withSpeed.every((loc) => (loc.speed as number) < 1.0);
          if (allLowSpeed) {
            isInactive = true;
          }
        }
      }

      if (isInactive) {
        this.logger.warn(
          `Trip ${tripId} detected inactive. Prompting user with safe check.`,
        );
        this.trackingGateway.broadcastInactivityCheck(tripId, {
          message: 'Are you safe? Tap to confirm',
          timestamp: new Date(),
        });

        try {
          await this.notificationService.sendSystemAlert(
            userId,
            tripId,
            NotificationType.EMERGENCY,
            'Are you safe? Tap to confirm',
            'We noticed no movement on your trip. Please confirm your safety.',
            { tripId, prompt: 'inactivity' },
          );
        } catch (e) {
          this.logger.warn(`Inactivity notification send failed: ${e}`);
        }

        // Schedule follow-up escalation job for 5 minutes later
        const followUpDelay = 5 * 60 * 1000;
        await this.inactivityQueue.add(
          'inactivity-check-15m',
          { tripId, userId },
          {
            jobId: `inactivity-check-15m-${tripId}`,
            delay: followUpDelay,
          },
        );
      } else {
        // User is actively moving: schedule the next periodic inactivity check
        await this.inactivityQueue
          .add(
            'inactivity-check-10m',
            { tripId, userId },
            {
              delay: 10 * 60 * 1000,
              removeOnComplete: true,
            },
          )
          .catch(() => undefined);
      }
    } else if (
      job.name === 'inactivity-check-15m' ||
      job.name === 'inactivity-escalate'
    ) {
      const confirmedSafe =
        (await this.redis.get(`safe-check:${tripId}`)) ||
        (await this.redis.get(`inactivity:safe:${tripId}`));
      if (confirmedSafe) {
        this.logger.log(
          `Trip ${tripId} confirmed safe before 15m timeout. Escalation skipped.`,
        );
        return;
      }

      this.logger.warn(
        `Inactivity response timeout for trip=${tripId}. Escalating to guardians.`,
      );
      await this.escalationService.escalate(
        userId,
        tripId,
        EscalationTrigger.INACTIVITY,
      );
    }
  }
}

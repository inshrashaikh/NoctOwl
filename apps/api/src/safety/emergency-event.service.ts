import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  DeliveryStatus,
  EmergencyDeliveryChannel,
  EmergencyEvent,
  EmergencyEventSource,
  EmergencyEventState,
  EscalationTrigger,
  GuardianInviteStatus,
  Prisma,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import {
  ConfirmSafeEmergencyDto,
  EscalateEmergencyDto,
  ReportEmergencyEventDto,
  ResolveEmergencyDto,
} from './dto/safety.dto';

export const EMERGENCY_CONFIRMATION_QUEUE = 'emergency-confirmation-queue';

export interface EmergencyConfirmationJobData {
  emergencyEventId?: string;
  retentionDays?: number;
}

function maskPhone(phone?: string | null): string | null {
  if (!phone) return null;
  if (phone.length <= 4) return '****';
  return `${'*'.repeat(Math.max(2, phone.length - 4))}${phone.slice(-4)}`;
}

function mapSourceToEscalationTrigger(
  source: EmergencyEventSource,
): EscalationTrigger {
  switch (source) {
    case EmergencyEventSource.ACCIDENT_SENSOR:
      return EscalationTrigger.ACCIDENT_DETECTED;
    case EmergencyEventSource.ROUTE_DEVIATION:
      return EscalationTrigger.ROUTE_DEVIATION;
    case EmergencyEventSource.INACTIVITY:
      return EscalationTrigger.INACTIVITY;
    case EmergencyEventSource.MANUAL_SOS:
    default:
      return EscalationTrigger.SOS;
  }
}

@Injectable()
export class EmergencyEventService implements OnModuleInit {
  private readonly logger = new Logger(EmergencyEventService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(EMERGENCY_CONFIRMATION_QUEUE)
    private readonly confirmationQueue: Queue<EmergencyConfirmationJobData>,
    private readonly escalationService: GuardianEscalationService,
    private readonly notificationService: NotificationService,
    @Optional() private readonly trackingGateway?: TrackingGateway,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (
      process.env.NODE_ENV === 'test' ||
      typeof this.confirmationQueue?.upsertJobScheduler !== 'function'
    ) {
      return;
    }
    try {
      await this.confirmationQueue.upsertJobScheduler(
        'prune-trip-locations-daily',
        { every: 24 * 60 * 60 * 1000 },
        {
          name: 'prune-trip-locations',
          data: { retentionDays: 7 },
          opts: {
            removeOnComplete: true,
            removeOnFail: { age: 3600 },
          },
        },
      );
    } catch (err) {
      this.logger.warn(`Failed scheduling TripLocation retention job: ${err}`);
    }
  }

  async reportDetectedEvent(userId: string, dto: ReportEmergencyEventDto) {
    if (dto.tripId) {
      const trip = await this.prisma.trip.findUnique({
        where: { id: dto.tripId },
        select: { id: true, userId: true },
      });
      if (!trip) {
        throw new NotFoundException('Trip not found.');
      }
      if (trip.userId !== userId) {
        throw new ForbiddenException('You do not own this trip.');
      }
    }

    const dedupeKey = dto.clientId
      ? `client:${userId}:${dto.clientId}`
      : `bucket:${userId}:${dto.source}:${dto.tripId ?? 'none'}:${Math.floor(Date.now() / 60_000)}`;

    const existingByKey = await this.prisma.emergencyEvent.findUnique({
      where: { dedupeKey },
      include: { deliveries: true },
    });
    if (existingByKey) {
      return existingByKey;
    }

    // Prevent concurrent active confirmation prompts for the same user + source within 2 min
    const recentActive = await this.prisma.emergencyEvent.findFirst({
      where: {
        userId,
        source: dto.source,
        state: {
          in: [
            EmergencyEventState.DETECTED,
            EmergencyEventState.AWAITING_CONFIRMATION,
          ],
        },
        createdAt: { gte: new Date(Date.now() - 120_000) },
      },
      include: { deliveries: true },
      orderBy: { createdAt: 'desc' },
    });
    if (recentActive && !dto.immediate) {
      return recentActive;
    }

    const coords = await this.resolveLatestCoordinates(
      userId,
      dto.tripId ?? null,
      dto.lat,
      dto.lon,
      dto.accuracyMeters,
      dto.locationCapturedAt,
    );

    const driverProfile = await this.prisma.driverSafetyProfile.findUnique({
      where: { userId },
      select: { confirmationCountdownSec: true },
    });
    const countdownSeconds =
      dto.countdownSeconds ??
      driverProfile?.confirmationCountdownSec ??
      (dto.source === EmergencyEventSource.ROUTE_DEVIATION ? 45 : 25);

    const now = new Date();
    const immediate = Boolean(dto.immediate);
    const deadline = immediate
      ? null
      : new Date(now.getTime() + countdownSeconds * 1000);

    let created: EmergencyEvent;
    try {
      created = await this.prisma.emergencyEvent.create({
        data: {
          userId,
          tripId: dto.tripId ?? null,
          source: dto.source,
          state: immediate
            ? EmergencyEventState.DETECTED
            : EmergencyEventState.AWAITING_CONFIRMATION,
          dedupeKey,
          clientId: dto.clientId ?? null,
          confidenceScore: dto.confidenceScore ?? null,
          sensorSummary: dto.sensorSummary
            ? (dto.sensorSummary as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          lat: coords.lat,
          lon: coords.lon,
          accuracyMeters: coords.accuracyMeters,
          locationCapturedAt: coords.capturedAt,
          confirmationDeadlineAt: deadline,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.prisma.emergencyEvent.findUnique({
          where: { dedupeKey },
          include: { deliveries: true },
        });
        if (raced) return raced;
      }
      throw error;
    }

    if (immediate) {
      return this.performEscalation(created.id, coords);
    }

    try {
      await this.confirmationQueue.add(
        'confirm-timeout',
        { emergencyEventId: created.id },
        {
          jobId: `confirm-timeout-${created.id}`,
          delay: countdownSeconds * 1000,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: true,
          removeOnFail: { age: 3600 },
        },
      );
    } catch (err) {
      this.logger.warn(
        `Failed to queue confirmation timeout for event=${created.id}: ${String(err)}`,
      );
    }

    const withDeliveries = await this.prisma.emergencyEvent.findUnique({
      where: { id: created.id },
      include: { deliveries: true },
    });
    await this.broadcastEventState(created, []);
    return withDeliveries ?? created;
  }

  async confirmSafe(
    userId: string,
    eventId: string,
    dto: ConfirmSafeEmergencyDto,
  ) {
    const existing = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
    });
    if (!existing) {
      throw new NotFoundException('Emergency event not found.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this emergency event.');
    }

    if (
      existing.state === EmergencyEventState.CANCELLED ||
      existing.state === EmergencyEventState.RESOLVED
    ) {
      return existing;
    }

    const now = new Date();
    const reason = [dto.reason || 'IM_OK', dto.note?.trim()]
      .filter(Boolean)
      .join(': ');

    if (
      existing.state === EmergencyEventState.DETECTED ||
      existing.state === EmergencyEventState.AWAITING_CONFIRMATION
    ) {
      await this.prisma.emergencyEvent.updateMany({
        where: {
          id: eventId,
          state: {
            in: [
              EmergencyEventState.DETECTED,
              EmergencyEventState.AWAITING_CONFIRMATION,
            ],
          },
        },
        data: {
          state: EmergencyEventState.CANCELLED,
          resolvedAt: now,
          resolutionReason: reason,
        },
      });

      if (existing.tripId && this.redis) {
        try {
          await this.redis.set(
            `escalation:cancelled:${existing.tripId}`,
            '1',
            30 * 60,
          );
        } catch (err) {
          this.logger.warn(`Failed setting escalation cancel flag: ${err}`);
        }
      }

      try {
        const job = await this.confirmationQueue.getJob(
          `confirm-timeout-${eventId}`,
        );
        if (job) {
          await job.remove();
        }
      } catch {
        // Non-fatal: atomic updateMany ensures timeout won't escalate cancelled event
      }

      const cancelled = await this.prisma.emergencyEvent.findUnique({
        where: { id: eventId },
        include: { deliveries: true },
      });
      if (cancelled) {
        await this.broadcastEventState(cancelled, []);
      }
      return cancelled ?? existing;
    }

    throw new BadRequestException(
      `Event is already in state ${existing.state}; call resolve if the situation has ended.`,
    );
  }

  async escalateNow(
    userId: string,
    eventId: string,
    dto: EscalateEmergencyDto,
  ) {
    const existing = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
    });
    if (!existing) {
      throw new NotFoundException('Emergency event not found.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this emergency event.');
    }

    if (
      existing.state === EmergencyEventState.ESCALATED ||
      existing.state === EmergencyEventState.NOTIFIED
    ) {
      return this.prisma.emergencyEvent.findUnique({
        where: { id: eventId },
        include: { deliveries: true },
      });
    }

    if (existing.state === EmergencyEventState.CANCELLED) {
      throw new BadRequestException(
        'Cannot escalate an emergency event that was already cancelled by user.',
      );
    }

    const coords = await this.resolveLatestCoordinates(
      userId,
      existing.tripId,
      dto.lat ?? existing.lat ?? undefined,
      dto.lon ?? existing.lon ?? undefined,
      dto.accuracyMeters ?? existing.accuracyMeters ?? undefined,
    );

    return this.performEscalation(eventId, coords, dto.reason);
  }

  async handleConfirmationTimeout(eventId: string): Promise<void> {
    const existing = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
    });
    if (!existing) {
      return;
    }
    if (
      existing.state !== EmergencyEventState.DETECTED &&
      existing.state !== EmergencyEventState.AWAITING_CONFIRMATION
    ) {
      this.logger.log(
        `Skipping confirmation timeout for event=${eventId} in state=${existing.state}`,
      );
      return;
    }

    const coords = await this.resolveLatestCoordinates(
      existing.userId,
      existing.tripId,
      existing.lat ?? undefined,
      existing.lon ?? undefined,
      existing.accuracyMeters ?? undefined,
    );
    await this.performEscalation(
      eventId,
      coords,
      'CONFIRMATION_COUNTDOWN_EXPIRED',
    );
  }

  async resolveEvent(
    userId: string,
    eventId: string,
    dto: ResolveEmergencyDto,
  ) {
    const existing = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
    });
    if (!existing) {
      throw new NotFoundException('Emergency event not found.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not own this emergency event.');
    }

    const updated = await this.prisma.emergencyEvent.update({
      where: { id: eventId },
      data: {
        state: EmergencyEventState.RESOLVED,
        resolvedAt: existing.resolvedAt ?? new Date(),
        resolutionReason:
          dto.note?.trim() || existing.resolutionReason || 'USER_RESOLVED',
      },
      include: { deliveries: true },
    });

    const guardianUserIds = await this.getAcceptedGuardianUserIds(userId);
    await this.broadcastEventState(updated, guardianUserIds);
    return updated;
  }

  async listMyEvents(userId: string) {
    return this.prisma.emergencyEvent.findMany({
      where: { userId },
      include: {
        deliveries: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
  }

  async getEventDetail(userId: string, eventId: string) {
    const event = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
      include: { deliveries: true },
    });
    if (!event) {
      throw new NotFoundException('Emergency event not found.');
    }
    if (event.userId !== userId) {
      throw new ForbiddenException('You do not own this emergency event.');
    }
    return event;
  }

  async pruneExpiredTripLocations(retentionDays = 7): Promise<number> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await this.prisma.tripLocation.deleteMany({
      where: {
        timestamp: { lt: cutoff },
        trip: {
          status: { in: ['COMPLETED', 'CANCELLED'] },
          emergencyEvents: {
            none: {
              state: {
                in: [
                  EmergencyEventState.DETECTED,
                  EmergencyEventState.AWAITING_CONFIRMATION,
                  EmergencyEventState.ESCALATED,
                  EmergencyEventState.NOTIFIED,
                ],
              },
            },
          },
        },
      },
    });
    return result.count;
  }

  private async performEscalation(
    eventId: string,
    coords: {
      lat: number | null;
      lon: number | null;
      accuracyMeters: number | null;
      capturedAt: Date | null;
    },
    reason?: string,
  ) {
    const now = new Date();
    const lock = await this.prisma.emergencyEvent.updateMany({
      where: {
        id: eventId,
        state: {
          in: [
            EmergencyEventState.DETECTED,
            EmergencyEventState.AWAITING_CONFIRMATION,
          ],
        },
      },
      data: {
        state: EmergencyEventState.ESCALATED,
        escalatedAt: now,
        lat: coords.lat,
        lon: coords.lon,
        accuracyMeters: coords.accuracyMeters,
        locationCapturedAt: coords.capturedAt,
        ...(reason ? { resolutionReason: reason } : {}),
      },
    });

    const event = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            escalationConfig: true,
            guardians: { orderBy: { priority: 'asc' } },
            contacts: { orderBy: { priority: 'asc' } },
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundException('Emergency event not found.');
    }

    if (lock.count === 0) {
      return this.prisma.emergencyEvent.findUnique({
        where: { id: eventId },
        include: { deliveries: true },
      });
    }

    const acceptedGuardians = event.user.guardians.filter(
      (g) => g.status === GuardianInviteStatus.ACCEPTED,
    );
    const guardianUserIds = acceptedGuardians
      .map((g) => g.guardianUserId)
      .filter((id): id is string => Boolean(id));

    const mapsUrl =
      event.lat != null && event.lon != null
        ? `https://maps.google.com/?q=${event.lat.toFixed(6)},${event.lon.toFixed(6)}`
        : null;

    // 1. Real-time WebSocket alert to linked guardians
    const deliveredWsCount = this.trackingGateway
      ? this.trackingGateway.broadcastEmergencyState(
          event.userId,
          guardianUserIds,
          {
            eventId: event.id,
            ownerUserId: event.userId,
            ownerName: event.user.name,
            tripId: event.tripId,
            source: event.source,
            state: EmergencyEventState.ESCALATED,
            lat: event.lat,
            lon: event.lon,
            accuracyMeters: event.accuracyMeters,
            confidenceScore: event.confidenceScore,
            locationCapturedAt: event.locationCapturedAt?.toISOString() ?? null,
            mapsUrl,
            createdAt: event.createdAt.toISOString(),
            escalatedAt: now.toISOString(),
          },
        )
      : 0;

    for (const g of acceptedGuardians) {
      await this.prisma.emergencyNotificationDelivery.create({
        data: {
          emergencyEventId: event.id,
          guardianContactId: g.id,
          guardianUserId: g.guardianUserId,
          channel: EmergencyDeliveryChannel.WEBSOCKET,
          recipientName: g.name,
          targetMasked: maskPhone(g.phone),
          status:
            !g.guardianUserId
              ? DeliveryStatus.FAILED
              : deliveredWsCount > 0
                ? DeliveryStatus.DELIVERED
                : DeliveryStatus.SENT,
          attemptCount: 1,
          failureReason: !g.guardianUserId
            ? 'Guardian has not linked a NoctOwl portal account'
            : deliveredWsCount === 0
              ? 'Guardian portal currently offline (saved to dashboard alert feed)'
              : null,
          lastAttemptAt: now,
          deliveredAt: g.guardianUserId && deliveredWsCount > 0 ? now : null,
        },
      });
    }

    // 2. Push notification via NotificationService (queued cleanly; processor marks honest FCM status)
    try {
      const pushRes = await this.notificationService.triggerEmergency(
        event.userId,
        {
          tripId: event.tripId ?? undefined,
          clientId: `ev-${event.id}`,
          title: `NoctOwl Emergency (${event.source.replace(/_/g, ' ')})`,
          body: `${event.user.name || 'A NoctOwl user'} requires assistance.${mapsUrl ? ` Location: ${mapsUrl}` : ''}`,
          metadata: {
            emergencyEventId: event.id,
            source: event.source,
            lat: event.lat,
            lon: event.lon,
            accuracyMeters: event.accuracyMeters,
            mapsUrl,
          },
        },
      );

      await this.prisma.emergencyNotificationDelivery.create({
        data: {
          emergencyEventId: event.id,
          channel: EmergencyDeliveryChannel.PUSH,
          recipientName: 'Emergency Push Contacts',
          status: pushRes.status,
          attemptCount: 1,
          externalMessageId: pushRes.notificationId,
          lastAttemptAt: now,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Emergency PUSH dispatch failed for event=${event.id}: ${String(err)}`,
      );
      await this.prisma.emergencyNotificationDelivery.create({
        data: {
          emergencyEventId: event.id,
          channel: EmergencyDeliveryChannel.PUSH,
          recipientName: 'Emergency Push Contacts',
          status: DeliveryStatus.FAILED,
          attemptCount: 1,
          failureReason: String(err),
          lastAttemptAt: now,
        },
      });
    }

    // Clear any prior event cancellation key for this trip before dispatching a new escalation
    if (event.tripId && this.redis && typeof this.redis.del === 'function') {
      await this.redis
        .del(`escalation:cancelled:${event.tripId}`)
        .catch(() => undefined);
    }

    // 3. Multi-channel SMS/Call escalation ladder (if configured via Twilio)
    const trigger = mapSourceToEscalationTrigger(event.source);
    try {
      await this.escalationService.escalate(event.userId, event.tripId, trigger);
    } catch (err) {
      this.logger.warn(
        `Guardian escalation ladder failed for event=${event.id}: ${String(err)}`,
      );
    }

    const updated = await this.prisma.emergencyEvent.update({
      where: { id: event.id },
      data: {
        state: EmergencyEventState.NOTIFIED,
      },
      include: { deliveries: true },
    });

    await this.broadcastEventState(updated, guardianUserIds);
    return updated;
  }

  private async broadcastEventState(
    event: EmergencyEvent,
    guardianUserIds: string[],
  ): Promise<void> {
    if (!this.trackingGateway) return;
    const owner = await this.prisma.user.findUnique({
      where: { id: event.userId },
      select: { name: true },
    });
    const mapsUrl =
      event.lat != null && event.lon != null
        ? `https://maps.google.com/?q=${event.lat.toFixed(6)},${event.lon.toFixed(6)}`
        : null;

    this.trackingGateway.broadcastEmergencyState(
      event.userId,
      guardianUserIds,
      {
        eventId: event.id,
        ownerUserId: event.userId,
        ownerName: owner?.name ?? null,
        tripId: event.tripId,
        source: event.source,
        state: event.state,
        lat: event.lat,
        lon: event.lon,
        accuracyMeters: event.accuracyMeters,
        confidenceScore: event.confidenceScore,
        locationCapturedAt: event.locationCapturedAt?.toISOString() ?? null,
        mapsUrl,
        createdAt: event.createdAt.toISOString(),
        escalatedAt: event.escalatedAt?.toISOString() ?? null,
      },
    );
  }

  private async getAcceptedGuardianUserIds(userId: string): Promise<string[]> {
    const contacts = await this.prisma.guardianContact.findMany({
      where: {
        userId,
        status: GuardianInviteStatus.ACCEPTED,
        guardianUserId: { not: null },
      },
      select: { guardianUserId: true },
    });
    return contacts
      .map((c) => c.guardianUserId)
      .filter((id): id is string => Boolean(id));
  }

  private async resolveLatestCoordinates(
    userId: string,
    tripId: string | null,
    lat?: number,
    lon?: number,
    accuracyMeters?: number,
    capturedAtStr?: string,
  ): Promise<{
    lat: number | null;
    lon: number | null;
    accuracyMeters: number | null;
    capturedAt: Date | null;
  }> {
    if (
      typeof lat === 'number' &&
      Number.isFinite(lat) &&
      typeof lon === 'number' &&
      Number.isFinite(lon)
    ) {
      const parsedDate = capturedAtStr ? new Date(capturedAtStr) : new Date();
      return {
        lat,
        lon,
        accuracyMeters:
          typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
            ? accuracyMeters
            : null,
        capturedAt: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      };
    }

    if (tripId) {
      const latest = await this.prisma.tripLocation.findFirst({
        where: { tripId },
        orderBy: { timestamp: 'desc' },
      });
      if (latest) {
        return {
          lat: latest.lat,
          lon: latest.lon,
          accuracyMeters: latest.accuracy ?? null,
          capturedAt: latest.timestamp,
        };
      }
    }

    const latestUserLoc = await this.prisma.tripLocation.findFirst({
      where: { trip: { userId } },
      orderBy: { timestamp: 'desc' },
    });
    if (latestUserLoc) {
      return {
        lat: latestUserLoc.lat,
        lon: latestUserLoc.lon,
        accuracyMeters: latestUserLoc.accuracy ?? null,
        capturedAt: latestUserLoc.timestamp,
      };
    }

    return { lat: null, lon: null, accuracyMeters: null, capturedAt: null };
  }
}

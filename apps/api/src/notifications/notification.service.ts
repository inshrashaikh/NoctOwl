import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DeliveryStatus,
  Notification,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { RedisService } from '../redis/redis.service';
import { TriggerEmergencyDto } from './dto/trigger-emergency.dto';

export const EMERGENCY_NOTIFICATIONS_QUEUE = 'emergency-notifications';

export interface EmergencyJobData {
  notificationId: string;
}

export interface TriggerEmergencyResult {
  notificationId: string;
  status: DeliveryStatus;
}

export interface NotificationStatusResult {
  notificationId: string;
  status: DeliveryStatus;
  fcmMessageId: string | null;
  deliveredAt: Date | null;
  failureReason: string | null;
}

export interface NotificationListResult {
  items: Notification[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(EMERGENCY_NOTIFICATIONS_QUEUE)
    private readonly notificationQueue: Queue<EmergencyJobData>,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async triggerEmergency(
    userId: string,
    dto: TriggerEmergencyDto,
  ): Promise<TriggerEmergencyResult> {
    if (dto.clientId && this.redis) {
      const dedupeKey = `emergency:dedupe:${userId}:${dto.clientId}`;
      const existingNotificationId = await this.redis.get(dedupeKey);
      if (existingNotificationId) {
        return {
          notificationId: existingNotificationId,
          status: DeliveryStatus.PENDING,
        };
      }
    }

    if (dto.tripId) {
      const trip = await this.prisma.trip.findUnique({
        where: { id: dto.tripId },
        select: { id: true, userId: true },
      });

      if (!trip) {
        throw new NotFoundException('Trip not found');
      }

      if (trip.userId !== userId) {
        throw new ForbiddenException('You do not have access to this trip');
      }
    }

    const result = await this.createAndQueueNotification({
      userId,
      tripId: dto.tripId,
      type: NotificationType.EMERGENCY,
      title: dto.title ?? 'Emergency Alert',
      body:
        dto.body ??
        'An emergency alert has been triggered by your NoctOwl contact.',
      metadata: dto.metadata,
    });

    if (dto.clientId && this.redis) {
      const dedupeKey = `emergency:dedupe:${userId}:${dto.clientId}`;
      await this.redis.set(dedupeKey, result.notificationId, 7 * 24 * 60 * 60);
    }

    return result;
  }

  async enqueueGeofenceAlert(
    userId: string,
    tripId: string,
    zoneId: string,
    zoneName: string,
    lat: number,
    lon: number,
  ): Promise<TriggerEmergencyResult> {
    return this.createAndQueueNotification({
      userId,
      tripId,
      type: NotificationType.GEOFENCE_ALERT,
      title: 'Safe Zone Exit Alert',
      body: `User exited safe zone "${zoneName}".`,
      metadata: { zoneId, zoneName, lat, lon, eventType: 'EXIT' },
    });
  }

  async sendSystemAlert(
    userId: string,
    tripId: string | null,
    type: NotificationType,
    title: string,
    body: string,
    metadata?: Prisma.InputJsonValue,
  ): Promise<TriggerEmergencyResult> {
    return this.createAndQueueNotification({
      userId,
      tripId: tripId ?? undefined,
      type,
      title,
      body,
      metadata,
    });
  }

  private async createAndQueueNotification(params: {
    userId: string;
    tripId?: string;
    type: NotificationType;
    title: string;
    body: string;
    metadata?: Prisma.InputJsonValue;
  }): Promise<TriggerEmergencyResult> {
    const notification = await this.prisma.notification.create({
      data: {
        userId: params.userId,
        tripId: params.tripId,
        type: params.type,
        title: params.title,
        body: params.body,
        ...(params.metadata !== undefined ? { metadata: params.metadata } : {}),
        status: DeliveryStatus.PENDING,
      },
    });

    await this.notificationQueue.add(
      'send-emergency',
      { notificationId: notification.id },
      {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 100,
        removeOnFail: 50,
      },
    );

    this.logger.log(
      `Queued ${params.type} notification ${notification.id} for user=${params.userId}`,
    );

    return {
      notificationId: notification.id,
      status: notification.status,
    };
  }

  async listNotifications(
    userId: string,
    query: ListNotificationsQueryDto,
  ): Promise<NotificationListResult> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.tripId ? { tripId: query.tripId } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getNotificationStatus(
    userId: string,
    notificationId: string,
  ): Promise<NotificationStatusResult> {
    const notification = await this.findOwnedNotification(
      userId,
      notificationId,
    );
    return this.toStatusResult(notification);
  }

  async acknowledgeNotification(
    userId: string,
    notificationId: string,
  ): Promise<NotificationStatusResult> {
    const notification = await this.findOwnedNotification(
      userId,
      notificationId,
    );

    if (notification.status === DeliveryStatus.FAILED) {
      throw new BadRequestException('Cannot acknowledge a failed notification');
    }

    if (notification.status === DeliveryStatus.ACKNOWLEDGED) {
      return this.toStatusResult(notification);
    }

    const updated = await this.prisma.notification.update({
      where: { id: notificationId },
      data: { status: DeliveryStatus.ACKNOWLEDGED },
    });

    this.logger.log(
      `Notification ${notificationId} acknowledged by user=${userId}`,
    );
    return this.toStatusResult(updated);
  }

  private async findOwnedNotification(
    userId: string,
    notificationId: string,
  ): Promise<Notification> {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    if (notification.userId !== userId) {
      this.logger.warn(
        `Unauthorized notification access by user=${userId} for notification=${notificationId}`,
      );
      throw new ForbiddenException(
        'You do not have access to this notification',
      );
    }

    return notification;
  }

  private toStatusResult(
    notification: Notification,
  ): NotificationStatusResult {
    return {
      notificationId: notification.id,
      status: notification.status,
      fcmMessageId: notification.fcmMessageId,
      deliveredAt: notification.deliveredAt,
      failureReason: notification.failureReason,
    };
  }
}

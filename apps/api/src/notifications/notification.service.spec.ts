import { getQueueToken } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DeliveryStatus, NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  EMERGENCY_NOTIFICATIONS_QUEUE,
  NotificationService,
} from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let prisma: {
    trip: { findUnique: jest.Mock };
    notification: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
    };
  };
  let queue: { add: jest.Mock };
  let redis: { get: jest.Mock; set: jest.Mock };

  beforeEach(async () => {
    prisma = {
      trip: { findUnique: jest.fn() },
      notification: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    queue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
    redis = { get: jest.fn().mockResolvedValue(null), set: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: getQueueToken(EMERGENCY_NOTIFICATIONS_QUEUE),
          useValue: queue,
        },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = moduleRef.get(NotificationService);
  });

  describe('triggerEmergency', () => {
    it('throws NotFoundException when optional tripId does not exist', async () => {
      prisma.trip.findUnique.mockResolvedValue(null);

      await expect(
        service.triggerEmergency('user-1', { tripId: 'trip-missing' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when optional tripId belongs to another user', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        userId: 'other-user',
      });

      await expect(
        service.triggerEmergency('user-1', { tripId: 'trip-1' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('creates PENDING notification and enqueues BullMQ job with retry options', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        userId: 'user-1',
      });
      prisma.notification.create.mockResolvedValue({
        id: 'notif-1',
        userId: 'user-1',
        tripId: 'trip-1',
        type: NotificationType.EMERGENCY,
        status: DeliveryStatus.PENDING,
      });

      const result = await service.triggerEmergency('user-1', {
        tripId: 'trip-1',
        metadata: { lat: 12.97, lon: 77.59 },
      });

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          tripId: 'trip-1',
          type: NotificationType.EMERGENCY,
          status: DeliveryStatus.PENDING,
          metadata: { lat: 12.97, lon: 77.59 },
        }),
      });
      expect(queue.add).toHaveBeenCalledWith(
        'send-emergency',
        { notificationId: 'notif-1' },
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 100,
          removeOnFail: 50,
        },
      );
      expect(result).toEqual({
        notificationId: 'notif-1',
        status: DeliveryStatus.PENDING,
      });
    });

    it('returns deduplicated notification when clientId is already cached in Redis', async () => {
      redis.get.mockResolvedValueOnce('notif-cached-1');

      const result = await service.triggerEmergency('user-1', {
        clientId: 'client-offline-sos-1',
      });

      expect(result).toEqual({
        notificationId: 'notif-cached-1',
        status: DeliveryStatus.PENDING,
      });
      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('caches notificationId in Redis when clientId is provided', async () => {
      prisma.notification.create.mockResolvedValue({
        id: 'notif-new-1',
        userId: 'user-1',
        type: NotificationType.EMERGENCY,
        status: DeliveryStatus.PENDING,
      });

      const result = await service.triggerEmergency('user-1', {
        clientId: 'client-offline-sos-2',
      });

      expect(result.notificationId).toBe('notif-new-1');
      expect(redis.set).toHaveBeenCalledWith(
        'emergency:dedupe:user-1:client-offline-sos-2',
        'notif-new-1',
        expect.any(Number),
      );
    });
  });

  describe('getNotificationStatus', () => {
    it('throws NotFoundException when notification does not exist', async () => {
      prisma.notification.findUnique.mockResolvedValue(null);

      await expect(
        service.getNotificationStatus('user-1', 'notif-missing'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when notification belongs to another user', async () => {
      prisma.notification.findUnique.mockResolvedValue({
        id: 'notif-1',
        userId: 'other-user',
      });

      await expect(
        service.getNotificationStatus('user-1', 'notif-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('returns delivery status fields for owner', async () => {
      const deliveredAt = new Date();
      prisma.notification.findUnique.mockResolvedValue({
        id: 'notif-1',
        userId: 'user-1',
        status: DeliveryStatus.DELIVERED,
        fcmMessageId: 'fcm-msg-1',
        deliveredAt,
        failureReason: null,
      });

      const result = await service.getNotificationStatus('user-1', 'notif-1');
      expect(result).toEqual({
        notificationId: 'notif-1',
        status: DeliveryStatus.DELIVERED,
        fcmMessageId: 'fcm-msg-1',
        deliveredAt,
        failureReason: null,
      });
    });
  });

  describe('listNotifications', () => {
    it('lists paginated notifications filtered by tripId, type, and status for the owner', async () => {
      prisma.notification.findMany.mockResolvedValue([{ id: 'notif-1' }]);
      prisma.notification.count.mockResolvedValue(12);

      const res = await service.listNotifications('user-1', {
        tripId: 'trip-1',
        type: NotificationType.EMERGENCY,
        status: DeliveryStatus.DELIVERED,
        page: 2,
        limit: 5,
      });

      expect(prisma.notification.findMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          tripId: 'trip-1',
          type: NotificationType.EMERGENCY,
          status: DeliveryStatus.DELIVERED,
        },
        orderBy: { createdAt: 'desc' },
        skip: 5,
        take: 5,
      });
      expect(res).toEqual({
        items: [{ id: 'notif-1' }],
        total: 12,
        page: 2,
        limit: 5,
        totalPages: 3,
      });

      prisma.notification.findMany.mockResolvedValue([]);
      prisma.notification.count.mockResolvedValue(0);
      const defaults = await service.listNotifications('user-1', {});
      expect(defaults.page).toBe(1);
      expect(defaults.limit).toBe(20);
      expect(defaults.totalPages).toBe(1);
    });
  });

  describe('acknowledgeNotification', () => {
    it('rejects missing, non-owned, and failed notifications', async () => {
      prisma.notification.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.acknowledgeNotification('user-1', 'notif-missing'),
      ).rejects.toThrow(NotFoundException);

      prisma.notification.findUnique.mockResolvedValueOnce({
        id: 'notif-1',
        userId: 'other-user',
        status: DeliveryStatus.DELIVERED,
      });
      await expect(
        service.acknowledgeNotification('user-1', 'notif-1'),
      ).rejects.toThrow(ForbiddenException);

      prisma.notification.findUnique.mockResolvedValueOnce({
        id: 'notif-1',
        userId: 'user-1',
        status: DeliveryStatus.FAILED,
      });
      await expect(
        service.acknowledgeNotification('user-1', 'notif-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('returns idempotently when already ACKNOWLEDGED and transitions DELIVERED to ACKNOWLEDGED', async () => {
      const deliveredAt = new Date();
      prisma.notification.findUnique.mockResolvedValueOnce({
        id: 'notif-1',
        userId: 'user-1',
        status: DeliveryStatus.ACKNOWLEDGED,
        fcmMessageId: 'fcm-1',
        deliveredAt,
        failureReason: null,
      });

      const alreadyAcked = await service.acknowledgeNotification(
        'user-1',
        'notif-1',
      );
      expect(alreadyAcked.status).toBe(DeliveryStatus.ACKNOWLEDGED);
      expect(prisma.notification.update).not.toHaveBeenCalled();

      prisma.notification.findUnique.mockResolvedValueOnce({
        id: 'notif-2',
        userId: 'user-1',
        status: DeliveryStatus.DELIVERED,
        fcmMessageId: 'fcm-2',
        deliveredAt,
        failureReason: null,
      });
      prisma.notification.update.mockResolvedValueOnce({
        id: 'notif-2',
        userId: 'user-1',
        status: DeliveryStatus.ACKNOWLEDGED,
        fcmMessageId: 'fcm-2',
        deliveredAt,
        failureReason: null,
      });

      const updated = await service.acknowledgeNotification(
        'user-1',
        'notif-2',
      );
      expect(prisma.notification.update).toHaveBeenCalledWith({
        where: { id: 'notif-2' },
        data: { status: DeliveryStatus.ACKNOWLEDGED },
      });
      expect(updated.status).toBe(DeliveryStatus.ACKNOWLEDGED);
    });
  });
});

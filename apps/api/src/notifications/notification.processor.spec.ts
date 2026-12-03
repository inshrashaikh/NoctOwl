import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DeliveryStatus, NotificationType } from '@prisma/client';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { FcmService } from './fcm.service';
import { NotificationProcessor } from './notification.processor';
import { EmergencyJobData } from './notification.service';

describe('NotificationProcessor & FcmService', () => {
  let processor: NotificationProcessor;
  let prisma: {
    notification: { findUnique: jest.Mock; update: jest.Mock };
    emergencyContact: { findMany: jest.Mock };
  };
  let fcmService: { isConfigured: jest.Mock; send: jest.Mock };

  const makeJob = (notificationId: string): Job<EmergencyJobData> =>
    ({ id: 'job-1', data: { notificationId } }) as Job<EmergencyJobData>;

  beforeEach(async () => {
    prisma = {
      notification: { findUnique: jest.fn(), update: jest.fn() },
      emergencyContact: { findMany: jest.fn() },
    };
    fcmService = {
      isConfigured: jest.fn().mockReturnValue(true),
      send: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationProcessor,
        { provide: PrismaService, useValue: prisma },
        { provide: FcmService, useValue: fcmService },
      ],
    }).compile();

    processor = moduleRef.get(NotificationProcessor);
  });

  it('skips processing when notification does not exist', async () => {
    prisma.notification.findUnique.mockResolvedValue(null);

    await processor.process(makeJob('missing'));

    expect(prisma.notification.update).not.toHaveBeenCalled();
  });

  it('is idempotent and skips already DELIVERED or ACKNOWLEDGED notifications', async () => {
    prisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-1',
      status: DeliveryStatus.DELIVERED,
    });

    await processor.process(makeJob('notif-1'));

    prisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-2',
      status: DeliveryStatus.ACKNOWLEDGED,
    });
    await processor.process(makeJob('notif-2'));

    expect(fcmService.send).not.toHaveBeenCalled();
    expect(prisma.notification.update).not.toHaveBeenCalled();
  });

  it('marks FAILED with "FCM not configured" when FCM is unconfigured', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-1',
      userId: 'user-1',
      status: DeliveryStatus.PENDING,
    });
    fcmService.isConfigured.mockReturnValue(false);

    await processor.process(makeJob('notif-1'));

    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'notif-1' },
      data: {
        status: DeliveryStatus.FAILED,
        failureReason: 'FCM not configured',
      },
    });
  });

  it('marks FAILED when user has no contacts with FCM tokens', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-1',
      userId: 'user-1',
      status: DeliveryStatus.PENDING,
    });
    prisma.emergencyContact.findMany.mockResolvedValue([]);

    await processor.process(makeJob('notif-1'));

    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'notif-1' },
      data: {
        status: DeliveryStatus.FAILED,
        failureReason: 'No emergency contacts with FCM token',
      },
    });
  });

  it('transitions PENDING -> SENT -> DELIVERED on FCM success', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-1',
      userId: 'user-1',
      tripId: 'trip-1',
      type: NotificationType.EMERGENCY,
      title: 'SOS',
      body: 'Help needed',
      status: DeliveryStatus.PENDING,
    });
    prisma.emergencyContact.findMany.mockResolvedValue([
      { id: 'c1', fcmToken: 'token-1' },
    ]);
    fcmService.send.mockResolvedValue('projects/noctowl/messages/123');

    await processor.process(makeJob('notif-1'));

    expect(fcmService.send).toHaveBeenCalledWith('token-1', {
      title: 'SOS',
      body: 'Help needed',
      data: {
        notificationId: 'notif-1',
        type: NotificationType.EMERGENCY,
        tripId: 'trip-1',
      },
    });
    expect(prisma.notification.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'notif-1' },
      data: {
        status: DeliveryStatus.SENT,
        fcmMessageId: 'projects/noctowl/messages/123',
      },
    });
    expect(prisma.notification.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'notif-1' },
      data: {
        status: DeliveryStatus.DELIVERED,
        fcmMessageId: 'projects/noctowl/messages/123',
        deliveredAt: expect.any(Date),
        failureReason: null,
        metadata: expect.objectContaining({
          deliverySummary: expect.objectContaining({
            totalRecipients: 1,
            deliveredCount: 1,
            failedCount: 0,
          }),
          deliveryOutcomes: expect.objectContaining({
            c1: expect.objectContaining({
              contactId: 'c1',
              status: 'DELIVERED',
              fcmMessageId: 'projects/noctowl/messages/123',
            }),
          }),
        }),
      },
    });
  });

  it('never marks DELIVERED on partial failure, tracks per-recipient outcomes, and throws for BullMQ retry', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-partial',
      userId: 'user-1',
      tripId: 'trip-1',
      type: NotificationType.EMERGENCY,
      title: 'SOS',
      body: 'Help needed',
      status: DeliveryStatus.PENDING,
      metadata: { lat: 19.88, lon: 75.34 },
    });
    prisma.emergencyContact.findMany.mockResolvedValue([
      { id: 'c1', fcmToken: 'good-token-1234' },
      { id: 'c2', fcmToken: 'bad-token-5678' },
    ]);
    fcmService.send
      .mockResolvedValueOnce('fcm-msg-c1')
      .mockRejectedValueOnce(new Error('Token unregistered'));

    const retryableJob = {
      id: 'job-retry-1',
      attemptsMade: 0,
      opts: { attempts: 3 },
      data: { notificationId: 'notif-partial' },
    } as unknown as Job<EmergencyJobData>;

    await expect(processor.process(retryableJob)).rejects.toThrow(
      /Partial delivery: 1 of 2 recipients failed/,
    );

    const lastUpdate = prisma.notification.update.mock.calls.at(-1)?.[0] as {
      data: {
        status: DeliveryStatus;
        deliveredAt: Date | null;
        failureReason: string;
        metadata: {
          lat: number;
          deliverySummary: { deliveredCount: number; failedCount: number };
          deliveryOutcomes: Record<string, { status: string; error?: string }>;
        };
      };
    };

    expect(lastUpdate.data.status).toBe(DeliveryStatus.SENT);
    expect(lastUpdate.data.status).not.toBe(DeliveryStatus.DELIVERED);
    expect(lastUpdate.data.deliveredAt).toBeNull();
    expect(lastUpdate.data.failureReason).toContain('1 of 2 recipients failed');
    expect(lastUpdate.data.metadata.lat).toBe(19.88);
    expect(lastUpdate.data.metadata.deliverySummary).toMatchObject({
      deliveredCount: 1,
      failedCount: 1,
    });
    expect(lastUpdate.data.metadata.deliveryOutcomes.c1.status).toBe(
      'DELIVERED',
    );
    expect(lastUpdate.data.metadata.deliveryOutcomes.c2).toMatchObject({
      status: 'FAILED',
      error: 'Token unregistered',
    });

    // Retry attempt skips already-delivered c1 and completes DELIVERED once c2 succeeds
    jest.clearAllMocks();
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-partial',
      userId: 'user-1',
      tripId: 'trip-1',
      type: NotificationType.EMERGENCY,
      title: 'SOS',
      body: 'Help needed',
      status: DeliveryStatus.SENT,
      fcmMessageId: 'fcm-msg-c1',
      metadata: lastUpdate.data.metadata,
    });
    prisma.emergencyContact.findMany.mockResolvedValue([
      { id: 'c1', fcmToken: 'good-token-1234' },
      { id: 'c2', fcmToken: 'bad-token-5678' },
    ]);
    fcmService.send.mockResolvedValueOnce('fcm-msg-c2');

    const retryAttempt2 = {
      id: 'job-retry-1',
      attemptsMade: 1,
      opts: { attempts: 3 },
      data: { notificationId: 'notif-partial' },
    } as unknown as Job<EmergencyJobData>;

    await expect(processor.process(retryAttempt2)).resolves.toBeUndefined();
    expect(fcmService.send).toHaveBeenCalledTimes(1);
    expect(fcmService.send).toHaveBeenCalledWith(
      'bad-token-5678',
      expect.any(Object),
    );
    expect(prisma.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.DELIVERED,
          failureReason: null,
        }),
      }),
    );
  });

  it('throws on intermediate total failure for BullMQ retry, and marks FAILED on final attempt', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-total-fail',
      userId: 'user-1',
      tripId: null,
      type: NotificationType.EMERGENCY,
      title: 'SOS',
      body: 'Help needed',
      status: DeliveryStatus.PENDING,
    });
    prisma.emergencyContact.findMany.mockResolvedValue([
      { id: 'c1', fcmToken: 'token-1234' },
    ]);
    fcmService.send.mockRejectedValue(new Error('Transient FCM 503'));

    await expect(
      processor.process({
        id: 'job-2',
        attemptsMade: 0,
        opts: { attempts: 3 },
        data: { notificationId: 'notif-total-fail' },
      } as unknown as Job<EmergencyJobData>),
    ).rejects.toThrow('Transient FCM 503');

    expect(prisma.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.PENDING,
          failureReason: 'Transient FCM 503',
        }),
      }),
    );

    jest.clearAllMocks();
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-total-fail',
      userId: 'user-1',
      tripId: null,
      type: NotificationType.EMERGENCY,
      title: 'SOS',
      body: 'Help needed',
      status: DeliveryStatus.PENDING,
    });
    prisma.emergencyContact.findMany.mockResolvedValue([
      { id: 'c1', fcmToken: 'token-1234' },
    ]);
    fcmService.send.mockRejectedValue(new Error('Transient FCM 503'));

    await expect(
      processor.process({
        id: 'job-2',
        attemptsMade: 2,
        opts: { attempts: 3 },
        data: { notificationId: 'notif-total-fail' },
      } as unknown as Job<EmergencyJobData>),
    ).rejects.toThrow('Transient FCM 503');

    expect(prisma.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          failureReason: 'Transient FCM 503',
        }),
      }),
    );
  });

  it('marks FAILED with first error reason when all FCM sends fail', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'notif-1',
      userId: 'user-1',
      tripId: null,
      type: NotificationType.EMERGENCY,
      title: 'SOS',
      body: 'Help needed',
      status: DeliveryStatus.PENDING,
    });
    prisma.emergencyContact.findMany.mockResolvedValue([
      { id: 'c1', fcmToken: 'bad-token-1' },
      { id: 'c2', fcmToken: 'bad-token-2' },
    ]);
    fcmService.send
      .mockRejectedValueOnce(new Error('Invalid registration token'))
      .mockRejectedValueOnce(new Error('Quota exceeded'));

    await processor.process(makeJob('notif-1'));

    expect(prisma.notification.update).toHaveBeenCalledTimes(1);
    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'notif-1' },
      data: {
        status: DeliveryStatus.FAILED,
        failureReason: 'Invalid registration token',
        metadata: expect.objectContaining({
          deliverySummary: expect.objectContaining({
            totalRecipients: 2,
            deliveredCount: 0,
            failedCount: 2,
          }),
        }),
      },
    });
  });

  describe('FcmService initialization & fallback', () => {
    it('stays unconfigured when FCM_SERVICE_ACCOUNT_JSON is missing or invalid', async () => {
      const config = { get: jest.fn().mockReturnValue('') } as unknown as ConfigService;
      const service = new FcmService(config);
      service.onModuleInit();

      expect(service.isConfigured()).toBe(false);
      await expect(
        service.send('t1', { title: 't', body: 'b' }),
      ).rejects.toThrow('FCM not configured');

      const badConfig = {
        get: jest.fn().mockReturnValue('{invalid-json'),
      } as unknown as ConfigService;
      const badService = new FcmService(badConfig);
      badService.onModuleInit();
      expect(badService.isConfigured()).toBe(false);
    });
  });
});

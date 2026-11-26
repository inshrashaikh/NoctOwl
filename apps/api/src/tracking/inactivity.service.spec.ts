import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { EscalationTrigger, TripStatus } from '@prisma/client';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import {
  INACTIVITY_QUEUE,
  InactivityProcessor,
} from './inactivity.processor';
import { InactivityService } from './inactivity.service';

describe('InactivityService & Processor', () => {
  let service: InactivityService;
  let processor: InactivityProcessor;
  let queue: {
    add: jest.Mock;
    getJob: jest.Mock;
  };
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
  };
  let prisma: {
    trip: { findUnique: jest.Mock };
    tripLocation: { findMany: jest.Mock };
  };
  let escalationService: {
    escalate: jest.Mock;
  };
  let notificationService: {
    sendSystemAlert: jest.Mock;
  };
  let trackingGateway: {
    broadcastInactivityCheck: jest.Mock;
  };

  beforeEach(async () => {
    queue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' }),
      getJob: jest.fn(),
    };
    const store = new Map<string, string>();
    redis = {
      get: jest.fn(async (key: string) => store.get(key) ?? null),
      set: jest.fn(async (key: string, val: string) => {
        store.set(key, val);
      }),
    };
    prisma = {
      trip: { findUnique: jest.fn() },
      tripLocation: { findMany: jest.fn() },
    };
    escalationService = {
      escalate: jest.fn(),
    };
    notificationService = {
      sendSystemAlert: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };
    trackingGateway = {
      broadcastInactivityCheck: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        InactivityService,
        InactivityProcessor,
        { provide: getQueueToken(INACTIVITY_QUEUE), useValue: queue },
        { provide: RedisService, useValue: redis },
        { provide: PrismaService, useValue: prisma },
        { provide: GuardianEscalationService, useValue: escalationService },
        { provide: NotificationService, useValue: notificationService },
        { provide: TrackingGateway, useValue: trackingGateway },
      ],
    }).compile();

    service = moduleRef.get(InactivityService);
    processor = moduleRef.get(InactivityProcessor);
  });

  describe('InactivityService', () => {
    it('schedules 10m delayed job on trip start', async () => {
      await service.scheduleInactivityCheck('trip-1', 'user-1', 600000);

      expect(queue.add).toHaveBeenCalledWith(
        'inactivity-check-10m',
        { tripId: 'trip-1', userId: 'user-1' },
        expect.objectContaining({
          jobId: 'inactivity-check-trip-1',
          delay: 600000,
        }),
      );
    });

    it('markSafe sets Redis safe-check and removes pending follow-up job', async () => {
      const mockJob = { remove: jest.fn().mockResolvedValue(undefined) };
      queue.getJob.mockImplementation(async (id: string) => {
        if (id.includes('inactivity-check-15m-trip-1')) return mockJob;
        return null;
      });

      const result = await service.markSafe('trip-1', 'user-1');

      expect(result.safe).toBe(true);
      expect(redis.set).toHaveBeenCalledWith('safe-check:trip-1', '1', 3600);
      expect(mockJob.remove).toHaveBeenCalled();
    });
  });

  describe('InactivityProcessor', () => {
    it('worker inactivity-check-10m prompts user and queues 15m check when user is stopped', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        status: TripStatus.ACTIVE,
      });
      // 3 locations with near 0 speed
      prisma.tripLocation.findMany.mockResolvedValue([
        { speed: 0.1, timestamp: new Date() },
        { speed: 0.0, timestamp: new Date() },
        { speed: 0.2, timestamp: new Date() },
      ]);

      await processor.process({
        name: 'inactivity-check-10m',
        data: { tripId: 'trip-1', userId: 'user-1' },
      } as any);

      expect(trackingGateway.broadcastInactivityCheck).toHaveBeenCalled();
      expect(notificationService.sendSystemAlert).toHaveBeenCalled();
      expect(queue.add).toHaveBeenCalledWith(
        'inactivity-check-15m',
        { tripId: 'trip-1', userId: 'user-1' },
        expect.objectContaining({
          jobId: 'inactivity-check-15m-trip-1',
          delay: 300000,
        }),
      );
    });

    it('worker inactivity-check-15m skips escalation if safe-check was acknowledged in Redis', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        status: TripStatus.ACTIVE,
      });
      await redis.set('safe-check:trip-1', '1');

      await processor.process({
        name: 'inactivity-check-15m',
        data: { tripId: 'trip-1', userId: 'user-1' },
      } as any);

      expect(escalationService.escalate).not.toHaveBeenCalled();
    });

    it('worker inactivity-check-15m calls escalation if safe-check was not acknowledged', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        status: TripStatus.ACTIVE,
      });

      await processor.process({
        name: 'inactivity-check-15m',
        data: { tripId: 'trip-1', userId: 'user-1' },
      } as any);

      expect(escalationService.escalate).toHaveBeenCalledWith(
        'user-1',
        'trip-1',
        EscalationTrigger.INACTIVITY,
      );
    });
  });
});

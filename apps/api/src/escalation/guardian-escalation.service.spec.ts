import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import {
  DeliveryStatus,
  EscalationTarget,
  EscalationTrigger,
} from '@prisma/client';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  EscalationProcessor,
  GUARDIAN_ESCALATION_QUEUE,
} from './escalation.processor';
import { GuardianEscalationService } from './guardian-escalation.service';

describe('GuardianEscalationService', () => {
  let service: GuardianEscalationService;
  let prisma: {
    user: { findUnique: jest.Mock };
    escalationEvent: { create: jest.Mock; update: jest.Mock; findFirst: jest.Mock };
  };
  let queue: { add: jest.Mock };
  let notificationService: { sendSystemAlert: jest.Mock };

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn() },
      escalationEvent: {
        create: jest.fn().mockImplementation((args) => ({ id: 'evt-1', ...args.data })),
        update: jest.fn().mockImplementation((args) => ({ id: args.where.id, ...args.data })),
        findFirst: jest.fn(),
      },
    };
    queue = { add: jest.fn() };
    notificationService = { sendSystemAlert: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        GuardianEscalationService,
        { provide: PrismaService, useValue: prisma },
        { provide: getQueueToken(GUARDIAN_ESCALATION_QUEUE), useValue: queue },
        { provide: NotificationService, useValue: notificationService },
      ],
    }).compile();

    service = moduleRef.get(GuardianEscalationService);
  });

  it('queues SMS job with correct delay and sends push', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Asha',
      escalationConfig: {
        push: true,
        sms: true,
        call: true,
        smsDelay: 120,
        callDelay: 300,
      },
      guardians: [
        { id: 'g-1', name: 'Papa', phone: '+919876543210', priority: 1 },
      ],
    });

    await service.escalate('user-1', 'trip-1', EscalationTrigger.ROUTE_DEVIATION);

    // 1. Push EscalationEvent created with PENDING then updated to SENT
    expect(prisma.escalationEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          tripId: 'trip-1',
          targetType: EscalationTarget.PUSH,
          triggerType: EscalationTrigger.ROUTE_DEVIATION,
          status: DeliveryStatus.PENDING,
        }),
      }),
    );
    expect(notificationService.sendSystemAlert).toHaveBeenCalled();
    expect(prisma.escalationEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'evt-1' },
        data: expect.objectContaining({
          status: DeliveryStatus.SENT,
        }),
      }),
    );

    // 2. SMS job queued with 120 * 1000 = 120000ms delay
    expect(queue.add).toHaveBeenCalledWith(
      'guardian-sms',
      {
        userId: 'user-1',
        tripId: 'trip-1',
        trigger: EscalationTrigger.ROUTE_DEVIATION,
      },
      { delay: 120000 },
    );

    // 3. Call job queued with 300 * 1000 = 300000ms delay
    expect(queue.add).toHaveBeenCalledWith(
      'guardian-call',
      {
        userId: 'user-1',
        tripId: 'trip-1',
        trigger: EscalationTrigger.ROUTE_DEVIATION,
      },
      { delay: 300000 },
    );
  });

  it('respects user config when SMS is disabled', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      escalationConfig: {
        push: true,
        sms: false,
        call: false,
      },
      guardians: [
        { id: 'g-1', name: 'Papa', phone: '+919876543210', priority: 1 },
      ],
    });

    await service.escalate('user-1', 'trip-1', EscalationTrigger.INACTIVITY);

    expect(prisma.escalationEvent.create).toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });
});

describe('EscalationProcessor', () => {
  let processor: EscalationProcessor;
  let prisma: {
    user: { findUnique: jest.Mock };
    escalationEvent: {
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
  };
  let configService: { get: jest.Mock };
  let redis: { get: jest.Mock };

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn() },
      escalationEvent: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };
    configService = {
      get: jest.fn(),
    };
    redis = {
      get: jest.fn(),
    };

    processor = new EscalationProcessor(
      prisma as any,
      configService as any,
      redis as any,
    );
  });

  it('marks status FAILED when Twilio is not configured', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      guardians: [{ id: 'g-1', phone: '+919876543210' }],
    });
    prisma.escalationEvent.findFirst.mockResolvedValue({
      id: 'evt-pending-1',
    });
    configService.get.mockReturnValue(undefined); // No Twilio SID

    await processor.process({
      name: 'guardian-sms',
      data: {
        userId: 'user-1',
        tripId: 'trip-1',
        trigger: EscalationTrigger.ROUTE_DEVIATION,
      },
    } as any);

    expect(prisma.escalationEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'evt-pending-1' },
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
        }),
      }),
    );
  });

  it('marks status SKIPPED when escalation is cancelled in Redis', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      guardians: [{ id: 'g-1', phone: '+919876543210' }],
    });
    prisma.escalationEvent.findFirst.mockResolvedValue({
      id: 'evt-pending-2',
    });
    redis.get.mockResolvedValue('1'); // escalation:cancelled:trip-1 is set

    await processor.process({
      name: 'guardian-sms',
      data: {
        userId: 'user-1',
        tripId: 'trip-1',
        trigger: EscalationTrigger.ROUTE_DEVIATION,
      },
    } as any);

    expect(prisma.escalationEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'evt-pending-2' },
        data: expect.objectContaining({
          status: DeliveryStatus.SKIPPED,
        }),
      }),
    );
  });
});

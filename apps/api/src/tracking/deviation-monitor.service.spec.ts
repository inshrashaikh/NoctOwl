import { Test } from '@nestjs/testing';
import { EscalationTrigger } from '@prisma/client';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import { DeviationMonitorService } from './deviation-monitor.service';

describe('DeviationMonitorService', () => {
  let service: DeviationMonitorService;
  let prisma: { routeCache: { findUnique: jest.Mock } };
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
    setIfNotExists: jest.Mock;
    lpush: jest.Mock;
    lrange: jest.Mock;
    ltrim: jest.Mock;
  };
  let trackingGateway: { broadcastDeviation: jest.Mock };
  let escalationService: { escalate: jest.Mock };

  beforeEach(async () => {
    prisma = {
      routeCache: { findUnique: jest.fn() },
    };

    const redisStore = new Map<string, string>();
    const redisLists = new Map<string, string[]>();

    redis = {
      get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
      set: jest.fn(async (key: string, val: string) => {
        redisStore.set(key, val);
      }),
      setIfNotExists: jest.fn(async (key: string, val: string) => {
        if (redisStore.has(key)) return false;
        redisStore.set(key, val);
        return true;
      }),
      lpush: jest.fn(async (key: string, ...vals: string[]) => {
        const list = redisLists.get(key) || [];
        list.unshift(...vals);
        redisLists.set(key, list);
        return list.length;
      }),
      lrange: jest.fn(async (key: string, start: number, stop: number) => {
        const list = redisLists.get(key) || [];
        const end = stop < 0 ? list.length + stop + 1 : stop + 1;
        return list.slice(start, end);
      }),
      ltrim: jest.fn(async (key: string, start: number, stop: number) => {
        const list = redisLists.get(key) || [];
        const end = stop < 0 ? list.length + stop + 1 : stop + 1;
        redisLists.set(key, list.slice(start, end));
        return 'OK';
      }),
    };
    trackingGateway = {
      broadcastDeviation: jest.fn(),
    };
    escalationService = {
      escalate: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        DeviationMonitorService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: TrackingGateway, useValue: trackingGateway },
        { provide: GuardianEscalationService, useValue: escalationService },
      ],
    }).compile();

    service = moduleRef.get(DeviationMonitorService);
  });

  it('triggers escalation when 3 consecutive points deviate > 500m', async () => {
    // Encoded polyline along 19.865, 75.318 to 19.866, 75.319
    // We mock legs with shapes
    prisma.routeCache.findUnique.mockResolvedValue({
      tripId: 'trip-1',
      routeData: {
        trip: {
          legs: [
            {
              shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', // mock or valid polyline
            },
          ],
        },
      },
    });

    // History in Redis already has 2 deviations > 500m
    await redis.lpush('deviation:trip-1', '720', '650');

    // Current point far away (e.g. 19.95, 75.45)
    const result = await service.checkDeviation('trip-1', 'user-1', 19.95, 75.45);

    expect(result.distanceMeters).toBeGreaterThan(500);
    expect(result.consecutiveDeviations).toBe(3);
    expect(result.escalated).toBe(true);
    expect(escalationService.escalate).toHaveBeenCalledWith(
      'user-1',
      'trip-1',
      EscalationTrigger.ROUTE_DEVIATION,
    );
    expect(trackingGateway.broadcastDeviation).toHaveBeenCalled();
  });

  it('does not trigger escalation when deviation is under 3 consecutive points', async () => {
    prisma.routeCache.findUnique.mockResolvedValue({
      tripId: 'trip-1',
      routeData: {
        trip: {
          legs: [{ shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }],
        },
      },
    });

    // Previous history only had 1 deviation
    await redis.lpush('deviation:trip-1', '600');

    const result = await service.checkDeviation('trip-1', 'user-1', 19.95, 75.45);

    expect(result.distanceMeters).toBeGreaterThan(500);
    expect(result.consecutiveDeviations).toBe(2);
    expect(result.escalated).toBe(false);
    expect(escalationService.escalate).not.toHaveBeenCalled();
  });

  it('ingests 3 far locations, asserts escalation called once (not 3 times) due to deduplication', async () => {
    prisma.routeCache.findUnique.mockResolvedValue({
      tripId: 'trip-1',
      routeData: {
        trip: {
          legs: [{ shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }],
        },
      },
    });

    // Point 1 (deviated)
    await service.check('trip-1', 19.95, 75.45, 'user-1');
    expect(escalationService.escalate).toHaveBeenCalledTimes(0);

    // Point 2 (deviated)
    await service.check('trip-1', 19.96, 75.46, 'user-1');
    expect(escalationService.escalate).toHaveBeenCalledTimes(0);

    // Point 3 (deviated - 3rd consecutive, triggers escalation)
    await service.check('trip-1', 19.97, 75.47, 'user-1');
    expect(escalationService.escalate).toHaveBeenCalledTimes(1);

    // Point 4 (deviated - 4th consecutive, but already triggered within cooldown)
    await service.check('trip-1', 19.98, 75.48, 'user-1');
    expect(escalationService.escalate).toHaveBeenCalledTimes(1);
  });

  it('ignores poor-accuracy GPS spikes (> 75m) so weak signal does not cause false alerts', async () => {
    const result = await service.check('trip-1', 19.95, 75.45, 'user-1', 120);
    expect(result.distanceMeters).toBe(0);
    expect(result.escalated).toBe(false);
    expect(prisma.routeCache.findUnique).not.toHaveBeenCalled();
  });

  it('delegates to unified EmergencyEventService when wired (AWAITING_CONFIRMATION flow)', async () => {
    const reportDetectedEvent = jest.fn().mockResolvedValue({
      id: 'ev-dev-1',
      state: 'AWAITING_CONFIRMATION',
      confirmationDeadlineAt: new Date('2026-12-10T19:00:00Z'),
    });
    const moduleWithEmergency = await Test.createTestingModule({
      providers: [
        DeviationMonitorService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: TrackingGateway, useValue: trackingGateway },
        { provide: GuardianEscalationService, useValue: escalationService },
        {
          provide: require('../safety/emergency-event.service')
            .EmergencyEventService,
          useValue: { reportDetectedEvent },
        },
      ],
    }).compile();

    const wiredService = moduleWithEmergency.get(DeviationMonitorService);
    prisma.routeCache.findUnique.mockResolvedValue({
      tripId: 'trip-1',
      routeData: { trip: { legs: [{ shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }] } },
    });
    await redis.lpush('deviation:trip-1', '700', '710');

    const res = await wiredService.check('trip-1', 19.95, 75.45, 'user-1', 12);
    expect(res.emergencyEventId).toBe('ev-dev-1');
    expect(res.state).toBe('AWAITING_CONFIRMATION');
    expect(reportDetectedEvent).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        source: 'ROUTE_DEVIATION',
        tripId: 'trip-1',
        countdownSeconds: 45,
      }),
    );
    expect(escalationService.escalate).not.toHaveBeenCalled();
  });
});

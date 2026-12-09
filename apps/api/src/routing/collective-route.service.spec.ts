import { CollectiveTimeWindow, TripStatus } from '@prisma/client';
import {
  COLLECTIVE_PRIVACY_THRESHOLD,
  CollectiveRouteService,
  computeEvidenceDecayWeight,
  resolveCollectiveTimeWindow,
} from './collective-route.service';

describe('CollectiveRouteService', () => {
  it('separates IST time windows cleanly', () => {
    // 20:00 IST = 14:30 UTC -> EVENING
    expect(resolveCollectiveTimeWindow(new Date('2026-12-09T14:30:00Z'))).toBe(
      CollectiveTimeWindow.EVENING,
    );
    // 23:30 IST = 18:00 UTC -> LATE_NIGHT
    expect(resolveCollectiveTimeWindow(new Date('2026-12-09T18:00:00Z'))).toBe(
      CollectiveTimeWindow.LATE_NIGHT,
    );
    // 03:30 IST = 22:00 UTC -> EARLY_MORNING
    expect(resolveCollectiveTimeWindow(new Date('2026-12-09T22:00:00Z'))).toBe(
      CollectiveTimeWindow.EARLY_MORNING,
    );
    // 11:00 IST = 05:30 UTC -> DAYTIME
    expect(resolveCollectiveTimeWindow(new Date('2026-12-09T05:30:00Z'))).toBe(
      CollectiveTimeWindow.DAYTIME,
    );
  });

  it('decays aging evidence and expires evidence older than 90 days', () => {
    const now = new Date('2026-12-09T18:00:00Z');
    expect(
      computeEvidenceDecayWeight(new Date('2026-12-01T18:00:00Z'), now),
    ).toBe(1.0);
    expect(
      computeEvidenceDecayWeight(new Date('2026-10-25T18:00:00Z'), now),
    ).toBe(0.6);
    expect(
      computeEvidenceDecayWeight(new Date('2026-09-25T18:00:00Z'), now),
    ).toBe(0.3);
    expect(
      computeEvidenceDecayWeight(new Date('2026-08-01T18:00:00Z'), now),
    ).toBe(0);
  });

  it('suppresses corridor memory below k=5 distinct contributors and never equates popularity with safety', async () => {
    const atDate = new Date('2026-12-09T18:00:00Z'); // LATE_NIGHT IST
    const prismaMock = {
      collectiveSegmentMemory: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'mem-1',
            segmentKey: 'cell:19.876_75.343',
            segmentName: 'Kranti Chowk Corridor',
            timeWindow: CollectiveTimeWindow.LATE_NIGHT,
            centerLat: 19.8762,
            centerLon: 75.3433,
            contributors: [
              { userId: 'u1', lastContributedAt: atDate },
              { userId: 'u2', lastContributedAt: atDate },
              { userId: 'u3', lastContributedAt: atDate },
              { userId: 'u4', lastContributedAt: atDate },
            ],
          },
        ]),
      },
    };

    const service = new CollectiveRouteService(prismaMock as never);
    const result = await service.evaluateCorridorMemory(
      [
        [75.34, 19.875],
        [75.346, 19.878],
      ],
      1,
      atDate,
    );

    expect(result.available).toBe(false);
    expect(result.minimumThreshold).toBe(COLLECTIVE_PRIVACY_THRESHOLD);
    expect(result.distinctUsersBucket).toBe('SUPPRESSED');
    expect(result.disclaimer).toContain('NOT proof of safety');
    expect(result.verifiedCommunityReports).toBe(1);
  });

  it('aggregates distinct contributors >= 5 with decay weighting and ignores expired evidence', async () => {
    const atDate = new Date('2026-12-09T18:00:00Z');
    const freshDate = new Date('2026-12-05T18:00:00Z');
    const agingDate = new Date('2026-10-25T18:00:00Z');
    const expiredDate = new Date('2026-07-01T18:00:00Z');

    const prismaMock = {
      collectiveSegmentMemory: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'mem-1',
            segmentKey: 'cell:19.876_75.343',
            segmentName: 'Jalna Road',
            timeWindow: CollectiveTimeWindow.LATE_NIGHT,
            centerLat: 19.8762,
            centerLon: 75.3433,
            contributors: [
              { userId: 'u1', lastContributedAt: freshDate },
              { userId: 'u2', lastContributedAt: freshDate },
              { userId: 'u3', lastContributedAt: freshDate },
              { userId: 'u4', lastContributedAt: freshDate },
              { userId: 'u5', lastContributedAt: agingDate },
              { userId: 'u-expired', lastContributedAt: expiredDate },
            ],
          },
        ]),
      },
    };

    const service = new CollectiveRouteService(prismaMock as never);
    const result = await service.evaluateCorridorMemory(
      [
        [75.34, 19.875],
        [75.346, 19.878],
      ],
      2,
      atDate,
    );

    expect(result.available).toBe(true);
    expect(result.distinctUsersBucket).toBe('5-9');
    expect(result.staleContributorsReduced).toBe(1);
    expect(result.freshnessWeight).toBeLessThan(1.0);
    expect(result.note).toContain('does NOT guarantee safety');
  });

  it('records consented completed journeys deduplicated per user & segment (not per GPS ping)', async () => {
    const upsertContributor = jest.fn().mockResolvedValue({ id: 'c1' });
    const prismaMock = {
      userConsent: {
        findUnique: jest.fn().mockResolvedValue({
          granted: true,
          revokedAt: null,
        }),
      },
      trip: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'trip-1',
          userId: 'user-1',
          status: TripStatus.COMPLETED,
          startTime: new Date('2026-12-09T18:00:00Z'),
          endTime: new Date('2026-12-09T18:20:00Z'),
          // Multiple GPS pings inside the exact same spatial cell
          locations: [
            { lat: 19.8761, lon: 75.3431, timestamp: new Date() },
            { lat: 19.8762, lon: 75.3432, timestamp: new Date() },
            { lat: 19.8763, lon: 75.3433, timestamp: new Date() },
          ],
        }),
      },
      aurangabadRiskSegment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      collectiveSegmentMemory: {
        upsert: jest.fn().mockResolvedValue({ id: 'mem-1' }),
        update: jest.fn().mockResolvedValue({ id: 'mem-1' }),
      },
      collectiveSegmentContributor: {
        upsert: upsertContributor,
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn().mockResolvedValue([
          { lastContributedAt: new Date('2026-12-09T18:20:00Z') },
        ]),
      },
    };

    const service = new CollectiveRouteService(prismaMock as never);
    await service.recordCompletedTrip('user-1', 'trip-1');

    // 3 GPS pings in same cell produced only 1 contributor upsert
    expect(upsertContributor).toHaveBeenCalledTimes(1);
  });
});

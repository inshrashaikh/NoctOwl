import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ReportCategory,
  ReportModerationStatus,
  Role,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CommunityReportsService } from './community-reports.service';

describe('CommunityReportsService', () => {
  let service: CommunityReportsService;
  let prisma: {
    communityReport: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    reportAbuseFlag: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
    userConsent: {
      upsert: jest.Mock;
    };
  };
  let redis: { get: jest.Mock; set: jest.Mock };

  beforeEach(async () => {
    prisma = {
      communityReport: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn().mockImplementation(async ({ data }) => ({
          id: 'rep-new',
          ...data,
          confirmationCount: 1,
          flagCount: 0,
        })),
        update: jest.fn().mockImplementation(async ({ where, data }) => ({
          id: where.id,
          ...data,
        })),
      },
      reportAbuseFlag: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'flag-1' }),
      },
      userConsent: { upsert: jest.fn().mockResolvedValue({}) },
    };
    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        CommunityReportsService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = moduleRef.get(CommunityReportsService);
  });

  it('rejects report submission without explicit user consent', async () => {
    await expect(
      service.createReport('u1', {
        lat: 19.8762,
        lon: 75.3433,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Streetlights are completely off here.',
        consentGranted: false,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces burst and hourly rate limits', async () => {
    redis.get.mockResolvedValueOnce('1');
    await expect(
      service.createReport('u1', {
        lat: 19.8762,
        lon: 75.3433,
        category: ReportCategory.ROAD_HAZARD,
        description: 'Deep pothole near main lane.',
        consentGranted: true,
      }),
    ).rejects.toThrow(HttpException);

    redis.get.mockResolvedValueOnce(null).mockResolvedValueOnce('5');
    await expect(
      service.createReport('u1', {
        lat: 19.8762,
        lon: 75.3433,
        category: ReportCategory.ROAD_HAZARD,
        description: 'Deep pothole near main lane.',
        consentGranted: true,
      }),
    ).rejects.toThrow(HttpException);
  });

  it('corroborates nearby duplicate reports within 100m instead of creating duplicate pins', async () => {
    prisma.communityReport.findMany.mockResolvedValue([
      {
        id: 'rep-existing',
        userId: 'other-user',
        lat: 19.87621,
        lon: 75.34331,
        confirmationCount: 1,
      },
    ]);
    prisma.communityReport.update.mockResolvedValue({
      id: 'rep-existing',
      confirmationCount: 2,
      moderationStatus: ReportModerationStatus.UNVERIFIED,
    });

    const res = await service.createReport('u1', {
      lat: 19.8762,
      lon: 75.3433,
      category: ReportCategory.POOR_LIGHTING,
      description: 'Dark stretch with non-working lamps.',
      consentGranted: true,
    });

    expect(res.deduplicated).toBe(true);
    expect(res.report.confirmationCount).toBe(2);
    expect(prisma.communityReport.create).not.toHaveBeenCalled();
  });

  it('prevents same user from submitting duplicate report in same spot', async () => {
    prisma.communityReport.findMany.mockResolvedValue([
      {
        id: 'rep-own',
        userId: 'u1',
        lat: 19.87621,
        lon: 75.34331,
      },
    ]);

    await expect(
      service.createReport('u1', {
        lat: 19.8762,
        lon: 75.3433,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Same dark stretch again.',
        consentGranted: true,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('creates new UNVERIFIED report with expiry and records consent', async () => {
    const res = await service.createReport('u1', {
      lat: 19.8762,
      lon: 75.3433,
      category: ReportCategory.VEHICLE_BREAKDOWN,
      description: 'Truck stalled blocking left lane.',
      imageUrl: 'https://example.com/photo.jpg',
      consentGranted: true,
    });

    expect(res.deduplicated).toBe(false);
    expect(res.report.moderationStatus).toBe(ReportModerationStatus.UNVERIFIED);
    expect(prisma.userConsent.upsert).toHaveBeenCalled();
  });

  it('auto-disputes report after 3 abuse flags and supports admin moderation & deletion ownership', async () => {
    prisma.communityReport.findUnique.mockResolvedValue({
      id: 'rep-1',
      userId: 'u1',
      flagCount: 2,
      moderationStatus: ReportModerationStatus.UNVERIFIED,
      deletedAt: null,
    });
    prisma.communityReport.update.mockResolvedValueOnce({
      flagCount: 3,
      moderationStatus: ReportModerationStatus.DISPUTED,
    });

    const flagRes = await service.flagReport('rep-1', 'u2', {
      reason: 'Fake spam report',
    });
    expect(flagRes.moderationStatus).toBe(ReportModerationStatus.DISPUTED);

    await expect(
      service.deleteReport('rep-1', 'stranger', Role.USER),
    ).rejects.toThrow(ForbiddenException);

    const modRes = await service.moderateReport('rep-1', 'admin-1', {
      status: ReportModerationStatus.VERIFIED,
      moderationNotes: 'Confirmed via municipal log',
    });
    expect(modRes.moderationStatus).toBe(ReportModerationStatus.VERIFIED);

    const delRes = await service.deleteReport('rep-1', 'u1', Role.USER);
    expect(delRes).toEqual({ deleted: true, id: 'rep-1' });
  });

  it('rejects invalid imageUrl schemes and duplicate abuse flags', async () => {
    await expect(
      service.createReport('u1', {
        lat: 19.8762,
        lon: 75.3433,
        category: ReportCategory.ROAD_HAZARD,
        description: 'Bad image URL check.',
        imageUrl: 'http://insecure.local/x.png',
        consentGranted: true,
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.communityReport.findUnique.mockResolvedValue({
      id: 'rep-1',
      userId: 'u1',
      flagCount: 1,
      moderationStatus: ReportModerationStatus.UNVERIFIED,
      deletedAt: null,
    });
    prisma.reportAbuseFlag.findUnique.mockResolvedValueOnce({ id: 'prior' });
    await expect(
      service.flagReport('rep-1', 'u2', { reason: 'Already flagged' }),
    ).rejects.toThrow(ConflictException);
  });
});

import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  DataSourceType,
  RiskCategory,
  RiskDayType,
  RiskTimeBucket,
  RiskZoneType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CityRiskService } from './city-risk.service';

describe('CityRiskService', () => {
  let service: CityRiskService;
  let prisma: {
    $queryRaw: jest.Mock;
    riskZoneScore: { findMany: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      $queryRaw: jest.fn(),
      riskZoneScore: { findMany: jest.fn() },
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        CityRiskService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = moduleRef.get(CityRiskService);
  });

  it.each([
    ['NaN lat', Number.NaN, 77.5],
    ['lat below -90', -90.1, 77.5],
    ['lat above 90', 90.1, 77.5],
    ['NaN lon', 12.9, Number.NaN],
    ['lon below -180', 12.9, -180.1],
    ['lon above 180', 12.9, 180.1],
  ])('rejects invalid coordinates (%s)', async (_label, lat, lon) => {
    await expect(service.lookupByCoordinates({ lat, lon })).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('returns matched=false with null city and zone when outside all coverage', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const result = await service.lookupByCoordinates({
      lat: 12.9716,
      lon: 77.5946,
    });

    expect(result).toEqual({
      matched: false,
      city: null,
      zone: null,
      scores: [],
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.riskZoneScore.findMany).not.toHaveBeenCalled();
  });

  it('returns matched=false with city when inside city boundary but outside any RiskZone', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        id: 'city-1',
        slug: 'test-city',
        name: 'Test City',
        countryCode: 'IN',
        timezone: 'Asia/Kolkata',
      },
    ]);

    const result = await service.lookupByCoordinates({
      lat: 12.9716,
      lon: 77.5946,
    });

    expect(result).toEqual({
      matched: false,
      city: {
        id: 'city-1',
        slug: 'test-city',
        name: 'Test City',
        countryCode: 'IN',
        timezone: 'Asia/Kolkata',
      },
      zone: null,
      scores: [],
    });
  });

  it('returns matched zone, city, and filtered current scores when inside a RiskZone', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        zoneId: 'zone-1',
        zoneSlug: 'central',
        zoneName: 'Central Ward',
        zoneType: RiskZoneType.WARD,
        centroidLat: 12.9716,
        centroidLon: 77.5946,
        areaSqKm: 2.5,
        attributes: { streetLightingCoverage: 0.75 },
        cityId: 'city-1',
        citySlug: 'test-city',
        cityName: 'Test City',
        countryCode: 'IN',
        timezone: 'Asia/Kolkata',
      },
    ]);
    const effectiveFrom = new Date();
    prisma.riskZoneScore.findMany.mockResolvedValueOnce([
      {
        id: 'score-1',
        category: RiskCategory.ACCIDENT,
        timeBucket: RiskTimeBucket.LATE_NIGHT,
        dayType: RiskDayType.WEEKEND,
        riskScore: 0.42,
        incidentCount: 8,
        severityIndex: 0.3,
        confidence: 0.9,
        features: { junctions: 14 },
        sourceVersion: '2026.1',
        effectiveFrom,
        source: {
          code: 'official-traffic',
          name: 'Official Traffic Data',
          sourceType: DataSourceType.OFFICIAL_OPEN_DATA,
        },
      },
    ]);

    const result = await service.lookupByCoordinates({
      lat: 12.9716,
      lon: 77.5946,
      category: RiskCategory.ACCIDENT,
      timeBucket: RiskTimeBucket.LATE_NIGHT,
      dayType: RiskDayType.WEEKEND,
    });

    expect(prisma.riskZoneScore.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          riskZoneId: 'zone-1',
          isCurrent: true,
          category: RiskCategory.ACCIDENT,
          timeBucket: RiskTimeBucket.LATE_NIGHT,
          dayType: RiskDayType.WEEKEND,
        },
      }),
    );
    expect(result.matched).toBe(true);
    expect(result.city?.slug).toBe('test-city');
    expect(result.zone?.slug).toBe('central');
    expect(result.scores).toHaveLength(1);
    expect(result.scores[0].riskScore).toBe(0.42);
  });
});

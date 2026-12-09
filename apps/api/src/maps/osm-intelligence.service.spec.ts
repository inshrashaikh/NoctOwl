import { HttpService } from '@nestjs/axios';
import { Test } from '@nestjs/testing';
import { FacilityCategory } from '@prisma/client';
import { of, throwError } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { OsmIntelligenceService } from './osm-intelligence.service';

describe('OsmIntelligenceService', () => {
  let service: OsmIntelligenceService;
  let prisma: {
    overpassBboxCache: { findUnique: jest.Mock; upsert: jest.Mock };
    cachedMapFeature: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      upsert: jest.Mock;
    };
    riskZone: { findMany: jest.Mock };
  };
  let redis: { get: jest.Mock; set: jest.Mock };
  let http: { post: jest.Mock; get: jest.Mock };

  beforeEach(async () => {
    prisma = {
      overpassBboxCache: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      cachedMapFeature: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      riskZone: { findMany: jest.fn().mockResolvedValue([]) },
    };
    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    };
    http = {
      post: jest.fn(),
      get: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        OsmIntelligenceService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: HttpService, useValue: http },
      ],
    }).compile();

    service = moduleRef.get(OsmIntelligenceService);
  });

  it('returns cached features when fresh bbox cache hits', async () => {
    const future = new Date(Date.now() + 60_000);
    prisma.overpassBboxCache.findUnique.mockResolvedValue({
      status: 'OK',
      fetchedAt: new Date('2026-12-09T00:00:00.000Z'),
      expiresAt: future,
    });
    prisma.cachedMapFeature.findMany.mockResolvedValue([
      { id: 'f1', category: FacilityCategory.POLICE_STATION, name: 'PS' },
    ]);

    const res = await service.getFeaturesInBbox({
      minLat: 19.86,
      maxLat: 19.89,
      minLon: 75.32,
      maxLon: 75.36,
    });

    expect(res.cacheStatus).toBe('HIT');
    expect(res.features).toHaveLength(1);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('fetches Overpass and caches mapped features on cache miss', async () => {
    http.post.mockReturnValueOnce(
      of({
        data: {
          elements: [
            {
              type: 'node',
              id: 101,
              lat: 19.876,
              lon: 75.343,
              tags: { amenity: 'hospital', name: 'Apex Hospital', opening_hours: '24/7' },
            },
          ],
        },
      }),
    );

    const res = await service.getFeaturesInBbox({
      minLat: 19.86,
      maxLat: 19.89,
      minLon: 75.32,
      maxLon: 75.36,
    });

    expect(res.cacheStatus).toBe('FRESH');
    expect(prisma.cachedMapFeature.upsert).toHaveBeenCalled();
    expect(prisma.overpassBboxCache.upsert).toHaveBeenCalled();
  });

  it('falls back gracefully to UNAVAILABLE or STALE_FALLBACK when Overpass fails', async () => {
    http.post.mockReturnValue(throwError(() => new Error('Network error')));

    const res = await service.getFeaturesInBbox({
      minLat: 19.86,
      maxLat: 19.89,
      minLon: 75.32,
      maxLon: 75.36,
    });

    expect(res.cacheStatus).toBe('UNAVAILABLE');
    expect(prisma.overpassBboxCache.upsert).toHaveBeenCalled();
  });

  it('parses direct coordinate searches and caches Nominatim lookups', async () => {
    const coordHits = await service.searchPlaces('19.8762, 75.3433');
    expect(coordHits[0].kind).toBe('COORDINATE');
    expect(coordHits[0].lat).toBe(19.8762);
    expect(coordHits[0].lon).toBe(75.3433);

    http.get.mockReturnValueOnce(
      of({
        data: [
          {
            place_id: 9,
            display_name: 'Kranti Chowk, Chhatrapati Sambhajinagar',
            lat: '19.872',
            lon: '75.331',
          },
        ],
      }),
    );
    const placeHits = await service.searchPlaces('Kranti Chowk');
    expect(placeHits[0].kind).toBe('NOMINATIM');
    expect(redis.set).toHaveBeenCalled();
  });

  it('uses stale fallback when Overpass is in Redis cooldown and classifies street_lamp, bus_stop, toilets, fuel, and construction tags', async () => {
    redis.get.mockResolvedValueOnce('1');
    prisma.cachedMapFeature.findMany.mockResolvedValueOnce([
      { id: 'stale-1', category: FacilityCategory.HOSPITAL, name: 'Stale Hosp' },
    ]);
    const cooldownRes = await service.getFeaturesInBbox({
      minLat: 19.86,
      maxLat: 19.89,
      minLon: 75.32,
      maxLon: 75.36,
    });
    expect(cooldownRes.cacheStatus).toBe('STALE_FALLBACK');

    redis.get.mockResolvedValue(null);
    http.post.mockReturnValueOnce(
      of({
        data: {
          elements: [
            { type: 'node', id: 1, lat: 19.87, lon: 75.34, tags: { highway: 'street_lamp' } },
            { type: 'node', id: 2, lat: 19.87, lon: 75.34, tags: { highway: 'bus_stop' } },
            { type: 'node', id: 3, lat: 19.87, lon: 75.34, tags: { amenity: 'toilets' } },
            { type: 'node', id: 4, lat: 19.87, lon: 75.34, tags: { amenity: 'fuel' } },
            { type: 'way', id: 5, center: { lat: 19.87, lon: 75.34 }, tags: { highway: 'construction' } },
          ],
        },
      }),
    );

    const freshRes = await service.getFeaturesInBbox({
      minLat: 19.86,
      maxLat: 19.89,
      minLon: 75.32,
      maxLon: 75.36,
    });
    expect(freshRes.cacheStatus).toBe('FRESH');
    expect(prisma.cachedMapFeature.upsert).toHaveBeenCalledTimes(5);
  });
});

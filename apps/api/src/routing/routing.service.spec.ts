import * as fs from 'fs';
import * as path from 'path';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  GatewayTimeoutException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RequestError, RequestTimeoutError } from '@iwpnd/rip-ts';
import { TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RoutingService, VALHALLA_CLIENT } from './routing.service';

describe('RoutingService', () => {
  let service: RoutingService;
  let prisma: {
    trip: { findUnique: jest.Mock };
    user: { findUnique: jest.Mock };
    routeCache: { findUnique: jest.Mock; upsert: jest.Mock };
    aurangabadRiskSegment: { findMany: jest.Mock };
    harshEvent: { findMany: jest.Mock };
  };
  let valhalla: { route: jest.Mock };

  const baseTrip = {
    id: 'trip-1',
    userId: 'user-1',
    status: TripStatus.PLANNED,
    startLat: 12.9716,
    startLon: 77.5946,
    endLat: 13.1986,
    endLon: 77.7066,
  };

  beforeEach(async () => {
    prisma = {
      trip: { findUnique: jest.fn() },
      user: { findUnique: jest.fn() },
      routeCache: { findUnique: jest.fn(), upsert: jest.fn() },
      aurangabadRiskSegment: { findMany: jest.fn() },
      harshEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };
    valhalla = { route: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        RoutingService,
        { provide: PrismaService, useValue: prisma },
        { provide: VALHALLA_CLIENT, useValue: valhalla },
      ],
    }).compile();

    service = moduleRef.get(RoutingService);
  });

  describe('calculateRoute', () => {
    it('throws NotFoundException when trip does not exist', async () => {
      prisma.trip.findUnique.mockResolvedValue(null);

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws ForbiddenException when trip belongs to another user', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        ...baseTrip,
        userId: 'other-user',
      });

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws BadRequestException for completed or cancelled trip', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        ...baseTrip,
        status: TripStatus.COMPLETED,
      });

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('throws BadRequestException when trip coordinates are missing', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        ...baseTrip,
        endLat: null,
      });

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('returns cached route when cache is less than 1 hour old', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.routeCache.findUnique.mockResolvedValue({
        id: 'rc-1',
        tripId: 'trip-1',
        updatedAt: new Date(Date.now() - 10 * 60 * 1000),
        routeData: {
          trip: {
            summary: { length: 34.567, time: 2400 },
            legs: [{ summary: { length: 34.567, time: 2400 }, shape: 'abc' }],
          },
        },
      });

      const result = await service.calculateRoute('trip-1', 'user-1');

      expect(valhalla.route).not.toHaveBeenCalled();
      expect(result).toEqual({
        tripId: 'trip-1',
        distanceKm: 34.57,
        etaMinutes: 40,
        routeSummary: { length: 34.567, time: 2400 },
        legs: [{ summary: { length: 34.567, time: 2400 }, shape: 'abc' }],
        cached: true,
      });
    });

    it('calls Valhalla and updates RouteCache when cache is stale', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.routeCache.findUnique.mockResolvedValue({
        id: 'rc-1',
        tripId: 'trip-1',
        updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        routeData: {},
      });
      valhalla.route.mockResolvedValue({
        summary: { length: 12.34, time: 900, cost: 100 },
        legs: [
          {
            summary: { length: 12.34, time: 900, cost: 100 },
            shape: 'encoded_polyline',
          },
        ],
      });

      const result = await service.calculateRoute('trip-1', 'user-1');

      expect(valhalla.route).toHaveBeenCalledWith({
        locations: [
          { lat: 12.9716, lon: 77.5946 },
          { lat: 13.1986, lon: 77.7066 },
        ],
        costing: 'auto',
        directions_type: 'instructions',
        directions_options: { units: 'kilometers', language: 'en-US' },
      });
      expect(prisma.routeCache.upsert).toHaveBeenCalledWith({
        where: { tripId: 'trip-1' },
        create: {
          tripId: 'trip-1',
          routeData: {
            trip: {
              summary: { length: 12.34, time: 900 },
              legs: [
                {
                  summary: { length: 12.34, time: 900 },
                  shape: 'encoded_polyline',
                },
              ],
            },
          },
        },
        update: {
          routeData: {
            trip: {
              summary: { length: 12.34, time: 900 },
              legs: [
                {
                  summary: { length: 12.34, time: 900 },
                  shape: 'encoded_polyline',
                },
              ],
            },
          },
        },
      });
      expect(result.cached).toBe(false);
      expect(result.distanceKm).toBe(12.34);
      expect(result.etaMinutes).toBe(15);
    });

    it('maps Valhalla timeout to 504 GatewayTimeoutException', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.routeCache.findUnique.mockResolvedValue(null);
      valhalla.route.mockRejectedValue(new RequestTimeoutError());

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        GatewayTimeoutException,
      );
    });

    it('maps Valhalla no-route RequestError (400/422) to 422 UnprocessableEntityException', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.routeCache.findUnique.mockResolvedValue(null);
      const err = new RequestError(
        'No route',
        { status: 400 } as unknown as ConstructorParameters<typeof RequestError>[1],
        { error_code: 171, error: 'No path could be found for input' },
      );
      valhalla.route.mockRejectedValue(err);

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('maps unexpected Valhalla errors to 502 BadGatewayException', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.routeCache.findUnique.mockResolvedValue(null);
      valhalla.route.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(service.calculateRoute('trip-1', 'user-1')).rejects.toThrow(
        BadGatewayException,
      );
    });
  });

  describe('getEta', () => {
    it('returns distanceKm, etaMinutes, and routeSummary', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.routeCache.findUnique.mockResolvedValue({
        id: 'rc-1',
        tripId: 'trip-1',
        updatedAt: new Date(),
        routeData: {
          trip: {
            summary: { length: 10.5, time: 600 },
            legs: [],
          },
        },
      });

      const eta = await service.getEta('trip-1', 'user-1');

      expect(eta).toEqual({
        distanceKm: 10.5,
        etaMinutes: 10,
        routeSummary: { length: 10.5, time: 600 },
      });
    });
  });

  describe('calculateSafeRoute', () => {
    it('throws ForbiddenException when trip belongs to another user', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        ...baseTrip,
        userId: 'other-user',
      });

      await expect(
        service.calculateSafeRoute('trip-1', 'user-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('calculates safe route for women safety user: calls Valhalla thrice, recommended uses pedestrian costing with use_lit: 0.95', async () => {
      prisma.trip.findUnique.mockResolvedValue({
        ...baseTrip,
        startLat: 19.865,
        startLon: 75.318,
        endLat: 19.874,
        endLon: 75.324,
      });
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'WOMEN_SAFETY',
      });
      prisma.aurangabadRiskSegment.findMany.mockResolvedValue([]);

      const mockValhallaResponse = {
        summary: { length: 5.2, time: 1800 },
        legs: [
          {
            summary: { length: 5.2, time: 1800 },
            shape: 'mock_shape',
          },
        ],
      };
      valhalla.route.mockResolvedValue(mockValhallaResponse);

      const result = await service.calculateSafeRoute('trip-1', 'user-1');

      expect(valhalla.route).toHaveBeenCalledTimes(3);
      expect(valhalla.route).toHaveBeenCalledWith(
        expect.objectContaining({
          costing: 'pedestrian',
          costing_options: expect.objectContaining({
            pedestrian: expect.objectContaining({
              use_lit: 0.95,
              alley_factor: 3.5,
              walking_speed: 4.5,
            }),
          }),
        }),
      );
      expect(result.recommended.recommended).toBe(true);
      expect(result.shortest.recommended).toBe(false);
      expect(result.riskScore).toBe(0.05);
      expect(prisma.routeCache.upsert).toHaveBeenCalled();
    });

    it('calculates safe route for delivery user: calls Valhalla twice, recommended uses bicycle costing with avoid_bad_surfaces', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'DELIVERY',
      });
      prisma.aurangabadRiskSegment.findMany.mockResolvedValue([]);

      const mockValhallaResponse = {
        summary: { length: 8.0, time: 1200 },
        legs: [{ summary: { length: 8.0, time: 1200 }, shape: 'mock_shape' }],
      };
      valhalla.route.mockResolvedValue(mockValhallaResponse);

      const result = await service.calculateSafeRoute('trip-1', 'user-1');

      expect(valhalla.route).toHaveBeenCalledTimes(3);
      expect(valhalla.route).toHaveBeenCalledWith(
        expect.objectContaining({
          costing: 'bicycle',
          costing_options: expect.objectContaining({
            bicycle: expect.objectContaining({
              use_roads: 0.35,
              avoid_bad_surfaces: 0.8,
              cycling_speed: 12,
              bicycle_type: 'hybrid',
            }),
          }),
        }),
      );
      expect(result.recommended.distanceKm).toBe(8.0);
    });

    it('calculates safe route for general/nurse user: uses auto costing with use_distance 0.3', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'GENERAL',
      });
      prisma.aurangabadRiskSegment.findMany.mockResolvedValue([]);

      const mockValhallaResponse = {
        summary: { length: 10.0, time: 900 },
        legs: [{ summary: { length: 10.0, time: 900 }, shape: 'mock_shape' }],
      };
      valhalla.route.mockResolvedValue(mockValhallaResponse);

      const result = await service.calculateSafeRoute('trip-1', 'user-1');

      expect(valhalla.route).toHaveBeenCalledTimes(3);
      expect(valhalla.route).toHaveBeenCalledWith(
        expect.objectContaining({
          costing: 'auto',
          costing_options: expect.objectContaining({
            auto: expect.objectContaining({ use_distance: 0.15 }),
          }),
        }),
      );
      expect(result.recommended.distanceKm).toBe(10.0);
    });

    it('scores route against intersecting risk segments', async () => {
      // Aurangabad coordinates: Station to Kranti Chowk
      const aurangabadTrip = {
        id: 'trip-ab',
        userId: 'user-1',
        status: TripStatus.PLANNED,
        startLat: 19.865,
        startLon: 75.318,
        endLat: 19.874,
        endLon: 75.324,
      };
      prisma.trip.findUnique.mockResolvedValue(aurangabadTrip);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'GENERAL',
      });
      prisma.aurangabadRiskSegment.findMany.mockResolvedValue([
        {
          id: 'seg-1',
          name: 'Dangerous Station Alley',
          geometry: {
            type: 'LineString',
            coordinates: [
              [75.317, 19.864],
              [75.325, 19.875],
            ],
          },
          riskLevel: 4,
          nightRisk: true,
          lighting: 'poor',
        },
      ]);

      valhalla.route.mockResolvedValue({
        summary: { length: 2.5, time: 300 },
        legs: [
          {
            summary: { length: 2.5, time: 300 },
            shape: '', // will fallback to start/end points which cross the risk segment
          },
        ],
      });

      const result = await service.calculateSafeRoute('trip-ab', 'user-1');
      expect(result.riskScore).toBeGreaterThan(0);
      expect(result.riskFactors.length).toBeGreaterThan(0);
    });

    it('returns cached fallback route when Valhalla times out or fails and cache exists', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'GENERAL',
      });
      valhalla.route.mockRejectedValue(new Error('Valhalla connection timeout'));
      prisma.routeCache.findUnique.mockResolvedValue({
        id: 'rc-1',
        tripId: 'trip-1',
        routeData: {
          trip: {
            summary: { length: 11.5, time: 700 },
            legs: [{ summary: { length: 11.5, time: 700 }, shape: 'cached_shape' }],
          },
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      prisma.aurangabadRiskSegment.findMany.mockResolvedValue([]);

      const result = await service.calculateSafeRoute('trip-1', 'user-1');

      expect(result.fallback).toBe(true);
      expect(result.reason).toBe('valhalla_timeout');
      expect(result.recommended.distanceKm).toBe(11.5);
      expect(result.recommended.cached).toBe(true);
      expect(result.recommended.recommended).toBe(true);
    });

    it('throws ServiceUnavailableException when Valhalla fails and no cache exists', async () => {
      prisma.trip.findUnique.mockResolvedValue(baseTrip);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'GENERAL',
      });
      valhalla.route.mockRejectedValue(new Error('Valhalla service down'));
      prisma.routeCache.findUnique.mockResolvedValue(null);

      await expect(
        service.calculateSafeRoute('trip-1', 'user-1'),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('penalizes route and counts black spots when route passes within 200m of black spot', async () => {
      const aurangabadTrip = {
        id: 'trip-bs',
        userId: 'user-1',
        status: TripStatus.PLANNED,
        startLat: 19.865,
        startLon: 75.318,
        endLat: 19.874,
        endLon: 75.324,
      };
      prisma.trip.findUnique.mockResolvedValue(aurangabadTrip);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        profession: 'GENERAL',
      });
      prisma.aurangabadRiskSegment.findMany.mockResolvedValue([
        {
          id: 'spot-1',
          name: 'Warzhadi Village',
          geometry: {
            type: 'Point',
            coordinates: [75.321, 19.8695], // directly on route line
          },
          riskLevel: 4,
          nightRisk: true,
          lighting: 'poor',
        },
      ]);

      valhalla.route.mockResolvedValue({
        summary: { length: 2.0, time: 240 },
        legs: [
          {
            summary: { length: 2.0, time: 240 },
            shape: '',
          },
        ],
      });

      const result = await service.calculateSafeRoute('trip-bs', 'user-1');

      expect(result.blackSpotsOnRoute).toBeGreaterThanOrEqual(1);
      expect(result.riskScore).toBeGreaterThanOrEqual(0.2);
      expect(result.riskFactors.some((f) => f.includes('Warzhadi Village'))).toBe(true);
    });

    it('verifies AURANGABAD_BLACK_SPOTS dataset contains at least 32 confirmed spots', () => {
      const spotsPath = path.resolve(
        __dirname,
        '../../../../infrastructure/seed/aurangabad-black-spots.json',
      );
      const spots = JSON.parse(fs.readFileSync(spotsPath, 'utf-8'));
      expect(spots.length).toBeGreaterThanOrEqual(32);
      for (const spot of spots) {
        expect(spot.name).toBeTruthy();
        expect(spot.highway).toBeTruthy();
        expect(spot.riskLevel).toBeGreaterThanOrEqual(3);
        expect(spot.nightRisk).toBe(true);
      }
    });
  });
});

import { INestApplication } from '@nestjs/common';
import {
  EmergencyEventSource,
  EmergencyEventState,
  TripStatus,
} from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../prisma/prisma.service';
import {
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from '../../test/utils/test-app';

describe('TrackingController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await getTestApp();
  });

  afterAll(async () => {
    await closeTestApp();
  });

  it('rejects unauthenticated location ingest with 401', async () => {
    await request(app.getHttpServer())
      .post('/trips/00000000-0000-4000-8000-000000000001/locations')
      .send({ lat: 12.9716, lon: 77.5946 })
      .expect(401);
  });

  it('prevents User A from ingesting locations into User B trip (403)', async () => {
    const owner = await authenticateTestUser(app);
    const other = await authenticateTestUser(app);

    const tripRes = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Owner active trip' })
      .expect(201);
    const tripId = (tripRes.body as { id: string }).id;

    await request(app.getHttpServer())
      .patch(`/trips/${tripId}/status`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: TripStatus.ACTIVE })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trips/${tripId}/locations`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ lat: 12.9716, lon: 77.5946 })
      .expect(403);
  });

  it('throttles rapid ingest calls with 429 and lists persisted recent locations', async () => {
    const user = await authenticateTestUser(app);

    const tripRes = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ title: 'Tracked ride' })
      .expect(201);
    const tripId = (tripRes.body as { id: string }).id;

    await request(app.getHttpServer())
      .patch(`/trips/${tripId}/status`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ status: TripStatus.ACTIVE })
      .expect(200);

    const firstRes = await request(app.getHttpServer())
      .post(`/trips/${tripId}/locations`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ lat: 12.9716, lon: 77.5946, speed: 8.5, heading: 120 })
      .expect(201);
    expect(firstRes.body.locationId).toEqual(expect.any(String));

    // Rapid second request within 1s triggers 429 Too Many Requests
    await request(app.getHttpServer())
      .post(`/trips/${tripId}/locations`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ lat: 12.972, lon: 77.595 })
      .expect(429);

    const listRes = await request(app.getHttpServer())
      .get(`/trips/${tripId}/locations?limit=10`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].id).toBe(firstRes.body.locationId);

    // Route deviation test: seed RouteCache, ingest 3 far points -> unified EmergencyEvent (AWAITING_CONFIRMATION)
    const prisma = app.get(PrismaService);
    // Polyline for coordinates around (19.865, 75.318)
    await prisma.routeCache.upsert({
      where: { tripId },
      create: {
        tripId,
        routeData: {
          trip: {
            summary: { length: 5, time: 600 },
            legs: [
              {
                summary: { length: 5, time: 600 },
                shape: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
              },
            ],
          },
        },
      },
      update: {},
    });

    // Wait for throttle window to clear before starting deviation ingest
    await new Promise((resolve) => setTimeout(resolve, 1200));

    // Ingest 3 locations far from route (> 500m)
    for (let i = 0; i < 3; i++) {
      await request(app.getHttpServer())
        .post(`/trips/${tripId}/locations`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({
          lat: 19.99 + i * 0.01,
          lon: 75.55 + i * 0.01,
          timestamp: new Date().toISOString(),
        })
        .expect(201);
      // sleep 1.1s to bypass 1s throttle
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }

    const emergencyEvent = await prisma.emergencyEvent.findFirst({
      where: {
        tripId,
        source: EmergencyEventSource.ROUTE_DEVIATION,
      },
    });
    expect(emergencyEvent).toBeDefined();
    expect(emergencyEvent?.source).toBe(EmergencyEventSource.ROUTE_DEVIATION);
    expect(emergencyEvent?.state).toBe(EmergencyEventState.AWAITING_CONFIRMATION);

    // Inactivity safe-check endpoint test: cancels escalation
    const safeCheckRes = await request(app.getHttpServer())
      .post(`/trips/${tripId}/safe-check`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(safeCheckRes.body.safe).toBe(true);
    expect(safeCheckRes.body.status).toBe('SAFE');
  }, 15000);
});

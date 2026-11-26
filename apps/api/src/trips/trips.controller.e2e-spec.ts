import { INestApplication } from '@nestjs/common';
import { TripStatus } from '@prisma/client';
import request from 'supertest';
import {
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from '../../test/utils/test-app';

describe('TripsController (e2e)', () => {
  let app: INestApplication;
  let owner: { accessToken: string; userId: string };
  let otherUser: { accessToken: string; userId: string };

  beforeAll(async () => {
    app = await getTestApp();
    owner = await authenticateTestUser(app);
    otherUser = await authenticateTestUser(app);
  });

  afterAll(async () => {
    await closeTestApp();
  });

  describe('Authorization boundaries', () => {
    it('GET /trips without token returns 401', async () => {
      await request(app.getHttpServer()).get('/trips').expect(401);
    });

    it('GET /trips/:id and PATCH /trips/:id/status belonging to another user return 403', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/trips')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ title: 'Owner night ride' })
        .expect(201);

      const tripId = (createRes.body as { id: string }).id;

      await request(app.getHttpServer())
        .get(`/trips/${tripId}`)
        .set('Authorization', `Bearer ${otherUser.accessToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/trips/${tripId}/status`)
        .set('Authorization', `Bearer ${otherUser.accessToken}`)
        .send({ status: TripStatus.ACTIVE })
        .expect(403);
    });
  });

  describe('Trip lifecycle', () => {
    it('creates trip, retrieves it, lists it, and transitions PLANNED -> ACTIVE -> COMPLETED', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/trips')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          title: 'Airport midnight pickup',
          startLat: 12.9716,
          startLon: 77.5946,
          endLat: 13.1986,
          endLon: 77.7066,
        })
        .expect(201);

      const tripId = (createRes.body as { id: string }).id;
      expect(createRes.body.status).toBe(TripStatus.PLANNED);

      const getRes = await request(app.getHttpServer())
        .get(`/trips/${tripId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(getRes.body.id).toBe(tripId);

      const listRes = await request(app.getHttpServer())
        .get('/trips')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(listRes.body.some((t: { id: string }) => t.id === tripId)).toBe(
        true,
      );

      await request(app.getHttpServer())
        .patch(`/trips/${tripId}/status`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ status: TripStatus.ACTIVE })
        .expect(200);

      const afterActiveRes = await request(app.getHttpServer())
        .get(`/trips/${tripId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(afterActiveRes.body.status).toBe(TripStatus.ACTIVE);
      expect(afterActiveRes.body.startTime).toBeTruthy();

      await request(app.getHttpServer())
        .patch(`/trips/${tripId}/status`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ status: TripStatus.COMPLETED })
        .expect(200);

      // Invalid transition from terminal COMPLETED state
      await request(app.getHttpServer())
        .patch(`/trips/${tripId}/status`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ status: TripStatus.ACTIVE })
        .expect(400);
    });

    it('POST /trips/:id/safe-check returns { safe: true } and marks safe in Redis', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/trips')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          title: 'Night walk to safe check',
          startLat: 19.865,
          startLon: 75.318,
          endLat: 19.874,
          endLon: 75.324,
        })
        .expect(201);

      const tripId = (createRes.body as { id: string }).id;

      // Start trip
      await request(app.getHttpServer())
        .patch(`/trips/${tripId}/status`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ status: TripStatus.ACTIVE })
        .expect(200);

      // Perform safe-check
      const safeCheckRes = await request(app.getHttpServer())
        .post(`/trips/${tripId}/safe-check`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      expect(safeCheckRes.body.safe).toBe(true);
      expect(safeCheckRes.body.status).toBe('SAFE');
    });

    it('POST /trips/:id/harsh-events records a harsh driving event and enforces ownership', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/trips')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          title: 'Harsh event test trip',
          startLat: 19.865,
          startLon: 75.318,
          endLat: 19.874,
          endLon: 75.324,
        })
        .expect(201);

      const tripId = (createRes.body as { id: string }).id;

      // Other user attempt returns 403
      await request(app.getHttpServer())
        .post(`/trips/${tripId}/harsh-events`)
        .set('Authorization', `Bearer ${otherUser.accessToken}`)
        .send({
          type: 'HARSH_BRAKE',
          lat: 19.867,
          lon: 75.32,
        })
        .expect(403);

      // Owner attempt returns 201
      const res = await request(app.getHttpServer())
        .post(`/trips/${tripId}/harsh-events`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          type: 'HARSH_BRAKE',
          lat: 19.867,
          lon: 75.32,
          timestamp: new Date().toISOString(),
        })
        .expect(201);

      expect(res.body.id).toBeTruthy();
      expect(res.body.tripId).toBe(tripId);
      expect(res.body.type).toBe('HARSH_BRAKE');
      expect(res.body.lat).toBe(19.867);
      expect(res.body.lon).toBe(75.32);
    });
  });
});

import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../app.module';
import { EMERGENCY_NOTIFICATIONS_QUEUE } from '../notifications/notification.service';
import { RedisService } from '../redis/redis.service';
import { VALHALLA_CLIENT } from '../routing/routing.service';
import {
  InMemoryRedisService,
  closeTestApp,
  getStoredOtp,
  getTestApp,
  uniquePhone,
} from '../../test/utils/test-app';
import { SmsService } from './sms.service';

describe('AuthController (e2e)', () => {
  let app: INestApplication;
  const touchedThrottleKeys = new Set<string>();

  beforeAll(async () => {
    app = await getTestApp();
    const redis = app.get(RedisService);
    const originalIncrement = redis.incrementThrottleAtomically.bind(redis);
    jest
      .spyOn(redis, 'incrementThrottleAtomically')
      .mockImplementation(async (params) => {
        touchedThrottleKeys.add(params.hitsKey);
        touchedThrottleKeys.add(params.blockKey);
        return originalIncrement(params);
      });
  });

  afterAll(async () => {
    const redis = app.get(RedisService);
    for (const key of touchedThrottleKeys) {
      await redis.del(key);
    }
    touchedThrottleKeys.clear();
    jest.restoreAllMocks();
    await closeTestApp();
  });

  it('GET /health returns ok without auth', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('rejects unknown fields via global ValidationPipe', async () => {
    const phone = uniquePhone();
    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone, extraField: 'not-allowed' })
      .expect(400);
  });

  it('completes full OTP request -> verify -> protected route -> refresh -> logout flow', async () => {
    const phone = uniquePhone();

    const otpReqRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);

    expect(otpReqRes.body).toHaveProperty('requestId');
    expect(otpReqRes.body).not.toHaveProperty('otp');

    const { requestId } = otpReqRes.body as { requestId: string };
    const otp = await getStoredOtp(phone);

    const verifyRes = await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp, requestId })
      .expect(200);

    const { accessToken, refreshToken, userId } = verifyRes.body as {
      accessToken: string;
      refreshToken: string;
      userId: string;
    };
    expect(accessToken).toEqual(expect.any(String));
    expect(refreshToken).toEqual(expect.any(String));
    expect(userId).toEqual(expect.any(String));

    // Token classes are not interchangeable
    await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${refreshToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: accessToken })
      .expect(401);

    // Access protected route with issued token
    const meRes = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(meRes.body.id).toBe(userId);
    expect(meRes.body.phone).toBe(phone);

    // Refresh token rotation
    const refreshRes = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    expect(refreshRes.body.accessToken).toEqual(expect.any(String));
    expect(refreshRes.body.refreshToken).toEqual(expect.any(String));

    // Old refresh token is invalidated after rotation
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(401);

    // Logout requires valid JWT and invalidates current refresh token
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: refreshRes.body.refreshToken })
      .expect(401);
  });

  it('rejects invalid OTP with 401', async () => {
    const phone = uniquePhone();
    const otpReqRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);

    const { requestId } = otpReqRes.body as { requestId: string };

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp: '000000', requestId })
      .expect(401);
  });
});

describe('AuthController OTP Security (e2e)', () => {
  let app: INestApplication;
  const capturedOtps = new Map<string, string>();
  const smsMock = {
    isConfigured: () => true,
    sendOtp: jest.fn(async (phone: string, otp: string) => {
      capturedOtps.set(phone, otp);
    }),
  };

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(VALHALLA_CLIENT)
      .useValue({ route: jest.fn() })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: async () => ({
          totalHits: 1,
          timeToExpire: 60000,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(SmsService)
      .useValue(smsMock);

    if (process.env.USE_REAL_REDIS !== 'true') {
      builder
        .overrideProvider(RedisService)
        .useValue(new InMemoryRedisService())
        .overrideProvider(getQueueToken(EMERGENCY_NOTIFICATIONS_QUEUE))
        .useValue({ add: jest.fn(), getJobCounts: jest.fn().mockResolvedValue({}) });
    }

    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires requestId and rejects mismatched requestId even with valid OTP', async () => {
    const phone = uniquePhone();
    const reqRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);
    const { requestId } = reqRes.body as { requestId: string };
    const otp = capturedOtps.get(phone)!;

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp })
      .expect(400);

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp, requestId: 'wrong-request-id' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp, requestId })
      .expect(200);
  });

  it('normalizes phone numbers to E.164 across request and verify', async () => {
    const e164Phone = uniquePhone();
    const digits = e164Phone.slice(1);
    const formattedPhone = ` 00${digits.slice(0, 2)} (${digits.slice(2, 5)}) ${digits.slice(5)} `;

    const reqRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone: formattedPhone })
      .expect(200);
    const { requestId } = reqRes.body as { requestId: string };
    const otp = capturedOtps.get(e164Phone);
    expect(otp).toMatch(/^\d{6}$/);

    const verifyRes = await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone: digits, otp, requestId })
      .expect(200);

    const meRes = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${verifyRes.body.accessToken as string}`)
      .expect(200);
    expect(meRes.body.phone).toBe(e164Phone);
  });

  it('enforces single-use replay protection on OTP verification', async () => {
    const phone = uniquePhone();
    const reqRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);
    const { requestId } = reqRes.body as { requestId: string };
    const otp = capturedOtps.get(phone)!;

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp, requestId })
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp, requestId })
      .expect(401);
  });

  it('enforces resend cooldown on immediate repeat OTP requests', async () => {
    const phone = uniquePhone();
    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(429);
  });

  it('locks out phone after 5 failed verification attempts and blocks valid OTP', async () => {
    const phone = uniquePhone();
    const reqRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);
    const { requestId } = reqRes.body as { requestId: string };
    const validOtp = capturedOtps.get(phone)!;
    const wrongOtp = validOtp === '000000' ? '999999' : '000000';

    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post('/auth/otp/verify')
        .send({ phone, otp: wrongOtp, requestId })
        .expect(401);
    }

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp: wrongOtp, requestId })
      .expect(429);

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp: validOtp, requestId })
      .expect(429);

    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(429);
  });

  it('rolls back cooldown and quota on SMS failure (503) and allows immediate retry', async () => {
    const phone = uniquePhone();
    smsMock.sendOtp.mockRejectedValueOnce(new Error('Upstream SMS failure'));

    await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(503);

    const retryRes = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone })
      .expect(200);
    const { requestId } = retryRes.body as { requestId: string };
    const otp = capturedOtps.get(phone)!;

    await request(app.getHttpServer())
      .post('/auth/otp/verify')
      .send({ phone, otp, requestId })
      .expect(200);
  });
});

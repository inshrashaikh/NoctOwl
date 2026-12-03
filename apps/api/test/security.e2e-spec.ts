import { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { EMERGENCY_NOTIFICATIONS_QUEUE } from '../src/notifications/notification.service';
import { RedisService } from '../src/redis/redis.service';
import { VALHALLA_CLIENT } from '../src/routing/routing.service';
import { InMemoryRedisService, uniquePhone } from './utils/test-app';

describe('Security & Observability Hardening (e2e)', () => {
  let app: INestApplication;
  const touchedThrottleKeys = new Set<string>();
  const touchedPhones = new Set<string>();

  const trackPhone = (phone: string): string => {
    touchedPhones.add(phone);
    return phone;
  };

  const clearRecordedKeys = async (): Promise<void> => {
    const redis = app.get(RedisService);
    for (const key of touchedThrottleKeys) {
      await redis.del(key);
    }
    touchedThrottleKeys.clear();

    for (const phone of touchedPhones) {
      await redis.del(`otp:${phone}`);
      await redis.del(`otp:cooldown:${phone}`);
      await redis.del(`otp:req-limit:${phone}`);
      await redis.del(`otp:attempts:${phone}`);
      await redis.del(`otp:lockout:${phone}`);
    }
    touchedPhones.clear();
  };

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(VALHALLA_CLIENT)
      .useValue({ route: jest.fn() });

    if (process.env.USE_REAL_REDIS !== 'true') {
      builder
        .overrideProvider(RedisService)
        .useValue(new InMemoryRedisService())
        .overrideProvider(getQueueToken(EMERGENCY_NOTIFICATIONS_QUEUE))
        .useValue({ add: jest.fn(), getJobCounts: jest.fn().mockResolvedValue({}) });
    }

    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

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

  afterEach(async () => {
    await clearRecordedKeys();
  });

  afterAll(async () => {
    await clearRecordedKeys();
    jest.restoreAllMocks();
    await app.close();
  });

  it('sets Helmet security headers on GET /health', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('reports PostgreSQL and Redis readiness at GET /health/ready', async () => {
    const res = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);

    expect(res.body).toEqual({
      status: 'ready',
      checks: {
        postgres: { status: 'up' },
        redis: { status: 'up' },
      },
    });
  });

  it('exposes Prometheus metrics at GET /metrics', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);

    const res = await request(app.getHttpServer()).get('/metrics').expect(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.text).toContain('noctowl_http_requests_total');
  });

  it('rejects disallowed CORS origins (evil.com)', async () => {
    const res = await request(app.getHttpServer())
      .options('/health')
      .set('Origin', 'http://evil.com')
      .set('Access-Control-Request-Method', 'GET');

    expect(res.headers['access-control-allow-origin']).not.toBe(
      'http://evil.com',
    );
  });

  it('allows whitelisted CORS origins', async () => {
    const res = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:3001');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:3001',
    );
  });

  it('returns 400 without leaking stack trace on malformed JSON body', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .set('Content-Type', 'application/json')
      .send('{"phone": invalid-json}');

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('SyntaxError');
    expect(JSON.stringify(res.body)).not.toContain('at ');
  });

  it('rejects unknown properties with ValidationPipe forbidNonWhitelisted', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone: trackPhone(uniquePhone()), extraEvilField: true });

    expect(res.status).toBe(400);
  });

  it('enforces exact auth rate limit threshold (5 allowed, 6th returns 429 with Retry-After)', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/auth/otp/request')
        .send({ phone: trackPhone(uniquePhone()) });
      expect(res.status).toBe(200);
      expect(res.headers['x-ratelimit-limit']).toBe('5');
      expect(res.headers['x-ratelimit-remaining']).toBe(String(4 - i));
      expect(Number(res.headers['x-ratelimit-reset'])).toBeGreaterThan(0);
    }

    const blocked = await request(app.getHttpServer())
      .post('/auth/otp/request')
      .send({ phone: trackPhone(uniquePhone()) });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('cannot bypass auth rate limit using spoofed X-Forwarded-For when TRUST_PROXY=false', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/auth/otp/request')
        .set('X-Forwarded-For', `203.0.113.${i + 1}`)
        .send({ phone: trackPhone(uniquePhone()) });
      statuses.push(res.status);
    }

    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses.slice(5)).toEqual([429, 429]);
  });
});

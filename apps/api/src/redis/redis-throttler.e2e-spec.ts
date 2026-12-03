import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { RedisService } from './redis.service';

const describeRealRedis =
  process.env.USE_REAL_REDIS === 'true' ? describe : describe.skip;

describeRealRedis('RedisThrottlerStorage real Redis Lua integration (e2e)', () => {
  let redisService: RedisService;
  let storage: RedisThrottlerStorage;
  const createdPrefixes: string[] = [];

  beforeAll(() => {
    const configService = {
      get: (key: string) => process.env[key],
    } as unknown as ConfigService;
    redisService = new RedisService(configService);
    storage = new RedisThrottlerStorage(redisService);
  });

  afterEach(async () => {
    for (const key of createdPrefixes) {
      const namespaced = `{throttle:default:${key}}`;
      await redisService.del(namespaced);
      await redisService.del(`${namespaced}:blocked`);
    }
    createdPrefixes.length = 0;
  });

  afterAll(async () => {
    await redisService.onModuleDestroy();
  });

  it('executes INCREMENT_THROTTLE_SCRIPT without re-blocking when blockDuration < ttl', async () => {
    const key = `real-lua-short-block-${crypto.randomUUID()}`;
    createdPrefixes.push(key);

    for (let i = 1; i <= 3; i += 1) {
      const ok = await storage.increment(key, 5000, 3, 250, 'default');
      expect(ok.isBlocked).toBe(false);
      expect(ok.totalHits).toBe(i);
    }

    const blocked = await storage.increment(key, 5000, 3, 250, 'default');
    expect(blocked.isBlocked).toBe(true);
    expect(blocked.totalHits).toBe(4);
    expect(blocked.timeToBlockExpire).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 350));

    // blockDuration expired (350ms > 250ms) before 5000ms ttl: must reset, not re-block
    const afterBlock = await storage.increment(key, 5000, 3, 250, 'default');
    expect(afterBlock.isBlocked).toBe(false);
    expect(afterBlock.totalHits).toBe(1);
  });

  it('executes INCREMENT_THROTTLE_SCRIPT with blockDuration = 0 without inflating hits', async () => {
    const key = `real-lua-noblock-${crypto.randomUUID()}`;
    createdPrefixes.push(key);

    await storage.increment(key, 400, 2, 0, 'default');
    await storage.increment(key, 400, 2, 0, 'default');

    const b1 = await storage.increment(key, 400, 2, 0, 'default');
    const b2 = await storage.increment(key, 400, 2, 0, 'default');
    expect(b1.isBlocked).toBe(true);
    expect(b1.totalHits).toBe(3);
    expect(b2.isBlocked).toBe(true);
    expect(b2.totalHits).toBe(3);

    await new Promise((resolve) => setTimeout(resolve, 450));
    const reset = await storage.increment(key, 400, 2, 0, 'default');
    expect(reset.isBlocked).toBe(false);
    expect(reset.totalHits).toBe(1);
  });

  it('enforces exact threshold under concurrent Lua EVAL calls', async () => {
    const key = `real-lua-concurrent-${crypto.randomUUID()}`;
    createdPrefixes.push(key);

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        storage.increment(key, 5000, 5, 5000, 'default'),
      ),
    );

    expect(results.filter((r) => !r.isBlocked)).toHaveLength(5);
    expect(results.filter((r) => r.isBlocked)).toHaveLength(3);
  });
});

import { InMemoryRedisService } from '../../test/utils/test-app';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { RedisService } from './redis.service';

describe('RedisThrottlerStorage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('delegates increment atomically to RedisService with cluster-safe hash-tag keys', async () => {
    const expected = {
      totalHits: 3,
      timeToExpire: 45,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
    const redis = {
      incrementThrottleAtomically: jest.fn().mockResolvedValue(expected),
    } as unknown as RedisService;

    const storage = new RedisThrottlerStorage(redis);
    const result = await storage.increment(
      'auth-ip-127.0.0.1',
      60000,
      5,
      0,
      'default',
    );

    expect(redis.incrementThrottleAtomically).toHaveBeenCalledWith({
      hitsKey: '{throttle:default:auth-ip-127.0.0.1}',
      blockKey: '{throttle:default:auth-ip-127.0.0.1}:blocked',
      ttlMs: 60000,
      limit: 5,
      blockDurationMs: 0,
    });
    expect(result).toEqual(expected);
  });

  it('enforces exact threshold, expiry, and avoids re-blocking when blockDuration < ttl', async () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const inMemory = new InMemoryRedisService();
    const storage = new RedisThrottlerStorage(
      inMemory as unknown as RedisService,
    );

    for (let i = 1; i <= 3; i += 1) {
      const res = await storage.increment('ip-1', 60000, 3, 10000, 'default');
      expect(res).toEqual({
        totalHits: i,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
    }

    // 4th request exceeds limit=3 and triggers 10s block (while ttl was 60s)
    const blocked = await storage.increment('ip-1', 60000, 3, 10000, 'default');
    expect(blocked).toEqual({
      totalHits: 4,
      timeToExpire: 60,
      isBlocked: true,
      timeToBlockExpire: 10,
    });

    // Mid-block at +4s: still blocked with 6s remaining
    now += 4000;
    const midBlock = await storage.increment('ip-1', 60000, 3, 10000, 'default');
    expect(midBlock.isBlocked).toBe(true);
    expect(midBlock.timeToBlockExpire).toBe(6);

    // After 10s block expires (at +10s, well before original 60s ttl), resets cleanly (no re-blocking loop)
    now += 6000;
    const afterBlock = await storage.increment('ip-1', 60000, 3, 10000, 'default');
    expect(afterBlock).toEqual({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('resets after ttl expires and does not inflate hits when blockDuration === 0', async () => {
    let now = 2_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const inMemory = new InMemoryRedisService();
    const storage = new RedisThrottlerStorage(
      inMemory as unknown as RedisService,
    );

    for (let i = 1; i <= 2; i += 1) {
      const ok = await storage.increment('ip-2', 5000, 2, 0, 'default');
      expect(ok.isBlocked).toBe(false);
    }

    const blocked1 = await storage.increment('ip-2', 5000, 2, 0, 'default');
    const blocked2 = await storage.increment('ip-2', 5000, 2, 0, 'default');
    expect(blocked1).toEqual({
      totalHits: 3,
      timeToExpire: 5,
      isBlocked: true,
      timeToBlockExpire: 5,
    });
    expect(blocked2).toEqual({
      totalHits: 3,
      timeToExpire: 5,
      isBlocked: true,
      timeToBlockExpire: 5,
    });

    now += 5000;
    const reset = await storage.increment('ip-2', 5000, 2, 0, 'default');
    expect(reset).toEqual({
      totalHits: 1,
      timeToExpire: 5,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('enforces exact concurrent threshold atomically under Promise.all', async () => {
    const inMemory = new InMemoryRedisService();
    const storage = new RedisThrottlerStorage(
      inMemory as unknown as RedisService,
    );

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        storage.increment('ip-concurrent', 60000, 5, 60000, 'default'),
      ),
    );

    expect(results.filter((r) => !r.isBlocked)).toHaveLength(5);
    expect(results.filter((r) => r.isBlocked)).toHaveLength(3);
  });
});

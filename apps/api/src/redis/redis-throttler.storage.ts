import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from './redis.service';

/**
 * Shared Redis-backed ThrottlerStorage so per-IP rate limits are enforced
 * consistently across multiple API replicas.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    // Use Redis hash-tag `{...}` so multi-key Lua EVAL remains cluster-slot safe.
    const namespacedKey = `{throttle:${throttlerName}:${key}}`;
    return this.redis.incrementThrottleAtomically({
      hitsKey: namespacedKey,
      blockKey: `${namespacedKey}:blocked`,
      ttlMs: ttl,
      limit,
      blockDurationMs: blockDuration,
    });
  }
}

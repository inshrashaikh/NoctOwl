import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { parseRedisConnection } from './redis.config';

export type OtpRequestSlotResult =
  | 'OK'
  | 'LOCKED_OUT'
  | 'COOLDOWN'
  | 'RATE_LIMITED';

export type OtpVerifyResult =
  | 'OK'
  | 'MISSING'
  | 'MALFORMED'
  | 'INVALID'
  | 'LOCKED_OUT';

export interface ThrottleIncrementResult {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

const RESERVE_OTP_REQUEST_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return 'LOCKED_OUT'
end
if redis.call('EXISTS', KEYS[2]) == 1 then
  return 'COOLDOWN'
end
local current = tonumber(redis.call('GET', KEYS[3]) or '0')
local maxRequests = tonumber(ARGV[1])
if current >= maxRequests then
  return 'RATE_LIMITED'
end
local nextCount = redis.call('INCR', KEYS[3])
if nextCount == 1 then
  redis.call('EXPIRE', KEYS[3], tonumber(ARGV[2]))
end
redis.call('SET', KEYS[2], '1', 'EX', tonumber(ARGV[3]))
return 'OK'
`;

const STORE_OTP_CHALLENGE_SCRIPT = `
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[2]))
redis.call('DEL', KEYS[2])
return 1
`;

const ROLLBACK_OTP_DELIVERY_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return 0
end
local ok, parsed = pcall(cjson.decode, raw)
if not ok or type(parsed) ~= 'table' or parsed.requestId ~= ARGV[1] then
  return 0
end
redis.call('DEL', KEYS[1], KEYS[2])
local current = tonumber(redis.call('GET', KEYS[3]) or '0')
if current <= 1 then
  redis.call('DEL', KEYS[3])
else
  redis.call('DECR', KEYS[3])
end
return 1
`;

const VERIFY_OTP_SCRIPT = `
if redis.call('EXISTS', KEYS[3]) == 1 then
  return 'LOCKED_OUT'
end

local raw = redis.call('GET', KEYS[1])
if not raw then
  return 'MISSING'
end

local ok, parsed = pcall(cjson.decode, raw)
if not ok or type(parsed) ~= 'table' or type(parsed.otpHash) ~= 'string' or type(parsed.requestId) ~= 'string' then
  redis.call('DEL', KEYS[1])
  return 'MALFORMED'
end

local function safeEq(a, b)
  if #a ~= #b then
    return false
  end
  local diff = 0
  for i = 1, #a do
    diff = diff + math.abs(string.byte(a, i) - string.byte(b, i))
  end
  return diff == 0
end

local reqMatch = safeEq(parsed.requestId, ARGV[2])
local hashMatch = safeEq(parsed.otpHash, ARGV[1])

if reqMatch and hashMatch then
  redis.call('DEL', KEYS[1], KEYS[2], KEYS[4])
  return 'OK'
end

local attempts = redis.call('INCR', KEYS[2])
if attempts == 1 then
  local ttl = redis.call('TTL', KEYS[1])
  if ttl <= 0 then
    ttl = tonumber(ARGV[5])
  end
  redis.call('EXPIRE', KEYS[2], ttl)
end

local maxAttempts = tonumber(ARGV[3])
if attempts >= maxAttempts then
  redis.call('DEL', KEYS[1], KEYS[2])
  redis.call('SET', KEYS[3], '1', 'EX', tonumber(ARGV[4]))
  return 'LOCKED_OUT'
end

return 'INVALID'
`;

const INCREMENT_THROTTLE_SCRIPT = `
local hitsKey = KEYS[1]
local blockKey = KEYS[2]
local ttlMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockMs = tonumber(ARGV[3])

if ttlMs <= 0 then
  redis.call('DEL', hitsKey, blockKey)
  return { 0, 0, 0, 0 }
end

local blockPttl = redis.call('PTTL', blockKey)
if blockPttl > 0 then
  local blockSec = math.ceil(blockPttl / 1000)
  return { limit + 1, blockSec, 1, blockSec }
end

if blockMs <= 0 then
  local current = tonumber(redis.call('GET', hitsKey) or '0') or 0
  if current >= limit then
    local hitsPttl = redis.call('PTTL', hitsKey)
    if hitsPttl <= 0 then
      redis.call('PEXPIRE', hitsKey, ttlMs)
      hitsPttl = ttlMs
    end
    local ttlSec = math.ceil(hitsPttl / 1000)
    return { limit + 1, ttlSec, 1, ttlSec }
  end
end

local hits = redis.call('INCR', hitsKey)
if hits == 1 then
  redis.call('PEXPIRE', hitsKey, ttlMs)
end
local hitsPttl = redis.call('PTTL', hitsKey)
if hitsPttl <= 0 then
  redis.call('PEXPIRE', hitsKey, ttlMs)
  hitsPttl = ttlMs
end
local ttlSec = math.ceil(hitsPttl / 1000)

if hits > limit then
  if blockMs > 0 then
    redis.call('SET', blockKey, '1', 'PX', blockMs)
    redis.call('DEL', hitsKey)
    return { hits, ttlSec, 1, math.ceil(blockMs / 1000) }
  end
  return { hits, ttlSec, 1, ttlSec }
end

return { hits, ttlSec, 0, 0 }
`;

/**
 * Redis wrapper for OTP, throttling, and refresh-token session storage.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(configService: ConfigService) {
    this.client = new Redis({
      ...parseRedisConnection(configService),
      lazyConnect: true,
      maxRetriesPerRequest: 3,
    });
    this.client.on('error', (error: Error) => {
      this.logger.error(`Redis client error: ${error.message}`);
    });
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async ping(): Promise<string> {
    return this.client.ping();
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds !== undefined) {
      await this.client.set(key, value, 'EX', ttlSeconds);
      return;
    }
    await this.client.set(key, value);
  }

  /**
   * Atomically sets a key only if it does not already exist (SET key value EX ttl NX).
   */
  async setIfNotExists(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async lpush(key: string, ...values: string[]): Promise<number> {
    return this.client.lpush(key, ...values);
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.client.lrange(key, start, stop);
  }

  async ltrim(key: string, start: number, stop: number): Promise<'OK'> {
    return this.client.ltrim(key, start, stop);
  }

  async del(key: string): Promise<number> {
    return this.client.del(key);
  }

  async expire(key: string, ttlSeconds: number): Promise<number> {
    return this.client.expire(key, ttlSeconds);
  }

  async reserveOtpRequestAtomically(params: {
    lockoutKey: string;
    cooldownKey: string;
    requestLimitKey: string;
    maxRequests: number;
    requestWindowSeconds: number;
    cooldownSeconds: number;
  }): Promise<OtpRequestSlotResult> {
    const result = await this.client.eval(
      RESERVE_OTP_REQUEST_SCRIPT,
      3,
      params.lockoutKey,
      params.cooldownKey,
      params.requestLimitKey,
      String(params.maxRequests),
      String(params.requestWindowSeconds),
      String(params.cooldownSeconds),
    );
    return result as OtpRequestSlotResult;
  }

  async storeOtpChallengeAtomically(params: {
    otpKey: string;
    attemptsKey: string;
    payload: string;
    ttlSeconds: number;
  }): Promise<void> {
    await this.client.eval(
      STORE_OTP_CHALLENGE_SCRIPT,
      2,
      params.otpKey,
      params.attemptsKey,
      params.payload,
      String(params.ttlSeconds),
    );
  }

  async rollbackOtpDeliveryAtomically(params: {
    otpKey: string;
    cooldownKey: string;
    requestLimitKey: string;
    requestId: string;
  }): Promise<void> {
    await this.client.eval(
      ROLLBACK_OTP_DELIVERY_SCRIPT,
      3,
      params.otpKey,
      params.cooldownKey,
      params.requestLimitKey,
      params.requestId,
    );
  }

  async verifyOtpAtomically(params: {
    otpKey: string;
    attemptsKey: string;
    lockoutKey: string;
    cooldownKey: string;
    expectedOtpHash: string;
    requestId: string;
    maxAttempts: number;
    lockoutSeconds: number;
    fallbackAttemptsTtlSeconds: number;
  }): Promise<OtpVerifyResult> {
    const result = await this.client.eval(
      VERIFY_OTP_SCRIPT,
      4,
      params.otpKey,
      params.attemptsKey,
      params.lockoutKey,
      params.cooldownKey,
      params.expectedOtpHash,
      params.requestId,
      String(params.maxAttempts),
      String(params.lockoutSeconds),
      String(params.fallbackAttemptsTtlSeconds),
    );
    return result as OtpVerifyResult;
  }

  async incrementThrottleAtomically(params: {
    hitsKey: string;
    blockKey: string;
    ttlMs: number;
    limit: number;
    blockDurationMs: number;
  }): Promise<ThrottleIncrementResult> {
    const result = (await this.client.eval(
      INCREMENT_THROTTLE_SCRIPT,
      2,
      params.hitsKey,
      params.blockKey,
      String(params.ttlMs),
      String(params.limit),
      String(params.blockDurationMs),
    )) as [number | string, number | string, number | string, number | string];

    return {
      totalHits: Number(result[0]),
      timeToExpire: Number(result[1]),
      isBlocked: Number(result[2]) === 1,
      timeToBlockExpire: Number(result[3]),
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status !== 'end') {
      await this.client.quit();
    }
  }
}

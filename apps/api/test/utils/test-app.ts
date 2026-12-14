import { HttpService } from '@nestjs/axios';
import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { Job } from 'bullmq';
import { customAlphabet } from 'nanoid';
import { of } from 'rxjs';
import { AppModule } from '../../src/app.module';
import { AuthService } from '../../src/auth/auth.service';
import { SmsService } from '../../src/auth/sms.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { FcmService } from '../../src/notifications/fcm.service';
import { NotificationProcessor } from '../../src/notifications/notification.processor';
import {
  EMERGENCY_NOTIFICATIONS_QUEUE,
  EmergencyJobData,
} from '../../src/notifications/notification.service';
import {
  OtpRequestSlotResult,
  OtpVerifyResult,
  RedisService,
  ThrottleIncrementResult,
} from '../../src/redis/redis.service';
import { GUARDIAN_ESCALATION_QUEUE } from '../../src/escalation/escalation.processor';
import { ROLE_SAFETY_TIMERS_QUEUE } from '../../src/role-modules/role-safety-timers.processor';
import { EMERGENCY_CONFIRMATION_QUEUE } from '../../src/safety/emergency-event.service';
import { INACTIVITY_QUEUE } from '../../src/tracking/inactivity.processor';
import {
  VALHALLA_CLIENT,
  ValhallaClient,
} from '../../src/routing/routing.service';

const randomDigits = customAlphabet('0123456789', 9);

interface RedisEntry {
  value: string;
  expiresAt?: number;
}

/**
 * In-memory Redis replacement for E2E tests with TTL + NX and synchronous
 * atomic OTP/throttle semantics matching Redis Lua scripts.
 */
export class InMemoryRedisService {
  private readonly store = new Map<string, RedisEntry>();

  private readSync(key: string, now = Date.now()): string | null {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== undefined && now >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  private writeSync(
    key: string,
    value: string,
    ttlSeconds?: number,
    now = Date.now(),
  ): void {
    const expiresAt =
      ttlSeconds !== undefined ? now + ttlSeconds * 1000 : undefined;
    this.store.set(key, { value, expiresAt });
  }

  private writeMsSync(
    key: string,
    value: string,
    ttlMs: number,
    now = Date.now(),
  ): void {
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  async get(key: string): Promise<string | null> {
    return this.readSync(key);
  }

  async ping(): Promise<string> {
    return 'PONG';
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.writeSync(key, value, ttlSeconds);
  }

  async setIfNotExists(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    if (this.readSync(key) !== null) {
      return false;
    }
    this.writeSync(key, value, ttlSeconds);
    return true;
  }

  async lpush(key: string, ...values: string[]): Promise<number> {
    const raw = await this.get(key);
    let list: string[] = [];
    if (raw) {
      try {
        list = JSON.parse(raw);
      } catch {
        list = [];
      }
    }
    // Prepend values in order
    list.unshift(...values);
    await this.set(key, JSON.stringify(list));
    return list.length;
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const raw = await this.get(key);
    if (!raw) return [];
    try {
      const list: string[] = JSON.parse(raw);
      const end = stop < 0 ? list.length + stop + 1 : stop + 1;
      return list.slice(start, end);
    } catch {
      return [];
    }
  }

  async ltrim(key: string, start: number, stop: number): Promise<'OK'> {
    const raw = await this.get(key);
    if (!raw) return 'OK';
    try {
      const list: string[] = JSON.parse(raw);
      const end = stop < 0 ? list.length + stop + 1 : stop + 1;
      await this.set(key, JSON.stringify(list.slice(start, end)));
    } catch {}
    return 'OK';
  }

  async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }

  async reserveOtpRequestAtomically(params: {
    lockoutKey: string;
    cooldownKey: string;
    requestLimitKey: string;
    maxRequests: number;
    requestWindowSeconds: number;
    cooldownSeconds: number;
  }): Promise<OtpRequestSlotResult> {
    if (this.readSync(params.lockoutKey) !== null) {
      return 'LOCKED_OUT';
    }
    if (this.readSync(params.cooldownKey) !== null) {
      return 'COOLDOWN';
    }
    const currentRaw = this.readSync(params.requestLimitKey);
    const current = currentRaw ? Number(currentRaw) : 0;
    if (current >= params.maxRequests) {
      return 'RATE_LIMITED';
    }
    const nextCount = current + 1;
    const existingLimit = this.store.get(params.requestLimitKey);
    const limitExpiresAt =
      nextCount === 1
        ? Date.now() + params.requestWindowSeconds * 1000
        : existingLimit?.expiresAt;
    this.store.set(params.requestLimitKey, {
      value: String(nextCount),
      expiresAt: limitExpiresAt,
    });
    this.writeSync(params.cooldownKey, '1', params.cooldownSeconds);
    return 'OK';
  }

  async storeOtpChallengeAtomically(params: {
    otpKey: string;
    attemptsKey: string;
    payload: string;
    ttlSeconds: number;
  }): Promise<void> {
    this.writeSync(params.otpKey, params.payload, params.ttlSeconds);
    this.store.delete(params.attemptsKey);
  }

  async rollbackOtpDeliveryAtomically(params: {
    otpKey: string;
    cooldownKey: string;
    requestLimitKey: string;
    requestId: string;
  }): Promise<void> {
    const raw = this.readSync(params.otpKey);
    if (!raw) {
      return;
    }
    let parsed: { requestId?: string };
    try {
      parsed = JSON.parse(raw) as { requestId?: string };
    } catch {
      return;
    }
    if (parsed.requestId !== params.requestId) {
      return;
    }

    this.store.delete(params.otpKey);
    this.store.delete(params.cooldownKey);

    const existingLimit = this.store.get(params.requestLimitKey);
    const currentRaw = this.readSync(params.requestLimitKey);
    const current = currentRaw ? Number(currentRaw) : 0;
    if (current <= 1) {
      this.store.delete(params.requestLimitKey);
    } else {
      this.store.set(params.requestLimitKey, {
        value: String(current - 1),
        expiresAt: existingLimit?.expiresAt,
      });
    }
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
    if (this.readSync(params.lockoutKey) !== null) {
      return 'LOCKED_OUT';
    }

    const raw = this.readSync(params.otpKey);
    if (!raw) {
      return 'MISSING';
    }

    let parsed: { otpHash?: unknown; requestId?: unknown };
    try {
      parsed = JSON.parse(raw) as { otpHash?: unknown; requestId?: unknown };
    } catch {
      this.store.delete(params.otpKey);
      return 'MALFORMED';
    }

    if (
      typeof parsed.otpHash !== 'string' ||
      typeof parsed.requestId !== 'string'
    ) {
      this.store.delete(params.otpKey);
      return 'MALFORMED';
    }

    if (
      parsed.requestId === params.requestId &&
      parsed.otpHash === params.expectedOtpHash
    ) {
      this.store.delete(params.otpKey);
      this.store.delete(params.attemptsKey);
      this.store.delete(params.cooldownKey);
      return 'OK';
    }

    const attemptsRaw = this.readSync(params.attemptsKey);
    const nextAttempts = (attemptsRaw ? Number(attemptsRaw) : 0) + 1;
    const otpEntry = this.store.get(params.otpKey);
    const existingAttempts = this.store.get(params.attemptsKey);
    const attemptsExpiresAt =
      nextAttempts === 1
        ? otpEntry?.expiresAt ??
          Date.now() + params.fallbackAttemptsTtlSeconds * 1000
        : existingAttempts?.expiresAt;
    this.store.set(params.attemptsKey, {
      value: String(nextAttempts),
      expiresAt: attemptsExpiresAt,
    });

    if (nextAttempts >= params.maxAttempts) {
      this.store.delete(params.otpKey);
      this.store.delete(params.attemptsKey);
      this.writeSync(params.lockoutKey, '1', params.lockoutSeconds);
      return 'LOCKED_OUT';
    }

    return 'INVALID';
  }

  async incrementThrottleAtomically(params: {
    hitsKey: string;
    blockKey: string;
    ttlMs: number;
    limit: number;
    blockDurationMs: number;
  }): Promise<ThrottleIncrementResult> {
    const now = Date.now();
    if (params.ttlMs <= 0) {
      this.store.delete(params.hitsKey);
      this.store.delete(params.blockKey);
      return {
        totalHits: 0,
        timeToExpire: 0,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }

    if (this.readSync(params.blockKey, now) !== null) {
      const blockEntry = this.store.get(params.blockKey);
      const blockRemainingMs = Math.max(0, (blockEntry?.expiresAt ?? now) - now);
      const blockSec = Math.ceil(blockRemainingMs / 1000);
      return {
        totalHits: params.limit + 1,
        timeToExpire: blockSec,
        isBlocked: true,
        timeToBlockExpire: blockSec,
      };
    }

    if (params.blockDurationMs <= 0) {
      const currentRaw = this.readSync(params.hitsKey, now);
      const currentHits = currentRaw ? Number(currentRaw) : 0;
      if (currentHits >= params.limit) {
        const hitsEntry = this.store.get(params.hitsKey);
        const remainingMs = Math.max(
          1,
          (hitsEntry?.expiresAt ?? now + params.ttlMs) - now,
        );
        const ttlSec = Math.ceil(remainingMs / 1000);
        return {
          totalHits: params.limit + 1,
          timeToExpire: ttlSec,
          isBlocked: true,
          timeToBlockExpire: ttlSec,
        };
      }
    }

    const current = Number(this.readSync(params.hitsKey, now) ?? '0');
    const hits = current + 1;
    if (hits === 1) {
      this.writeMsSync(params.hitsKey, String(hits), params.ttlMs, now);
    } else {
      const existing = this.store.get(params.hitsKey);
      this.store.set(params.hitsKey, {
        value: String(hits),
        expiresAt: existing?.expiresAt ?? now + params.ttlMs,
      });
    }

    const hitsEntry = this.store.get(params.hitsKey);
    const remainingMs = Math.max(
      1,
      (hitsEntry?.expiresAt ?? now + params.ttlMs) - now,
    );
    const ttlSec = Math.ceil(remainingMs / 1000);

    if (hits > params.limit) {
      if (params.blockDurationMs > 0) {
        this.writeMsSync(
          params.blockKey,
          '1',
          params.blockDurationMs,
          now,
        );
        this.store.delete(params.hitsKey);
        return {
          totalHits: hits,
          timeToExpire: ttlSec,
          isBlocked: true,
          timeToBlockExpire: Math.ceil(params.blockDurationMs / 1000),
        };
      }
      return {
        totalHits: hits,
        timeToExpire: ttlSec,
        isBlocked: true,
        timeToBlockExpire: ttlSec,
      };
    }

    return {
      totalHits: hits,
      timeToExpire: ttlSec,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }
}

export interface MockValhallaProvider extends ValhallaClient {
  route: jest.Mock;
}

export interface MockFcmProvider {
  isConfigured: jest.Mock<boolean, []>;
  send: jest.Mock<Promise<string>, [string, unknown]>;
}

export interface MockAiHttpProvider {
  post: jest.Mock;
}

let app: INestApplication | null = null;
let redisMock: InMemoryRedisService | null = null;
let valhallaMock: MockValhallaProvider | null = null;
let fcmMock: MockFcmProvider | null = null;
let aiHttpMock: MockAiHttpProvider | null = null;
const sentOtps = new Map<string, string>();

export async function getTestApp(): Promise<INestApplication> {
  if (!app) {
    sentOtps.clear();
    redisMock = new InMemoryRedisService();
    valhallaMock = { route: jest.fn() };
    fcmMock = {
      isConfigured: jest.fn().mockReturnValue(true),
      send: jest.fn().mockResolvedValue('mock-fcm-message-id'),
    };
    aiHttpMock = {
      post: jest.fn().mockReturnValue(
        of({
          data: {
            risk_score: 0.45,
            factors: [{ name: 'nighttime', contribution: 0.15 }],
          },
        }),
      ),
    };

    let processorRef: NotificationProcessor | null = null;
    const inMemoryQueue = {
      add: jest.fn(async (_name: string, data: EmergencyJobData) => {
        const job = { id: `mem-${Date.now()}`, data } as Job<EmergencyJobData>;
        setTimeout(() => {
          if (processorRef) {
            void processorRef.process(job);
          }
        }, 15);
        return job;
      }),
    };

    const smsMock = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendOtp: jest.fn(async (phone: string, otp: string) => {
        sentOtps.set(phone, otp);
      }),
    };

    const builder = Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(VALHALLA_CLIENT)
      .useValue(valhallaMock)
      .overrideProvider(FcmService)
      .useValue(fcmMock)
      .overrideProvider(HttpService)
      .useValue(aiHttpMock)
      .overrideProvider(SmsService)
      .useValue(smsMock);

    if (process.env.USE_REAL_REDIS !== 'true') {
      const genericQueueMock = {
        add: jest.fn().mockResolvedValue({ id: `mock-${Date.now()}` }),
        getJob: jest.fn().mockResolvedValue(null),
        remove: jest.fn().mockResolvedValue(undefined),
      };
      builder
        .overrideProvider(RedisService)
        .useValue(redisMock)
        .overrideProvider(getQueueToken(EMERGENCY_NOTIFICATIONS_QUEUE))
        .useValue(inMemoryQueue)
        .overrideProvider(getQueueToken(GUARDIAN_ESCALATION_QUEUE))
        .useValue(genericQueueMock)
        .overrideProvider(getQueueToken(INACTIVITY_QUEUE))
        .useValue(genericQueueMock)
        .overrideProvider(getQueueToken(ROLE_SAFETY_TIMERS_QUEUE))
        .useValue(genericQueueMock)
        .overrideProvider(getQueueToken(EMERGENCY_CONFIRMATION_QUEUE))
        .useValue(genericQueueMock);
    }

    const moduleRef = await builder.compile();
    processorRef = moduleRef.get(NotificationProcessor);
    app = moduleRef.createNestApplication();
    await app.init();
  }
  return app;
}

export async function closeTestApp(): Promise<void> {
  if (app) {
    await app.close();
    app = null;
    redisMock = null;
    valhallaMock = null;
    fcmMock = null;
    aiHttpMock = null;
    sentOtps.clear();
  }
}

export function getRedisMock(): InMemoryRedisService {
  if (!redisMock) {
    throw new Error('Test app has not been initialized yet');
  }
  return redisMock;
}

export function getValhallaMock(): MockValhallaProvider {
  if (!valhallaMock) {
    throw new Error('Test app has not been initialized yet');
  }
  return valhallaMock;
}

export function getFcmMock(): MockFcmProvider {
  if (!fcmMock) {
    throw new Error('Test app has not been initialized yet');
  }
  return fcmMock;
}

export function getAiHttpMock(): MockAiHttpProvider {
  if (!aiHttpMock) {
    throw new Error('Test app has not been initialized yet');
  }
  return aiHttpMock;
}

export function uniquePhone(): string {
  return `+919${randomDigits()}`;
}

export async function getStoredOtp(phone: string): Promise<string> {
  const otp = sentOtps.get(phone);
  if (!otp) {
    throw new Error(`No OTP sent for ${phone}`);
  }
  return otp;
}

export async function authenticateTestUser(
  nestApp: INestApplication,
  phone: string = uniquePhone(),
): Promise<{
  accessToken: string;
  refreshToken: string;
  userId: string;
  phone: string;
}> {
  // Invoke AuthService directly for non-auth E2E test fixtures so unrelated
  // user provisioning does not exhaust the shared localhost IP @Throttle quota.
  const authService = nestApp.get(AuthService);
  const { requestId } = await authService.requestOtp(phone);
  const otp = await getStoredOtp(phone);
  const tokens = await authService.verifyOtp(phone, otp, requestId);

  return {
    ...tokens,
    phone,
  };
}

export async function authenticateAdminUser(
  nestApp: INestApplication,
): Promise<{
  accessToken: string;
  refreshToken: string;
  userId: string;
  phone: string;
}> {
  const created = await authenticateTestUser(nestApp);
  const prisma = nestApp.get(PrismaService);
  await prisma.user.update({
    where: { id: created.userId },
    data: { role: Role.ADMIN },
  });
  return authenticateTestUser(nestApp, created.phone);
}

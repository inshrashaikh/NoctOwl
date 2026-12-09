import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  OtpRequestSlotResult,
  OtpVerifyResult,
  RedisService,
} from '../redis/redis.service';
import {
  AuthService,
  OTP_LOCKOUT_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_REQUESTS_PER_WINDOW,
  OTP_REQUEST_WINDOW_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
} from './auth.service';
import { ACCESS_TOKEN_TYPE, REFRESH_TOKEN_TYPE } from './auth.tokens';
import { SmsService } from './sms.service';

interface MockEntry {
  value: string;
  expiresAt?: number;
}

function createAtomicRedisMock() {
  const store = new Map<string, MockEntry>();
  const now = () => Date.now();

  const read = (key: string): string | null => {
    const entry = store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== undefined && now() >= entry.expiresAt) {
      store.delete(key);
      return null;
    }
    return entry.value;
  };

  const write = (key: string, value: string, ttlSeconds?: number): void => {
    store.set(key, {
      value,
      expiresAt: ttlSeconds !== undefined ? now() + ttlSeconds * 1000 : undefined,
    });
  };

  return {
    store,
    get: jest.fn(async (key: string) => read(key)),
    set: jest.fn(async (key: string, value: string, ttlSeconds?: number) => {
      write(key, value, ttlSeconds);
    }),
    del: jest.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    reserveOtpRequestAtomically: jest.fn(
      async (params: {
        lockoutKey: string;
        cooldownKey: string;
        requestLimitKey: string;
        maxRequests: number;
        requestWindowSeconds: number;
        cooldownSeconds: number;
      }): Promise<OtpRequestSlotResult> => {
        if (read(params.lockoutKey) !== null) return 'LOCKED_OUT';
        if (read(params.cooldownKey) !== null) return 'COOLDOWN';
        const current = Number(read(params.requestLimitKey) ?? '0');
        if (current >= params.maxRequests) return 'RATE_LIMITED';

        const nextCount = current + 1;
        const existingLimit = store.get(params.requestLimitKey);
        const expiresAt =
          nextCount === 1
            ? now() + params.requestWindowSeconds * 1000
            : existingLimit?.expiresAt;
        store.set(params.requestLimitKey, {
          value: String(nextCount),
          expiresAt,
        });
        write(params.cooldownKey, '1', params.cooldownSeconds);
        return 'OK';
      },
    ),
    storeOtpChallengeAtomically: jest.fn(
      async (params: {
        otpKey: string;
        attemptsKey: string;
        payload: string;
        ttlSeconds: number;
      }): Promise<void> => {
        write(params.otpKey, params.payload, params.ttlSeconds);
        store.delete(params.attemptsKey);
      },
    ),
    rollbackOtpDeliveryAtomically: jest.fn(
      async (params: {
        otpKey: string;
        cooldownKey: string;
        requestLimitKey: string;
        requestId: string;
      }): Promise<void> => {
        const raw = read(params.otpKey);
        if (!raw) return;
        let parsed: { requestId?: string };
        try {
          parsed = JSON.parse(raw) as { requestId?: string };
        } catch {
          return;
        }
        if (parsed.requestId !== params.requestId) {
          return;
        }
        store.delete(params.otpKey);
        store.delete(params.cooldownKey);
        const existingLimit = store.get(params.requestLimitKey);
        const current = Number(read(params.requestLimitKey) ?? '0');
        if (current <= 1) {
          store.delete(params.requestLimitKey);
        } else {
          store.set(params.requestLimitKey, {
            value: String(current - 1),
            expiresAt: existingLimit?.expiresAt,
          });
        }
      },
    ),
    verifyOtpAtomically: jest.fn(
      async (params: {
        otpKey: string;
        attemptsKey: string;
        lockoutKey: string;
        cooldownKey: string;
        expectedOtpHash: string;
        requestId: string;
        maxAttempts: number;
        lockoutSeconds: number;
        fallbackAttemptsTtlSeconds: number;
      }): Promise<OtpVerifyResult> => {
        if (read(params.lockoutKey) !== null) return 'LOCKED_OUT';
        const raw = read(params.otpKey);
        if (!raw) return 'MISSING';

        let parsed: { otpHash?: unknown; requestId?: unknown };
        try {
          parsed = JSON.parse(raw) as { otpHash?: unknown; requestId?: unknown };
        } catch {
          store.delete(params.otpKey);
          return 'MALFORMED';
        }

        if (
          typeof parsed.otpHash !== 'string' ||
          typeof parsed.requestId !== 'string'
        ) {
          store.delete(params.otpKey);
          return 'MALFORMED';
        }

        if (
          parsed.requestId === params.requestId &&
          parsed.otpHash === params.expectedOtpHash
        ) {
          store.delete(params.otpKey);
          store.delete(params.attemptsKey);
          store.delete(params.cooldownKey);
          return 'OK';
        }

        const nextAttempts = Number(read(params.attemptsKey) ?? '0') + 1;
        const otpEntry = store.get(params.otpKey);
        const existingAttempts = store.get(params.attemptsKey);
        store.set(params.attemptsKey, {
          value: String(nextAttempts),
          expiresAt:
            nextAttempts === 1
              ? otpEntry?.expiresAt ??
                now() + params.fallbackAttemptsTtlSeconds * 1000
              : existingAttempts?.expiresAt,
        });

        if (nextAttempts >= params.maxAttempts) {
          store.delete(params.otpKey);
          store.delete(params.attemptsKey);
          write(params.lockoutKey, '1', params.lockoutSeconds);
          return 'LOCKED_OUT';
        }

        return 'INVALID';
      },
    ),
  };
}

describe('AuthService', () => {
  const OTP_HMAC_SECRET = 'test-otp-hmac-secret-value';

  let service: AuthService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
  };
  let redis: ReturnType<typeof createAtomicRedisMock>;
  let jwtService: {
    signAsync: jest.Mock;
    verifyAsync: jest.Mock;
  };
  let smsService: {
    sendOtp: jest.Mock;
  };
  let configService: {
    get: jest.Mock;
    getOrThrow: jest.Mock;
  };

  const buildService = async (config: {
    get: jest.Mock;
    getOrThrow: jest.Mock;
  }): Promise<AuthService> => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: JwtService, useValue: jwtService },
        { provide: SmsService, useValue: smsService },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    return moduleRef.get(AuthService);
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };
    redis = createAtomicRedisMock();
    jwtService = {
      signAsync: jest.fn(),
      verifyAsync: jest.fn(),
    };
    smsService = {
      sendOtp: jest.fn().mockResolvedValue(undefined),
    };
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'NODE_ENV') return 'test';
        if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret';
        if (key === 'OTP_HMAC_SECRET') return OTP_HMAC_SECRET;
        return undefined;
      }),
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_SECRET') return 'test-access-secret';
        throw new Error(`Missing env ${key}`);
      }),
    };

    service = await buildService(configService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('requestOtp', () => {
    it('delivers OTP via SmsService, stores HMAC-SHA256 hash in Redis (never plaintext), and returns only requestId', async () => {
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();

      const result = await service.requestOtp('+911234567890');

      expect(result).toHaveProperty('requestId');
      expect(typeof result.requestId).toBe('string');
      expect((result as Record<string, unknown>).otp).toBeUndefined();

      expect(smsService.sendOtp).toHaveBeenCalledTimes(1);
      const [sentPhone, sentOtp] = smsService.sendOtp.mock.calls[0] as [
        string,
        string,
      ];
      expect(sentPhone).toBe('+911234567890');
      expect(sentOtp).toMatch(/^\d{6}$/);

      expect(redis.storeOtpChallengeAtomically).toHaveBeenCalledWith({
        otpKey: 'otp:+911234567890',
        attemptsKey: 'otp:attempts:+911234567890',
        payload: expect.any(String),
        ttlSeconds: OTP_TTL_SECONDS,
      });

      const storedRaw = redis.store.get('otp:+911234567890')?.value;
      expect(storedRaw).toBeDefined();
      expect(storedRaw).not.toContain(sentOtp);

      const parsed = JSON.parse(storedRaw!) as {
        otp?: string;
        otpHash: string;
        requestId: string;
      };
      expect(parsed.otp).toBeUndefined();
      expect(parsed.requestId).toBe(result.requestId);
      const expectedHash = crypto
        .createHmac('sha256', OTP_HMAC_SECRET)
        .update(`+911234567890:${result.requestId}:${sentOtp}`)
        .digest('hex');
      expect(parsed.otpHash).toBe(expectedHash);

      const allLogs = [
        ...logSpy.mock.calls.flat(),
        ...warnSpy.mock.calls.flat(),
        ...errorSpy.mock.calls.flat(),
      ].join(' ');
      expect(allLogs).not.toContain(sentOtp);
    });

    it('normalizes phone numbers to E.164 across requestOtp and SMS delivery', async () => {
      const result = await service.requestOtp(' 0091 (123) 456-7890 ');

      expect(smsService.sendOtp).toHaveBeenCalledWith(
        '+911234567890',
        expect.stringMatching(/^\d{6}$/),
      );
      expect(redis.store.has('otp:+911234567890')).toBe(true);
      expect(result.requestId).toEqual(expect.any(String));
    });

    it('rejects invalid phone numbers before touching Redis or SMS', async () => {
      await expect(service.requestOtp('not-a-phone')).rejects.toThrow(
        BadRequestException,
      );
      expect(redis.reserveOtpRequestAtomically).not.toHaveBeenCalled();
      expect(smsService.sendOtp).not.toHaveBeenCalled();
    });

    it('enforces 60-second resend cooldown per phone number', async () => {
      await service.requestOtp('+911234567890');

      let thrown: unknown;
      try {
        await service.requestOtp('911234567890');
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(HttpException);
      expect((thrown as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(smsService.sendOtp).toHaveBeenCalledTimes(1);
      expect(redis.reserveOtpRequestAtomically).toHaveBeenCalledWith(
        expect.objectContaining({
          cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        }),
      );
    });

    it('allows only one request under concurrent requestOtp calls for the same phone', async () => {
      const results = await Promise.allSettled([
        service.requestOtp('+911234567890'),
        service.requestOtp('+911234567890'),
        service.requestOtp('+911234567890'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(2);
      expect(smsService.sendOtp).toHaveBeenCalledTimes(1);
    });

    it('enforces per-phone request limit across the rate-limit window', async () => {
      for (let i = 0; i < OTP_MAX_REQUESTS_PER_WINDOW; i += 1) {
        await service.requestOtp('+911234567890');
        redis.store.delete('otp:cooldown:+911234567890');
      }

      let thrown: unknown;
      try {
        await service.requestOtp('+911234567890');
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(HttpException);
      expect((thrown as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(smsService.sendOtp).toHaveBeenCalledTimes(
        OTP_MAX_REQUESTS_PER_WINDOW,
      );
      expect(redis.reserveOtpRequestAtomically).toHaveBeenCalledWith(
        expect.objectContaining({
          maxRequests: OTP_MAX_REQUESTS_PER_WINDOW,
          requestWindowSeconds: OTP_REQUEST_WINDOW_SECONDS,
        }),
      );
    });

    it('rolls back OTP and cooldown on SMS failure, never logs OTP, and allows immediate retry', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      smsService.sendOtp
        .mockRejectedValueOnce(new Error('Twilio 503'))
        .mockResolvedValueOnce(undefined);

      await expect(service.requestOtp('+911234567890')).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(redis.rollbackOtpDeliveryAtomically).toHaveBeenCalledTimes(1);
      expect(redis.store.has('otp:+911234567890')).toBe(false);
      expect(redis.store.has('otp:cooldown:+911234567890')).toBe(false);

      const failedOtp = smsService.sendOtp.mock.calls[0][1] as string;
      const logged = errorSpy.mock.calls.flat().join(' ');
      expect(logged).not.toContain(failedOtp);
      expect(logged).not.toContain('+911234567890');

      const retry = await service.requestOtp('+911234567890');
      expect(retry.requestId).toEqual(expect.any(String));
    });

    it('does not consume hourly request quota across repeated SMS delivery failures', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      smsService.sendOtp.mockRejectedValue(new Error('SMS upstream error'));

      for (let i = 0; i < OTP_MAX_REQUESTS_PER_WINDOW; i += 1) {
        await expect(service.requestOtp('+911234567890')).rejects.toThrow(
          ServiceUnavailableException,
        );
      }

      expect(redis.store.has('otp:req-limit:+911234567890')).toBe(false);

      smsService.sendOtp.mockResolvedValueOnce(undefined);
      const res = await service.requestOtp('+911234567890');
      expect(res.requestId).toEqual(expect.any(String));
    });

    it('preserves a newer challenge and cooldown if rollback runs for an older requestId', async () => {
      await redis.rollbackOtpDeliveryAtomically({
        otpKey: 'otp:+911234567890',
        cooldownKey: 'otp:cooldown:+911234567890',
        requestLimitKey: 'otp:req-limit:+911234567890',
        requestId: 'stale-request',
      });

      redis.store.set('otp:+911234567890', {
        value: JSON.stringify({ otpHash: 'hash', requestId: 'newer-request' }),
      });
      redis.store.set('otp:cooldown:+911234567890', { value: '1' });
      redis.store.set('otp:req-limit:+911234567890', { value: '2' });

      await redis.rollbackOtpDeliveryAtomically({
        otpKey: 'otp:+911234567890',
        cooldownKey: 'otp:cooldown:+911234567890',
        requestLimitKey: 'otp:req-limit:+911234567890',
        requestId: 'stale-request',
      });

      expect(redis.store.has('otp:+911234567890')).toBe(true);
      expect(redis.store.has('otp:cooldown:+911234567890')).toBe(true);
      expect(redis.store.get('otp:req-limit:+911234567890')?.value).toBe('2');
    });

    it('still returns 503 ServiceUnavailableException if Redis rollback throws', async () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      smsService.sendOtp.mockRejectedValueOnce(new Error('Twilio down'));
      redis.rollbackOtpDeliveryAtomically.mockRejectedValueOnce(
        new Error('Redis connection lost'),
      );

      await expect(service.requestOtp('+911234567890')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(warnSpy).toHaveBeenCalled();
    });

    it('blocks requestOtp while phone is locked out after failed attempts', async () => {
      redis.store.set('otp:lockout:+911234567890', {
        value: '1',
        expiresAt: Date.now() + OTP_LOCKOUT_SECONDS * 1000,
      });

      let thrown: unknown;
      try {
        await service.requestOtp('+911234567890');
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(HttpException);
      expect((thrown as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(smsService.sendOtp).not.toHaveBeenCalled();
    });
  });

  describe('verifyOtp', () => {
    const requestAndCapture = async (phone = '+911234567890') => {
      const { requestId } = await service.requestOtp(phone);
      const otp = smsService.sendOtp.mock.calls.at(-1)?.[1] as string;
      return { requestId, otp };
    };

    it('throws UnauthorizedException when OTP is missing or expired', async () => {
      await expect(
        service.verifyOtp('+911234567890', '123456', 'req-1'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException when stored Redis payload is malformed JSON', async () => {
      redis.store.set('otp:+911234567890', { value: 'not-json' });

      await expect(
        service.verifyOtp('+911234567890', '123456', 'req-1'),
      ).rejects.toThrow(UnauthorizedException);
      expect(redis.store.has('otp:+911234567890')).toBe(false);
    });

    it('rejects wrong OTP with UnauthorizedException and preserves challenge until max attempts', async () => {
      const { requestId, otp } = await requestAndCapture();
      const wrongOtp = otp === '000000' ? '999999' : '000000';

      await expect(
        service.verifyOtp('+911234567890', wrongOtp, requestId),
      ).rejects.toThrow(UnauthorizedException);
      expect(redis.store.has('otp:+911234567890')).toBe(true);
      expect(redis.del).not.toHaveBeenCalled();
    });

    it('rejects wrong requestId even when OTP is correct', async () => {
      const { otp } = await requestAndCapture();

      await expect(
        service.verifyOtp('+911234567890', otp, 'wrong-request-id'),
      ).rejects.toThrow(UnauthorizedException);
      expect(redis.store.get('otp:attempts:+911234567890')?.value).toBe('1');
    });

    it('rejects missing or malformed OTP format without incrementing attempts', async () => {
      const { requestId } = await requestAndCapture();

      await expect(
        service.verifyOtp('+911234567890', '123', requestId),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        service.verifyOtp('+911234567890', '123456', ''),
      ).rejects.toThrow(UnauthorizedException);
      expect(redis.verifyOtpAtomically).not.toHaveBeenCalled();
    });

    it('rejects OTP verified with a different OTP_HMAC_SECRET', async () => {
      const { requestId, otp } = await requestAndCapture();

      const otherService = await buildService({
        get: jest.fn((key: string) => {
          if (key === 'NODE_ENV') return 'test';
          if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret';
          if (key === 'OTP_HMAC_SECRET') return 'different-hmac-secret';
          return undefined;
        }),
        getOrThrow: configService.getOrThrow,
      });

      await expect(
        otherService.verifyOtp('+911234567890', otp, requestId),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('enforces single-use atomically and prevents replay or concurrent double-spend', async () => {
      const { requestId, otp } = await requestAndCapture();
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-atomic',
        phone: '+911234567890',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-1')
        .mockResolvedValueOnce('refresh-1');

      const results = await Promise.allSettled([
        service.verifyOtp('+911234567890', otp, requestId),
        service.verifyOtp('+911234567890', otp, requestId),
      ]);

      const successes = results.filter((r) => r.status === 'fulfilled');
      const failures = results.filter((r) => r.status === 'rejected');
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);
      expect((failures[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        UnauthorizedException,
      );

      // Replay after consumption also fails
      await expect(
        service.verifyOtp('+911234567890', otp, requestId),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('locks out phone for 15 minutes after 5 failed attempts and invalidates OTP', async () => {
      const { requestId, otp } = await requestAndCapture();
      const wrongOtp = otp === '000000' ? '999999' : '000000';

      for (let i = 1; i < OTP_MAX_ATTEMPTS; i += 1) {
        await expect(
          service.verifyOtp('+911234567890', wrongOtp, requestId),
        ).rejects.toThrow(UnauthorizedException);
      }

      // 5th failed attempt triggers 15-minute lockout
      let fifthError: unknown;
      try {
        await service.verifyOtp('+911234567890', wrongOtp, requestId);
      } catch (err) {
        fifthError = err;
      }
      expect(fifthError).toBeInstanceOf(HttpException);
      expect((fifthError as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(redis.store.has('otp:+911234567890')).toBe(false);
      expect(redis.store.has('otp:attempts:+911234567890')).toBe(false);
      expect(redis.store.has('otp:lockout:+911234567890')).toBe(true);

      // Even the previously valid OTP is now rejected due to lockout
      let sixthError: unknown;
      try {
        await service.verifyOtp('+911234567890', otp, requestId);
      } catch (err) {
        sixthError = err;
      }
      expect(sixthError).toBeInstanceOf(HttpException);
      expect((sixthError as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    });

    it('succeeds on the 5th attempt when the previous 4 attempts failed', async () => {
      const { requestId, otp } = await requestAndCapture();
      const wrongOtp = otp === '000000' ? '999999' : '000000';

      for (let i = 1; i < OTP_MAX_ATTEMPTS; i += 1) {
        await expect(
          service.verifyOtp('+911234567890', wrongOtp, requestId),
        ).rejects.toThrow(UnauthorizedException);
      }

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-5th',
        phone: '+911234567890',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-5th')
        .mockResolvedValueOnce('refresh-5th');

      const res = await service.verifyOtp('+911234567890', otp, requestId);
      expect(res.userId).toBe('user-5th');
      expect(redis.store.has('otp:attempts:+911234567890')).toBe(false);
      expect(redis.store.has('otp:lockout:+911234567890')).toBe(false);
    });

    it('normalizes phone number on verifyOtp to match requestOtp E.164 key', async () => {
      const { requestId, otp } = await requestAndCapture(' +91 (123) 456-7890 ');
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-norm',
        phone: '+911234567890',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-norm')
        .mockResolvedValueOnce('refresh-norm');

      const result = await service.verifyOtp('911234567890', otp, requestId);
      expect(result.userId).toBe('user-norm');
      expect(prisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { phone: '+911234567890' },
        }),
      );
    });

    it('creates a new user + profile and returns tokens when user does not exist', async () => {
      const { requestId, otp } = await requestAndCapture();
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-1',
        phone: '+911234567890',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-token-1')
        .mockResolvedValueOnce('refresh-token-1');

      const result = await service.verifyOtp('+911234567890', otp, requestId);

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            phone: '+911234567890',
            onboardingStatus: 'NOT_STARTED',
            onboardingStep: 'ROLE_SELECTION',
            profile: { create: {} },
          }),
        }),
      );
      expect(result).toEqual({
        accessToken: 'access-token-1',
        refreshToken: 'refresh-token-1',
        userId: 'user-1',
        isNewUser: true,
        onboardingStatus: 'NOT_STARTED',
        onboardingStep: null,
        roles: [],
        permissions: [],
      });
      expect(redis.set).toHaveBeenCalledWith(
        'refresh:user-1',
        expect.any(String),
        7 * 24 * 60 * 60,
      );
    });

    it('handles concurrent user creation (Prisma P2002) by fetching the created user', async () => {
      const { requestId, otp } = await requestAndCapture();
      const p2002Error = new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`phone`)',
        { code: 'P2002', clientVersion: '7.0.0' },
      );

      prisma.user.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'user-raced',
          phone: '+911234567890',
          role: Role.USER,
          active: true,
          tokenVersion: 0,
        });
      prisma.user.create.mockRejectedValueOnce(p2002Error);
      jwtService.signAsync
        .mockResolvedValueOnce('access-raced')
        .mockResolvedValueOnce('refresh-raced');

      const result = await service.verifyOtp('+911234567890', otp, requestId);

      expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
      expect(result).toEqual({
        accessToken: 'access-raced',
        refreshToken: 'refresh-raced',
        userId: 'user-raced',
        isNewUser: false,
        onboardingStatus: 'NOT_STARTED',
        onboardingStep: null,
        roles: [],
        permissions: [],
      });
    });

    it('rejects deactivated user discovered after concurrent P2002 lookup', async () => {
      const { requestId, otp } = await requestAndCapture();
      const p2002Error = new Prisma.PrismaClientKnownRequestError('Unique', {
        code: 'P2002',
        clientVersion: '7.0.0',
      });

      prisma.user.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'user-raced-disabled',
          phone: '+911234567890',
          role: Role.USER,
          active: false,
          tokenVersion: 0,
        });
      prisma.user.create.mockRejectedValueOnce(p2002Error);

      await expect(
        service.verifyOtp('+911234567890', otp, requestId),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('signs access and refresh tokens with distinct secrets and typ claims', async () => {
      const { requestId, otp } = await requestAndCapture();
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-tokens',
        phone: '+911234567890',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-token')
        .mockResolvedValueOnce('refresh-token');

      await service.verifyOtp('+911234567890', otp, requestId);

      expect(jwtService.signAsync).toHaveBeenNthCalledWith(
        1,
        { sub: 'user-tokens', role: Role.USER, typ: ACCESS_TOKEN_TYPE, ver: 0 },
        {
          secret: 'test-access-secret',
          algorithm: 'HS256',
          expiresIn: '15m',
        },
      );
      expect(jwtService.signAsync).toHaveBeenNthCalledWith(
        2,
        {
          sub: 'user-tokens',
          role: Role.USER,
          jti: expect.any(String),
          typ: REFRESH_TOKEN_TYPE,
          ver: 0,
        },
        {
          secret: 'test-refresh-secret',
          algorithm: 'HS256',
          expiresIn: '7d',
        },
      );
    });

    it('falls back to JWT_SECRET in the test environment when JWT_REFRESH_SECRET is not configured', async () => {
      const fallbackConfig = {
        get: jest.fn((key: string) => {
          if (key === 'NODE_ENV') return 'test';
          return undefined;
        }),
        getOrThrow: jest.fn((key: string) => {
          if (key === 'JWT_SECRET') return 'test-access-secret';
          throw new Error(`Missing env ${key}`);
        }),
      };
      const fallbackService = await buildService(fallbackConfig);
      const { requestId } = await fallbackService.requestOtp('+911234567890');
      const otp = smsService.sendOtp.mock.calls.at(-1)?.[1] as string;

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-fallback',
        phone: '+911234567890',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-fb')
        .mockResolvedValueOnce('refresh-fb');

      await fallbackService.verifyOtp('+911234567890', otp, requestId);

      expect(jwtService.signAsync).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          sub: 'user-fallback',
          typ: REFRESH_TOKEN_TYPE,
        }),
        {
          secret: 'test-access-secret',
          algorithm: 'HS256',
          expiresIn: '7d',
        },
      );
    });

    it('reuses an existing user and issues tokens', async () => {
      const { requestId, otp } = await requestAndCapture();
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-existing',
        phone: '+911234567890',
        role: Role.ADMIN,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('access-token-2')
        .mockResolvedValueOnce('refresh-token-2');

      const result = await service.verifyOtp('+911234567890', otp, requestId);

      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(result.userId).toBe('user-existing');
      expect(jwtService.signAsync).toHaveBeenNthCalledWith(
        1,
        {
          sub: 'user-existing',
          role: Role.ADMIN,
          typ: ACCESS_TOKEN_TYPE,
          ver: 0,
        },
        {
          secret: 'test-access-secret',
          algorithm: 'HS256',
          expiresIn: '15m',
        },
      );
    });

    it('rejects deactivated users with UnauthorizedException', async () => {
      const { requestId, otp } = await requestAndCapture();
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-deactivated',
        phone: '+911234567890',
        role: Role.USER,
        active: false,
        tokenVersion: 0,
      });

      await expect(
        service.verifyOtp('+911234567890', otp, requestId),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('refreshToken', () => {
    it('throws UnauthorizedException if JWT verification fails', async () => {
      jwtService.verifyAsync.mockRejectedValue(new Error('invalid token'));

      await expect(service.refreshToken('bad-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it.each([
      ['null payload', null],
      ['string payload', 'malformed'],
      ['payload without subject', { typ: REFRESH_TOKEN_TYPE }],
      ['payload with non-string subject', { sub: 42, typ: REFRESH_TOKEN_TYPE }],
    ])('rejects %s with 401 instead of throwing', async (_label, payload) => {
      jwtService.verifyAsync.mockResolvedValue(payload);

      await expect(service.refreshToken('malformed-token')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(redis.get).not.toHaveBeenCalled();
    });

    it('rejects an access token presented to the refresh flow', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.USER,
        typ: ACCESS_TOKEN_TYPE,
      });

      await expect(service.refreshToken('access-token')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(redis.get).not.toHaveBeenCalled();
    });

    it('verifies refresh tokens with JWT_REFRESH_SECRET', async () => {
      jwtService.verifyAsync.mockRejectedValue(new Error('invalid token'));

      await expect(service.refreshToken('bad-token')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(jwtService.verifyAsync).toHaveBeenCalledWith('bad-token', {
        secret: 'test-refresh-secret',
        algorithms: ['HS256'],
      });
    });

    it('throws UnauthorizedException if no refresh token hash is stored in Redis', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.USER,
        typ: REFRESH_TOKEN_TYPE,
        ver: 0,
      });
      redis.get.mockResolvedValue(null);

      await expect(service.refreshToken('some-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws UnauthorizedException if refresh token hash does not match', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.USER,
        typ: REFRESH_TOKEN_TYPE,
        ver: 0,
      });
      const wrongHash = await bcrypt.hash('different-digest', 10);
      redis.get.mockResolvedValue(wrongHash);

      await expect(service.refreshToken('some-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws UnauthorizedException if user no longer exists', async () => {
      const token = 'valid-refresh-token';
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      const storedHash = await bcrypt.hash(digest, 10);

      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.USER,
        typ: REFRESH_TOKEN_TYPE,
        ver: 0,
      });
      redis.get.mockResolvedValue(storedHash);
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.refreshToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rotates and returns new tokens when refresh token is valid', async () => {
      const token = 'valid-refresh-token';
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      const storedHash = await bcrypt.hash(digest, 10);

      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.USER,
        typ: REFRESH_TOKEN_TYPE,
        ver: 0,
      });
      redis.get.mockResolvedValue(storedHash);
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: Role.USER,
        active: true,
        tokenVersion: 0,
      });
      jwtService.signAsync
        .mockResolvedValueOnce('new-access')
        .mockResolvedValueOnce('new-refresh');

      const result = await service.refreshToken(token);

      expect(result).toEqual({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });
      expect(redis.set).toHaveBeenCalledWith(
        'refresh:user-1',
        expect.any(String),
        7 * 24 * 60 * 60,
      );
    });

    it('rejects a refresh token whose token version was bumped', async () => {
      const token = 'valid-refresh-token';
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.USER,
        typ: REFRESH_TOKEN_TYPE,
        ver: 0,
      });
      redis.get.mockResolvedValue(await bcrypt.hash(digest, 10));
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: Role.USER,
        active: true,
        tokenVersion: 1,
      });

      await expect(service.refreshToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it.each([
      [
        'deactivated user',
        { active: false, role: Role.USER, tokenVersion: 0 },
        UnauthorizedException,
      ],
      [
        'demoted admin',
        { active: true, role: Role.USER, tokenVersion: 0 },
        ForbiddenException,
      ],
    ])('rejects a %s during refresh', async (_label, state, exception) => {
      const token = 'valid-refresh-token';
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        role: Role.ADMIN,
        typ: REFRESH_TOKEN_TYPE,
        ver: 0,
      });
      redis.get.mockResolvedValue(await bcrypt.hash(digest, 10));
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', ...state });

      await expect(service.refreshToken(token)).rejects.toThrow(exception);
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('deletes the stored refresh token from Redis', async () => {
      const result = await service.logout('user-1');

      expect(redis.del).toHaveBeenCalledWith('refresh:user-1');
      expect(result).toEqual({ success: true });
    });
  });

  describe('production configuration', () => {
    const STRONG_ACCESS = 'prod-access-secret-key-0123456789abcdef';
    const STRONG_REFRESH = 'prod-refresh-secret-key-0123456789abcde';
    const STRONG_OTP_HMAC = 'prod-otp-hmac-secret-key-0123456789abcd';

    const productionConfig = (
      options: {
        accessSecret?: string;
        refreshSecret?: string;
        otpHmacSecret?: string;
      } = {},
    ) => ({
      get: jest.fn((key: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'JWT_REFRESH_SECRET') return options.refreshSecret;
        if (key === 'OTP_HMAC_SECRET') return options.otpHmacSecret;
        return undefined;
      }),
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_SECRET') {
          return options.accessSecret ?? STRONG_ACCESS;
        }
        throw new Error(`Missing env ${key}`);
      }),
    });

    it('fails fast when JWT_REFRESH_SECRET is not configured', async () => {
      await expect(
        buildService(productionConfig({ otpHmacSecret: STRONG_OTP_HMAC })),
      ).rejects.toThrow(
        'JWT_REFRESH_SECRET must be configured, at least 32 characters, and not a placeholder value outside the test environment',
      );
    });

    it('fails fast when JWT_REFRESH_SECRET equals JWT_SECRET', async () => {
      await expect(
        buildService(
          productionConfig({
            refreshSecret: STRONG_ACCESS,
            otpHmacSecret: STRONG_OTP_HMAC,
          }),
        ),
      ).rejects.toThrow(
        'JWT_REFRESH_SECRET must be different from JWT_SECRET outside the test environment',
      );
    });

    it('fails fast when OTP_HMAC_SECRET is not configured or whitespace-only', async () => {
      await expect(
        buildService(
          productionConfig({
            refreshSecret: STRONG_REFRESH,
            otpHmacSecret: undefined,
          }),
        ),
      ).rejects.toThrow(
        'OTP_HMAC_SECRET must be configured, at least 32 characters, and not a placeholder value outside the test environment',
      );

      await expect(
        buildService(
          productionConfig({
            refreshSecret: STRONG_REFRESH,
            otpHmacSecret: '   ',
          }),
        ),
      ).rejects.toThrow(
        'OTP_HMAC_SECRET must be configured, at least 32 characters, and not a placeholder value outside the test environment',
      );
    });

    it('fails fast on short or placeholder OTP_HMAC_SECRET and JWT secrets', async () => {
      await expect(
        buildService(
          productionConfig({
            refreshSecret: STRONG_REFRESH,
            otpHmacSecret: 'replace-with-strong-otp-hmac-secret',
          }),
        ),
      ).rejects.toThrow('OTP_HMAC_SECRET must be configured');

      await expect(
        buildService(
          productionConfig({
            accessSecret: 'short-secret',
            refreshSecret: STRONG_REFRESH,
            otpHmacSecret: STRONG_OTP_HMAC,
          }),
        ),
      ).rejects.toThrow('JWT_SECRET must be configured');
    });
  });
});

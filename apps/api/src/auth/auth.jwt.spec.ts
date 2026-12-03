import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AuthService } from './auth.service';
import { ACCESS_TOKEN_TYPE, REFRESH_TOKEN_TYPE } from './auth.tokens';
import { SmsService } from './sms.service';

describe('AuthService with real JWTs', () => {
  const ACCESS_SECRET = 'real-access-secret';
  const REFRESH_SECRET = 'real-refresh-secret';
  const OTP_HMAC_SECRET = 'real-otp-hmac-secret';
  const USER_ID = 'user-real';
  const PHONE = '+911234567890';

  let service: AuthService;
  let jwt: JwtService;
  let store: Map<string, string>;
  let prisma: {
    user: { findUnique: jest.Mock; create: jest.Mock };
  };

  beforeEach(async () => {
    store = new Map();
    const redis = {
      get: jest.fn(async (key: string) => store.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      del: jest.fn(async (key: string) => {
        store.delete(key);
        return 1;
      }),
      reserveOtpRequestAtomically: jest.fn().mockResolvedValue('OK'),
      storeOtpChallengeAtomically: jest.fn(
        async (params: { otpKey: string; payload: string }) => {
          store.set(params.otpKey, params.payload);
        },
      ),
      rollbackOtpDeliveryAtomically: jest.fn(),
      verifyOtpAtomically: jest.fn(
        async (params: {
          otpKey: string;
          expectedOtpHash: string;
          requestId: string;
        }) => {
          const raw = store.get(params.otpKey);
          if (!raw) return 'MISSING';
          const parsed = JSON.parse(raw) as {
            otpHash: string;
            requestId: string;
          };
          if (
            parsed.otpHash === params.expectedOtpHash &&
            parsed.requestId === params.requestId
          ) {
            store.delete(params.otpKey);
            return 'OK';
          }
          return 'INVALID';
        },
      ),
    };
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: USER_ID,
          role: Role.USER,
          active: true,
          tokenVersion: 0,
        }),
        create: jest.fn(),
      },
    };
    jwt = new JwtService({
      secret: ACCESS_SECRET,
      signOptions: { algorithm: 'HS256' },
    });
    const smsService = {
      sendOtp: jest.fn().mockResolvedValue(undefined),
    };
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'NODE_ENV') return 'test';
        if (key === 'JWT_REFRESH_SECRET') return REFRESH_SECRET;
        if (key === 'OTP_HMAC_SECRET') return OTP_HMAC_SECRET;
        return undefined;
      }),
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_SECRET') return ACCESS_SECRET;
        throw new Error(`Missing env ${key}`);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: JwtService, useValue: jwt },
        { provide: SmsService, useValue: smsService },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
  });

  const issueTokens = async (): Promise<{
    accessToken: string;
    refreshToken: string;
  }> => {
    const requestId = 'req-1';
    const otp = '123456';
    const otpHash = crypto
      .createHmac('sha256', OTP_HMAC_SECRET)
      .update(`${PHONE}:${requestId}:${otp}`)
      .digest('hex');

    store.set(`otp:${PHONE}`, JSON.stringify({ otpHash, requestId }));
    const result = await service.verifyOtp(PHONE, otp, requestId);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
  };

  it('issues HS256 tokens with correct typ claims and separate secrets', async () => {
    const { accessToken, refreshToken } = await issueTokens();

    const accessPayload = await jwt.verifyAsync<{
      typ?: string;
      sub?: string;
      ver?: number;
    }>(accessToken, { secret: ACCESS_SECRET, algorithms: ['HS256'] });
    const refreshPayload = await jwt.verifyAsync<{
      typ?: string;
      sub?: string;
      ver?: number;
    }>(refreshToken, { secret: REFRESH_SECRET, algorithms: ['HS256'] });

    expect(accessPayload.typ).toBe(ACCESS_TOKEN_TYPE);
    expect(accessPayload.sub).toBe(USER_ID);
    expect(accessPayload.ver).toBe(0);
    expect(refreshPayload.typ).toBe(REFRESH_TOKEN_TYPE);
    expect(refreshPayload.sub).toBe(USER_ID);
    expect(refreshPayload.ver).toBe(0);

    await expect(
      jwt.verifyAsync(accessToken, {
        secret: REFRESH_SECRET,
        algorithms: ['HS256'],
      }),
    ).rejects.toThrow();
    await expect(
      jwt.verifyAsync(refreshToken, {
        secret: ACCESS_SECRET,
        algorithms: ['HS256'],
      }),
    ).rejects.toThrow();
  });

  it('accepts a real refresh token and rejects a real access token', async () => {
    const { accessToken, refreshToken } = await issueTokens();

    const rotated = await service.refreshToken(refreshToken);
    expect(rotated.accessToken).toEqual(expect.any(String));

    await expect(service.refreshToken(accessToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a refresh-typed token signed with the access secret', async () => {
    const forged = jwt.sign(
      { sub: USER_ID, role: Role.USER, typ: REFRESH_TOKEN_TYPE, ver: 0 },
      { secret: ACCESS_SECRET, algorithm: 'HS256', expiresIn: '7d' },
    );

    await expect(service.refreshToken(forged)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects an HS384 token even when signed with the refresh secret', async () => {
    const forged = jwt.sign(
      { sub: USER_ID, role: Role.USER, typ: REFRESH_TOKEN_TYPE, ver: 0 },
      { secret: REFRESH_SECRET, algorithm: 'HS384', expiresIn: '7d' },
    );

    await expect(service.refreshToken(forged)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a malformed signed payload with 401', async () => {
    const plainSigner = new JwtService();
    const malformed = plainSigner.sign('malformed', {
      secret: REFRESH_SECRET,
    });

    await expect(service.refreshToken(malformed)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a real refresh token after a token-version bump', async () => {
    const { refreshToken } = await issueTokens();
    prisma.user.findUnique.mockResolvedValue({
      id: USER_ID,
      role: Role.USER,
      active: true,
      tokenVersion: 1,
    });

    await expect(service.refreshToken(refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a deactivated user during refresh with 401', async () => {
    const { refreshToken } = await issueTokens();
    prisma.user.findUnique.mockResolvedValue({
      id: USER_ID,
      role: Role.USER,
      active: false,
      tokenVersion: 0,
    });

    await expect(service.refreshToken(refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a demoted admin during refresh with 403', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: USER_ID,
      role: Role.ADMIN,
      active: true,
      tokenVersion: 0,
    });
    const { refreshToken } = await issueTokens();
    prisma.user.findUnique.mockResolvedValue({
      id: USER_ID,
      role: Role.USER,
      active: true,
      tokenVersion: 0,
    });

    await expect(service.refreshToken(refreshToken)).rejects.toThrow(
      ForbiddenException,
    );
  });
});

import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AppRoleCode,
  OnboardingStatus,
  Prisma,
  Role,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  ACCESS_TOKEN_TYPE,
  JWT_ALGORITHM,
  JwtPayload,
  JwtSecrets,
  REFRESH_TOKEN_TYPE,
  refreshTokenKey,
  resolveJwtSecrets,
  resolveOtpHmacSecret,
} from './auth.tokens';
import { assertUserState } from './auth.user-state';
import { maskPhone, normalizePhoneToE164 } from './phone.util';
import { SmsService } from './sms.service';

export const OTP_TTL_SECONDS = 300;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_LOCKOUT_SECONDS = 15 * 60;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_REQUESTS_PER_WINDOW = 5;
export const OTP_REQUEST_WINDOW_SECONDS = 60 * 60;

const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const BCRYPT_COST = 10;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly secrets: JwtSecrets;
  private readonly otpHmacSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly smsService: SmsService,
    configService: ConfigService,
  ) {
    this.secrets = resolveJwtSecrets(configService);
    this.otpHmacSecret = resolveOtpHmacSecret(configService);
  }

  async requestOtp(rawPhone: string): Promise<{ requestId: string }> {
    const phone = normalizePhoneToE164(rawPhone);

    const slot = await this.redis.reserveOtpRequestAtomically({
      lockoutKey: this.otpLockoutKey(phone),
      cooldownKey: this.otpCooldownKey(phone),
      requestLimitKey: this.otpRequestLimitKey(phone),
      maxRequests: OTP_MAX_REQUESTS_PER_WINDOW,
      requestWindowSeconds: OTP_REQUEST_WINDOW_SECONDS,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    });

    if (slot === 'LOCKED_OUT') {
      throw new HttpException(
        'Too many failed OTP attempts. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (slot === 'COOLDOWN') {
      throw new HttpException(
        `Please wait ${OTP_RESEND_COOLDOWN_SECONDS} seconds before requesting another OTP.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (slot === 'RATE_LIMITED') {
      throw new HttpException(
        'Too many OTP requests for this phone number. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const requestId = crypto.randomUUID();
    const otpHash = this.hashOtp(phone, requestId, otp);

    await this.redis.storeOtpChallengeAtomically({
      otpKey: this.otpKey(phone),
      attemptsKey: this.otpAttemptsKey(phone),
      payload: JSON.stringify({ otpHash, requestId }),
      ttlSeconds: OTP_TTL_SECONDS,
    });

    try {
      await this.smsService.sendOtp(phone, otp);
    } catch (error: unknown) {
      try {
        await this.redis.rollbackOtpDeliveryAtomically({
          otpKey: this.otpKey(phone),
          cooldownKey: this.otpCooldownKey(phone),
          requestLimitKey: this.otpRequestLimitKey(phone),
          requestId,
        });
      } catch (rollbackError: unknown) {
        this.logger.warn(
          `Failed to roll back OTP delivery state for phone=${maskPhone(phone)} requestId=${requestId}: ${rollbackError instanceof Error ? rollbackError.message : 'Unknown rollback error'}`,
        );
      }

      this.logger.error(
        `Failed to send OTP SMS for phone=${maskPhone(phone)} requestId=${requestId}: ${error instanceof Error ? error.message : 'Unknown SMS error'}`,
      );
      throw new ServiceUnavailableException(
        'Unable to deliver verification code via SMS. Please try again.',
      );
    }

    return { requestId };
  }

  async verifyOtp(
    rawPhone: string,
    otp: string,
    requestId: string,
  ): Promise<
    TokenPair & {
      userId: string;
      isNewUser: boolean;
      onboardingStatus: OnboardingStatus;
      onboardingStep: string | null;
      roles: AppRoleCode[];
      permissions: string[];
    }
  > {
    const phone = normalizePhoneToE164(rawPhone);

    if (
      typeof otp !== 'string' ||
      !/^\d{6}$/.test(otp) ||
      typeof requestId !== 'string' ||
      requestId.trim().length === 0
    ) {
      throw new UnauthorizedException('Invalid or expired OTP');
    }

    const expectedOtpHash = this.hashOtp(phone, requestId, otp);
    const verification = await this.redis.verifyOtpAtomically({
      otpKey: this.otpKey(phone),
      attemptsKey: this.otpAttemptsKey(phone),
      lockoutKey: this.otpLockoutKey(phone),
      cooldownKey: this.otpCooldownKey(phone),
      expectedOtpHash,
      requestId,
      maxAttempts: OTP_MAX_ATTEMPTS,
      lockoutSeconds: OTP_LOCKOUT_SECONDS,
      fallbackAttemptsTtlSeconds: OTP_TTL_SECONDS,
    });

    if (verification === 'LOCKED_OUT') {
      throw new HttpException(
        'Too many failed OTP attempts. Please try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (verification !== 'OK') {
      throw new UnauthorizedException('Invalid or expired OTP');
    }

    const { user, isNewUser } = await this.findOrCreateUser(phone);
    if (user.active === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    const tokens = await this.issueAndStoreTokens(
      user.id,
      user.role,
      user.tokenVersion,
    );

    const roleRecords = Array.isArray(
      (user as { userRoles?: Array<{ role: { code: AppRoleCode; permissions?: Array<{ permission: { code: string } }> } }> }).userRoles,
    )
      ? (user as { userRoles: Array<{ role: { code: AppRoleCode; permissions?: Array<{ permission: { code: string } }> } }> }).userRoles
      : [];
    const roles = roleRecords.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(
        roleRecords.flatMap((ur) =>
          (ur.role.permissions ?? []).map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      ...tokens,
      userId: user.id,
      isNewUser,
      onboardingStatus:
        (user as { onboardingStatus?: OnboardingStatus }).onboardingStatus ??
        OnboardingStatus.NOT_STARTED,
      onboardingStep:
        (user as { onboardingStep?: string | null }).onboardingStep ?? null,
      roles,
      permissions,
    };
  }

  async refreshToken(refreshToken: string): Promise<TokenPair> {
    let payload: JwtPayload;
    try {
      const decoded = await this.jwtService.verifyAsync<JwtPayload>(
        refreshToken,
        {
          secret: this.secrets.refreshSecret,
          algorithms: [JWT_ALGORITHM],
        },
      );
      if (
        !decoded ||
        typeof decoded !== 'object' ||
        decoded.typ !== REFRESH_TOKEN_TYPE ||
        typeof decoded.sub !== 'string'
      ) {
        throw new Error('Malformed refresh token payload');
      }
      payload = decoded;
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const digest = this.digestToken(refreshToken);
    const storedHash = await this.redis.get(refreshTokenKey(payload.sub));
    if (!storedHash) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const matches = await bcrypt.compare(digest, storedHash);
    if (!matches) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }
    assertUserState(payload, user);

    return this.issueAndStoreTokens(user.id, user.role, user.tokenVersion);
  }

  async logout(userId: string): Promise<{ success: boolean }> {
    await this.redis.del(refreshTokenKey(userId));
    return { success: true };
  }

  private async findOrCreateUser(phone: string) {
    const includeRoles = {
      userRoles: {
        where: { isActive: true },
        select: {
          role: {
            select: {
              code: true,
              permissions: {
                select: { permission: { select: { code: true } } },
              },
            },
          },
        },
      },
    };
    const existing = await this.prisma.user.findUnique({
      where: { phone },
      include: includeRoles,
    });
    if (existing) {
      return { user: existing, isNewUser: false };
    }

    try {
      const created = await this.prisma.user.create({
        data: {
          phone,
          onboardingStatus: OnboardingStatus.NOT_STARTED,
          onboardingStep: 'ROLE_SELECTION',
          profile: { create: {} },
        },
        include: includeRoles,
      });
      return { user: created, isNewUser: true };
    } catch (error: unknown) {
      if (this.isUniqueConstraintViolation(error)) {
        const raced = await this.prisma.user.findUnique({
          where: { phone },
          include: includeRoles,
        });
        if (raced) {
          return { user: raced, isNewUser: false };
        }
      }
      throw error;
    }
  }

  private isUniqueConstraintViolation(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return error.code === 'P2002';
    }
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002'
    );
  }

  private async issueAndStoreTokens(
    userId: string,
    role: Role,
    tokenVersion: number,
  ): Promise<TokenPair> {
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { sub: userId, role, typ: ACCESS_TOKEN_TYPE, ver: tokenVersion },
        {
          secret: this.secrets.accessSecret,
          algorithm: JWT_ALGORITHM,
          expiresIn: '15m',
        },
      ),
      this.jwtService.signAsync(
        {
          sub: userId,
          role,
          jti: crypto.randomUUID(),
          typ: REFRESH_TOKEN_TYPE,
          ver: tokenVersion,
        },
        {
          secret: this.secrets.refreshSecret,
          algorithm: JWT_ALGORITHM,
          expiresIn: '7d',
        },
      ),
    ]);

    const refreshHash = await bcrypt.hash(
      this.digestToken(refreshToken),
      BCRYPT_COST,
    );
    await this.redis.set(
      refreshTokenKey(userId),
      refreshHash,
      REFRESH_TTL_SECONDS,
    );

    return { accessToken, refreshToken };
  }

  private hashOtp(phone: string, requestId: string, otp: string): string {
    return crypto
      .createHmac('sha256', this.otpHmacSecret)
      .update(`${phone}:${requestId}:${otp}`)
      .digest('hex');
  }

  /**
   * SHA-256 pre-hash keeps input under bcrypt's 72-byte truncation limit.
   */
  private digestToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private otpKey(phone: string): string {
    return `otp:${phone}`;
  }

  private otpAttemptsKey(phone: string): string {
    return `otp:attempts:${phone}`;
  }

  private otpLockoutKey(phone: string): string {
    return `otp:lockout:${phone}`;
  }

  private otpCooldownKey(phone: string): string {
    return `otp:cooldown:${phone}`;
  }

  private otpRequestLimitKey(phone: string): string {
    return `otp:req-limit:${phone}`;
  }
}

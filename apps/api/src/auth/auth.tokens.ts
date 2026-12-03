import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';

export const ACCESS_TOKEN_TYPE = 'access';
export const REFRESH_TOKEN_TYPE = 'refresh';
export const JWT_ALGORITHM = 'HS256';
export const MIN_SECRET_LENGTH = 32;

const PLACEHOLDER_SECRET_PATTERNS: RegExp[] = [
  /^replace-with-/i,
  /^changeme$/i,
  /^your-/i,
  /^example[-_]/i,
  /^test-only-/i,
];

export type JwtTokenType = typeof ACCESS_TOKEN_TYPE | typeof REFRESH_TOKEN_TYPE;

export interface JwtPayload {
  sub: string;
  role: Role;
  typ: JwtTokenType;
  ver: number;
  jti?: string;
}

export const refreshTokenKey = (userId: string): string => `refresh:${userId}`;

export const TEST_OTP_HMAC_SECRET = 'test-only-otp-hmac-secret';

export interface JwtSecrets {
  accessSecret: string;
  refreshSecret: string;
}

function isTestEnvironment(configService: ConfigService): boolean {
  const rawEnvironment =
    (typeof configService.get === 'function'
      ? configService.get<string>('NODE_ENV')
      : undefined) ??
    process.env.NODE_ENV ??
    '';
  return rawEnvironment.trim().toLowerCase() === 'test';
}

function assertStrongProductionSecret(
  name: string,
  value: string | undefined,
): string {
  const secret = value?.trim();
  if (
    !secret ||
    secret.length < MIN_SECRET_LENGTH ||
    PLACEHOLDER_SECRET_PATTERNS.some((pattern) => pattern.test(secret))
  ) {
    throw new Error(
      `${name} must be configured, at least ${MIN_SECRET_LENGTH} characters, and not a placeholder value outside the test environment`,
    );
  }
  return secret;
}

/**
 * Resolves the HMAC secret used to hash OTP codes in Redis. Outside the test
 * environment it must be explicitly configured, at least 32 characters, and
 * not a placeholder value.
 */
export function resolveOtpHmacSecret(configService: ConfigService): string {
  const configured =
    typeof configService.get === 'function'
      ? configService.get<string>('OTP_HMAC_SECRET')
      : undefined;
  if (!isTestEnvironment(configService)) {
    return assertStrongProductionSecret('OTP_HMAC_SECRET', configured);
  }

  const secret = configured?.trim() ? configured.trim() : undefined;
  return secret ?? TEST_OTP_HMAC_SECRET;
}

/**
 * Resolves and normalizes (trims) the access JWT signing/verification secret so
 * AuthModule, AuthService, JwtStrategy, and TrackingGateway always use the exact
 * same secret string. Outside `test`, enforces length >= 32 and non-placeholder.
 */
export function resolveJwtAccessSecret(configService: ConfigService): string {
  const configuredAccess = configService.getOrThrow<string>('JWT_SECRET');
  if (!isTestEnvironment(configService)) {
    return assertStrongProductionSecret('JWT_SECRET', configuredAccess);
  }

  const trimmed = configuredAccess.trim();
  if (!trimmed) {
    throw new Error('JWT_SECRET must be configured and non-empty');
  }
  return trimmed;
}

/**
 * Resolves signing secrets once. Outside the test environment both keys must be
 * present, at least 32 characters, non-placeholder, and distinct; only tests
 * may fall back to the access key. `NODE_ENV` is normalized so casing or
 * padding cannot silently disable the check.
 */
export function resolveJwtSecrets(configService: ConfigService): JwtSecrets {
  const accessSecret = resolveJwtAccessSecret(configService);
  const configuredRefresh =
    typeof configService.get === 'function'
      ? configService.get<string>('JWT_REFRESH_SECRET')
      : undefined;

  if (!isTestEnvironment(configService)) {
    const refreshSecret = assertStrongProductionSecret(
      'JWT_REFRESH_SECRET',
      configuredRefresh,
    );

    if (refreshSecret === accessSecret) {
      throw new Error(
        'JWT_REFRESH_SECRET must be different from JWT_SECRET outside the test environment',
      );
    }

    return { accessSecret, refreshSecret };
  }

  const refreshSecret = configuredRefresh?.trim()
    ? configuredRefresh.trim()
    : undefined;

  return {
    accessSecret,
    refreshSecret: refreshSecret ?? accessSecret,
  };
}

import { ConfigService } from '@nestjs/config';
import {
  ACCESS_TOKEN_TYPE,
  JWT_ALGORITHM,
  MIN_SECRET_LENGTH,
  REFRESH_TOKEN_TYPE,
  TEST_OTP_HMAC_SECRET,
  resolveJwtAccessSecret,
  resolveJwtSecrets,
  resolveOtpHmacSecret,
} from './auth.tokens';

describe('auth tokens', () => {
  const STRONG_ACCESS_SECRET = 'prod-access-secret-key-0123456789abcdef';
  const STRONG_REFRESH_SECRET = 'prod-refresh-secret-key-0123456789abcde';
  const STRONG_OTP_HMAC_SECRET = 'prod-otp-hmac-secret-key-0123456789abcd';

  const createConfig = (values: Record<string, string | undefined>) =>
    ({
      get: jest.fn((key: string) => values[key]),
      getOrThrow: jest.fn((key: string) => {
        const value = values[key];
        if (value === undefined) {
          throw new Error(`Missing env ${key}`);
        }
        return value;
      }),
    }) as unknown as ConfigService;

  const withProcessEnv = (
    value: string | undefined,
    assertion: () => void,
  ): void => {
    const original = process.env.NODE_ENV;
    if (value === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = value;
    }
    try {
      assertion();
    } finally {
      if (original === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = original;
      }
    }
  };

  const strongRefreshMessage =
    `JWT_REFRESH_SECRET must be configured, at least ${MIN_SECRET_LENGTH} characters, and not a placeholder value outside the test environment`;
  const strongAccessMessage =
    `JWT_SECRET must be configured, at least ${MIN_SECRET_LENGTH} characters, and not a placeholder value outside the test environment`;
  const distinctRefreshMessage =
    'JWT_REFRESH_SECRET must be different from JWT_SECRET outside the test environment';

  it('defines distinct token types and pins HS256', () => {
    expect(ACCESS_TOKEN_TYPE).toBe('access');
    expect(REFRESH_TOKEN_TYPE).toBe('refresh');
    expect(JWT_ALGORITHM).toBe('HS256');
  });

  it('uses both strong configured secrets in production', () => {
    const secrets = resolveJwtSecrets(
      createConfig({
        NODE_ENV: 'production',
        JWT_SECRET: STRONG_ACCESS_SECRET,
        JWT_REFRESH_SECRET: STRONG_REFRESH_SECRET,
      }),
    );

    expect(secrets).toEqual({
      accessSecret: STRONG_ACCESS_SECRET,
      refreshSecret: STRONG_REFRESH_SECRET,
    });
  });

  it('normalizes NODE_ENV casing and padding', () => {
    expect(() =>
      resolveJwtSecrets(
        createConfig({
          NODE_ENV: '  Production  ',
          JWT_SECRET: STRONG_ACCESS_SECRET,
          JWT_REFRESH_SECRET: undefined,
        }),
      ),
    ).toThrow(strongRefreshMessage);

    expect(
      resolveJwtSecrets(
        createConfig({
          NODE_ENV: '  Production  ',
          JWT_SECRET: STRONG_ACCESS_SECRET,
          JWT_REFRESH_SECRET: STRONG_REFRESH_SECRET,
        }),
      ).refreshSecret,
    ).toBe(STRONG_REFRESH_SECRET);
  });

  it.each(['development', 'production', 'staging', ''])(
    'requires a strong refresh secret outside test (NODE_ENV=%s)',
    (environment) => {
      expect(() =>
        resolveJwtSecrets(
          createConfig({
            NODE_ENV: environment,
            JWT_SECRET: STRONG_ACCESS_SECRET,
            JWT_REFRESH_SECRET: undefined,
          }),
        ),
      ).toThrow(strongRefreshMessage);
    },
  );

  it('requires a strong refresh secret when NODE_ENV is absent outside test', () => {
    withProcessEnv('production', () => {
      expect(() =>
        resolveJwtSecrets(
          createConfig({
            JWT_SECRET: STRONG_ACCESS_SECRET,
            JWT_REFRESH_SECRET: undefined,
          }),
        ),
      ).toThrow(strongRefreshMessage);
    });
  });

  it('rejects empty, short, and placeholder JWT secrets outside test', () => {
    for (const badSecret of [
      '',
      '   ',
      'too-short-secret',
      'replace-with-strong-refresh-secret-value',
      'your-production-refresh-secret-value-1234',
    ]) {
      expect(() =>
        resolveJwtSecrets(
          createConfig({
            NODE_ENV: 'production',
            JWT_SECRET: STRONG_ACCESS_SECRET,
            JWT_REFRESH_SECRET: badSecret,
          }),
        ),
      ).toThrow(strongRefreshMessage);

      expect(() =>
        resolveJwtSecrets(
          createConfig({
            NODE_ENV: 'production',
            JWT_SECRET: badSecret,
            JWT_REFRESH_SECRET: STRONG_REFRESH_SECRET,
          }),
        ),
      ).toThrow(strongAccessMessage);
    }
  });

  it('rejects a refresh secret equal to the access secret outside test', () => {
    expect(() =>
      resolveJwtSecrets(
        createConfig({
          NODE_ENV: 'development',
          JWT_SECRET: STRONG_ACCESS_SECRET,
          JWT_REFRESH_SECRET: STRONG_ACCESS_SECRET,
        }),
      ),
    ).toThrow(distinctRefreshMessage);
  });

  it('falls back to the access secret in the test environment', () => {
    const missing = resolveJwtSecrets(
      createConfig({
        NODE_ENV: 'test',
        JWT_SECRET: 'access-secret',
        JWT_REFRESH_SECRET: undefined,
      }),
    );
    const empty = resolveJwtSecrets(
      createConfig({
        NODE_ENV: ' TEST ',
        JWT_SECRET: 'access-secret',
        JWT_REFRESH_SECRET: '  ',
      }),
    );

    expect(missing.refreshSecret).toBe('access-secret');
    expect(empty.refreshSecret).toBe('access-secret');
  });

  it('uses distinct secrets in the test environment when configured', () => {
    const secrets = resolveJwtSecrets(
      createConfig({
        NODE_ENV: 'test',
        JWT_SECRET: '  access-secret  ',
        JWT_REFRESH_SECRET: '  refresh-secret  ',
      }),
    );

    expect(secrets).toEqual({
      accessSecret: 'access-secret',
      refreshSecret: 'refresh-secret',
    });
    expect(
      resolveJwtAccessSecret(
        createConfig({
          NODE_ENV: 'test',
          JWT_SECRET: '  access-secret  ',
        }),
      ),
    ).toBe('access-secret');
  });

  it('reads NODE_ENV from process.env when config does not provide it', () => {
    withProcessEnv('test', () => {
      expect(
        resolveJwtSecrets(
          createConfig({
            JWT_SECRET: 'access-secret',
            JWT_REFRESH_SECRET: undefined,
          }),
        ).refreshSecret,
      ).toBe('access-secret');
    });
  });

  describe('resolveOtpHmacSecret', () => {
    const strongOtpMessage =
      `OTP_HMAC_SECRET must be configured, at least ${MIN_SECRET_LENGTH} characters, and not a placeholder value outside the test environment`;

    it('uses configured strong OTP_HMAC_SECRET in production', () => {
      expect(
        resolveOtpHmacSecret(
          createConfig({
            NODE_ENV: 'production',
            OTP_HMAC_SECRET: STRONG_OTP_HMAC_SECRET,
          }),
        ),
      ).toBe(STRONG_OTP_HMAC_SECRET);
    });

    it.each(['development', 'production', 'staging', ''])(
      'requires OTP_HMAC_SECRET outside test (NODE_ENV=%s)',
      (environment) => {
        expect(() =>
          resolveOtpHmacSecret(
            createConfig({
              NODE_ENV: environment,
              OTP_HMAC_SECRET: undefined,
            }),
          ),
        ).toThrow(strongOtpMessage);
      },
    );

    it('rejects empty, short, and placeholder OTP_HMAC_SECRET outside test', () => {
      for (const secret of [
        '',
        '   ',
        'short-hmac-secret',
        'replace-with-strong-otp-hmac-secret',
        'test-only-otp-hmac-secret-0123456789',
      ]) {
        expect(() =>
          resolveOtpHmacSecret(
            createConfig({
              NODE_ENV: 'production',
              OTP_HMAC_SECRET: secret,
            }),
          ),
        ).toThrow(strongOtpMessage);
      }
    });

    it('falls back to TEST_OTP_HMAC_SECRET in test mode', () => {
      expect(
        resolveOtpHmacSecret(
          createConfig({
            NODE_ENV: 'test',
            OTP_HMAC_SECRET: undefined,
          }),
        ),
      ).toBe(TEST_OTP_HMAC_SECRET);
    });
  });
});

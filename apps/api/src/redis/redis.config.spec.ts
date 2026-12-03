import { ConfigService } from '@nestjs/config';
import { parseRedisConnection } from './redis.config';

describe('parseRedisConnection', () => {
  const createConfig = (values: Record<string, string | undefined>) =>
    ({
      get: jest.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  it('extracts password, host, and port from authenticated REDIS_URL', () => {
    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://:s3cr3t%21@redis:6380',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6380,
      password: 's3cr3t!',
    });
  });

  it('preserves reserved characters (%, #, /, ?, @) in REDIS_URL passwords', () => {
    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://:100%safe#part/with?query@extra@redis:6379',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6379,
      password: '100%safe#part/with?query@extra',
    });

    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://:p%40ss%23%2F%3F%25@redis:6379',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6379,
      password: 'p@ss#/?%',
    });
  });

  it('does not let @ in path, query, or fragment corrupt host or password', () => {
    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://:secret@redis:6379/0?tag=@prod#frag@x',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6379,
      password: 'secret',
    });

    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://redis:6379/0?user=a@b',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6379,
    });

    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://redis:6379#frag@evil',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6379,
    });

    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://:100%safe#part/with?query@extra@redis:6379/0?tag=@prod',
        }),
      ),
    ).toEqual({
      host: 'redis',
      port: 6379,
      password: '100%safe#part/with?query@extra',
    });
  });

  it('extracts username, password, and TLS from rediss:// URL and supports IPv6 hosts', () => {
    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'rediss://acl-user:acl-pass@cache.internal:6381',
        }),
      ),
    ).toEqual({
      host: 'cache.internal',
      port: 6381,
      username: 'acl-user',
      password: 'acl-pass',
      tls: {},
    });

    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: 'redis://:pass@[::1]:6382',
        }),
      ),
    ).toEqual({
      host: '::1',
      port: 6382,
      password: 'pass',
    });
  });

  it('falls back to discrete REDIS_HOST, REDIS_PORT, and REDIS_PASSWORD when REDIS_URL is blank', () => {
    expect(
      parseRedisConnection(
        createConfig({
          REDIS_URL: '   ',
          REDIS_HOST: 'redis-internal',
          REDIS_PORT: '6385',
          REDIS_PASSWORD: '100%#/?@discrete-password',
        }),
      ),
    ).toEqual({
      host: 'redis-internal',
      port: 6385,
      password: '100%#/?@discrete-password',
    });
  });

  it('rejects whitespace-only or padded REDIS_PASSWORD to prevent API/Compose mismatch', () => {
    expect(() =>
      parseRedisConnection(createConfig({ REDIS_PASSWORD: '   ' })),
    ).toThrow('REDIS_PASSWORD must not be whitespace-only');

    expect(() =>
      parseRedisConnection(createConfig({ REDIS_PASSWORD: ' secret' })),
    ).toThrow('REDIS_PASSWORD must not contain leading or trailing whitespace');

    expect(() =>
      parseRedisConnection(createConfig({ REDIS_PASSWORD: 'secret ' })),
    ).toThrow('REDIS_PASSWORD must not contain leading or trailing whitespace');
  });

  it('rejects invalid REDIS_URL protocols, ports, and invalid REDIS_PORT', () => {
    expect(() =>
      parseRedisConnection(createConfig({ REDIS_URL: 'http://redis:6379' })),
    ).toThrow('REDIS_URL must use redis:// or rediss:// protocol');

    expect(() =>
      parseRedisConnection(createConfig({ REDIS_URL: 'redis://redis:abc' })),
    ).toThrow('REDIS_URL contains an invalid port');

    expect(() =>
      parseRedisConnection(createConfig({ REDIS_PORT: 'not-a-port' })),
    ).toThrow('REDIS_PORT contains an invalid port');
  });
});

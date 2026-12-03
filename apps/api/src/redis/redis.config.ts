import { ConfigService } from '@nestjs/config';

export interface RedisConnectionConfig {
  host: string;
  port: number;
  username?: string;
  password?: string;
  tls?: Record<string, never>;
}

function safeDecodeComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parsePort(rawPort: string, source: string): number {
  if (!/^\d+$/.test(rawPort)) {
    throw new Error(`${source} contains an invalid port`);
  }
  const port = Number(rawPort);
  if (port < 1 || port > 65535) {
    throw new Error(`${source} contains an out-of-range port`);
  }
  return port;
}

function parseHostPort(
  hostPort: string,
  defaultHost: string,
): { host: string; port: number } {
  if (!hostPort) {
    throw new Error('REDIS_URL is missing host');
  }

  if (hostPort.startsWith('[')) {
    const ipv6Match = /^\[([^\]]+)\](?::([^:]+))?$/.exec(hostPort);
    if (!ipv6Match || !ipv6Match[1]) {
      throw new Error('REDIS_URL contains an invalid IPv6 host');
    }
    return {
      host: ipv6Match[1],
      port:
        ipv6Match[2] !== undefined
          ? parsePort(ipv6Match[2], 'REDIS_URL')
          : 6379,
    };
  }

  const colonIdx = hostPort.indexOf(':');
  if (colonIdx >= 0) {
    const host = hostPort.slice(0, colonIdx);
    const rawPort = hostPort.slice(colonIdx + 1);
    if (!host) {
      throw new Error('REDIS_URL is missing host');
    }
    return {
      host,
      port: parsePort(rawPort, 'REDIS_URL'),
    };
  }

  return {
    host: hostPort || defaultHost,
    port: 6379,
  };
}

function isValidHostPortSegment(segment: string): boolean {
  if (!segment || segment.includes('@')) {
    return false;
  }
  try {
    parseHostPort(segment, 'localhost');
    return true;
  } catch {
    return false;
  }
}

function splitAuthorityAndUserInfo(
  rest: string,
): { rawUserInfo?: string; hostPort: string } {
  const firstDelim = rest.search(/[/?#]/);
  const preDelim = firstDelim >= 0 ? rest.slice(0, firstDelim) : rest;

  // Standard RFC 3986 case: '@' appears inside authority before any '/', '?', '#'.
  // Using lastIndexOf('@') on preDelim handles '@' inside password without letting
  // '@' in path/query/fragment corrupt host or password.
  const atInAuthority = preDelim.lastIndexOf('@');
  if (atInAuthority >= 0) {
    return {
      rawUserInfo: preDelim.slice(0, atInAuthority),
      hostPort: preDelim.slice(atInAuthority + 1),
    };
  }

  // No '@' anywhere in preDelim: if preDelim is a valid host[:port] (not starting
  // with ':' and not 'user:nonport'), treat any '@' in the suffix as path/query/fragment.
  const colonIdx = preDelim.indexOf(':');
  const looksLikeUserPassPrefix =
    preDelim.startsWith(':') ||
    (colonIdx > 0 &&
      !preDelim.startsWith('[') &&
      !/^\d+$/.test(preDelim.slice(colonIdx + 1)));

  if (!looksLikeUserPassPrefix) {
    return { hostPort: preDelim };
  }

  // Fallback for unencoded '/', '?', '#' inside userinfo: find the leftmost '@'
  // whose immediate segment (up to '/', '?', '#', '$') is a valid host[:port].
  let searchFrom = 0;
  while (searchFrom < rest.length) {
    const atIdx = rest.indexOf('@', searchFrom);
    if (atIdx < 0) {
      break;
    }
    const afterAt = rest.slice(atIdx + 1);
    const segmentEnd = afterAt.search(/[/?#]/);
    const candidateHostPort =
      segmentEnd >= 0 ? afterAt.slice(0, segmentEnd) : afterAt;
    if (isValidHostPortSegment(candidateHostPort)) {
      return {
        rawUserInfo: rest.slice(0, atIdx),
        hostPort: candidateHostPort,
      };
    }
    searchFrom = atIdx + 1;
  }

  return { hostPort: preDelim };
}

function parseRedisUrl(
  redisUrl: string,
  defaultHost: string,
): RedisConnectionConfig {
  const schemeMatch = /^(rediss?):\/\/(.*)$/i.exec(redisUrl);
  if (!schemeMatch) {
    throw new Error('REDIS_URL must use redis:// or rediss:// protocol');
  }

  const isTls = schemeMatch[1].toLowerCase() === 'rediss';
  const rest = schemeMatch[2];
  if (!rest) {
    throw new Error('REDIS_URL is missing host');
  }

  const { rawUserInfo, hostPort } = splitAuthorityAndUserInfo(rest);
  const { host, port } = parseHostPort(hostPort, defaultHost);

  let username: string | undefined;
  let password: string | undefined;
  if (rawUserInfo !== undefined) {
    const colonIdx = rawUserInfo.indexOf(':');
    const rawUser = colonIdx >= 0 ? rawUserInfo.slice(0, colonIdx) : rawUserInfo;
    const rawPass = colonIdx >= 0 ? rawUserInfo.slice(colonIdx + 1) : undefined;
    if (rawUser.length > 0) {
      username = safeDecodeComponent(rawUser);
    }
    if (rawPass !== undefined && rawPass.length > 0) {
      password = safeDecodeComponent(rawPass);
    }
  }

  return {
    host,
    port,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(isTls ? { tls: {} } : {}),
  };
}

function resolveDiscreteRedisPassword(
  configService: ConfigService,
): string | undefined {
  const rawPassword = configService.get<string>('REDIS_PASSWORD');
  if (rawPassword === undefined || rawPassword === '') {
    return undefined;
  }
  if (rawPassword.trim().length === 0) {
    throw new Error('REDIS_PASSWORD must not be whitespace-only');
  }
  if (rawPassword !== rawPassword.trim()) {
    throw new Error(
      'REDIS_PASSWORD must not contain leading or trailing whitespace',
    );
  }
  return rawPassword;
}

/**
 * Resolves Redis connection details identically for RedisService and BullMQ.
 * When `REDIS_URL` is non-empty, parses `redis://` / `rediss://` safely even if
 * the password contains reserved characters (`%`, `#`, `/`, `?`, `@`) or the
 * path/query/fragment contains `@`. Otherwise uses discrete `REDIS_HOST`,
 * `REDIS_PORT`, and validated `REDIS_PASSWORD` (without trimming).
 */
export function parseRedisConnection(
  configService: ConfigService,
  defaultHost = 'localhost',
): RedisConnectionConfig {
  const redisUrl = configService.get<string>('REDIS_URL')?.trim();
  if (redisUrl) {
    return parseRedisUrl(redisUrl, defaultHost);
  }

  const discretePassword = resolveDiscreteRedisPassword(configService);
  const rawPort = configService.get<string>('REDIS_PORT')?.trim();
  const port = rawPort ? parsePort(rawPort, 'REDIS_PORT') : 6379;

  return {
    host: configService.get<string>('REDIS_HOST')?.trim() || defaultHost,
    port,
    ...(discretePassword ? { password: discretePassword } : {}),
  };
}

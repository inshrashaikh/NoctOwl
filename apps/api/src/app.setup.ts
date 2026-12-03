import { INestApplication } from '@nestjs/common';
import * as express from 'express';
import helmet from 'helmet';
import { isIP } from 'net';

export type TrustProxySetting = boolean | number | string | string[];

const EXPRESS_PROXY_KEYWORDS = new Set([
  'loopback',
  'linklocal',
  'uniquelocal',
]);

function validateProxyEntry(entry: string): string {
  const normalized = entry.trim();
  const lower = normalized.toLowerCase();

  if (
    !normalized ||
    lower === 'true' ||
    lower === 'false' ||
    lower === '*' ||
    lower === 'all'
  ) {
    throw new Error(`Invalid TRUST_PROXY entry "${entry}"`);
  }

  if (EXPRESS_PROXY_KEYWORDS.has(lower)) {
    return lower;
  }

  const slashIdx = normalized.indexOf('/');
  if (slashIdx >= 0) {
    const ipPart = normalized.slice(0, slashIdx);
    const prefixPart = normalized.slice(slashIdx + 1);
    const ipVersion = isIP(ipPart);
    if (!ipVersion || !/^\d+$/.test(prefixPart)) {
      throw new Error(`Invalid TRUST_PROXY CIDR "${entry}"`);
    }
    const prefix = Number(prefixPart);
    const maxPrefix = ipVersion === 4 ? 32 : 128;
    if (prefix <= 0 || prefix > maxPrefix) {
      throw new Error(
        `Wildcard or out-of-range TRUST_PROXY CIDR "${entry}" is not allowed`,
      );
    }
    return normalized;
  }

  if (isIP(normalized)) {
    return normalized;
  }

  throw new Error(`Invalid TRUST_PROXY entry "${entry}"`);
}

/**
 * Resolves Express `trust proxy` configuration safely. Never permits wildcard
 * `true`, wildcard CIDRs (`0.0.0.0/0`, `::/0`, `/0`), negative/fractional hop
 * counts, or empty comma entries. Defaults to `false` unless explicitly
 * configured with a positive integer hop count or validated proxy IPs/CIDRs/keywords.
 */
export function resolveTrustProxy(
  rawValue: string | undefined = process.env.TRUST_PROXY,
): TrustProxySetting {
  const trimmed = rawValue?.trim();
  if (!trimmed || trimmed.toLowerCase() === 'false') {
    return false;
  }

  if (trimmed.toLowerCase() === 'true') {
    throw new Error(
      'TRUST_PROXY=true is insecure; specify false, a hop count, or trusted proxy subnets/CIDRs',
    );
  }

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(
        `Invalid TRUST_PROXY hop count "${trimmed}"; expected a non-negative integer`,
      );
    }
    const hops = Number(trimmed);
    return hops === 0 ? false : hops;
  }

  const rawSegments = trimmed.split(',');
  if (rawSegments.some((segment) => segment.trim().length === 0)) {
    throw new Error('Invalid TRUST_PROXY list: empty entry');
  }

  const entries = rawSegments.map((segment) => validateProxyEntry(segment));
  return entries.length === 1 ? entries[0] : entries;
}

export function getCorsWhitelist(): string[] {
  const raw = process.env.CORS_ORIGINS;
  if (raw && raw.trim().length > 0) {
    return raw
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  }
  return [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3002',
  ];
}

export function configureApp(app: INestApplication): void {
  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter?.getInstance?.() as
    | { set?: (key: string, value: TrustProxySetting) => void }
    | undefined;
  if (typeof instance?.set === 'function') {
    instance.set('trust proxy', resolveTrustProxy());
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
        },
      },
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ limit: '1mb', extended: true }));

  const allowedOrigins = new Set(getCorsWhitelist());
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
}

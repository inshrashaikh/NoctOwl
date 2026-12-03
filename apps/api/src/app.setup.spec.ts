import { INestApplication } from '@nestjs/common';
import express, { Request } from 'express';
import { configureApp, resolveTrustProxy } from './app.setup';

describe('app.setup', () => {
  const originalTrustProxy = process.env.TRUST_PROXY;

  afterEach(() => {
    if (originalTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = originalTrustProxy;
    }
  });

  function resolveExpressClientIp(
    remoteAddress: string,
    forwardedFor?: string,
  ): { ip: string | undefined; ips: string[] } {
    const expressApp = express();
    const nestApp = {
      getHttpAdapter: () => ({
        getInstance: () => expressApp,
      }),
      use: jest.fn(),
      enableCors: jest.fn(),
    } as unknown as INestApplication;

    configureApp(nestApp);

    const req = Object.create(expressApp.request) as Request;
    req.app = expressApp;
    req.headers = forwardedFor ? { 'x-forwarded-for': forwardedFor } : {};
    req.socket = {
      remoteAddress,
    } as unknown as Request['socket'];

    return { ip: req.ip, ips: req.ips };
  }

  describe('resolveTrustProxy', () => {
    it('defaults to false when TRUST_PROXY is unset or false', () => {
      expect(resolveTrustProxy(undefined)).toBe(false);
      expect(resolveTrustProxy('')).toBe(false);
      expect(resolveTrustProxy('false')).toBe(false);
      expect(resolveTrustProxy('  FALSE ')).toBe(false);
    });

    it('rejects blanket trust proxy = true and wildcard CIDRs', () => {
      for (const insecure of [
        'true',
        ' TRUE ',
        'true,loopback',
        '0.0.0.0/0',
        '::/0',
        '192.168.0.0/0',
        '*',
        'all',
      ]) {
        expect(() => resolveTrustProxy(insecure)).toThrow();
      }
    });

    it('rejects malformed hop counts, empty list entries, and invalid IPs/CIDRs', () => {
      for (const malformed of [
        '-1',
        '1.5',
        ',',
        'loopback,',
        ', ,',
        'not-an-ip',
        '10.0.0.1/33',
        '::1/129',
      ]) {
        expect(() => resolveTrustProxy(malformed)).toThrow();
      }
    });

    it('parses hop count and valid CIDR/subnet lists safely', () => {
      expect(resolveTrustProxy('0')).toBe(false);
      expect(resolveTrustProxy('1')).toBe(1);
      expect(resolveTrustProxy('2')).toBe(2);
      expect(resolveTrustProxy('loopback')).toBe('loopback');
      expect(resolveTrustProxy('10.0.0.0/8, 172.16.0.0/12')).toEqual([
        '10.0.0.0/8',
        '172.16.0.0/12',
      ]);
      expect(resolveTrustProxy('127.0.0.1, ::1')).toEqual([
        '127.0.0.1',
        '::1',
      ]);
    });
  });

  describe('configureApp', () => {
    it('ignores spoofed X-Forwarded-For when TRUST_PROXY=false or unset', () => {
      delete process.env.TRUST_PROXY;
      expect(resolveExpressClientIp('198.51.100.10', '203.0.113.99')).toEqual({
        ip: '198.51.100.10',
        ips: [],
      });

      process.env.TRUST_PROXY = 'false';
      expect(resolveExpressClientIp('127.0.0.1', '203.0.113.99')).toEqual({
        ip: '127.0.0.1',
        ips: [],
      });
    });

    it('honors X-Forwarded-For from loopback only and ignores external spoofing when TRUST_PROXY=loopback', () => {
      process.env.TRUST_PROXY = 'loopback';

      expect(resolveExpressClientIp('127.0.0.1', '203.0.113.99')).toEqual({
        ip: '203.0.113.99',
        ips: ['203.0.113.99'],
      });

      expect(resolveExpressClientIp('198.51.100.10', '203.0.113.99')).toEqual({
        ip: '198.51.100.10',
        ips: [],
      });
    });
  });
});

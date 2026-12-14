import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { WsException } from '@nestjs/websockets';
import { Role, TripLocation } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { ACCESS_TOKEN_TYPE, REFRESH_TOKEN_TYPE } from '../auth/auth.tokens';
import { PrismaService } from '../prisma/prisma.service';
import {
  TrackingGateway,
  validateTrackingCorsOrigin,
} from './tracking.gateway';

describe('TrackingGateway', () => {
  let gateway: TrackingGateway;
  let jwtService: { verifyAsync: jest.Mock };
  let configService: { getOrThrow: jest.Mock };
  let prisma: {
    trip: { findUnique: jest.Mock };
    user: { findUnique: jest.Mock };
  };
  let userState: {
    active: boolean;
    role: Role;
    tokenVersion: number;
  };

  const createMockSocket = (token?: unknown): Socket =>
    ({
      id: 'sock-1',
      handshake: { auth: token !== undefined ? { token } : {} },
      data: {},
      rooms: new Set<string>(),
      disconnect: jest.fn(),
      emit: jest.fn(),
      join: jest.fn().mockResolvedValue(undefined),
      leave: jest.fn().mockResolvedValue(undefined),
    }) as unknown as Socket;

  const createAuthenticatedSocket = (
    data: Partial<{
      userId: string;
      role: Role;
      tokenRole: Role;
      tokenVersion: number;
    }> = {},
  ): Socket => {
    const client = createMockSocket();
    Object.assign(client.data, {
      userId: 'user-1',
      role: Role.USER,
      tokenRole: Role.USER,
      tokenVersion: 2,
      ...data,
    });
    return client;
  };

  beforeEach(async () => {
    jwtService = { verifyAsync: jest.fn() };
    configService = { getOrThrow: jest.fn().mockReturnValue('  test-secret  ') };
    userState = { active: true, role: Role.USER, tokenVersion: 2 };
    prisma = {
      trip: { findUnique: jest.fn() },
      user: { findUnique: jest.fn(async () => ({ ...userState })) },
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        TrackingGateway,
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    gateway = moduleRef.get(TrackingGateway);
  });

  describe('handleConnection', () => {
    it('disconnects immediately when token is missing', async () => {
      const client = createMockSocket(undefined);

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('disconnects immediately when token is invalid', async () => {
      const client = createMockSocket('bad.jwt.token');
      jwtService.verifyAsync.mockRejectedValue(new Error('invalid token'));

      await gateway.handleConnection(client);

      expect(jwtService.verifyAsync).toHaveBeenCalledWith('bad.jwt.token', {
        secret: 'test-secret',
        algorithms: ['HS256'],
      });
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect((client.data as { userId?: string }).userId).toBeUndefined();
    });

    it.each([
      ['null payload', null],
      ['string payload', 'malformed'],
      ['payload without subject', { typ: ACCESS_TOKEN_TYPE, ver: 2 }],
    ])('disconnects for %s', async (_label, payload) => {
      const client = createMockSocket('malformed-token');
      jwtService.verifyAsync.mockResolvedValue(payload);

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect((client.data as { userId?: string }).userId).toBeUndefined();
    });

    it('rejects a refresh token on the socket handshake', async () => {
      const client = createMockSocket('refresh-token');
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        typ: REFRESH_TOKEN_TYPE,
      });

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect((client.data as { userId?: string }).userId).toBeUndefined();
    });

    it('rejects an access token without a typ claim', async () => {
      const client = createMockSocket('legacy-token');
      jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1' });

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalledWith(true);
    });

    it('stores the authenticated userId and current role when token is valid', async () => {
      const client = createMockSocket('valid.jwt.token');
      userState.role = Role.ADMIN;
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        typ: ACCESS_TOKEN_TYPE,
        role: Role.USER,
        ver: 2,
      });

      await gateway.handleConnection(client);

      expect(client.disconnect).not.toHaveBeenCalled();
      expect(client.data).toEqual({
        userId: 'user-1',
        role: Role.ADMIN,
        tokenRole: Role.USER,
        tokenVersion: 2,
      });
      expect(jwtService.verifyAsync).toHaveBeenCalledWith('valid.jwt.token', {
        secret: 'test-secret',
        algorithms: ['HS256'],
      });
    });

    it('disconnects when the token subject no longer exists', async () => {
      const client = createMockSocket('valid.jwt.token');
      prisma.user.findUnique.mockResolvedValueOnce(null);
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        typ: ACCESS_TOKEN_TYPE,
        role: Role.USER,
        ver: 2,
      });

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(client.data).toEqual({});
    });

    it.each([
      [
        'deactivated user',
        { active: false, role: Role.USER, tokenVersion: 2 },
        { role: Role.USER, ver: 2 },
        401,
      ],
      [
        'stale token version',
        { active: true, role: Role.USER, tokenVersion: 3 },
        { role: Role.USER, ver: 2 },
        401,
      ],
      [
        'demoted admin',
        { active: true, role: Role.USER, tokenVersion: 2 },
        { role: Role.ADMIN, ver: 2 },
        403,
      ],
    ])(
      'rejects a %s with an auth:error event and disconnect',
      async (_label, state, claims, status) => {
        const client = createMockSocket('valid.jwt.token');
        prisma.user.findUnique.mockResolvedValueOnce(state);
        jwtService.verifyAsync.mockResolvedValue({
          sub: 'user-1',
          typ: ACCESS_TOKEN_TYPE,
          ...claims,
        });

        await gateway.handleConnection(client);

        expect(client.emit).toHaveBeenCalledWith('auth:error', {
          status,
          reason: expect.any(String),
        });
        expect(client.disconnect).toHaveBeenCalledWith(true);
        expect(client.data).toEqual({});
      },
    );
  });

  describe('afterInit handshake middleware', () => {
    const setupMiddleware = (): ((
      client: Socket,
      next: (err?: Error & { data?: unknown }) => void,
    ) => void) => {
      let registered:
        | ((
            client: Socket,
            next: (err?: Error & { data?: unknown }) => void,
          ) => void)
        | undefined;
      const mockServer = {
        use: jest.fn((fn) => {
          registered = fn;
        }),
      } as unknown as Server;

      gateway.afterInit(mockServer);
      expect(mockServer.use).toHaveBeenCalledTimes(1);
      if (!registered) {
        throw new Error('Expected middleware to be registered');
      }
      return registered;
    };

    const runMiddleware = (
      middleware: (
        client: Socket,
        next: (err?: Error & { data?: unknown }) => void,
      ) => void,
      client: Socket,
    ): Promise<(Error & { data?: unknown }) | undefined> =>
      new Promise((resolve) => {
        middleware(client, (err) => resolve(err));
      });

    it('populates authenticated socket data before calling next() and avoids duplicate verification in handleConnection', async () => {
      const middleware = setupMiddleware();
      const client = createMockSocket('valid.jwt.token');
      userState.role = Role.ADMIN;
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        typ: ACCESS_TOKEN_TYPE,
        role: Role.USER,
        ver: 2,
      });

      const err = await runMiddleware(middleware, client);

      expect(err).toBeUndefined();
      expect(client.data).toEqual({
        userId: 'user-1',
        role: Role.ADMIN,
        tokenRole: Role.USER,
        tokenVersion: 2,
      });

      await gateway.handleConnection(client);
      expect(jwtService.verifyAsync).toHaveBeenCalledTimes(1);
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
      expect(client.disconnect).not.toHaveBeenCalled();
    });

    it('rejects unauthenticated or invalid JWT handshakes via next(err) without setting client.data', async () => {
      const middleware = setupMiddleware();
      const missingClient = createMockSocket(undefined);

      const missingErr = await runMiddleware(middleware, missingClient);
      expect(missingErr).toBeInstanceOf(Error);
      expect(missingErr?.message).toBe('Unauthorized');
      expect(missingClient.data).toEqual({});

      const badClient = createMockSocket('bad.jwt');
      jwtService.verifyAsync.mockRejectedValueOnce(new Error('invalid'));
      const badErr = await runMiddleware(middleware, badClient);
      expect(badErr).toBeInstanceOf(Error);
      expect(badErr?.message).toBe('Unauthorized');
      expect(badClient.data).toEqual({});
    });

    it('rejects deactivated users and demoted admins in handshake middleware with status data', async () => {
      const middleware = setupMiddleware();

      const deactivated = createMockSocket('valid.jwt');
      prisma.user.findUnique.mockResolvedValueOnce({
        active: false,
        role: Role.USER,
        tokenVersion: 2,
      });
      jwtService.verifyAsync.mockResolvedValueOnce({
        sub: 'user-1',
        typ: ACCESS_TOKEN_TYPE,
        role: Role.USER,
        ver: 2,
      });
      const deactivatedErr = await runMiddleware(middleware, deactivated);
      expect(deactivatedErr?.message).toBe('Unauthorized');
      expect(deactivatedErr?.data).toEqual({
        status: 401,
        reason: expect.any(String),
      });
      expect(deactivated.data).toEqual({});

      const demoted = createMockSocket('valid.jwt');
      prisma.user.findUnique.mockResolvedValueOnce({
        active: true,
        role: Role.USER,
        tokenVersion: 2,
      });
      jwtService.verifyAsync.mockResolvedValueOnce({
        sub: 'user-1',
        typ: ACCESS_TOKEN_TYPE,
        role: Role.ADMIN,
        ver: 2,
      });
      const demotedErr = await runMiddleware(middleware, demoted);
      expect(demotedErr?.message).toBe('Forbidden');
      expect(demotedErr?.data).toEqual({
        status: 403,
        reason: expect.any(String),
      });
      expect(demoted.data).toEqual({});
    });
  });

  describe('handleDisconnect', () => {
    it('handles disconnect gracefully', () => {
      const client = createAuthenticatedSocket();
      expect(() => gateway.handleDisconnect(client)).not.toThrow();

      const unauthClient = createMockSocket();
      expect(() => gateway.handleDisconnect(unauthClient)).not.toThrow();
    });
  });

  describe('trip:join and trip:leave', () => {
    it('rejects trip:join when socket is unauthenticated', async () => {
      const client = createMockSocket();

      await expect(
        gateway.handleJoinTrip(client, { tripId: 'trip-1' }),
      ).rejects.toThrow(WsException);
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(client.join).not.toHaveBeenCalled();
    });

    it('rejects trip:join when tripId is missing', async () => {
      const client = createAuthenticatedSocket();

      await expect(gateway.handleJoinTrip(client, {})).rejects.toThrow(
        WsException,
      );
      expect(client.join).not.toHaveBeenCalled();
    });

    it('rejects trip:join when trip belongs to another user', async () => {
      const client = createAuthenticatedSocket();
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        userId: 'user-other',
      });

      await expect(
        gateway.handleJoinTrip(client, { tripId: 'trip-1' }),
      ).rejects.toThrow(WsException);
      expect(client.join).not.toHaveBeenCalled();
    });

    it('joins room trip:{tripId} for trip owner and refreshes the stored role', async () => {
      const client = createAuthenticatedSocket();
      userState.role = Role.ADMIN;
      prisma.trip.findUnique.mockResolvedValue({
        id: 'trip-1',
        userId: 'user-1',
      });

      const res = await gateway.handleJoinTrip(client, { tripId: 'trip-1' });

      expect(client.join).toHaveBeenCalledWith('trip:trip-1');
      expect(res).toEqual({ joined: true, tripId: 'trip-1' });
      expect(client.data).toEqual(
        expect.objectContaining({ role: Role.ADMIN }),
      );
    });

    it.each([
      [
        'deactivated user',
        { active: false, role: Role.USER, tokenVersion: 2 },
        { tokenRole: Role.USER, tokenVersion: 2 },
        401,
      ],
      [
        'demoted admin',
        { active: true, role: Role.USER, tokenVersion: 2 },
        { tokenRole: Role.ADMIN, tokenVersion: 2 },
        403,
      ],
      [
        'stale token version',
        { active: true, role: Role.USER, tokenVersion: 3 },
        { tokenRole: Role.USER, tokenVersion: 2 },
        401,
      ],
    ])(
      'rejects trip:join for a %s before joining the room',
      async (_label, state, claims, status) => {
        const client = createAuthenticatedSocket(claims);
        prisma.user.findUnique.mockResolvedValueOnce(state);

        await expect(
          gateway.handleJoinTrip(client, { tripId: 'trip-1' }),
        ).rejects.toThrow(WsException);

        expect(client.emit).toHaveBeenCalledWith('auth:error', {
          status,
          reason: expect.any(String),
        });
        expect(client.disconnect).toHaveBeenCalledWith(true);
        expect(client.join).not.toHaveBeenCalled();
        expect(prisma.trip.findUnique).not.toHaveBeenCalled();
      },
    );

    it('rejects trip:join when the account no longer exists', async () => {
      const client = createAuthenticatedSocket();
      prisma.user.findUnique.mockResolvedValueOnce(null);

      await expect(
        gateway.handleJoinTrip(client, { tripId: 'trip-1' }),
      ).rejects.toThrow(WsException);
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(client.join).not.toHaveBeenCalled();
    });

    it('leaves room on trip:leave', async () => {
      const client = createAuthenticatedSocket();

      const res = await gateway.handleLeaveTrip(client, { tripId: 'trip-1' });

      expect(client.leave).toHaveBeenCalledWith('trip:trip-1');
      expect(res).toEqual({ left: true });
    });
  });

  describe('terminateUserSockets', () => {
    it('leaves trip rooms, emits auth:error, and disconnects only the target user', async () => {
      const target = createAuthenticatedSocket();
      (target.rooms as Set<string>).add('sock-1');
      (target.rooms as Set<string>).add('trip:trip-1');
      (target.rooms as Set<string>).add('trip:trip-2');

      const other = createAuthenticatedSocket({ userId: 'user-2' });
      (other.rooms as Set<string>).add('trip:trip-1');

      const anonymous = createMockSocket();

      gateway.server = {
        sockets: new Map([
          ['target-socket', target],
          ['other-socket', other],
          ['anonymous-socket', anonymous],
        ]),
      } as unknown as Server;

      const termination = {
        status: 401 as const,
        reason: 'User account is deactivated',
      };
      await gateway.terminateUserSockets('user-1', termination);

      expect(target.leave).toHaveBeenCalledTimes(2);
      expect(target.leave).toHaveBeenCalledWith('trip:trip-1');
      expect(target.leave).toHaveBeenCalledWith('trip:trip-2');
      expect(target.emit).toHaveBeenCalledWith('auth:error', termination);
      expect(target.disconnect).toHaveBeenCalledWith(true);

      expect(other.leave).not.toHaveBeenCalled();
      expect(other.disconnect).not.toHaveBeenCalled();
      expect(anonymous.disconnect).not.toHaveBeenCalled();
    });

    it('still disconnects when leaving a trip room fails', async () => {
      const target = createAuthenticatedSocket();
      (target.rooms as Set<string>).add('trip:trip-1');
      (target.leave as jest.Mock).mockRejectedValueOnce(
        new Error('adapter failure'),
      );
      gateway.server = {
        sockets: new Map([['target-socket', target]]),
      } as unknown as Server;

      await gateway.terminateUserSockets('user-1', {
        status: 401,
        reason: 'User account is deactivated',
      });

      expect(target.disconnect).toHaveBeenCalledWith(true);
    });

    it('does nothing when the server namespace is not initialized', async () => {
      await expect(
        gateway.terminateUserSockets('user-1', {
          status: 401,
          reason: 'User account is deactivated',
        }),
      ).resolves.toBeUndefined();
    });

    it('terminates sockets when server is a root Socket.IO Server (server.sockets.sockets)', async () => {
      const target = createAuthenticatedSocket();
      (target.rooms as Set<string>).add('trip:trip-9');
      const other = createAuthenticatedSocket({ userId: 'user-other' });

      gateway.server = {
        sockets: {
          sockets: new Map([
            ['s-target', target],
            ['s-other', other],
          ]),
        },
      } as unknown as Server;

      await gateway.terminateUserSockets('user-1', {
        status: 403,
        reason: 'Forbidden',
      });

      expect(target.leave).toHaveBeenCalledWith('trip:trip-9');
      expect(target.emit).toHaveBeenCalledWith('auth:error', {
        status: 403,
        reason: 'Forbidden',
      });
      expect(target.disconnect).toHaveBeenCalledWith(true);
      expect(other.disconnect).not.toHaveBeenCalled();
    });

    it('terminates sockets via server.of("/tracking").sockets when root Server exposes namespaces', async () => {
      const target = createAuthenticatedSocket();
      (target.rooms as Set<string>).add('trip:trip-10');

      gateway.server = {
        of: jest.fn((nsp: string) =>
          nsp === '/tracking'
            ? { sockets: new Map([['s-nsp', target]]) }
            : undefined,
        ),
      } as unknown as Server;

      await gateway.terminateUserSockets('user-1', {
        status: 401,
        reason: 'Token revoked',
      });

      expect(target.leave).toHaveBeenCalledWith('trip:trip-10');
      expect(target.disconnect).toHaveBeenCalledWith(true);
    });
  });

  describe('validateTrackingCorsOrigin (getCorsWhitelist)', () => {
    const originalCorsOrigins = process.env.CORS_ORIGINS;

    afterEach(() => {
      if (originalCorsOrigins === undefined) {
        delete process.env.CORS_ORIGINS;
      } else {
        process.env.CORS_ORIGINS = originalCorsOrigins;
      }
    });

    const checkOrigin = (origin: string | undefined): Promise<boolean | undefined> =>
      new Promise((resolve, reject) => {
        validateTrackingCorsOrigin(origin, (err, allow) => {
          if (err) reject(err);
          else resolve(allow);
        });
      });

    it('allows requests with no Origin header (native mobile/non-browser clients)', async () => {
      expect(await checkOrigin(undefined)).toBe(true);
    });

    it('allows whitelisted origins from CORS_ORIGINS and rejects arbitrary or wildcard origins', async () => {
      process.env.CORS_ORIGINS = 'https://admin.noctowl.app, *';

      expect(await checkOrigin('https://admin.noctowl.app')).toBe(true);
      expect(await checkOrigin('https://evil.example.com')).toBe(false);
      expect(await checkOrigin('*')).toBe(false);
    });

    it('falls back to default localhost whitelist when CORS_ORIGINS is unset', async () => {
      delete process.env.CORS_ORIGINS;

      expect(await checkOrigin('http://localhost:3002')).toBe(true);
      expect(await checkOrigin('https://untrusted.example.com')).toBe(false);
    });

    it('rejects disallowed handshake Origin header in handleConnection', async () => {
      delete process.env.CORS_ORIGINS;
      const client = {
        ...createMockSocket('valid.jwt.token'),
        handshake: {
          auth: { token: 'valid.jwt.token' },
          headers: { origin: 'https://evil.example.com' },
        },
      } as unknown as Socket;

      await gateway.handleConnection(client);

      expect(client.emit).toHaveBeenCalledWith('auth:error', {
        status: 403,
        reason: 'Origin not allowed',
      });
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('allows same-host Origin header sent by mobile WebSocket clients', async () => {
      delete process.env.CORS_ORIGINS;
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        typ: ACCESS_TOKEN_TYPE,
        role: Role.USER,
        ver: 2,
      });
      const client = {
        ...createMockSocket('valid.jwt.token'),
        handshake: {
          auth: { token: 'valid.jwt.token' },
          headers: {
            origin: 'http://10.148.143.193:3000',
            host: '10.148.143.193:3000',
          },
        },
      } as unknown as Socket;

      await gateway.handleConnection(client);

      expect(jwtService.verifyAsync).toHaveBeenCalled();
      expect(client.disconnect).not.toHaveBeenCalled();
    });
  });

  describe('broadcastLocation', () => {
    it('emits trip:location to room trip:{tripId}', () => {
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      gateway.server = { to } as unknown as Server;

      const ts = new Date();
      gateway.broadcastLocation('trip-1', {
        id: 'loc-1',
        tripId: 'trip-1',
        lat: 12.9,
        lon: 77.5,
        accuracy: 5,
        speed: 10,
        heading: 90,
        timestamp: ts,
      } as TripLocation);

      expect(to).toHaveBeenCalledWith('trip:trip-1');
      expect(emit).toHaveBeenCalledWith('trip:location', {
        tripId: 'trip-1',
        lat: 12.9,
        lon: 77.5,
        accuracy: 5,
        speed: 10,
        heading: 90,
        timestamp: ts,
      });
    });

    it('does nothing when server is not initialized', () => {
      expect(() =>
        gateway.broadcastLocation('trip-1', {} as TripLocation),
      ).not.toThrow();
    });

    it('emits trip:geofence to room trip:{tripId}', () => {
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      gateway.server = { to } as unknown as Server;

      const occurredAt = new Date();
      gateway.broadcastGeofence('trip-1', {
        zoneId: 'zone-1',
        zoneName: 'Home',
        eventType: 'EXIT',
        lat: 12.9,
        lon: 77.5,
        occurredAt,
      });

      expect(to).toHaveBeenCalledWith('trip:trip-1');
      expect(emit).toHaveBeenCalledWith('trip:geofence', {
        zoneId: 'zone-1',
        zoneName: 'Home',
        eventType: 'EXIT',
        lat: 12.9,
        lon: 77.5,
        occurredAt,
      });
    });

    it('allows accepted guardian with active TripShare into trip:{tripId} and revokes immediately', async () => {
      const guardianPrisma = {
        ...prisma,
        tripShare: { findFirst: jest.fn().mockResolvedValue({ id: 'share-1' }) },
        emergencyEvent: { findFirst: jest.fn().mockResolvedValue(null) },
        guardianContact: { findFirst: jest.fn().mockResolvedValue(null) },
        driverSafetyProfile: { findUnique: jest.fn().mockResolvedValue(null) },
        userConsent: { findUnique: jest.fn().mockResolvedValue(null) },
      };
      const mod = await Test.createTestingModule({
        providers: [
          TrackingGateway,
          { provide: JwtService, useValue: jwtService },
          { provide: ConfigService, useValue: configService },
          { provide: PrismaService, useValue: guardianPrisma },
        ],
      }).compile();
      const gGateway = mod.get(TrackingGateway);

      guardianPrisma.trip.findUnique.mockResolvedValue({
        id: 'trip-99',
        userId: 'owner-1',
      });
      const guardSocket = createAuthenticatedSocket({ userId: 'guard-1' });
      guardSocket.rooms.add('trip:trip-99');
      guardSocket.rooms.add('guardian:guard-1');

      const joinRes = await gGateway.handleJoinTrip(guardSocket, {
        tripId: 'trip-99',
      });
      expect(joinRes).toEqual({ joined: true, tripId: 'trip-99' });

      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      gGateway.server = {
        to,
        sockets: {
          sockets: new Map([['sock-g', guardSocket]]),
        },
      } as unknown as Server;

      await gGateway.revokeGuardianAccessFromTrip('guard-1', 'trip-99');
      expect(guardSocket.leave).toHaveBeenCalledWith('trip:trip-99');
      expect(guardSocket.emit).toHaveBeenCalledWith(
        'guardian:share_revoked',
        expect.objectContaining({ tripId: 'trip-99' }),
      );
    });
  });
});

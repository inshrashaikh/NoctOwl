import { INestApplication } from '@nestjs/common';
import { Role, TripStatus } from '@prisma/client';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  authenticateAdminUser,
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from '../../test/utils/test-app';

describe('TrackingGateway (e2e)', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await getTestApp();
    await app.listen(0);
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}/tracking`;
  });

  afterAll(async () => {
    await closeTestApp();
  });

  const expectSocketRejected = async (
    token?: string,
    expectedStatus?: 401 | 403,
  ): Promise<void> => {
    await new Promise<void>((resolve, reject) => {
      const client: Socket = io(baseUrl, {
        ...(token !== undefined ? { auth: { token } } : {}),
        transports: ['websocket'],
        reconnection: false,
      });

      const timer = setTimeout(() => {
        client.close();
        reject(new Error('Expected socket handshake to be rejected'));
      }, 3000);

      client.on('connect', () => {
        clearTimeout(timer);
        client.close();
        reject(new Error('Expected unauthenticated socket not to connect'));
      });
      client.on('disconnect', () => {
        clearTimeout(timer);
        client.close();
        resolve();
      });
      client.on('connect_error', (err: Error & { data?: { status?: number } }) => {
        clearTimeout(timer);
        client.close();
        if (expectedStatus !== undefined) {
          expect(err.data?.status).toBe(expectedStatus);
        }
        resolve();
      });
    });
  };

  const createTrip = async (token: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Socket session regression ride' })
      .expect(201);
    return (response.body as { id: string }).id;
  };

  const connectAndJoinTrip = async (
    token: string,
    tripId: string,
  ): Promise<Socket> => {
    const client: Socket = io(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Socket connection timed out')),
        3000,
      );
      client.on('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      client.on('connect_error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const ack = await new Promise<{ joined: boolean; tripId: string }>(
      (resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('trip:join acknowledgement timed out')),
          3000,
        );
        client.emit(
          'trip:join',
          { tripId },
          (response: { joined: boolean; tripId: string }) => {
            clearTimeout(timer);
            resolve(response);
          },
        );
      },
    );
    expect(ack).toEqual({ joined: true, tripId });
    return client;
  };

  const waitForDisconnect = (client: Socket): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (client.disconnected) {
        resolve();
        return;
      }
      const timer = setTimeout(
        () => reject(new Error('Expected active socket to be disconnected')),
        3000,
      );
      client.once('disconnect', () => {
        clearTimeout(timer);
        resolve();
      });
    });

  it('rejects connection immediately when connecting without a JWT', async () => {
    await expectSocketRejected(undefined);
  });

  it('rejects an invalid JWT on the socket handshake', async () => {
    await expectSocketRejected('not.a.valid.jwt');
  });

  it('rejects a refresh token on the socket handshake', async () => {
    const user = await authenticateTestUser(app);
    await expectSocketRejected(user.refreshToken);
  });

  it('rejects a deactivated user on the socket handshake', async () => {
    const user = await authenticateTestUser(app);
    await app.get(PrismaService).user.update({
      where: { id: user.userId },
      data: { active: false, tokenVersion: { increment: 1 } },
    });

    await expectSocketRejected(user.accessToken, 401);
  });

  it('rejects a demoted admin on the socket handshake', async () => {
    const user = await authenticateTestUser(app);
    const prisma = app.get(PrismaService);
    await prisma.user.update({
      where: { id: user.userId },
      data: { role: Role.ADMIN },
    });
    const admin = await authenticateTestUser(app, user.phone);
    await prisma.user.update({
      where: { id: user.userId },
      data: { role: Role.USER },
    });

    await expectSocketRejected(admin.accessToken, 403);
  });

  it('accepts immediate trip:join emitted inside the connect handler', async () => {
    const owner = await authenticateTestUser(app);
    const tripId = await createTrip(owner.accessToken);

    const ack = await new Promise<{ joined: boolean; tripId: string }>(
      (resolve, reject) => {
        const client: Socket = io(baseUrl, {
          auth: { token: owner.accessToken },
          transports: ['websocket'],
          reconnection: false,
        });

        const timer = setTimeout(() => {
          client.close();
          reject(new Error('Immediate trip:join acknowledgement timed out'));
        }, 3000);

        client.on('connect_error', (err) => {
          clearTimeout(timer);
          client.close();
          reject(err);
        });

        client.on('connect', () => {
          client.emit(
            'trip:join',
            { tripId },
            (response: { joined: boolean; tripId: string }) => {
              clearTimeout(timer);
              client.close();
              resolve(response);
            },
          );
        });
      },
    );

    expect(ack).toEqual({ joined: true, tripId });
  });

  it('authenticates valid JWT, allows trip:join for owner, and receives trip:location broadcast', async () => {
    const owner = await authenticateTestUser(app);

    const tripRes = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Live socket ride' })
      .expect(201);
    const tripId = (tripRes.body as { id: string }).id;

    await request(app.getHttpServer())
      .patch(`/trips/${tripId}/status`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: TripStatus.ACTIVE })
      .expect(200);

    const client: Socket = io(baseUrl, {
      auth: { token: owner.accessToken },
      transports: ['websocket'],
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Socket connection timed out')),
        3000,
      );
      client.on('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      client.on('connect_error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const joinResponse = await new Promise<{ joined: boolean; tripId: string }>(
      (resolve) => {
        client.emit(
          'trip:join',
          { tripId },
          (ack: { joined: boolean; tripId: string }) => {
            resolve(ack);
          },
        );
      },
    );
    expect(joinResponse).toEqual({ joined: true, tripId });

    const locationEventPromise = new Promise<{
      lat: number;
      lon: number;
    }>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Did not receive trip:location event')),
        3000,
      );
      client.once('trip:location', (payload: { lat: number; lon: number }) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });

    await request(app.getHttpServer())
      .post(`/trips/${tripId}/locations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ lat: 12.9716, lon: 77.5946, speed: 12, heading: 90 })
      .expect(201);

    const eventPayload = await locationEventPromise;
    expect(eventPayload.lat).toBe(12.9716);
    expect(eventPayload.lon).toBe(77.5946);

    client.close();
  });

  it('disconnects an active trip socket when an admin deactivates the account', async () => {
    const admin = await authenticateAdminUser(app);
    const owner = await authenticateTestUser(app);
    const tripId = await createTrip(owner.accessToken);
    const client = await connectAndJoinTrip(owner.accessToken, tripId);

    const disconnected = waitForDisconnect(client);
    await request(app.getHttpServer())
      .patch(`/admin/users/${owner.userId}/deactivate`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    await disconnected;
    client.close();

    // The bumped tokenVersion prevents the stale socket token from rejoining.
    await expectSocketRejected(owner.accessToken);
  });

  it('disconnects an active trip socket when an admin changes the role', async () => {
    const admin = await authenticateAdminUser(app);
    const target = await authenticateTestUser(app);
    const tripId = await createTrip(target.accessToken);
    const client = await connectAndJoinTrip(target.accessToken, tripId);

    const disconnected = waitForDisconnect(client);
    await request(app.getHttpServer())
      .patch(`/admin/users/${target.userId}/role`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ role: Role.ADMIN })
      .expect(200);
    await disconnected;
    client.close();

    await expectSocketRejected(target.accessToken);

    // A freshly authenticated session can use the trip room again.
    const promoted = await authenticateTestUser(app, target.phone);
    const rejoined = await connectAndJoinTrip(promoted.accessToken, tripId);
    rejoined.close();
  });

  it('disconnects an active admin socket when that admin is demoted', async () => {
    const adminA = await authenticateAdminUser(app);
    const target = await authenticateTestUser(app);

    await request(app.getHttpServer())
      .patch(`/admin/users/${target.userId}/role`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ role: Role.ADMIN })
      .expect(200);
    const adminB = await authenticateTestUser(app, target.phone);
    const tripId = await createTrip(adminB.accessToken);
    const client = await connectAndJoinTrip(adminB.accessToken, tripId);

    const disconnected = waitForDisconnect(client);
    await request(app.getHttpServer())
      .patch(`/admin/users/${target.userId}/role`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ role: Role.USER })
      .expect(200);
    await disconnected;
    client.close();

    await expectSocketRejected(adminB.accessToken);
  });

  it('rejects disallowed browser Origin headers and allows whitelisted CORS origins', async () => {
    const owner = await authenticateTestUser(app);

    await new Promise<void>((resolve, reject) => {
      const disallowed: Socket = io(baseUrl, {
        auth: { token: owner.accessToken },
        transports: ['polling'],
        extraHeaders: { Origin: 'https://evil.example.com' },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        disallowed.close();
        reject(new Error('Expected disallowed origin handshake to fail'));
      }, 3000);

      disallowed.on('connect', () => {
        clearTimeout(timer);
        disallowed.close();
        reject(new Error('Expected disallowed origin not to connect'));
      });
      disallowed.on('connect_error', () => {
        clearTimeout(timer);
        disallowed.close();
        resolve();
      });
    });

    await new Promise<void>((resolve, reject) => {
      const allowed: Socket = io(baseUrl, {
        auth: { token: owner.accessToken },
        transports: ['polling'],
        extraHeaders: { Origin: 'http://localhost:3002' },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        allowed.close();
        reject(new Error('Expected whitelisted origin handshake to connect'));
      }, 3000);

      allowed.on('connect', () => {
        clearTimeout(timer);
        allowed.close();
        resolve();
      });
      allowed.on('connect_error', (err) => {
        clearTimeout(timer);
        allowed.close();
        reject(err);
      });
    });
  });
});

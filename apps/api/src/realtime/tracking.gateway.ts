import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import {
  EmergencyEventState,
  GeofenceEventType,
  GuardianInviteStatus,
  Role,
  TripLocation,
} from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { getCorsWhitelist } from '../app.setup';
import {
  ACCESS_TOKEN_TYPE,
  JWT_ALGORITHM,
  resolveJwtAccessSecret,
} from '../auth/auth.tokens';
import { checkUserState } from '../auth/auth.user-state';
import { PrismaService } from '../prisma/prisma.service';

export interface GeofenceBroadcastPayload {
  zoneId: string;
  zoneName: string;
  eventType: GeofenceEventType;
  lat: number;
  lon: number;
  occurredAt: Date;
}

export interface GuardianEmergencyBroadcastPayload {
  eventId: string;
  ownerUserId: string;
  ownerName?: string | null;
  tripId?: string | null;
  source: string;
  state: string;
  lat?: number | null;
  lon?: number | null;
  accuracyMeters?: number | null;
  confidenceScore?: number | null;
  locationCapturedAt?: string | null;
  mapsUrl?: string | null;
  createdAt: string;
  escalatedAt?: string | null;
}

interface SocketAuthData {
  userId?: string;
  role?: Role;
  tokenRole?: Role;
  tokenVersion?: number;
}

interface JoinTripPayload {
  tripId?: string;
}

type SocketHandshakeResult =
  | { ok: true; userId: string }
  | {
      ok: false;
      message: string;
      authError?: { status: 401 | 403; reason: string };
    };

export function isTrackingCorsOriginAllowed(
  origin: string | undefined,
  hostHeader?: string,
): boolean {
  if (!origin) {
    return true;
  }
  const allowedOrigins = new Set(getCorsWhitelist());
  allowedOrigins.delete('*');
  if (allowedOrigins.has(origin)) {
    return true;
  }

  // Allow same-host Origin headers automatically attached by React Native WebSocket clients.
  if (hostHeader) {
    try {
      const parsed = new URL(origin);
      if (parsed.host.toLowerCase() === hostHeader.trim().toLowerCase()) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export function validateTrackingCorsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
): void {
  callback(null, isTrackingCorsOriginAllowed(origin));
}

function resolveConnectedSockets(server: unknown): Map<string, Socket> | null {
  if (!server || typeof server !== 'object') {
    return null;
  }
  const candidate = server as {
    sockets?: Map<string, Socket> | { sockets?: Map<string, Socket> };
    of?: (nsp: string) => { sockets?: Map<string, Socket> } | undefined;
  };
  if (candidate.sockets instanceof Map) {
    return candidate.sockets;
  }
  if (typeof candidate.of === 'function') {
    const nspSockets = candidate.of('/tracking')?.sockets;
    if (nspSockets instanceof Map) {
      return nspSockets;
    }
  }
  if (
    candidate.sockets &&
    typeof candidate.sockets === 'object' &&
    'sockets' in candidate.sockets &&
    candidate.sockets.sockets instanceof Map
  ) {
    return candidate.sockets.sockets;
  }
  return null;
}

@WebSocketGateway({
  namespace: '/tracking',
  cors: {
    origin: (_origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      callback(null, true);
    },
    credentials: true,
  },
  allowRequest: (
    req: { headers?: { origin?: string; host?: string } },
    callback: (err: string | null | undefined, success: boolean) => void,
  ) => {
    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : undefined;
    const hostHeader = typeof req.headers?.host === 'string' ? req.headers.host : undefined;
    callback(null, isTrackingCorsOriginAllowed(origin, hostHeader));
  },
})
export class TrackingGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(TrackingGateway.name);
  private readonly accessSecret: string;
  private readonly authenticatedSockets = new WeakSet<Socket>();

  constructor(
    private readonly jwtService: JwtService,
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.accessSecret = resolveJwtAccessSecret(configService);
  }

  afterInit(server: Server): void {
    if (typeof (server as unknown as { use?: unknown })?.use === 'function') {
      server.use((client, next) => {
        void this.authenticateHandshake(client, next);
      });
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    if (this.authenticatedSockets.has(client)) {
      this.authenticatedSockets.delete(client);
      const userId = (client.data as SocketAuthData | undefined)?.userId;
      if (userId) {
        await this.joinPersonalRooms(client, userId);
      }
      this.logger.log(`Client connected: ${client.id} (userId=${userId})`);
      return;
    }

    const result = await this.authenticateSocket(client);
    if (!result.ok) {
      if (result.authError) {
        client.emit('auth:error', result.authError);
      }
      client.disconnect(true);
      return;
    }

    await this.joinPersonalRooms(client, result.userId);
    this.logger.log(`Client connected: ${client.id} (userId=${result.userId})`);
  }

  private async joinPersonalRooms(client: Socket, userId: string): Promise<void> {
    if (typeof client.join !== 'function') {
      return;
    }
    try {
      await client.join(this.userRoom(userId));
      await client.join(this.guardianRoom(userId));
    } catch (error) {
      this.logger.warn(
        `Failed joining personal rooms for userId=${userId}: ${String(error)}`,
      );
    }
  }

  private async authenticateHandshake(
    client: Socket,
    next: (err?: Error & { data?: unknown }) => void,
  ): Promise<void> {
    const result = await this.authenticateSocket(client);
    if (!result.ok) {
      const error = new Error(result.message) as Error & {
        data?: { status: 401 | 403; reason: string };
      };
      if (result.authError) {
        error.data = result.authError;
      }
      next(error);
      return;
    }

    this.authenticatedSockets.add(client);
    next();
  }

  private async authenticateSocket(
    client: Socket,
  ): Promise<SocketHandshakeResult> {
    const rawOrigin = client.handshake?.headers?.origin;
    const rawHost = client.handshake?.headers?.host;
    const origin =
      typeof rawOrigin === 'string' && rawOrigin.trim().length > 0
        ? rawOrigin.trim()
        : undefined;
    const hostHeader =
      typeof rawHost === 'string' && rawHost.trim().length > 0
        ? rawHost.trim()
        : undefined;
    if (origin && !isTrackingCorsOriginAllowed(origin, hostHeader)) {
      this.logger.warn(
        `Rejected disallowed socket Origin "${origin}" (${client.id})`,
      );
      return {
        ok: false,
        message: 'Forbidden',
        authError: { status: 403, reason: 'Origin not allowed' },
      };
    }

    const auth = client.handshake?.auth as { token?: unknown } | undefined;
    const token = typeof auth?.token === 'string' ? auth.token.trim() : '';

    if (!token) {
      this.logger.warn(
        `Rejected unauthenticated socket connection (${client.id})`,
      );
      return { ok: false, message: 'Unauthorized' };
    }

    try {
      const payload = await this.jwtService.verifyAsync<{
        sub?: string;
        typ?: string;
        role?: Role;
        ver?: number;
      }>(token, {
        secret: this.accessSecret,
        algorithms: [JWT_ALGORITHM],
      });

      if (
        !payload ||
        typeof payload !== 'object' ||
        payload.typ !== ACCESS_TOKEN_TYPE ||
        typeof payload.sub !== 'string' ||
        !payload.sub
      ) {
        this.logger.warn(`Rejected non-access token (${client.id})`);
        return { ok: false, message: 'Unauthorized' };
      }

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { active: true, role: true, tokenVersion: true },
      });
      if (!user) {
        this.logger.warn(`Rejected token for missing user (${client.id})`);
        return { ok: false, message: 'Unauthorized' };
      }

      const state = checkUserState(
        { role: payload.role, ver: payload.ver },
        user,
      );
      if (!state.ok) {
        this.logger.warn(
          `Rejected socket (${client.id}): ${state.reason} (${state.status})`,
        );
        return {
          ok: false,
          message: state.status === 403 ? 'Forbidden' : 'Unauthorized',
          authError: {
            status: state.status,
            reason: state.reason,
          },
        };
      }

      (client.data as SocketAuthData).userId = payload.sub;
      (client.data as SocketAuthData).role = user.role;
      (client.data as SocketAuthData).tokenRole = payload.role;
      (client.data as SocketAuthData).tokenVersion = payload.ver;
      return { ok: true, userId: payload.sub };
    } catch {
      this.logger.warn(
        `Rejected invalid JWT on socket connection (${client.id})`,
      );
      return { ok: false, message: 'Unauthorized' };
    }
  }

  handleDisconnect(client: Socket): void {
    const userId = (client.data as SocketAuthData | undefined)?.userId;
    this.logger.log(
      `Client disconnected: ${client.id} (userId=${userId ?? 'unauthenticated'})`,
    );
  }

  /**
   * Removes every trip-room membership and disconnects all live sockets for a
   * user whose account was deactivated or whose role was changed.
   */
  async terminateUserSockets(
    userId: string,
    termination: { status: 401 | 403; reason: string },
  ): Promise<void> {
    const connectedSockets = resolveConnectedSockets(this.server);
    if (!connectedSockets) {
      return;
    }

    const sockets = Array.from(connectedSockets.values());
    for (const client of sockets) {
      const data = client.data as SocketAuthData | undefined;
      if (data?.userId !== userId) {
        continue;
      }

      const tripRooms = Array.from(client.rooms).filter((room) =>
        room.startsWith('trip:'),
      );
      try {
        await Promise.all(tripRooms.map((room) => client.leave(room)));
        client.emit('auth:error', termination);
      } catch (error) {
        this.logger.warn(
          `Failed to clear rooms for socket ${client.id}: ${String(error)}`,
        );
      } finally {
        client.disconnect(true);
      }
      this.logger.log(
        `Terminated socket ${client.id} for userId=${userId}: ${termination.reason}`,
      );
    }
  }

  @SubscribeMessage('trip:join')
  async handleJoinTrip(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: JoinTripPayload,
  ): Promise<{ joined: boolean; tripId: string }> {
    const data = client.data as SocketAuthData;
    const userId = data.userId;
    if (!userId) {
      this.logger.warn(`Unauthenticated trip:join attempt (${client.id})`);
      client.disconnect(true);
      throw new WsException('Unauthorized');
    }

    const tripId =
      typeof payload?.tripId === 'string' ? payload.tripId.trim() : '';
    if (!tripId) {
      throw new WsException('tripId is required');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { active: true, role: true, tokenVersion: true },
    });
    if (!user) {
      client.disconnect(true);
      throw new WsException('Unauthorized');
    }

    const state = checkUserState(
      { role: data.tokenRole, ver: data.tokenVersion },
      user,
    );
    if (!state.ok) {
      this.logger.warn(
        `Denied trip:join for userId=${userId}: ${state.reason} (${state.status})`,
      );
      client.emit('auth:error', {
        status: state.status,
        reason: state.reason,
      });
      client.disconnect(true);
      throw new WsException(
        state.status === 403 ? 'Forbidden' : 'Unauthorized',
      );
    }
    data.role = user.role;

    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: { id: true, userId: true },
    });

    if (!trip) {
      this.logger.warn(
        `Denied trip:join for userId=${userId} on missing tripId=${tripId}`,
      );
      throw new WsException('Forbidden');
    }

    let authorized = trip.userId === userId;
    if (!authorized) {
      authorized = await this.canGuardianAccessTrip(userId, tripId, trip.userId);
    }

    if (!authorized) {
      this.logger.warn(
        `Denied trip:join for userId=${userId} on tripId=${tripId}`,
      );
      throw new WsException('Forbidden');
    }

    await client.join(this.tripRoom(tripId));
    this.logger.log(`userId=${userId} joined room trip:${tripId}`);
    return { joined: true, tripId };
  }

  private async canGuardianAccessTrip(
    guardianUserId: string,
    tripId: string,
    ownerUserId: string,
  ): Promise<boolean> {
    const now = new Date();
    const activeShare = await this.prisma.tripShare?.findFirst({
      where: {
        tripId,
        guardianUserId,
        active: true,
        guardianContact: { status: GuardianInviteStatus.ACCEPTED },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { id: true },
    });
    if (activeShare) {
      return true;
    }

    const activeEmergency = await this.prisma.emergencyEvent?.findFirst({
      where: {
        tripId,
        userId: ownerUserId,
        state: {
          in: [EmergencyEventState.ESCALATED, EmergencyEventState.NOTIFIED],
        },
      },
      select: { id: true },
    });
    if (!activeEmergency) {
      return false;
    }

    const guardianLink = await this.prisma.guardianContact?.findFirst({
      where: {
        userId: ownerUserId,
        guardianUserId,
        status: GuardianInviteStatus.ACCEPTED,
      },
      select: { id: true },
    });
    if (!guardianLink) {
      return false;
    }

    const safetyProfile = await this.prisma.driverSafetyProfile?.findUnique({
      where: { userId: ownerUserId },
      select: { emergencyLocationConsent: true },
    });
    const emergencyConsent = await this.prisma.userConsent?.findUnique({
      where: {
        userId_consentType: {
          userId: ownerUserId,
          consentType: 'EMERGENCY_LOCATION_SHARING',
        },
      },
      select: { granted: true },
    });

    return Boolean(
      safetyProfile?.emergencyLocationConsent || emergencyConsent?.granted,
    );
  }

  @SubscribeMessage('trip:leave')
  async handleLeaveTrip(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: JoinTripPayload,
  ): Promise<{ left: boolean }> {
    const tripId =
      typeof payload?.tripId === 'string' ? payload.tripId.trim() : '';
    if (tripId) {
      await client.leave(this.tripRoom(tripId));
      const userId = (client.data as SocketAuthData | undefined)?.userId;
      this.logger.log(`userId=${userId ?? 'unknown'} left room trip:${tripId}`);
    }
    return { left: true };
  }

  broadcastLocation(tripId: string, location: TripLocation): void {
    if (!this.server) {
      return;
    }

    this.server.to(this.tripRoom(tripId)).emit('trip:location', {
      tripId,
      lat: location.lat,
      lon: location.lon,
      accuracy: location.accuracy ?? null,
      speed: location.speed,
      heading: location.heading,
      timestamp: location.timestamp,
    });
  }

  broadcastGeofence(tripId: string, payload: GeofenceBroadcastPayload): void {
    if (!this.server) {
      return;
    }

    this.server.to(this.tripRoom(tripId)).emit('trip:geofence', payload);
  }

  broadcastDeviation(
    tripId: string,
    payload: {
      distanceMeters: number;
      thresholdMeters?: number;
      lat?: number;
      lon?: number;
      timestamp?: Date;
      emergencyEventId?: string;
      state?: string;
      confirmationDeadlineAt?: string | null;
    },
  ): void {
    if (!this.server) {
      return;
    }

    this.server.to(this.tripRoom(tripId)).emit('trip:deviation', {
      tripId,
      distance: payload.distanceMeters,
      threshold: payload.thresholdMeters ?? 500,
      ...payload,
    });
  }

  broadcastInactivityCheck(
    tripId: string,
    payload: { message: string; timestamp: Date },
  ): void {
    if (!this.server) {
      return;
    }

    this.server.to(this.tripRoom(tripId)).emit('trip:inactivity_check', payload);
  }

  broadcastEmergencyState(
    userId: string,
    guardianUserIds: string[],
    payload: GuardianEmergencyBroadcastPayload,
  ): number {
    if (!this.server) {
      return 0;
    }

    this.server.to(this.userRoom(userId)).emit('emergency:state', payload);

    let guardianSocketsNotified = 0;
    const connectedSockets = resolveConnectedSockets(this.server);
    for (const guardianId of guardianUserIds) {
      const room = this.guardianRoom(guardianId);
      if (connectedSockets) {
        for (const client of connectedSockets.values()) {
          if (client.rooms?.has?.(room)) {
            guardianSocketsNotified += 1;
          }
        }
      }
      this.server.to(room).emit('guardian:emergency_alert', payload);
    }
    return guardianSocketsNotified;
  }

  broadcastGuardianShareUpdated(
    guardianUserIds: string[],
    payload: { tripId: string; ownerUserId: string; active: boolean },
  ): void {
    if (!this.server) {
      return;
    }
    for (const guardianId of guardianUserIds) {
      this.server
        .to(this.guardianRoom(guardianId))
        .emit('guardian:share_updated', payload);
    }
  }

  broadcastPairingEvent(
    targetUserIds: string[],
    eventName: 'pairing:requested' | 'pairing:responded' | 'guardian:link_revoked',
    payload: Record<string, unknown>,
  ): void {
    if (!this.server) {
      return;
    }
    for (const uid of targetUserIds) {
      this.server.to(this.userRoom(uid)).emit(eventName, payload);
    }
  }

  async revokeGuardianAccessFromTrip(
    guardianUserId: string,
    tripId?: string,
  ): Promise<void> {
    const connectedSockets = resolveConnectedSockets(this.server);
    if (connectedSockets) {
      for (const client of connectedSockets.values()) {
        const data = client.data as SocketAuthData | undefined;
        if (data?.userId !== guardianUserId) {
          continue;
        }
        const targetRoom = tripId ? this.tripRoom(tripId) : null;
        const roomsToLeave = Array.from(client.rooms ?? []).filter((room) =>
          targetRoom ? room === targetRoom : room.startsWith('trip:'),
        );
        await Promise.all(roomsToLeave.map((room) => client.leave(room)));
        client.emit('guardian:share_revoked', {
          tripId: tripId ?? null,
          revokedAt: new Date().toISOString(),
        });
      }
    }

    if (this.server) {
      this.server
        .to(this.guardianRoom(guardianUserId))
        .emit('guardian:share_revoked', {
          tripId: tripId ?? null,
          revokedAt: new Date().toISOString(),
        });
    }
  }

  private tripRoom(tripId: string): string {
    return `trip:${tripId}`;
  }

  private userRoom(userId: string): string {
    return `user:${userId}`;
  }

  private guardianRoom(guardianUserId: string): string {
    return `guardian:${guardianUserId}`;
  }
}

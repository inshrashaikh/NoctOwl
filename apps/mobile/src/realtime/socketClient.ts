import { io, Socket } from 'socket.io-client';
import {
  API_BASE_URL,
  getApiBaseUrl,
  getSocketBaseUrl,
  probeAndSwitchReachableApiUrl,
  refreshAuthSession,
} from '../api/client';
import { useAuthStore } from '../store/authStore';
import { useBotStore } from '../store/botStore';
import {
  GeofenceBroadcastEvent,
  MapLocationPoint,
  useTripStore,
} from '../store/tripStore';

function decodeBase64Url(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      '=',
    );
    if (typeof globalThis.atob === 'function') {
      return globalThis.atob(padded);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a JWT access token has already expired (or expires within `leewaySeconds`).
 */
export function isAccessTokenExpired(
  token: string,
  leewaySeconds: number = 15,
  nowMs: number = Date.now(),
): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const decoded = decodeBase64Url(parts[1]);
  if (!decoded) {
    return false;
  }
  try {
    const payload = JSON.parse(decoded) as { exp?: unknown };
    if (typeof payload.exp !== 'number') {
      return false;
    }
    return payload.exp * 1000 <= nowMs + leewaySeconds * 1000;
  } catch {
    return false;
  }
}

class TrackingSocketClient {
  private socket: Socket | null = null;
  private refreshingAuth = false;
  private lastNetworkProbeAt = 0;
  private connectedUrl: string | null = null;
  private readonly customListeners = new Map<
    string,
    Set<(...args: unknown[]) => void>
  >();

  private subscribeCustomEvent<T>(
    event: string,
    callback: (data: T) => void,
  ): () => void {
    const fn = callback as (...args: unknown[]) => void;
    let set = this.customListeners.get(event);
    if (!set) {
      set = new Set();
      this.customListeners.set(event, set);
    }
    set.add(fn);
    this.socket?.on(event, fn);
    return () => {
      set?.delete(fn);
      this.socket?.off?.(event, fn);
    };
  }

  connect(token: string): void {
    const baseUrl =
      typeof getSocketBaseUrl === 'function'
        ? getSocketBaseUrl()
        : typeof getApiBaseUrl === 'function'
          ? getApiBaseUrl()
          : API_BASE_URL;

    if (this.socket?.connected && this.connectedUrl === baseUrl) {
      return;
    }

    if (this.socket) {
      this.socket.removeAllListeners?.();
      this.socket.disconnect();
      this.socket = null;
      this.connectedUrl = null;
    }

    if (isAccessTokenExpired(token) && !this.refreshingAuth) {
      this.refreshingAuth = true;
      void refreshAuthSession()
        .then((nextToken) => {
          this.refreshingAuth = false;
          if (nextToken) {
            this.disconnect();
            this.connect(nextToken);
          }
        })
        .catch(() => {
          this.refreshingAuth = false;
        });
      return;
    }

    this.connectedUrl = baseUrl;
    this.socket = io(`${baseUrl}/tracking`, {
      auth: (cb) => {
        const latestToken = useAuthStore.getState().accessToken ?? token;
        cb({ token: latestToken });
      },
      transports: ['websocket'],
      reconnection: true,
    });

    this.socket.on('connect', () => {
      this.refreshingAuth = false;
      console.log('Connected to /tracking realtime socket');
    });

    this.socket.on('trip:location', (location: MapLocationPoint) => {
      useTripStore.getState().setLatestLocation(location);
    });

    this.socket.on('trip:geofence', (event: GeofenceBroadcastEvent) => {
      useTripStore.getState().setLastGeofenceEvent(event);
      if (event.eventType === 'EXIT') {
        void useBotStore.getState().notifyGeofenceExit(event.zoneName);
      }
    });

    this.socket.on(
      'auth:error',
      (payload: { status?: number; reason?: string }) => {
        if (payload?.status === 401 || payload?.status === 403) {
          void this.recoverExpiredAuth();
        }
      },
    );

    this.socket.on('connect_error', (err: Error & { data?: { status?: number } }) => {
      console.warn('Socket connection error:', err.message);
      const isAuthFailure =
        err.data?.status === 401 ||
        /unauthorized|expired|jwt|forbidden/i.test(err.message);
      if (isAuthFailure) {
        void this.recoverExpiredAuth();
      } else {
        void this.recoverNetworkEndpoint();
      }
    });

    // Re-attach UI listeners registered prior to reconnect / endpoint switch
    for (const [event, callbacks] of this.customListeners.entries()) {
      for (const cb of callbacks) {
        this.socket.on(event, cb);
      }
    }
  }

  private async recoverNetworkEndpoint(): Promise<void> {
    if (typeof probeAndSwitchReachableApiUrl !== 'function') {
      return;
    }
    const currentStoreUrl =
      typeof getSocketBaseUrl === 'function'
        ? getSocketBaseUrl()
        : typeof getApiBaseUrl === 'function'
          ? getApiBaseUrl()
          : API_BASE_URL;
    const token = useAuthStore.getState().accessToken;
    if (!token) {
      return;
    }
    if (this.connectedUrl && currentStoreUrl !== this.connectedUrl) {
      this.disconnect();
      this.connect(token);
      return;
    }
    const now = Date.now();
    if (now - this.lastNetworkProbeAt < 10_000) {
      return;
    }
    this.lastNetworkProbeAt = now;
    const nextUrl = await probeAndSwitchReachableApiUrl();
    const latestToken = useAuthStore.getState().accessToken;
    if (nextUrl && latestToken && nextUrl !== this.connectedUrl) {
      this.disconnect();
      this.connect(latestToken);
    }
  }

  private async recoverExpiredAuth(): Promise<void> {
    if (this.refreshingAuth) {
      return;
    }
    this.refreshingAuth = true;
    try {
      const freshToken = await refreshAuthSession();
      if (freshToken && this.socket) {
        this.socket.auth = (cb: (data: Record<string, unknown>) => void) => {
          cb({ token: useAuthStore.getState().accessToken ?? freshToken });
        };
        if (!this.socket.connected) {
          this.socket.connect();
        }
      }
    } finally {
      this.refreshingAuth = false;
    }
  }

  joinTrip(tripId: string): void {
    this.socket?.emit('trip:join', { tripId });
  }

  leaveTrip(tripId: string): void {
    this.socket?.emit('trip:leave', { tripId });
  }

  getSocket(): Socket | null {
    return this.socket;
  }

  onDeviation(
    callback: (data: {
      tripId?: string;
      distanceMeters: number;
      emergencyEventId?: string;
      state?: string;
      confirmationDeadlineAt?: string | null;
      lat?: number;
      lon?: number;
    }) => void,
  ): () => void {
    return this.subscribeCustomEvent('trip:deviation', callback);
  }

  onPairingRequested(
    callback: (data: {
      requestId: string;
      guardianLabel?: string | null;
      relationship?: string | null;
      claimedAt?: string | null;
    }) => void,
  ): () => void {
    return this.subscribeCustomEvent('pairing:requested', callback);
  }

  onPairingResponded(
    callback: (data: {
      requestId: string;
      approved?: boolean;
      status?: string;
    }) => void,
  ): () => void {
    return this.subscribeCustomEvent('pairing:responded', callback);
  }

  onInactivityCheck(callback: (data: { message: string }) => void): () => void {
    return this.subscribeCustomEvent('trip:inactivity_check', callback);
  }

  disconnect(): void {
    this.refreshingAuth = false;
    this.connectedUrl = null;
    this.socket?.disconnect();
    this.socket = null;
  }
}

export const socketClient = new TrackingSocketClient();

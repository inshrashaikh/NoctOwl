import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/authStore';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:3000'
).replace(/\/+$/, '');

export const SOCKET_BASE_URL = (
  process.env.EXPO_PUBLIC_SOCKET_URL || API_BASE_URL
).replace(/\/+$/, '');

export const USB_LOCAL_API_URL = 'http://127.0.0.1:3000';

export function getApiBaseUrl(): string {
  const storeUrl = useAuthStore.getState().apiBaseUrl;
  return (storeUrl || API_BASE_URL).replace(/\/+$/, '');
}

/**
 * Keeps Socket.IO /tracking URL synchronized with runtime LAN server switches
 * while honoring EXPO_PUBLIC_SOCKET_URL when matching the default API endpoint.
 */
export function getSocketBaseUrl(): string {
  const activeApiUrl = getApiBaseUrl();
  if (activeApiUrl === API_BASE_URL) {
    return SOCKET_BASE_URL;
  }
  return activeApiUrl;
}

export function describeConnectivityError(targetUrl: string): string {
  return `Cannot reach ${targetUrl}. Ensure your phone and laptop are on the same Wi-Fi network with Docker API running, or open Server URL to update your laptop IPv4 (e.g. http://192.168.x.x:3000).`;
}

let inFlightProbe: Promise<string | null> | null = null;

/**
 * Probes alternative configured endpoints (built-in LAN URL and USB adb-reverse localhost)
 * when the current server URL fails at the network layer, persisting the first reachable URL.
 */
export async function probeAndSwitchReachableApiUrl(): Promise<string | null> {
  const currentUrl = getApiBaseUrl();
  // Never downgrade a public HTTPS API connection to http://127.0.0.1 loopback in production
  if (
    currentUrl.startsWith('https://') &&
    process.env.NOCTOWL_PROD_HTTPS === 'true'
  ) {
    return null;
  }

  if (inFlightProbe) {
    return inFlightProbe;
  }

  const candidates = Array.from(
    new Set([API_BASE_URL, SOCKET_BASE_URL, USB_LOCAL_API_URL]),
  ).filter(
    (candidate) =>
      candidate &&
      candidate !== currentUrl &&
      !(currentUrl.startsWith('https://') && candidate === USB_LOCAL_API_URL),
  );

  if (candidates.length === 0) {
    return null;
  }

  inFlightProbe = (async () => {
    for (const candidate of candidates) {
      try {
        const probe = await axios.get(`${candidate}/health`, {
          timeout: 2000,
        });
        if (probe.status === 200) {
          await useAuthStore.getState().setApiBaseUrl(candidate);
          return candidate;
        }
      } catch {
        // Candidate unreachable; continue to next candidate
      }
    }
    return null;
  })().finally(() => {
    inFlightProbe = null;
  });

  return inFlightProbe;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let inFlightRefresh: Promise<string | null> | null = null;

/**
 * Deduplicated session token refresh shared across HTTP interceptors,
 * Socket.IO authentication recovery, and offline sync flushes.
 */
export async function refreshAuthSession(): Promise<string | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const state = useAuthStore.getState();
  if (!state.refreshToken || !state.userId) {
    return null;
  }

  inFlightRefresh = (async () => {
    try {
      const refreshRes = await axios.post<{
        accessToken: string;
        refreshToken: string;
      }>(
        `${getApiBaseUrl()}/auth/refresh`,
        {
          refreshToken: state.refreshToken,
        },
        { timeout: 10000 },
      );

      await useAuthStore.getState().setAuth({
        accessToken: refreshRes.data.accessToken,
        refreshToken: refreshRes.data.refreshToken,
        userId: state.userId!,
      });

      return refreshRes.data.accessToken;
    } catch (refreshErr: unknown) {
      console.warn('Token refresh failed, clearing auth:', refreshErr);
      await useAuthStore.getState().clearAuth();
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  config.baseURL = getApiBaseUrl();
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const status = error.response?.status;
    console.warn(
      `API request failed (${error.config?.method?.toUpperCase()} ${error.config?.url}): status=${status ?? 'network'}`,
    );

    if (
      !error.response &&
      error.config &&
      !(error.config as { _failoverRetried?: boolean })._failoverRetried
    ) {
      const nextUrl = await probeAndSwitchReachableApiUrl();
      if (nextUrl) {
        (error.config as { _failoverRetried?: boolean })._failoverRetried = true;
        error.config.baseURL = nextUrl;
        return apiClient.request(error.config);
      }
    }

    if (
      status === 401 &&
      error.config &&
      !error.config.url?.includes('/auth/') &&
      !(error.config as { _authRetried?: boolean })._authRetried
    ) {
      (error.config as { _authRetried?: boolean })._authRetried = true;
      const nextToken = await refreshAuthSession();
      if (nextToken) {
        error.config.headers.Authorization = `Bearer ${nextToken}`;
        return apiClient.request(error.config);
      }
    }

    return Promise.reject(error);
  },
);

import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/authStore';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:3000';

export const USB_LOCAL_API_URL = 'http://127.0.0.1:3000';

export function getApiBaseUrl(): string {
  const storeUrl = useAuthStore.getState().apiBaseUrl;
  return (storeUrl || API_BASE_URL).replace(/\/+$/, '');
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
      }>(`${getApiBaseUrl()}/auth/refresh`, {
        refreshToken: state.refreshToken,
      });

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
      !(error.config as { _usbRetried?: boolean })._usbRetried &&
      getApiBaseUrl() !== USB_LOCAL_API_URL
    ) {
      try {
        const probe = await axios.get(`${USB_LOCAL_API_URL}/health`, {
          timeout: 2000,
        });
        if (probe.status === 200) {
          await useAuthStore.getState().setApiBaseUrl(USB_LOCAL_API_URL);
          (error.config as { _usbRetried?: boolean })._usbRetried = true;
          error.config.baseURL = USB_LOCAL_API_URL;
          return apiClient.request(error.config);
        }
      } catch {
        // USB reverse tunnel not reachable; fall through to original error
      }
    }

    if (status === 401 && error.config && !error.config.url?.includes('/auth/')) {
      const nextToken = await refreshAuthSession();
      if (nextToken) {
        error.config.headers.Authorization = `Bearer ${nextToken}`;
        return apiClient.request(error.config);
      }
    }

    return Promise.reject(error);
  },
);

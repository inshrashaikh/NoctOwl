import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/authStore';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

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
      }>(`${API_BASE_URL}/auth/refresh`, {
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

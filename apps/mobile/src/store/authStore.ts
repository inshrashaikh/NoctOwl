import { create } from 'zustand';
import {
  clearAuthValues,
  getAuthValue,
  setAuthValue,
} from '../db/queue';

export type OnboardingStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

const SECURE_ACCESS_KEY = 'noctowl_access_token';
const SECURE_REFRESH_KEY = 'noctowl_refresh_token';

interface SecureStoreModule {
  setItemAsync?: (key: string, value: string) => Promise<void>;
  getItemAsync?: (key: string) => Promise<string | null>;
  deleteItemAsync?: (key: string) => Promise<void>;
}

function loadSecureStore(): SecureStoreModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store') as SecureStoreModule;
  } catch {
    return null;
  }
}

async function setSecureToken(key: string, value: string): Promise<void> {
  try {
    const SecureStore = loadSecureStore();
    if (SecureStore && typeof SecureStore.setItemAsync === 'function') {
      await SecureStore.setItemAsync(key, value);
      return;
    }
  } catch {
    // Fallback to SQLite if SecureStore is unavailable in test/web env
  }
  await setAuthValue(key, value);
}

async function getSecureToken(key: string): Promise<string | null> {
  try {
    const SecureStore = loadSecureStore();
    if (SecureStore && typeof SecureStore.getItemAsync === 'function') {
      const val = await SecureStore.getItemAsync(key);
      if (val !== null) return val;
    }
  } catch {
    // Fallback
  }
  return getAuthValue(key);
}

async function deleteSecureToken(key: string): Promise<void> {
  try {
    const SecureStore = loadSecureStore();
    if (SecureStore && typeof SecureStore.deleteItemAsync === 'function') {
      await SecureStore.deleteItemAsync(key);
    }
  } catch {
    // Ignore
  }
}

export interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  userId: string | null;
  phone: string | null;
  apiBaseUrl: string;
  onboardingStatus: OnboardingStatus;
  activeRoleCode: string | null;
  roles: string[];
  permissions: string[];
  hydrated: boolean;
  setApiBaseUrl: (url: string) => Promise<void>;
  setAuth: (params: {
    accessToken: string;
    refreshToken: string;
    userId: string;
    phone?: string;
    onboardingStatus?: OnboardingStatus;
    activeRoleCode?: string | null;
    roles?: string[];
    permissions?: string[];
  }) => Promise<void>;
  setProfileMeta: (meta: {
    onboardingStatus?: OnboardingStatus;
    activeRoleCode?: string | null;
    roles?: string[];
    permissions?: string[];
  }) => Promise<void>;
  clearAuth: () => Promise<void>;
  hydrateFromDb: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: null,
  userId: null,
  phone: null,
  apiBaseUrl: (process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:3000')
    .trim()
    .replace(/\/+$/, ''),
  onboardingStatus: 'NOT_STARTED',
  activeRoleCode: null,
  roles: [],
  permissions: [],
  hydrated: false,

  setApiBaseUrl: async (url: string) => {
    const normalized = url.trim().replace(/\/+$/, '');
    if (!normalized) return;
    await setAuthValue('apiBaseUrl', normalized);
    set({ apiBaseUrl: normalized });
  },

  setAuth: async ({
    accessToken,
    refreshToken,
    userId,
    phone,
    onboardingStatus,
    activeRoleCode,
    roles,
    permissions,
  }) => {
    await Promise.all([
      setSecureToken(SECURE_ACCESS_KEY, accessToken),
      setSecureToken(SECURE_REFRESH_KEY, refreshToken),
      setAuthValue('userId', userId),
      ...(phone ? [setAuthValue('phone', phone)] : []),
      ...(onboardingStatus
        ? [setAuthValue('onboardingStatus', onboardingStatus)]
        : []),
      ...(activeRoleCode !== undefined && activeRoleCode !== null
        ? [setAuthValue('activeRoleCode', activeRoleCode)]
        : []),
      ...(roles ? [setAuthValue('rolesJson', JSON.stringify(roles))] : []),
      ...(permissions
        ? [setAuthValue('permissionsJson', JSON.stringify(permissions))]
        : []),
    ]);

    set((prev) => ({
      accessToken,
      refreshToken,
      userId,
      phone: phone ?? prev.phone,
      onboardingStatus: onboardingStatus ?? prev.onboardingStatus,
      activeRoleCode:
        activeRoleCode !== undefined ? activeRoleCode : prev.activeRoleCode,
      roles: roles ?? prev.roles,
      permissions: permissions ?? prev.permissions,
      hydrated: true,
    }));
  },

  setProfileMeta: async (meta) => {
    const writes: Promise<void>[] = [];
    if (meta.onboardingStatus) {
      writes.push(setAuthValue('onboardingStatus', meta.onboardingStatus));
    }
    if (meta.activeRoleCode !== undefined && meta.activeRoleCode !== null) {
      writes.push(setAuthValue('activeRoleCode', meta.activeRoleCode));
    }
    if (meta.roles) {
      writes.push(setAuthValue('rolesJson', JSON.stringify(meta.roles)));
    }
    if (meta.permissions) {
      writes.push(
        setAuthValue('permissionsJson', JSON.stringify(meta.permissions)),
      );
    }
    if (writes.length > 0) {
      await Promise.all(writes);
    }
    set((prev) => ({
      onboardingStatus: meta.onboardingStatus ?? prev.onboardingStatus,
      activeRoleCode:
        meta.activeRoleCode !== undefined
          ? meta.activeRoleCode
          : prev.activeRoleCode,
      roles: meta.roles ?? prev.roles,
      permissions: meta.permissions ?? prev.permissions,
    }));
  },

  clearAuth: async () => {
    await Promise.all([
      deleteSecureToken(SECURE_ACCESS_KEY),
      deleteSecureToken(SECURE_REFRESH_KEY),
      clearAuthValues(),
    ]);
    set({
      accessToken: null,
      refreshToken: null,
      userId: null,
      phone: null,
      onboardingStatus: 'NOT_STARTED',
      activeRoleCode: null,
      roles: [],
      permissions: [],
      hydrated: true,
    });
  },

  hydrateFromDb: async () => {
    try {
      const [
        accessToken,
        refreshToken,
        userId,
        phone,
        onboardingStatusRaw,
        savedApiBaseUrl,
        savedActiveRoleCode,
        savedRolesJson,
        savedPermissionsJson,
      ] = await Promise.all([
        getSecureToken(SECURE_ACCESS_KEY).then(
          async (v) => v ?? (await getAuthValue('accessToken')),
        ),
        getSecureToken(SECURE_REFRESH_KEY).then(
          async (v) => v ?? (await getAuthValue('refreshToken')),
        ),
        getAuthValue('userId'),
        getAuthValue('phone'),
        getAuthValue('onboardingStatus'),
        getAuthValue('apiBaseUrl'),
        getAuthValue('activeRoleCode'),
        getAuthValue('rolesJson'),
        getAuthValue('permissionsJson'),
      ]);
      const parseStringArray = (raw: string | null): string[] => {
        if (!raw) return [];
        try {
          const parsed: unknown = JSON.parse(raw);
          return Array.isArray(parsed) ? parsed.map(String) : [];
        } catch {
          return [];
        }
      };
      const onboardingStatus: OnboardingStatus =
        onboardingStatusRaw === 'COMPLETED' ||
        onboardingStatusRaw === 'IN_PROGRESS'
          ? onboardingStatusRaw
          : 'NOT_STARTED';
      const envApiBaseUrl = (process.env.EXPO_PUBLIC_API_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const envIsLan =
        Boolean(envApiBaseUrl) &&
        !envApiBaseUrl.includes('127.0.0.1') &&
        !envApiBaseUrl.includes('localhost');
      const normalizedSaved = savedApiBaseUrl
        ? savedApiBaseUrl.trim().replace(/\/+$/, '')
        : null;
      const savedIsLoopback =
        normalizedSaved === 'http://127.0.0.1:3000' ||
        normalizedSaved === 'http://localhost:3000';
      const resolvedApiBaseUrl =
        envIsLan && (!normalizedSaved || savedIsLoopback)
          ? envApiBaseUrl
          : normalizedSaved;
      if (envIsLan && savedIsLoopback && resolvedApiBaseUrl) {
        await setAuthValue('apiBaseUrl', resolvedApiBaseUrl);
      }

      set((prev) => ({
        accessToken,
        refreshToken,
        userId,
        phone,
        apiBaseUrl: resolvedApiBaseUrl ?? prev.apiBaseUrl,
        onboardingStatus,
        activeRoleCode: savedActiveRoleCode ?? prev.activeRoleCode,
        roles: savedRolesJson ? parseStringArray(savedRolesJson) : prev.roles,
        permissions: savedPermissionsJson
          ? parseStringArray(savedPermissionsJson)
          : prev.permissions,
        hydrated: true,
      }));
    } catch (error: unknown) {
      console.warn('Failed to hydrate auth:', error);
      set({ hydrated: true });
    }
  },
}));

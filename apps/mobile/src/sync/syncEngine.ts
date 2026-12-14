import NetInfo from '@react-native-community/netinfo';
import {
  API_BASE_URL,
  getApiBaseUrl,
  probeAndSwitchReachableApiUrl,
  refreshAuthSession,
} from '../api/client';
import {
  clearSynced,
  getPending,
  markDeadLetter,
  markSynced,
  OfflineQueueItem,
  recordSyncRetries,
} from '../db/queue';
import { useAuthStore } from '../store/authStore';

export const MAX_SYNC_ITEM_RETRIES = 5;

export interface SyncBatchResponse {
  processed: number;
  skipped: number;
  errors: Array<{ clientId: string; reason: string }>;
}

export interface SyncFlushResult {
  flushed: number;
  skipped: number;
  deadLettered?: number;
  errors: Array<{ clientId: string; reason: string }>;
  offline?: boolean;
}

export interface SyncEngineDependencies {
  checkOnline?: () => Promise<boolean>;
  fetchFn?: typeof fetch;
  getToken?: () => string | null;
}

/**
 * Classifies server validation/lifecycle rejections that cannot succeed on retry
 * (for example, replaying an ACTIVE transition against an already COMPLETED trip).
 */
export function isTerminalSyncError(reason: string): boolean {
  const normalized = reason.toLowerCase();
  return (
    normalized.includes('invalid trip status transition') ||
    normalized.includes('trip not found') ||
    normalized.includes('not found') ||
    normalized.includes('forbidden') ||
    normalized.includes('invalid payload') ||
    normalized.includes('validation') ||
    normalized.includes('already submitted a similar report') ||
    normalized.includes('consent is required') ||
    normalized.includes('missing required role permission') ||
    normalized.includes('missing required permission')
  );
}

async function defaultCheckOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return Boolean(state.isConnected && state.isInternetReachable !== false);
}

let flushInFlight: Promise<SyncFlushResult> | null = null;

export async function flush(
  deps: SyncEngineDependencies = {},
): Promise<SyncFlushResult> {
  if (flushInFlight) {
    return flushInFlight;
  }

  flushInFlight = performFlush(deps).finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}

async function performFlush(
  deps: SyncEngineDependencies,
): Promise<SyncFlushResult> {
  const isOnline = await (deps.checkOnline ?? defaultCheckOnline)();
  if (!isOnline) {
    return { flushed: 0, skipped: 0, errors: [], offline: true };
  }

  let token = (deps.getToken ?? (() => useAuthStore.getState().accessToken))();
  if (!token) {
    return { flushed: 0, skipped: 0, errors: [] };
  }

  const pending: OfflineQueueItem[] = await getPending(100);
  if (pending.length === 0) {
    return { flushed: 0, skipped: 0, errors: [] };
  }

  const actions = pending.map((item) => ({
    clientId: item.id,
    type: item.type,
    payload: JSON.parse(item.payload) as Record<string, unknown>,
    occurredAt: item.occurred_at,
  }));

  const fetchImpl = deps.fetchFn ?? fetch;

  const resolveBaseUrl = (): string =>
    typeof getApiBaseUrl === 'function' ? getApiBaseUrl() : API_BASE_URL;
  const postBatch = (
    bearerToken: string,
    urlOverride?: string,
  ): Promise<Response> => {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), 15_000)
      : null;
    return fetchImpl(`${urlOverride ?? resolveBaseUrl()}/sync/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({ actions }),
      ...(controller ? { signal: controller.signal } : {}),
    }).finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });
  };

  try {
    let response: Response;
    try {
      response = await postBatch(token);
    } catch (networkErr: unknown) {
      const switchedUrl =
        !deps.fetchFn && typeof probeAndSwitchReachableApiUrl === 'function'
          ? await probeAndSwitchReachableApiUrl()
          : null;
      if (!switchedUrl) {
        throw networkErr;
      }
      response = await postBatch(token, switchedUrl);
    }

    if (response.status === 401 && !deps.getToken) {
      const refreshed = await refreshAuthSession();
      if (refreshed) {
        token = refreshed;
        response = await postBatch(token);
      }
    }

    if (!response.ok) {
      console.warn(`Sync batch HTTP error: ${response.status}`);
      await recordSyncRetries(
        pending.map((item) => ({
          id: item.id,
          reason: `HTTP ${response.status}`,
        })),
        MAX_SYNC_ITEM_RETRIES,
      );
      return {
        flushed: 0,
        skipped: 0,
        errors: [
          {
            clientId: 'batch',
            reason: `HTTP ${response.status}`,
          },
        ],
      };
    }

    const result = (await response.json()) as SyncBatchResponse;
    const itemErrors = result.errors ?? [];
    const failedIds = new Set(itemErrors.map((err) => err.clientId));
    const succeededIds = pending
      .map((item) => item.id)
      .filter((id) => !failedIds.has(id));

    await markSynced(succeededIds);

    const terminalItems = itemErrors
      .filter((err) => isTerminalSyncError(err.reason))
      .map((err) => ({ id: err.clientId, reason: err.reason }));

    const retryableItems = itemErrors
      .filter((err) => !isTerminalSyncError(err.reason))
      .map((err) => ({ id: err.clientId, reason: err.reason }));

    if (terminalItems.length > 0) {
      for (const item of terminalItems) {
        console.warn(
          `[SyncEngine] Dead-lettered permanently rejected sync action (${item.id}): ${item.reason}`,
        );
      }
      await markDeadLetter(terminalItems);
    }

    if (retryableItems.length > 0) {
      await recordSyncRetries(retryableItems, MAX_SYNC_ITEM_RETRIES);
    }

    await clearSynced(7);

    return {
      flushed: succeededIds.length,
      skipped: result.skipped ?? 0,
      ...(terminalItems.length > 0 ? { deadLettered: terminalItems.length } : {}),
      errors: itemErrors,
    };
  } catch (error: unknown) {
    console.warn('Offline sync flush failed:', error);
    return {
      flushed: 0,
      skipped: 0,
      errors: [
        {
          clientId: 'batch',
          reason: error instanceof Error ? error.message : 'Network error',
        },
      ],
    };
  }
}

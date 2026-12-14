import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from './migrations';

export type OfflineActionType =
  | 'LOCATION'
  | 'TRIP_STATUS'
  | 'GEOFENCE_CHECK'
  | 'EMERGENCY'
  | 'HARSH_EVENT'
  | 'COMMUNITY_REPORT'
  | 'DRIVER_FATIGUE_CHECKIN'
  | 'COMMUTER_ARRIVAL_CONFIRM'
  | 'HEALTHCARE_SILENT_SOS'
  | 'HEALTHCARE_BUDDY_CHECKIN';

export interface OfflineQueueItem {
  id: string;
  type: OfflineActionType;
  payload: string;
  occurred_at: string;
  synced: number;
  retry_count?: number;
  last_error?: string | null;
}

export interface LocalTripLocationInput {
  id?: string;
  tripId: string;
  lat: number;
  lon: number;
  speed?: number | null;
  heading?: number | null;
  timestamp: string;
  synced?: number;
}

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export async function enqueue(
  type: OfflineActionType,
  payload: Record<string, unknown>,
  occurredAt: string = new Date().toISOString(),
  dbOverride?: SQLiteDatabase,
): Promise<string> {
  const db = dbOverride ?? (await getDatabase());
  const id = generateId();

  await db.runAsync(
    `INSERT INTO offline_queue (id, type, payload, occurred_at, synced)
     VALUES (?, ?, ?, ?, 0)`,
    [id, type, JSON.stringify(payload), occurredAt],
  );

  return id;
}

export async function getPending(
  limit: number = 100,
  dbOverride?: SQLiteDatabase,
): Promise<OfflineQueueItem[]> {
  const db = dbOverride ?? (await getDatabase());
  return db.getAllAsync<OfflineQueueItem>(
    `SELECT id, type, payload, occurred_at, synced
     FROM offline_queue
     WHERE synced = 0
     ORDER BY occurred_at ASC
     LIMIT ?`,
    [limit],
  );
}

export async function markSynced(
  ids: string[],
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const db = dbOverride ?? (await getDatabase());
  const placeholders = ids.map(() => '?').join(', ');
  await db.runAsync(
    `UPDATE offline_queue SET synced = 1 WHERE id IN (${placeholders})`,
    ids,
  );
}

/**
 * Marks permanently rejected offline queue entries as dead-lettered (synced = -1)
 * while retaining their last error reason for auditability instead of discarding rows.
 */
export async function markDeadLetter(
  items: Array<{ id: string; reason: string }>,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  const db = dbOverride ?? (await getDatabase());
  for (const item of items) {
    await db.runAsync(
      `UPDATE offline_queue
       SET synced = -1,
           retry_count = COALESCE(retry_count, 0) + 1,
           last_error = ?
       WHERE id = ?`,
      [item.reason, item.id],
    );
  }
}

/**
 * Increments retry count for transient per-item rejections and dead-letters
 * items only after reaching `maxRetries`.
 */
export async function recordSyncRetries(
  items: Array<{ id: string; reason: string }>,
  maxRetries: number = 5,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  const db = dbOverride ?? (await getDatabase());
  for (const item of items) {
    await db.runAsync(
      `UPDATE offline_queue
       SET retry_count = COALESCE(retry_count, 0) + 1,
           last_error = ?,
           synced = CASE WHEN COALESCE(retry_count, 0) + 1 >= ? THEN -1 ELSE synced END
       WHERE id = ? AND synced = 0`,
      [item.reason, maxRetries, item.id],
    );
  }
}

export async function clearSynced(
  olderThanDays: number = 7,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  const cutoffIso = new Date(
    Date.now() - olderThanDays * 24 * 60 * 60 * 1000,
  ).toISOString();
  await db.runAsync(
    `DELETE FROM offline_queue WHERE synced = 1 AND occurred_at < ?`,
    [cutoffIso],
  );
}

export async function saveLocalTripLocation(
  input: LocalTripLocationInput,
  dbOverride?: SQLiteDatabase,
): Promise<string> {
  const db = dbOverride ?? (await getDatabase());
  const id = input.id ?? generateId();
  await db.runAsync(
    `INSERT INTO trip_locations (id, trip_id, lat, lon, speed, heading, timestamp, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.tripId,
      input.lat,
      input.lon,
      input.speed ?? null,
      input.heading ?? null,
      input.timestamp,
      input.synced ?? 0,
    ],
  );
  return id;
}

export async function pruneLocalTripLocations(
  retentionDays = 7,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  const cutoff = new Date(
    Date.now() - retentionDays * 24 * 60 * 60 * 1000,
  ).toISOString();
  await db.runAsync(`DELETE FROM trip_locations WHERE timestamp < ?`, [cutoff]);
}

export async function setAuthValue(
  key: string,
  value: string,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  await db.runAsync(
    `INSERT INTO auth (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function getAuthValue(
  key: string,
  dbOverride?: SQLiteDatabase,
): Promise<string | null> {
  const db = dbOverride ?? (await getDatabase());
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM auth WHERE key = ?`,
    [key],
  );
  return row ? row.value : null;
}

export async function clearAuthValues(
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  await db.runAsync(`DELETE FROM auth`, []);
}

export interface CachedContactRow {
  id: string;
  name: string;
  phone: string;
  relation: string | null;
  priority: number;
  fcm_token: string | null;
}

export async function cacheContactsLocally(
  contacts: Array<{
    id: string;
    name: string;
    phone: string;
    relation: string | null;
    priority: number;
    fcmToken: string | null;
  }>,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  const now = new Date().toISOString();

  const applyReplace = async (): Promise<void> => {
    await db.runAsync(`DELETE FROM cached_contacts`, []);
    for (const contact of contacts) {
      await db.runAsync(
        `INSERT INTO cached_contacts (id, name, phone, relation, priority, fcm_token, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          contact.id,
          contact.name,
          contact.phone,
          contact.relation ?? null,
          contact.priority ?? 1,
          contact.fcmToken ?? null,
          now,
        ],
      );
    }
  };

  if (typeof db.withTransactionAsync === 'function') {
    await db.withTransactionAsync(applyReplace);
  } else {
    await applyReplace();
  }
}

export async function getCachedContactsLocally(
  dbOverride?: SQLiteDatabase,
): Promise<
  Array<{
    id: string;
    name: string;
    phone: string;
    relation: string | null;
    priority: number;
    fcmToken: string | null;
  }>
> {
  const db = dbOverride ?? (await getDatabase());
  const rows = await db.getAllAsync<CachedContactRow>(
    `SELECT id, name, phone, relation, priority, fcm_token
     FROM cached_contacts
     ORDER BY priority ASC, name ASC`,
    [],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone,
    relation: row.relation,
    priority: row.priority,
    fcmToken: row.fcm_token,
  }));
}

export async function cacheTripRouteLocally(
  tripId: string,
  routeData: unknown,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  await db.runAsync(
    `INSERT INTO cached_trip_routes (trip_id, route_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(trip_id) DO UPDATE SET
       route_json = excluded.route_json,
       updated_at = excluded.updated_at`,
    [tripId, JSON.stringify(routeData), new Date().toISOString()],
  );
}

export async function getCachedTripRouteLocally(
  tripId: string,
  dbOverride?: SQLiteDatabase,
): Promise<unknown | null> {
  const db = dbOverride ?? (await getDatabase());
  const row = await db.getFirstAsync<{ route_json: string }>(
    `SELECT route_json FROM cached_trip_routes WHERE trip_id = ?`,
    [tripId],
  );
  if (!row) {
    return null;
  }
  try {
    return JSON.parse(row.route_json) as unknown;
  } catch {
    return null;
  }
}

export interface PersistedBotMessage {
  id: string;
  sessionId: string;
  tripId: string | null;
  sender: 'user' | 'bot' | 'system';
  text: string;
  intent: string | null;
  metadata: string | null;
  createdAt: string;
}

export async function saveBotMessageLocally(
  msg: PersistedBotMessage,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  await db.runAsync(
    `INSERT OR REPLACE INTO bot_messages (id, session_id, trip_id, sender, text, intent, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      msg.id,
      msg.sessionId,
      msg.tripId,
      msg.sender,
      msg.text,
      msg.intent,
      msg.metadata,
      msg.createdAt,
    ],
  );
}

export async function listBotMessagesLocally(
  sessionId: string,
  limit: number = 100,
  dbOverride?: SQLiteDatabase,
): Promise<PersistedBotMessage[]> {
  const db = dbOverride ?? (await getDatabase());
  const rows = await db.getAllAsync<{
    id: string;
    session_id: string;
    trip_id: string | null;
    sender: 'user' | 'bot' | 'system';
    text: string;
    intent: string | null;
    metadata: string | null;
    created_at: string;
  }>(
    `SELECT id, session_id, trip_id, sender, text, intent, metadata, created_at
     FROM bot_messages
     WHERE session_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [sessionId, limit],
  );
  return rows.reverse().map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    tripId: r.trip_id,
    sender: r.sender,
    text: r.text,
    intent: r.intent,
    metadata: r.metadata,
    createdAt: r.created_at,
  }));
}

export async function clearBotMessagesLocally(
  sessionId: string,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  await db.runAsync(`DELETE FROM bot_messages WHERE session_id = ?`, [
    sessionId,
  ]);
}

export async function cacheNightIntelligenceLocally(
  cacheKey: string,
  payload: unknown,
  dbOverride?: SQLiteDatabase,
): Promise<void> {
  const db = dbOverride ?? (await getDatabase());
  await db.runAsync(
    `INSERT INTO cached_night_intelligence (cache_key, payload_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       payload_json = excluded.payload_json,
       updated_at = excluded.updated_at`,
    [cacheKey, JSON.stringify(payload), new Date().toISOString()],
  );
}

export const NIGHT_CACHE_STALE_MS = 24 * 60 * 60 * 1000;

export async function getCachedNightIntelligenceLocally<T = unknown>(
  cacheKey: string,
  dbOverride?: SQLiteDatabase,
): Promise<{ data: T; updatedAt: string; isStale: boolean } | null> {
  const db = dbOverride ?? (await getDatabase());
  const row = await db.getFirstAsync<{
    payload_json: string;
    updated_at: string;
  }>(
    `SELECT payload_json, updated_at FROM cached_night_intelligence WHERE cache_key = ?`,
    [cacheKey],
  );
  if (!row) return null;
  try {
    const parsedTime = Date.parse(row.updated_at);
    const isStale =
      !Number.isFinite(parsedTime) ||
      Date.now() - parsedTime > NIGHT_CACHE_STALE_MS;
    return {
      data: JSON.parse(row.payload_json) as T,
      updatedAt: row.updated_at,
      isStale,
    };
  } catch {
    return null;
  }
}

import * as SQLite from 'expo-sqlite';
import { SCHEMA_SQL } from './schema';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) {
    return dbInstance;
  }
  if (!initPromise) {
    initPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('noctowl.db');
      await initDatabase(db);
      dbInstance = db;
      return db;
    })().finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

export async function initDatabase(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(SCHEMA_SQL);

  // Safely upgrade existing offline_queue tables without dropping queued rows.
  if (typeof db.getAllAsync === 'function') {
    const columns = await db.getAllAsync<{ name: string }>(
      `PRAGMA table_info(offline_queue)`,
      [],
    );
    const colNames = new Set(columns.map((c) => c.name));
    if (!colNames.has('retry_count')) {
      try {
        await db.execAsync(
          `ALTER TABLE offline_queue ADD COLUMN retry_count INTEGER DEFAULT 0`,
        );
      } catch (err: unknown) {
        if (!(err instanceof Error && err.message.includes('duplicate column'))) {
          throw err;
        }
      }
    }
    if (!colNames.has('last_error')) {
      try {
        await db.execAsync(
          `ALTER TABLE offline_queue ADD COLUMN last_error TEXT`,
        );
      } catch (err: unknown) {
        if (!(err instanceof Error && err.message.includes('duplicate column'))) {
          throw err;
        }
      }
    }
  }
}

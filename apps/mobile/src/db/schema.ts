export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS offline_queue (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  synced INTEGER DEFAULT 0,
  retry_count INTEGER DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_offline_queue_pending
  ON offline_queue (synced, occurred_at);

CREATE TABLE IF NOT EXISTS trip_locations (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  speed REAL,
  heading REAL,
  timestamp TEXT NOT NULL,
  synced INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_trip_locations_trip
  ON trip_locations (trip_id, timestamp);

CREATE TABLE IF NOT EXISTS auth (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cached_contacts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  relation TEXT,
  priority INTEGER DEFAULT 1,
  fcm_token TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cached_trip_routes (
  trip_id TEXT PRIMARY KEY,
  route_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  trip_id TEXT,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  intent TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bot_messages_session
  ON bot_messages (session_id, created_at);

CREATE TABLE IF NOT EXISTS cached_night_intelligence (
  cache_key TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

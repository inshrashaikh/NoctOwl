import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from './migrations';
import {
  cacheContactsLocally,
  cacheTripRouteLocally,
  clearAuthValues,
  clearBotMessagesLocally,
  clearSynced,
  enqueue,
  getAuthValue,
  getCachedContactsLocally,
  getCachedTripRouteLocally,
  getPending,
  listBotMessagesLocally,
  markDeadLetter,
  markSynced,
  recordSyncRetries,
  saveBotMessageLocally,
  saveLocalTripLocation,
  setAuthValue,
} from './queue';

jest.mock('./migrations', () => ({
  getDatabase: jest.fn(),
}));

describe('SQLite queue operations', () => {
  function createMockDb() {
    return {
      runAsync: jest.fn().mockResolvedValue({ changes: 1 }),
      getAllAsync: jest.fn().mockResolvedValue([]),
      getFirstAsync: jest.fn().mockResolvedValue(null),
    } as unknown as SQLiteDatabase & {
      runAsync: jest.Mock;
      getAllAsync: jest.Mock;
      getFirstAsync: jest.Mock;
    };
  }

  it('enqueues an offline action, lists pending, and marks synced', async () => {
    const db = createMockDb();

    const id = await enqueue(
      'LOCATION',
      { tripId: 'trip-1', lat: 12.97, lon: 77.59 },
      '2026-11-24T20:00:00.000Z',
      db,
    );

    expect(id).toEqual(expect.any(String));
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO offline_queue'),
      [
        id,
        'LOCATION',
        JSON.stringify({ tripId: 'trip-1', lat: 12.97, lon: 77.59 }),
        '2026-11-24T20:00:00.000Z',
      ],
    );

    const mockRows = [
      {
        id,
        type: 'LOCATION' as const,
        payload: JSON.stringify({ tripId: 'trip-1', lat: 12.97, lon: 77.59 }),
        occurred_at: '2026-11-24T20:00:00.000Z',
        synced: 0,
      },
    ];
    db.getAllAsync.mockResolvedValueOnce(mockRows);

    const pending = await getPending(50, db);
    expect(pending).toEqual(mockRows);
    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('WHERE synced = 0'),
      [50],
    );

    await markSynced([id], db);
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE offline_queue SET synced = 1 WHERE id IN (?)'),
      [id],
    );

    await markSynced([], db);
    expect(db.runAsync).toHaveBeenCalledTimes(2);
  });

  it('clears synced entries older than cutoff days and saves local trip locations', async () => {
    const db = createMockDb();

    await clearSynced(7, db);
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM offline_queue WHERE synced = 1'),
      [expect.any(String)],
    );

    const locId = await saveLocalTripLocation(
      {
        tripId: 'trip-1',
        lat: 12.97,
        lon: 77.59,
        speed: 10,
        heading: 90,
        timestamp: '2026-11-24T20:00:00.000Z',
      },
      db,
    );
    expect(locId).toEqual(expect.any(String));
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO trip_locations'),
      [locId, 'trip-1', 12.97, 77.59, 10, 90, '2026-11-24T20:00:00.000Z', 0],
    );
  });

  it('sets, reads, and clears auth values in SQLite', async () => {
    const db = createMockDb();
    await setAuthValue('accessToken', 'jwt-123', db);
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth'),
      ['accessToken', 'jwt-123'],
    );

    db.getFirstAsync.mockResolvedValueOnce({ value: 'jwt-123' });
    expect(await getAuthValue('accessToken', db)).toBe('jwt-123');

    db.getFirstAsync.mockResolvedValueOnce(null);
    expect(await getAuthValue('missing', db)).toBeNull();

    await clearAuthValues(db);
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM auth', []);
  });

  it('enqueues an EMERGENCY offline action', async () => {
    const db = createMockDb();
    const id = await enqueue(
      'EMERGENCY',
      { tripId: 'trip-sos-1', metadata: { source: 'mobile_sos' } },
      '2026-11-25T20:00:00.000Z',
      db,
    );

    expect(id).toEqual(expect.any(String));
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO offline_queue'),
      [
        id,
        'EMERGENCY',
        JSON.stringify({
          tripId: 'trip-sos-1',
          metadata: { source: 'mobile_sos' },
        }),
        '2026-11-25T20:00:00.000Z',
      ],
    );
  });

  it('falls back to getDatabase() when no dbOverride is provided', async () => {
    const db = createMockDb();
    (getDatabase as jest.Mock).mockResolvedValue(db);

    await enqueue('TRIP_STATUS', { tripId: 't1', status: 'ACTIVE' });
    await getPending();
    await markSynced(['id-1']);
    await clearSynced();
    await saveLocalTripLocation({
      tripId: 't1',
      lat: 12.9,
      lon: 77.5,
      timestamp: '2026-11-24T20:00:00.000Z',
    });
    await setAuthValue('k', 'v');
    await getAuthValue('k');
    await clearAuthValues();

    expect(getDatabase).toHaveBeenCalled();
  });

  it('caches contacts, trip routes, and bot messages locally in SQLite', async () => {
    const db = createMockDb();

    await cacheContactsLocally(
      [
        {
          id: 'c-1',
          name: 'Guardian',
          phone: '+911111111111',
          relation: 'Parent',
          priority: 1,
          fcmToken: null,
        },
      ],
      db,
    );
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM cached_contacts', []);
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO cached_contacts'),
      expect.arrayContaining(['c-1', 'Guardian', '+911111111111']),
    );

    db.getAllAsync.mockResolvedValueOnce([
      {
        id: 'c-1',
        name: 'Guardian',
        phone: '+911111111111',
        relation: 'Parent',
        priority: 1,
        fcm_token: null,
      },
    ]);
    const contacts = await getCachedContactsLocally(db);
    expect(contacts).toEqual([
      {
        id: 'c-1',
        name: 'Guardian',
        phone: '+911111111111',
        relation: 'Parent',
        priority: 1,
        fcmToken: null,
      },
    ]);

    await cacheTripRouteLocally('trip-1', { trip: { legs: [] } }, db);
    db.getFirstAsync.mockResolvedValueOnce({
      route_json: JSON.stringify({ trip: { legs: [] } }),
    });
    expect(await getCachedTripRouteLocally('trip-1', db)).toEqual({
      trip: { legs: [] },
    });

    await saveBotMessageLocally(
      {
        id: 'm1',
        sessionId: 'current-session',
        tripId: 'trip-1',
        sender: 'user',
        text: 'Hello',
        intent: null,
        metadata: null,
        createdAt: '2026-12-03T22:00:00.000Z',
      },
      db,
    );
    db.getAllAsync.mockResolvedValueOnce([
      {
        id: 'm2',
        session_id: 'current-session',
        trip_id: 'trip-1',
        sender: 'bot',
        text: 'Hi there',
        intent: 'GENERAL_CONVERSATION',
        metadata: null,
        created_at: '2026-12-03T22:00:01.000Z',
      },
      {
        id: 'm1',
        session_id: 'current-session',
        trip_id: 'trip-1',
        sender: 'user',
        text: 'Hello',
        intent: null,
        metadata: null,
        created_at: '2026-12-03T22:00:00.000Z',
      },
    ]);
    const msgs = await listBotMessagesLocally('current-session', 50, db);
    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('ORDER BY created_at DESC'),
      ['current-session', 50],
    );
    expect(msgs).toHaveLength(2);
    expect(msgs[0].text).toBe('Hello');
    expect(msgs[1].text).toBe('Hi there');

    await clearBotMessagesLocally('current-session', db);
    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM bot_messages WHERE session_id = ?',
      ['current-session'],
    );
  });

  it('dead-letters terminal queue items and records retries without deleting rows', async () => {
    const db = createMockDb();

    await markDeadLetter(
      [
        {
          id: 'stale-1',
          reason: 'Invalid trip status transition from COMPLETED to ACTIVE',
        },
      ],
      db,
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('SET synced = -1'),
      ['Invalid trip status transition from COMPLETED to ACTIVE', 'stale-1'],
    );

    await recordSyncRetries(
      [{ id: 'retry-1', reason: 'Temporary glitch' }],
      5,
      db,
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('COALESCE(retry_count, 0) + 1 >= ? THEN -1'),
      ['Temporary glitch', 5, 'retry-1'],
    );
  });
});

import { refreshAuthSession } from '../api/client';
import { isAccessTokenExpired, socketClient } from './socketClient';

const mockOn = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockEmit = jest.fn();

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    connected: false,
    on: mockOn,
    connect: mockConnect,
    disconnect: mockDisconnect,
    emit: mockEmit,
  })),
}));

jest.mock('../api/client', () => ({
  API_BASE_URL: 'http://localhost:3000',
  refreshAuthSession: jest.fn().mockResolvedValue('fresh.jwt.token'),
}));

jest.mock('../store/authStore', () => ({
  useAuthStore: {
    getState: jest.fn(() => ({ accessToken: 'initial.jwt.token' })),
  },
}));

jest.mock('../store/botStore', () => ({
  useBotStore: {
    getState: jest.fn(() => ({ notifyGeofenceExit: jest.fn() })),
  },
}));

jest.mock('../store/tripStore', () => ({
  useTripStore: {
    getState: jest.fn(() => ({
      setLatestLocation: jest.fn(),
      setLastGeofenceEvent: jest.fn(),
    })),
  },
}));

function encodeBase64Url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

describe('socketClient auth helpers and refresh recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('detects expired or soon-to-expire JWT access tokens accurately', () => {
    const header = encodeBase64Url({ alg: 'HS256', typ: 'JWT' });
    const nowSec = 1_800_000_000;

    const expiredPayload = encodeBase64Url({ sub: 'u1', exp: nowSec - 60 });
    const expiredJwt = `${header}.${expiredPayload}.sig`;
    expect(isAccessTokenExpired(expiredJwt, 15, nowSec * 1000)).toBe(true);

    const freshPayload = encodeBase64Url({ sub: 'u1', exp: nowSec + 600 });
    const freshJwt = `${header}.${freshPayload}.sig`;
    expect(isAccessTokenExpired(freshJwt, 15, nowSec * 1000)).toBe(false);

    expect(isAccessTokenExpired('malformed-token', 15, nowSec * 1000)).toBe(false);
  });

  it('proactively refreshes an expired hydrated token before opening Socket.IO', async () => {
    const header = encodeBase64Url({ alg: 'HS256', typ: 'JWT' });
    const expiredPayload = encodeBase64Url({
      sub: 'u1',
      exp: Math.floor(Date.now() / 1000) - 120,
    });
    const expiredJwt = `${header}.${expiredPayload}.sig`;

    socketClient.connect(expiredJwt);
    await Promise.resolve();

    expect(refreshAuthSession).toHaveBeenCalledTimes(1);
    socketClient.disconnect();
  });
});

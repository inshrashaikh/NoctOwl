import axios from 'axios';
import {
  getApiBaseUrl,
  probeAndSwitchReachableApiUrl,
  USB_LOCAL_API_URL,
} from './client';
import { useAuthStore } from '../store/authStore';

jest.mock('../db/queue', () => ({
  clearAuthValues: jest.fn().mockResolvedValue(undefined),
  getAuthValue: jest.fn().mockResolvedValue(null),
  setAuthValue: jest.fn().mockResolvedValue(undefined),
}));

describe('Mobile API client failover', () => {
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_URL;

  beforeEach(() => {
    jest.restoreAllMocks();
    process.env.EXPO_PUBLIC_API_URL = 'http://192.168.137.10:3000';
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_API_URL = originalEnvUrl;
  });

  it('switches from USB localhost to reachable LAN URL or vice versa via health probe', async () => {
    const setApiBaseUrlSpy = jest.fn().mockResolvedValue(undefined);
    useAuthStore.setState({
      apiBaseUrl: 'http://192.168.137.10:3000',
      setApiBaseUrl: setApiBaseUrlSpy,
    });

    const getSpy = jest
      .spyOn(axios, 'get')
      .mockImplementation(async (url: string) => {
        if (url === `${USB_LOCAL_API_URL}/health`) {
          return { status: 200 };
        }
        throw new Error('Network unreachable');
      });

    const switched = await probeAndSwitchReachableApiUrl();
    expect(switched).toBe(USB_LOCAL_API_URL);
    expect(setApiBaseUrlSpy).toHaveBeenCalledWith(USB_LOCAL_API_URL);
    expect(getSpy).toHaveBeenCalledWith(`${USB_LOCAL_API_URL}/health`, {
      timeout: 2000,
    });
  });

  it('returns null when alternative URL health probes fail', async () => {
    useAuthStore.setState({
      apiBaseUrl: USB_LOCAL_API_URL,
    });
    jest.spyOn(axios, 'get').mockRejectedValue(new Error('timeout'));

    const switched = await probeAndSwitchReachableApiUrl();
    expect(switched).toBeNull();
    expect(getApiBaseUrl()).toBe(USB_LOCAL_API_URL);
  });
});

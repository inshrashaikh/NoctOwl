import {
  clearWeatherCache,
  describeWmoWeatherCode,
  fetchCurrentWeatherForLocation,
} from './weatherService';

describe('weatherService', () => {
  beforeEach(() => {
    clearWeatherCache();
  });

  it('never fabricates weather when offline or when GPS is missing', async () => {
    const fetchMock = jest.fn();

    const offline = await fetchCurrentWeatherForLocation(
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-05T17:00:00Z' },
      false,
      fetchMock as unknown as typeof fetch,
    );
    expect(offline.ok).toBe(false);
    if (!offline.ok) {
      expect(offline.reason).toBe('offline');
    }

    const noGps = await fetchCurrentWeatherForLocation(
      null,
      true,
      fetchMock as unknown as typeof fetch,
    );
    expect(noGps.ok).toBe(false);
    if (!noGps.ok) {
      expect(noGps.reason).toBe('no-location');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('parses Open-Meteo current weather and caches repeated lookups', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        current: {
          temperature_2m: 23.6,
          precipitation: 1.4,
          weather_code: 63,
          wind_speed_10m: 14.2,
        },
        hourly: {
          precipitation_probability: [20, 75, 40],
        },
      }),
    });

    const loc = { lat: 19.882, lon: 75.349, timestamp: '2026-12-05T17:00:00Z' };
    const first = await fetchCurrentWeatherForLocation(
      loc,
      true,
      fetchMock as unknown as typeof fetch,
    );

    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.temperatureC).toBe(24);
      expect(first.conditionLabel).toBe('rainy / drizzle');
      expect(first.rainProbabilityNext3h).toBe(75);
      expect(first.safetyNote).toContain('wet roads');
    }

    const second = await fetchCurrentWeatherForLocation(
      loc,
      true,
      fetchMock as unknown as typeof fetch,
    );
    expect(second.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('handles HTTP errors gracefully', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 503 });
    const res = await fetchCurrentWeatherForLocation(
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-05T17:00:00Z' },
      true,
      fetchMock as unknown as typeof fetch,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('fetch-failed');
    }
  });

  it('maps WMO codes to clear labels', () => {
    expect(describeWmoWeatherCode(0).conditionLabel).toBe('clear sky');
    expect(describeWmoWeatherCode(45).isLowVisibility).toBe(true);
    expect(describeWmoWeatherCode(95).isRainOrStorm).toBe(true);
  });
});

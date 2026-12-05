import type { MapLocationPoint } from '../store/tripStore';

export type WeatherLookupResult =
  | {
      ok: true;
      temperatureC: number;
      windKmh: number;
      precipitationMm: number;
      rainProbabilityNext3h: number | null;
      conditionLabel: string;
      safetyNote: string;
      fetchedAtIso: string;
    }
  | {
      ok: false;
      reason: 'offline' | 'no-location' | 'fetch-failed';
      message: string;
    };

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    precipitation?: number;
    rain?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  hourly?: {
    precipitation_probability?: number[];
  };
}

interface CacheEntry {
  key: string;
  timestampMs: number;
  result: Extract<WeatherLookupResult, { ok: true }>;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const WEATHER_TIMEOUT_MS = 5000;
let weatherCache: CacheEntry | null = null;

export function clearWeatherCache(): void {
  weatherCache = null;
}

export function describeWmoWeatherCode(code: number): {
  conditionLabel: string;
  isRainOrStorm: boolean;
  isLowVisibility: boolean;
} {
  if (code === 0) {
    return { conditionLabel: 'clear sky', isRainOrStorm: false, isLowVisibility: false };
  }
  if (code >= 1 && code <= 3) {
    return { conditionLabel: 'partly cloudy', isRainOrStorm: false, isLowVisibility: false };
  }
  if (code === 45 || code === 48) {
    return { conditionLabel: 'foggy', isRainOrStorm: false, isLowVisibility: true };
  }
  if (code >= 51 && code <= 67) {
    return { conditionLabel: 'rainy / drizzle', isRainOrStorm: true, isLowVisibility: false };
  }
  if (code >= 80 && code <= 82) {
    return { conditionLabel: 'rain showers', isRainOrStorm: true, isLowVisibility: false };
  }
  if (code >= 95) {
    return { conditionLabel: 'thunderstorm', isRainOrStorm: true, isLowVisibility: true };
  }
  return { conditionLabel: 'overcast', isRainOrStorm: false, isLowVisibility: false };
}

/**
 * Fetches live current weather & short-term rain probability from Open-Meteo using
 * actual GPS coordinates. Never fabricates weather when offline or GPS is absent.
 */
export async function fetchCurrentWeatherForLocation(
  location: MapLocationPoint | null,
  isOnline: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<WeatherLookupResult> {
  if (!isOnline) {
    return {
      ok: false,
      reason: 'offline',
      message:
        'Live weather and rain forecasts require an internet connection, and you are currently offline.',
    };
  }

  if (!location) {
    return {
      ok: false,
      reason: 'no-location',
      message:
        'I cannot check local weather without a current GPS location fix. Turn on location services or open the Live Map first.',
    };
  }

  const cacheKey = `${location.lat.toFixed(2)},${location.lon.toFixed(2)}`;
  if (
    weatherCache &&
    weatherCache.key === cacheKey &&
    Date.now() - weatherCache.timestampMs < CACHE_TTL_MS
  ) {
    return weatherCache.result;
  }

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(location.lat.toFixed(4))}` +
    `&longitude=${encodeURIComponent(location.lon.toFixed(4))}` +
    `&current=temperature_2m,precipitation,rain,weather_code,wind_speed_10m` +
    `&hourly=precipitation_probability&forecast_hours=3&timezone=auto`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEATHER_TIMEOUT_MS);

  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) {
      return {
        ok: false,
        reason: 'fetch-failed',
        message: 'Could not reach the weather service right now.',
      };
    }

    const data = (await response.json()) as OpenMeteoResponse;
    const current = data.current;
    if (!current || typeof current.temperature_2m !== 'number') {
      return {
        ok: false,
        reason: 'fetch-failed',
        message: 'Weather service returned incomplete data for your location.',
      };
    }

    const probs = data.hourly?.precipitation_probability ?? [];
    const maxRainProb =
      probs.length > 0 ? Math.max(...probs.filter((n) => typeof n === 'number')) : null;
    const code = typeof current.weather_code === 'number' ? current.weather_code : 3;
    const desc = describeWmoWeatherCode(code);
    const precipitationMm =
      typeof current.precipitation === 'number' ? current.precipitation : 0;
    const windKmh =
      typeof current.wind_speed_10m === 'number' ? Math.round(current.wind_speed_10m) : 0;

    let safetyNote = 'Conditions look normal for night travel—still keep an eye on lighting and traffic.';
    if (desc.isRainOrStorm || precipitationMm > 0 || (maxRainProb !== null && maxRainProb >= 50)) {
      safetyNote =
        'Expect wet roads and reduced visibility—prefer well-lit main roads and allow extra travel time.';
    } else if (desc.isLowVisibility) {
      safetyNote =
        'Low visibility due to fog—check that headlights are on and monitor your route closely.';
    }

    const okResult: Extract<WeatherLookupResult, { ok: true }> = {
      ok: true,
      temperatureC: Math.round(current.temperature_2m),
      windKmh,
      precipitationMm: Number(precipitationMm.toFixed(1)),
      rainProbabilityNext3h:
        maxRainProb !== null && Number.isFinite(maxRainProb) ? Math.round(maxRainProb) : null,
      conditionLabel: desc.conditionLabel,
      safetyNote,
      fetchedAtIso: new Date().toISOString(),
    };

    weatherCache = {
      key: cacheKey,
      timestampMs: Date.now(),
      result: okResult,
    };

    return okResult;
  } catch {
    return {
      ok: false,
      reason: 'fetch-failed',
      message:
        'Weather lookup timed out or failed. Stay cautious of road visibility if traveling at night.',
    };
  } finally {
    clearTimeout(timer);
  }
}

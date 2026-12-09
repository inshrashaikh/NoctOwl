/**
 * Initial supported geographical coverage: Chhatrapati Sambhajinagar (Aurangabad), Maharashtra, India.
 * Configurable bounds prevent silently fabricating safety intelligence for unsupported cities.
 */
export interface CoverageBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface CoverageStatus {
  supported: boolean;
  city: string;
  state: string;
  country: string;
  bounds: CoverageBounds;
  limitationNotice?: string;
}

export const CHHATRAPATI_SAMBHAJINAGAR_BOUNDS: CoverageBounds = {
  minLat: 19.65,
  maxLat: 20.15,
  minLon: 75.1,
  maxLon: 75.65,
};

export function isWithinSupportedCoverage(
  lat: number,
  lon: number,
  bounds: CoverageBounds = CHHATRAPATI_SAMBHAJINAGAR_BOUNDS,
): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= bounds.minLat &&
    lat <= bounds.maxLat &&
    lon >= bounds.minLon &&
    lon <= bounds.maxLon
  );
}

export function evaluateTripCoverage(
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number,
): CoverageStatus {
  const startOk = isWithinSupportedCoverage(startLat, startLon);
  const endOk = isWithinSupportedCoverage(endLat, endLon);
  const supported = startOk && endOk;

  return {
    supported,
    city: 'Chhatrapati Sambhajinagar (Aurangabad)',
    state: 'Maharashtra',
    country: 'India',
    bounds: CHHATRAPATI_SAMBHAJINAGAR_BOUNDS,
    ...(supported
      ? {}
      : {
          limitationNotice:
            'One or more coordinates fall outside the initial Chhatrapati Sambhajinagar coverage area; local safety intelligence is unavailable for out-of-coverage segments.',
        }),
  };
}

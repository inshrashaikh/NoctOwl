import type { SQLiteDatabase } from 'expo-sqlite';
import { apiClient } from './client';
import {
  buildIntelligenceQueryParams,
  countActiveFilters,
  DEFAULT_NIGHT_FILTERS,
  fetchNightIntelligenceInsights,
  fetchNightIntelligenceLayers,
  fetchSafeHavens,
  flagCommunityReport,
  heatmapCellsToGeoJson,
  lightingSegmentsToGeoJson,
  markersToGeoJson,
  NightMapFilters,
  searchNightMapPlaces,
  submitCommunityReport,
} from './nightIntelligence';
import {
  getDataStateBadge,
  getVerificationBadge,
} from '../components/nightMap/nightMapTheme';
import {
  cacheNightIntelligenceLocally,
  enqueue,
  getCachedNightIntelligenceLocally,
} from '../db/queue';
import { getMarkerColor, getNightMapStyle } from '../utils/nightMapStyle';

jest.mock('./client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../db/migrations', () => ({
  getDatabase: jest.fn(),
}));

describe('NightIntelligence Mobile Client & GeoJSON Utils', () => {
  it('serializes multi-select filter combinations and counts active filters accurately', () => {
    expect(countActiveFilters(DEFAULT_NIGHT_FILTERS)).toBe(0);

    const filters: NightMapFilters = {
      ...DEFAULT_NIGHT_FILTERS,
      timePreset: 'LAST_24H',
      timeOfDay: ['EVENING', 'LATE_NIGHT'],
      activityLevels: ['HIGH', 'CROWDED'],
      openNowOnly: true,
      incidentCategories: ['POOR_LIGHTING', 'ROAD_HAZARD'],
      infrastructureCategories: ['HOSPITAL', 'POLICE_STATION'],
      workforceContexts: ['DELIVERY_PARTNER', 'HEALTHCARE'],
      layers: ['SAFE_HAVEN_POINTS', 'COMMUNITY_REPORTS'],
    };

    expect(countActiveFilters(filters)).toBe(12);

    const params = buildIntelligenceQueryParams(
      { lat: 19.8762, lon: 75.3433, radiusMeters: 4000 },
      filters,
    );
    expect(params.lat).toBe('19.87620');
    expect(params.lon).toBe('75.34330');
    expect(params.timePreset).toBe('LAST_24H');
    expect(params.timeOfDay).toBe('EVENING,LATE_NIGHT');
    expect(params.activityLevels).toBe('HIGH,CROWDED');
    expect(params.openNowOnly).toBe('true');
    expect(params.incidentCategories).toBe('POOR_LIGHTING,ROAD_HAZARD');
    expect(params.infrastructureCategories).toBe('HOSPITAL,POLICE_STATION');
    expect(params.workforceContexts).toBe('DELIVERY_PARTNER,HEALTHCARE');
    expect(params.layers).toBe('SAFE_HAVEN_POINTS,COMMUNITY_REPORTS');
  });

  it('converts intelligence markers to GeoJSON with exact [lon, lat] coordinates and distinct colors', () => {
    const geojson = markersToGeoJson([
      {
        id: 'm1',
        name: 'MGM Hospital',
        category: 'HOSPITAL',
        layerType: 'EMERGENCY_FACILITIES',
        lat: 19.881234,
        lon: 75.351234,
        coordinatePrecision: 'EXACT_GPS',
        source: 'OpenStreetMap',
        license: 'ODbL-1.0',
        lastUpdatedAt: '2026-12-09T00:00:00Z',
        verificationStatus: 'VERIFIED',
        dataState: 'HISTORICAL',
        openingHours: '24/7',
        isOpenNow: true,
        isAssistancePartner: false,
        confidence: 0.78,
        coverageNote: 'Verified hospital',
      },
      {
        id: 'report:r1',
        name: 'POOR LIGHTING',
        category: 'POOR_LIGHTING',
        layerType: 'COMMUNITY_REPORTS',
        lat: 19.872,
        lon: 75.332,
        coordinatePrecision: 'EXACT_GPS',
        source: 'COMMUNITY_USER_REPORT',
        license: 'User Data',
        lastUpdatedAt: '2026-12-09T00:00:00Z',
        verificationStatus: 'UNVERIFIED',
        dataState: 'REPORTED',
        openingHours: null,
        isOpenNow: null,
        isAssistancePartner: false,
        confidence: 0.45,
        coverageNote: 'UNVERIFIED community report',
      },
    ]);

    expect(geojson.features).toHaveLength(2);
    expect(geojson.features[0].geometry).toEqual({
      type: 'Point',
      coordinates: [75.351234, 19.881234],
    });
    expect(geojson.features[0].properties?.color).toBe(
      getMarkerColor('HOSPITAL', 'EMERGENCY_FACILITIES'),
    );
    expect(geojson.features[1].properties?.verificationStatus).toBe(
      'UNVERIFIED',
    );
  });

  it('builds closed polygon grid cells for heatmaps and colored lighting segments', () => {
    const heat = heatmapCellsToGeoJson([
      {
        cellId: 'g:4417:16742',
        centerLat: 19.878,
        centerLon: 75.341,
        bounds: {
          minLat: 19.8765,
          maxLat: 19.881,
          minLon: 75.339,
          maxLon: 75.3435,
        },
        densityLevel: 'MEDIUM',
        crowdClassification: 'MODERATE',
        aggregatedCount: 12,
        distinctUsersBucket: '10+',
        intensity: 0.48,
        dataState: 'AGGREGATED',
        coordinatePrecision: 'GRID_CELL_500M',
        source: 'NoctOwl',
        lastUpdatedAt: '2026-12-09T00:00:00Z',
        note: 'Aggregated',
      },
    ]);
    expect(heat.features[0].geometry.type).toBe('Polygon');

    const lines = lightingSegmentsToGeoJson([
      {
        id: 's1',
        name: 'Beed Bypass',
        coordinates: [
          [75.31, 19.85],
          [75.33, 19.86],
        ],
        lighting: 'none',
        riskLevel: 4,
        nightRisk: true,
        source: 'Seed',
        dataState: 'ESTIMATED',
        verificationStatus: 'PARTIAL',
        coordinatePrecision: 'STREET_SEGMENT',
        lastUpdatedAt: '2026-12-09T00:00:00Z',
      },
    ]);
    expect(lines.features[0].properties?.color).toBe('#EF4444');
  });

  it('provides dark night MapLibre style and distinct epistemic badges', () => {
    const style = getNightMapStyle();
    expect(typeof style).toBe('object');
    if (typeof style === 'object') {
      expect(style.version).toBe(8);
      expect(style.layers[0].id).toBe('night-background');
    }
    expect(getDataStateBadge('UNAVAILABLE').label).toBe('UNAVAILABLE');
    expect(getDataStateBadge('AGGREGATED').label).toBe('AGGREGATED (k>=5)');
    expect(getVerificationBadge('UNVERIFIED').label).toBe('UNVERIFIED');
    expect(getVerificationBadge('VERIFIED').label).toBe('VERIFIED');
  });

  it('persists cached Night Intelligence snapshots and queues offline community reports', async () => {
    const store = new Map<string, string>();
    const insertedQueue: Array<{ type: string; payload: string }> = [];
    const mockDb = {
      runAsync: jest.fn(async (sql: string, params: unknown[]) => {
        if (sql.includes('cached_night_intelligence')) {
          store.set(String(params[0]), JSON.stringify({
            payload_json: String(params[1]),
            updated_at: String(params[2]),
          }));
        } else if (sql.includes('offline_queue')) {
          insertedQueue.push({
            type: String(params[1]),
            payload: String(params[2]),
          });
        }
      }),
      getFirstAsync: jest.fn(async (_sql: string, params: unknown[]) => {
        const raw = store.get(String(params[0]));
        return raw
          ? (JSON.parse(raw) as { payload_json: string; updated_at: string })
          : null;
      }),
    } as unknown as SQLiteDatabase;

    await cacheNightIntelligenceLocally(
      'night:19.88:75.34:LAST_7D',
      { markers: [{ id: 'm1' }] },
      mockDb,
    );
    const cached = await getCachedNightIntelligenceLocally<{
      markers: Array<{ id: string }>;
    }>('night:19.88:75.34:LAST_7D', mockDb);
    expect(cached?.data.markers[0].id).toBe('m1');
    expect(cached?.isStale).toBe(false);

    store.set(
      'stale',
      JSON.stringify({
        payload_json: JSON.stringify({ markers: [] }),
        updated_at: '2020-01-01T00:00:00.000Z',
      }),
    );
    const staleCached = await getCachedNightIntelligenceLocally('stale', mockDb);
    expect(staleCached?.isStale).toBe(true);

    const queuedId = await enqueue(
      'COMMUNITY_REPORT',
      {
        lat: 19.8762,
        lon: 75.3433,
        category: 'POOR_LIGHTING',
        description: 'Offline dark alley report',
        consentGranted: true,
      },
      '2026-12-09T20:00:00.000Z',
      mockDb,
    );
    expect(queuedId).toBeTruthy();
    expect(insertedQueue[0].type).toBe('COMMUNITY_REPORT');

    store.set('corrupt', JSON.stringify({ payload_json: '{bad-json', updated_at: 'now' }));
    expect(await getCachedNightIntelligenceLocally('corrupt', mockDb)).toBeNull();
    expect(await getCachedNightIntelligenceLocally('missing', mockDb)).toBeNull();
  });

  it('calls backend Night Intelligence endpoints with expected paths and params', async () => {
    (apiClient.get as jest.Mock).mockResolvedValue({ data: { ok: true } });
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { ok: true } });

    await fetchNightIntelligenceLayers(
      { lat: 19.8762, lon: 75.3433 },
      DEFAULT_NIGHT_FILTERS,
    );
    expect(apiClient.get).toHaveBeenCalledWith('/maps/intelligence/layers', {
      params: expect.objectContaining({ lat: '19.87620', lon: '75.34330' }),
    });

    await fetchSafeHavens({ lat: 19.8762, lon: 75.3433, openNowOnly: true });
    expect(apiClient.get).toHaveBeenCalledWith(
      '/maps/intelligence/safe-havens',
      expect.any(Object),
    );

    await searchNightMapPlaces('Kranti Chowk', { lat: 19.8762, lon: 75.3433 });
    expect(apiClient.get).toHaveBeenCalledWith('/maps/intelligence/search', {
      params: { q: 'Kranti Chowk', lat: '19.87620', lon: '75.34330' },
    });

    await fetchNightIntelligenceInsights(
      { lat: 19.8762, lon: 75.3433 },
      DEFAULT_NIGHT_FILTERS,
    );
    expect(apiClient.get).toHaveBeenCalledWith(
      '/maps/intelligence/insights',
      expect.any(Object),
    );

    await submitCommunityReport({
      lat: 19.8762,
      lon: 75.3433,
      category: 'ROAD_HAZARD',
      description: 'Blocked road near station',
      consentGranted: true,
    });
    expect(apiClient.post).toHaveBeenCalledWith(
      '/maps/intelligence/reports',
      expect.objectContaining({ consentGranted: true }),
    );

    await flagCommunityReport('rep-1', 'Duplicate spam');
    expect(apiClient.post).toHaveBeenCalledWith(
      '/maps/intelligence/reports/rep-1/flag',
      { reason: 'Duplicate spam' },
    );
  });
});

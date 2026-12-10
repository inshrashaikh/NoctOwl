import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import {
  CachedMapFeature,
  CoordinatePrecision,
  FacilityCategory,
  IntelligenceDataState,
  Prisma,
  VerificationStatus,
} from '@prisma/client';
import { firstValueFrom } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type {
  IntelligenceBoundingBox,
  MapSearchResultItem,
} from './night-intelligence.types';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const OVERPASS_TIMEOUT_MS = 8500;
const OVERPASS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const OVERPASS_FAILURE_COOLDOWN_MS = 3 * 60 * 1000;
const OVERPASS_RATE_LIMIT_KEY = 'osm:overpass:cooldown';
const NOMINATIM_CACHE_TTL_SECONDS = 24 * 60 * 60;
const BBOX_SNAP_DEG = 0.02;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface NominatimHit {
  place_id?: number;
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
}

export interface OsmSyncResult {
  features: CachedMapFeature[];
  cacheStatus: 'HIT' | 'FRESH' | 'STALE_FALLBACK' | 'UNAVAILABLE';
  lastSyncedAt: string | null;
}

@Injectable()
export class OsmIntelligenceService {
  private readonly logger = new Logger(OsmIntelligenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly http: HttpService,
  ) {}

  async getFeaturesInBbox(
    bbox: IntelligenceBoundingBox,
  ): Promise<OsmSyncResult> {
    const snapped = this.snapBbox(bbox);
    const bboxKey = this.formatBboxKey(snapped);
    const now = new Date();

    const cacheEntry = await this.prisma.overpassBboxCache.findUnique({
      where: { bboxKey },
    });

    if (cacheEntry && cacheEntry.expiresAt > now && cacheEntry.status === 'OK') {
      const features = await this.queryCachedFeatures(bbox, now);
      if (features.length > 0 || cacheEntry.featureCount > 0) {
        return {
          features,
          cacheStatus: 'HIT',
          lastSyncedAt: cacheEntry.fetchedAt.toISOString(),
        };
      }
    }

    if (
      cacheEntry &&
      cacheEntry.expiresAt > now &&
      cacheEntry.status === 'UNAVAILABLE'
    ) {
      const stale = await this.queryCachedFeatures(bbox);
      return {
        features: stale,
        cacheStatus: stale.length > 0 ? 'STALE_FALLBACK' : 'UNAVAILABLE',
        lastSyncedAt: cacheEntry.fetchedAt.toISOString(),
      };
    }

    // Respect rate limits via Redis cooldown key
    const inCooldown = await this.redis.get(OVERPASS_RATE_LIMIT_KEY);
    if (inCooldown) {
      const stale = await this.queryCachedFeatures(bbox);
      return {
        features: stale,
        cacheStatus: stale.length > 0 ? 'STALE_FALLBACK' : 'UNAVAILABLE',
        lastSyncedAt: cacheEntry?.fetchedAt.toISOString() ?? null,
      };
    }

    if (!cacheEntry) {
      const localExtract = await this.queryCachedFeatures(bbox, now);
      if (localExtract.length >= 3) {
        return {
          features: localExtract,
          cacheStatus: 'HIT',
          lastSyncedAt: localExtract[0].collectedAt.toISOString(),
        };
      }
    }

    await this.redis.set(OVERPASS_RATE_LIMIT_KEY, '1', 3);

    const fetched = await this.fetchOverpassElements(snapped);
    if (!fetched.ok) {
      await this.prisma.overpassBboxCache.upsert({
        where: { bboxKey },
        update: {
          status: 'UNAVAILABLE',
          errorMessage: fetched.error,
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + OVERPASS_FAILURE_COOLDOWN_MS),
        },
        create: {
          bboxKey,
          layerKey: 'ALL_NIGHT_INFRA',
          featureCount: 0,
          status: 'UNAVAILABLE',
          errorMessage: fetched.error,
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + OVERPASS_FAILURE_COOLDOWN_MS),
        },
      });
      const stale = await this.queryCachedFeatures(bbox);
      return {
        features: stale,
        cacheStatus: stale.length > 0 ? 'STALE_FALLBACK' : 'UNAVAILABLE',
        lastSyncedAt: cacheEntry?.fetchedAt.toISOString() ?? null,
      };
    }

    const expiresAt = new Date(now.getTime() + OVERPASS_CACHE_TTL_MS);
    let upsertedCount = 0;

    for (const el of fetched.elements) {
      const mapped = this.mapOverpassElement(el, now, expiresAt);
      if (!mapped) continue;

      const existing = await this.prisma.cachedMapFeature.findUnique({
        where: { externalId: mapped.externalId },
        select: { isAssistancePartner: true, partnerAgreementRef: true },
      });

      await this.prisma.cachedMapFeature.upsert({
        where: { externalId: mapped.externalId },
        update: {
          category: mapped.category,
          name: mapped.name,
          lat: mapped.lat,
          lon: mapped.lon,
          openingHours: mapped.openingHours,
          isOpen24x7: mapped.isOpen24x7,
          rawTags: mapped.rawTags as Prisma.InputJsonValue,
          collectedAt: now,
          expiresAt,
          // Preserve contracted partner flag if explicitly registered
          isAssistancePartner: existing?.isAssistancePartner ?? false,
          partnerAgreementRef: existing?.partnerAgreementRef ?? null,
        },
        create: mapped,
      });
      upsertedCount += 1;
    }

    if (upsertedCount === 0) {
      await this.prisma.overpassBboxCache.upsert({
        where: { bboxKey },
        update: {
          status: 'UNAVAILABLE',
          errorMessage: 'Overpass returned zero elements for bbox',
          featureCount: 0,
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + OVERPASS_FAILURE_COOLDOWN_MS),
        },
        create: {
          bboxKey,
          layerKey: 'ALL_NIGHT_INFRA',
          featureCount: 0,
          status: 'UNAVAILABLE',
          errorMessage: 'Overpass returned zero elements for bbox',
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + OVERPASS_FAILURE_COOLDOWN_MS),
        },
      });
      const stale = await this.queryCachedFeatures(bbox);
      return {
        features: stale,
        cacheStatus: stale.length > 0 ? 'STALE_FALLBACK' : 'UNAVAILABLE',
        lastSyncedAt: cacheEntry?.fetchedAt.toISOString() ?? null,
      };
    }

    await this.prisma.overpassBboxCache.upsert({
      where: { bboxKey },
      update: {
        status: 'OK',
        errorMessage: null,
        featureCount: upsertedCount,
        fetchedAt: now,
        expiresAt,
      },
      create: {
        bboxKey,
        layerKey: 'ALL_NIGHT_INFRA',
        featureCount: upsertedCount,
        status: 'OK',
        fetchedAt: now,
        expiresAt,
      },
    });

    const features = await this.queryCachedFeatures(bbox, now);
    return {
      features,
      cacheStatus: 'FRESH',
      lastSyncedAt: now.toISOString(),
    };
  }

  async searchPlaces(
    query: string,
    biasLat?: number,
    biasLon?: number,
  ): Promise<MapSearchResultItem[]> {
    const trimmed = query.trim();
    const results: MapSearchResultItem[] = [];

    // 1. Direct coordinate search: "19.8762, 75.3433" or "19.8762 75.3433"
    const coordMatch =
      /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(
        trimmed,
      );
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lon = Number(coordMatch[2]);
      if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        results.push({
          id: `coord:${lat.toFixed(6)},${lon.toFixed(6)}`,
          label: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          subtitle: 'Exact coordinates',
          kind: 'COORDINATE',
          lat,
          lon,
          source: 'Direct Coordinate Input',
          verificationStatus: VerificationStatus.VERIFIED,
          dataState: IntelligenceDataState.LIVE,
          coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        });
        return results;
      }
    }

    // 2. Local RiskZone and CachedMapFeature matches
    const [zones, localFeatures] = await Promise.all([
      this.prisma.riskZone.findMany({
        where: {
          active: true,
          name: { contains: trimmed, mode: 'insensitive' },
        },
        take: 4,
        select: {
          id: true,
          name: true,
          zoneType: true,
          centroidLat: true,
          centroidLon: true,
        },
      }),
      this.prisma.cachedMapFeature.findMany({
        where: {
          name: { contains: trimmed, mode: 'insensitive' },
        },
        take: 6,
      }),
    ]);

    for (const z of zones) {
      results.push({
        id: `zone:${z.id}`,
        label: z.name,
        subtitle: `NoctOwl ${z.zoneType.toLowerCase()} zone`,
        kind: 'RISK_ZONE',
        lat: z.centroidLat,
        lon: z.centroidLon,
        source: 'NoctOwl RiskZone Registry',
        verificationStatus: VerificationStatus.PARTIAL,
        dataState: IntelligenceDataState.HISTORICAL,
        coordinatePrecision: CoordinatePrecision.WARD_AGGREGATE,
      });
    }

    for (const f of localFeatures) {
      results.push({
        id: `poi:${f.id}`,
        label: f.name,
        subtitle: f.category.replace(/_/g, ' '),
        kind: 'LOCAL_POI',
        lat: f.lat,
        lon: f.lon,
        source: f.source,
        verificationStatus: f.verificationStatus,
        dataState: f.dataState,
        coordinatePrecision: f.coordinatePrecision,
      });
    }

    // 3. Cached Nominatim geocoding for city / locality / address
    const cacheKey = `osm:nominatim:${trimmed.toLowerCase()}`;
    const cachedRaw = await this.redis.get(cacheKey);
    let nominatimHits: NominatimHit[] = [];

    if (cachedRaw) {
      try {
        nominatimHits = JSON.parse(cachedRaw) as NominatimHit[];
      } catch {
        nominatimHits = [];
      }
    } else {
      nominatimHits = await this.queryNominatim(trimmed, biasLat, biasLon);
      if (nominatimHits.length > 0) {
        await this.redis.set(
          cacheKey,
          JSON.stringify(nominatimHits),
          NOMINATIM_CACHE_TTL_SECONDS,
        );
      }
    }

    for (const hit of nominatimHits) {
      const lat = Number(hit.lat);
      const lon = Number(hit.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      results.push({
        id: `nom:${hit.place_id ?? `${lat}_${lon}`}`,
        label: hit.display_name.split(',')[0]?.trim() || hit.display_name,
        subtitle: hit.display_name,
        kind: 'NOMINATIM',
        lat,
        lon,
        source: 'OpenStreetMap Nominatim',
        verificationStatus: VerificationStatus.VERIFIED,
        dataState: IntelligenceDataState.HISTORICAL,
        coordinatePrecision: CoordinatePrecision.EXACT_GPS,
      });
    }

    return results.slice(0, 12);
  }

  private async queryCachedFeatures(
    bbox: IntelligenceBoundingBox,
    now?: Date,
  ): Promise<CachedMapFeature[]> {
    return this.prisma.cachedMapFeature.findMany({
      where: {
        lat: { gte: bbox.minLat, lte: bbox.maxLat },
        lon: { gte: bbox.minLon, lte: bbox.maxLon },
        ...(now ? { expiresAt: { gt: now } } : {}),
      },
      orderBy: [{ isAssistancePartner: 'desc' }, { category: 'asc' }],
      take: 800,
    });
  }

  private snapBbox(bbox: IntelligenceBoundingBox): IntelligenceBoundingBox {
    return {
      minLat: Number(
        (Math.floor(bbox.minLat / BBOX_SNAP_DEG) * BBOX_SNAP_DEG).toFixed(4),
      ),
      maxLat: Number(
        (Math.ceil(bbox.maxLat / BBOX_SNAP_DEG) * BBOX_SNAP_DEG).toFixed(4),
      ),
      minLon: Number(
        (Math.floor(bbox.minLon / BBOX_SNAP_DEG) * BBOX_SNAP_DEG).toFixed(4),
      ),
      maxLon: Number(
        (Math.ceil(bbox.maxLon / BBOX_SNAP_DEG) * BBOX_SNAP_DEG).toFixed(4),
      ),
    };
  }

  private formatBboxKey(bbox: IntelligenceBoundingBox): string {
    return `${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}`;
  }

  private async fetchOverpassElements(
    bbox: IntelligenceBoundingBox,
  ): Promise<
    { ok: true; elements: OverpassElement[] } | { ok: false; error: string }
  > {
    const b = `${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}`;
    const query = [
      `[out:json][timeout:8];`,
      `(`,
      `  node["amenity"~"^(hospital|clinic|police|pharmacy|fuel|toilets)$"](${b});`,
      `  way["amenity"~"^(hospital|clinic|police|pharmacy|fuel|toilets)$"](${b});`,
      `  node["highway"~"^(bus_stop|street_lamp)$"](${b});`,
      `  node["railway"="station"](${b});`,
      `  node["public_transport"="platform"](${b});`,
      `  node["opening_hours"="24/7"](${b});`,
      `  way["highway"="construction"](${b});`,
      `);`,
      `out center 180;`,
    ].join('');

    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const response = await firstValueFrom(
          this.http.post<{ elements?: OverpassElement[] }>(
            endpoint,
            `data=${encodeURIComponent(query)}`,
            {
              timeout: OVERPASS_TIMEOUT_MS,
              headers: {
                Accept: 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'NoctOwl-NightIntelligence/1.0',
              },
            },
          ),
        );
        const elements = Array.isArray(response.data?.elements)
          ? response.data.elements
          : [];
        return { ok: true, elements };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Overpass error';
        this.logger.warn(`Overpass fetch failed (${endpoint}): ${msg}`);
      }
    }

    return { ok: false, error: 'All Overpass endpoints unreachable or timed out' };
  }

  private async queryNominatim(
    query: string,
    biasLat?: number,
    biasLon?: number,
  ): Promise<NominatimHit[]> {
    try {
      const params = new URLSearchParams({
        q: query,
        format: 'json',
        limit: '6',
        addressdetails: '1',
      });
      if (biasLat !== undefined && biasLon !== undefined) {
        params.set(
          'viewbox',
          `${biasLon - 0.35},${biasLat + 0.35},${biasLon + 0.35},${biasLat - 0.35}`,
        );
      }
      const response = await firstValueFrom(
        this.http.get<NominatimHit[]>(
          `https://nominatim.openstreetmap.org/search?${params.toString()}`,
          {
            timeout: 5000,
            headers: {
              Accept: 'application/json',
              'User-Agent': 'NoctOwl-NightIntelligence/1.0',
            },
          },
        ),
      );
      return Array.isArray(response.data) ? response.data : [];
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Nominatim error';
      this.logger.warn(`Nominatim search failed: ${msg}`);
      return [];
    }
  }

  private mapOverpassElement(
    el: OverpassElement,
    now: Date,
    expiresAt: Date,
  ): Prisma.CachedMapFeatureCreateInput | null {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') return null;

    const tags = el.tags ?? {};
    const category = this.classifyTags(tags);
    if (!category) return null;

    const openingHours = tags.opening_hours?.trim() || null;
    const isOpen24x7 =
      openingHours !== null ? openingHours === '24/7' : null;

    const fallbackName: Record<FacilityCategory, string> = {
      HOSPITAL: 'Hospital',
      CLINIC: 'Clinic',
      POLICE_STATION: 'Police Station',
      PHARMACY: 'Pharmacy',
      PETROL_PUMP: 'Petrol Pump',
      BUSINESS_24_7: '24/7 Establishment',
      BUS_STOP: 'Bus Stop',
      RAILWAY_STATION: 'Railway Station',
      PUBLIC_TOILET: 'Public Toilet',
      STREETLIGHT: 'OSM Streetlight',
      ROAD_HAZARD: 'Road Construction / Hazard',
      ASSISTANCE_PARTNER: 'Assistance Partner',
    };

    const name = tags.name?.trim() || fallbackName[category];

    return {
      externalId: `osm:${el.type}:${el.id}`,
      category,
      name,
      lat,
      lon,
      coordinatePrecision:
        el.type === 'node'
          ? CoordinatePrecision.EXACT_GPS
          : CoordinatePrecision.APPROXIMATE_JUNCTION,
      source: 'OpenStreetMap Contributors via Overpass API',
      license: 'ODbL-1.0',
      verificationStatus: VerificationStatus.VERIFIED,
      dataState: IntelligenceDataState.HISTORICAL,
      openingHours,
      isOpen24x7,
      isAssistancePartner: false,
      confidence: 0.78,
      limitations:
        openingHours === null
          ? 'Opening hours unverified in OpenStreetMap. Commercial POIs are not emergency assistance partners unless explicitly contracted.'
          : 'Community-mapped OpenStreetMap feature; opening hours reflect OSM tag at sync time.',
      rawTags: tags as Prisma.InputJsonValue,
      collectedAt: now,
      expiresAt,
    };
  }

  private classifyTags(tags: Record<string, string>): FacilityCategory | null {
    switch (tags.amenity) {
      case 'hospital':
        return FacilityCategory.HOSPITAL;
      case 'clinic':
        return FacilityCategory.CLINIC;
      case 'police':
        return FacilityCategory.POLICE_STATION;
      case 'pharmacy':
        return FacilityCategory.PHARMACY;
      case 'fuel':
        return FacilityCategory.PETROL_PUMP;
      case 'toilets':
        return FacilityCategory.PUBLIC_TOILET;
      default:
        break;
    }

    if (tags.highway === 'street_lamp') return FacilityCategory.STREETLIGHT;
    if (tags.highway === 'bus_stop' || tags.public_transport === 'platform') {
      return FacilityCategory.BUS_STOP;
    }
    if (tags.railway === 'station') return FacilityCategory.RAILWAY_STATION;
    if (tags.highway === 'construction') return FacilityCategory.ROAD_HAZARD;
    if (tags.opening_hours === '24/7') return FacilityCategory.BUSINESS_24_7;
    return null;
  }
}

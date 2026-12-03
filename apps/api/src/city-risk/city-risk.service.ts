import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DataSourceType,
  Prisma,
  RiskCategory,
  RiskDayType,
  RiskTimeBucket,
  RiskZoneType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface RiskZoneLookupParams {
  lat: number;
  lon: number;
  category?: RiskCategory;
  timeBucket?: RiskTimeBucket;
  dayType?: RiskDayType;
}

export interface CityMatch {
  id: string;
  slug: string;
  name: string;
  countryCode: string;
  timezone: string;
}

export interface RiskZoneMatch {
  id: string;
  cityId: string;
  slug: string;
  name: string;
  zoneType: RiskZoneType;
  centroidLat: number;
  centroidLon: number;
  areaSqKm: number | null;
  attributes: Prisma.JsonValue | null;
}

export interface RiskZoneScoreSummary {
  id: string;
  category: RiskCategory;
  timeBucket: RiskTimeBucket;
  dayType: RiskDayType;
  riskScore: number;
  incidentCount: number | null;
  severityIndex: number | null;
  confidence: number;
  features: Prisma.JsonValue | null;
  sourceVersion: string | null;
  effectiveFrom: Date;
  source: {
    code: string;
    name: string;
    sourceType: DataSourceType;
  };
}

export interface RiskZoneLookupResponse {
  matched: boolean;
  city: CityMatch | null;
  zone: RiskZoneMatch | null;
  scores: RiskZoneScoreSummary[];
}

interface RawSpatialZoneRow {
  zoneId: string;
  zoneSlug: string;
  zoneName: string;
  zoneType: RiskZoneType;
  centroidLat: number;
  centroidLon: number;
  areaSqKm: number | null;
  attributes: Prisma.JsonValue | null;
  cityId: string;
  citySlug: string;
  cityName: string;
  countryCode: string;
  timezone: string;
}

interface RawSpatialCityRow {
  id: string;
  slug: string;
  name: string;
  countryCode: string;
  timezone: string;
}

@Injectable()
export class CityRiskService {
  constructor(private readonly prisma: PrismaService) {}

  async lookupByCoordinates(
    params: RiskZoneLookupParams,
  ): Promise<RiskZoneLookupResponse> {
    this.assertValidCoordinates(params.lat, params.lon);

    const zoneRows = await this.prisma.$queryRaw<RawSpatialZoneRow[]>(
      Prisma.sql`
        SELECT
          rz."id" AS "zoneId",
          rz."slug" AS "zoneSlug",
          rz."name" AS "zoneName",
          rz."zoneType" AS "zoneType",
          rz."centroidLat" AS "centroidLat",
          rz."centroidLon" AS "centroidLon",
          rz."areaSqKm" AS "areaSqKm",
          rz."attributes" AS "attributes",
          c."id" AS "cityId",
          c."slug" AS "citySlug",
          c."name" AS "cityName",
          c."countryCode" AS "countryCode",
          c."timezone" AS "timezone"
        FROM "RiskZone" rz
        INNER JOIN "City" c ON c."id" = rz."cityId"
        WHERE rz."active" = true
          AND c."active" = true
          AND ST_Intersects(
            rz."boundary",
            ST_SetSRID(ST_MakePoint(${params.lon}, ${params.lat}), 4326)
          )
        ORDER BY rz."areaSqKm" ASC NULLS LAST, rz."createdAt" ASC
        LIMIT 1
      `,
    );

    const hit = zoneRows[0];
    if (!hit) {
      const cityRows = await this.prisma.$queryRaw<RawSpatialCityRow[]>(
        Prisma.sql`
          SELECT
            c."id",
            c."slug",
            c."name",
            c."countryCode",
            c."timezone"
          FROM "City" c
          WHERE c."active" = true
            AND c."boundary" IS NOT NULL
            AND ST_Intersects(
              c."boundary",
              ST_SetSRID(ST_MakePoint(${params.lon}, ${params.lat}), 4326)
            )
          ORDER BY c."createdAt" ASC
          LIMIT 1
        `,
      );

      const city = cityRows[0] ?? null;
      return {
        matched: false,
        city,
        zone: null,
        scores: [],
      };
    }

    const scoreRows = await this.prisma.riskZoneScore.findMany({
      where: {
        riskZoneId: hit.zoneId,
        isCurrent: true,
        ...(params.category ? { category: params.category } : {}),
        ...(params.timeBucket ? { timeBucket: params.timeBucket } : {}),
        ...(params.dayType ? { dayType: params.dayType } : {}),
      },
      select: {
        id: true,
        category: true,
        timeBucket: true,
        dayType: true,
        riskScore: true,
        incidentCount: true,
        severityIndex: true,
        confidence: true,
        features: true,
        sourceVersion: true,
        effectiveFrom: true,
        source: {
          select: {
            code: true,
            name: true,
            sourceType: true,
          },
        },
      },
      orderBy: [{ category: 'asc' }, { effectiveFrom: 'desc' }],
    });

    return {
      matched: true,
      city: {
        id: hit.cityId,
        slug: hit.citySlug,
        name: hit.cityName,
        countryCode: hit.countryCode,
        timezone: hit.timezone,
      },
      zone: {
        id: hit.zoneId,
        cityId: hit.cityId,
        slug: hit.zoneSlug,
        name: hit.zoneName,
        zoneType: hit.zoneType,
        centroidLat: hit.centroidLat,
        centroidLon: hit.centroidLon,
        areaSqKm: hit.areaSqKm,
        attributes: hit.attributes,
      },
      scores: scoreRows,
    };
  }

  private assertValidCoordinates(lat: number, lon: number): void {
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new BadRequestException(
        'Latitude must be a finite number between -90 and 90',
      );
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new BadRequestException(
        'Longitude must be a finite number between -180 and 180',
      );
    }
  }
}

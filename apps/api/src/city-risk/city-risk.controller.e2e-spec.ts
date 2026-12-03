import { INestApplication } from "@nestjs/common";
import {
  DataSourceType,
  RiskCategory,
  RiskDayType,
  RiskIngestionStatus,
  RiskTimeBucket,
  RiskZoneType,
} from "@prisma/client";
import * as crypto from "crypto";
import request from "supertest";
import { PrismaService } from "../../src/prisma/prisma.service";
import {
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from "../../test/utils/test-app";

describe("CityRiskController & PostGIS Database (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCityIds: string[] = [];
  const createdSourceIds: string[] = [];

  beforeAll(async () => {
    app = await getTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    for (const cityId of createdCityIds) {
      await prisma.city.deleteMany({ where: { id: cityId } });
    }
    for (const sourceId of createdSourceIds) {
      await prisma.riskDataSource.deleteMany({ where: { id: sourceId } });
    }
    await closeTestApp();
  });

  it("rejects GET /risk/zones/lookup without JWT (401) and invalid coordinates (400)", async () => {
    await request(app.getHttpServer())
      .get("/risk/zones/lookup?lat=12.9716&lon=77.5946")
      .expect(401);

    const user = await authenticateTestUser(app);

    await request(app.getHttpServer())
      .get("/risk/zones/lookup?lat=95&lon=77.5946")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get("/risk/zones/lookup?lat=12.9716&lon=200")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(400);
  });

  it("enforces JWT, coordinate validation, and INSUFFICIENT_DATA for GET /risk/city-assessment", async () => {
    await request(app.getHttpServer()).get("/risk/city-assessment").expect(401);

    const user = await authenticateTestUser(app);

    await request(app.getHttpServer())
      .get("/risk/city-assessment?lat=95&lon=75.3433")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get("/risk/city-assessment?lat=19.8762")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get("/risk/city-assessment?unknown=1")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(400);

    const cityRes = await request(app.getHttpServer())
      .get("/risk/city-assessment")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(200);

    expect(cityRes.body.status).toBe("PARTIAL");
    expect(cityRes.body.requested).toEqual({ scope: "city" });
    expect(cityRes.body.calculatedRisk).toEqual(
      expect.objectContaining({
        available: false,
        status: "INSUFFICIENT_DATA",
        score: null,
        level: null,
      }),
    );

    const locationRes = await request(app.getHttpServer())
      .get("/risk/city-assessment?lat=19.8762&lon=75.3433")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(200);

    expect(locationRes.body.status).toBe("INSUFFICIENT_DATA");
    expect(locationRes.body.requested).toEqual({
      lat: 19.8762,
      lon: 75.3433,
      scope: "location",
    });
    expect(locationRes.body.calculatedRisk).toEqual(
      expect.objectContaining({
        available: false,
        status: "INSUFFICIENT_DATA",
        score: null,
        level: null,
      }),
    );
  });

  it("performs PostGIS point-in-polygon lookups and enforces CHECK and current-snapshot uniqueness constraints", async () => {
    const user = await authenticateTestUser(app);
    const suffix = crypto.randomUUID().slice(0, 8);
    const cityId = crypto.randomUUID();
    const zoneId = crypto.randomUUID();

    // Isolated test geometry near (0.05, 0.05) so it never collides with real cities.
    // City covers [0.00..0.10, 0.00..0.10]; RiskZone covers [0.02..0.06, 0.02..0.06].
    await prisma.$executeRaw`
      INSERT INTO "City" ("id", "slug", "name", "countryCode", "timezone", "centerLat", "centerLon", "boundary", "active", "updatedAt")
      VALUES (
        ${cityId},
        ${`test-city-${suffix}`},
        ${"Test Metro"},
        ${"XX"},
        ${"UTC"},
        0.05,
        0.05,
        ST_Multi(ST_GeomFromText('POLYGON((0.00 0.00, 0.10 0.00, 0.10 0.10, 0.00 0.10, 0.00 0.00))', 4326)),
        true,
        NOW()
      )
    `;
    createdCityIds.push(cityId);

    await prisma.$executeRaw`
      INSERT INTO "RiskZone" ("id", "cityId", "slug", "name", "zoneType", "boundary", "centroidLat", "centroidLon", "areaSqKm", "active", "updatedAt")
      VALUES (
        ${zoneId},
        ${cityId},
        ${`test-zone-${suffix}`},
        ${"Test Locality"},
        ${RiskZoneType.LOCALITY}::"RiskZoneType",
        ST_Multi(ST_GeomFromText('POLYGON((0.02 0.02, 0.06 0.02, 0.06 0.06, 0.02 0.06, 0.02 0.02))', 4326)),
        0.04,
        0.04,
        19.7,
        true,
        NOW()
      )
    `;

    const source = await prisma.riskDataSource.create({
      data: {
        code: `test-source-${suffix}`,
        name: "Test Provenance Source",
        sourceType: DataSourceType.OFFICIAL_OPEN_DATA,
      },
    });
    createdSourceIds.push(source.id);

    const run = await prisma.riskIngestionRun.create({
      data: {
        sourceId: source.id,
        datasetVersion: "v1.0.0",
        status: RiskIngestionStatus.COMPLETED,
        recordsRead: 2,
        recordsUpserted: 2,
        recordsSkipped: 0,
        completedAt: new Date(),
      },
    });

    // Historical snapshot (isCurrent: false) + current snapshot (isCurrent: true)
    await prisma.riskZoneScore.create({
      data: {
        riskZoneId: zoneId,
        sourceId: source.id,
        ingestionRunId: run.id,
        category: RiskCategory.ACCIDENT,
        timeBucket: RiskTimeBucket.LATE_NIGHT,
        dayType: RiskDayType.ALL,
        riskScore: 0.31,
        confidence: 0.85,
        isCurrent: false,
        effectiveFrom: new Date("2025-01-01T00:00:00Z"),
        effectiveTo: new Date("2026-01-01T00:00:00Z"),
      },
    });

    await prisma.riskZoneScore.create({
      data: {
        riskZoneId: zoneId,
        sourceId: source.id,
        ingestionRunId: run.id,
        category: RiskCategory.ACCIDENT,
        timeBucket: RiskTimeBucket.LATE_NIGHT,
        dayType: RiskDayType.ALL,
        riskScore: 0.48,
        incidentCount: 12,
        confidence: 0.92,
        sourceVersion: "v1.0.0",
        isCurrent: true,
      },
    });

    // 1. Inside RiskZone -> returns matched=true, city, zone, and only isCurrent=true score
    const insideZoneRes = await request(app.getHttpServer())
      .get(
        "/risk/zones/lookup?lat=0.04&lon=0.04&category=ACCIDENT&timeBucket=LATE_NIGHT&dayType=ALL",
      )
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(200);

    expect(insideZoneRes.body.matched).toBe(true);
    expect(insideZoneRes.body.city.id).toBe(cityId);
    expect(insideZoneRes.body.zone.id).toBe(zoneId);
    expect(insideZoneRes.body.scores).toHaveLength(1);
    expect(insideZoneRes.body.scores[0].riskScore).toBe(0.48);
    expect(insideZoneRes.body.scores[0].source.code).toBe(
      `test-source-${suffix}`,
    );

    // 2. Inside City boundary but outside RiskZone -> returns matched=false, city populated, zone=null
    const insideCityOnlyRes = await request(app.getHttpServer())
      .get("/risk/zones/lookup?lat=0.08&lon=0.08")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(200);

    expect(insideCityOnlyRes.body).toEqual({
      matched: false,
      city: expect.objectContaining({
        id: cityId,
        slug: `test-city-${suffix}`,
      }),
      zone: null,
      scores: [],
    });

    // 3. Outside City boundary -> returns matched=false, city=null, zone=null
    const outsideRes = await request(app.getHttpServer())
      .get("/risk/zones/lookup?lat=-1.5&lon=-1.5")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .expect(200);

    expect(outsideRes.body).toEqual({
      matched: false,
      city: null,
      zone: null,
      scores: [],
    });

    // 4. Partial unique index rejects duplicate isCurrent=true snapshot
    await expect(
      prisma.riskZoneScore.create({
        data: {
          riskZoneId: zoneId,
          sourceId: source.id,
          category: RiskCategory.ACCIDENT,
          timeBucket: RiskTimeBucket.LATE_NIGHT,
          dayType: RiskDayType.ALL,
          riskScore: 0.55,
          isCurrent: true,
        },
      }),
    ).rejects.toThrow();

    // 5. CHECK constraint rejects riskScore outside 0..1
    await expect(
      prisma.riskZoneScore.create({
        data: {
          riskZoneId: zoneId,
          sourceId: source.id,
          category: RiskCategory.CRIME,
          timeBucket: RiskTimeBucket.LATE_NIGHT,
          dayType: RiskDayType.ALL,
          riskScore: 1.5,
          isCurrent: true,
        },
      }),
    ).rejects.toThrow();
  });
});

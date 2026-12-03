-- Ensure PostGIS is enabled before creating geometry columns
CREATE EXTENSION IF NOT EXISTS postgis;

-- CreateEnum
CREATE TYPE "DataSourceType" AS ENUM ('OFFICIAL_OPEN_DATA', 'OSM_DERIVED', 'COMMUNITY', 'SYNTHETIC_BASELINE');

-- CreateEnum
CREATE TYPE "RiskZoneType" AS ENUM ('LOCALITY', 'WARD', 'PRECINCT', 'GRID_CELL');

-- CreateEnum
CREATE TYPE "RiskCategory" AS ENUM ('OVERALL', 'CRIME', 'ACCIDENT', 'LIGHTING', 'INFRASTRUCTURE');

-- CreateEnum
CREATE TYPE "RiskTimeBucket" AS ENUM ('ALL_HOURS', 'DAY', 'EVENING', 'LATE_NIGHT');

-- CreateEnum
CREATE TYPE "RiskDayType" AS ENUM ('ALL', 'WEEKDAY', 'WEEKEND');

-- CreateEnum
CREATE TYPE "RiskIngestionStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "RiskDataSource" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sourceType" "DataSourceType" NOT NULL,
    "publisher" TEXT,
    "url" TEXT,
    "license" TEXT,
    "refreshCadence" TEXT,
    "lastIngestedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskDataSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskIngestionRun" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "datasetVersion" TEXT NOT NULL,
    "status" "RiskIngestionStatus" NOT NULL DEFAULT 'PENDING',
    "recordsRead" INTEGER NOT NULL DEFAULT 0,
    "recordsUpserted" INTEGER NOT NULL DEFAULT 0,
    "recordsSkipped" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "metadata" JSONB,

    CONSTRAINT "RiskIngestionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "City" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "region" TEXT,
    "timezone" TEXT NOT NULL,
    "centerLat" DOUBLE PRECISION NOT NULL,
    "centerLon" DOUBLE PRECISION NOT NULL,
    "boundary" geometry(MultiPolygon, 4326),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskZone" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zoneType" "RiskZoneType" NOT NULL DEFAULT 'LOCALITY',
    "boundary" geometry(MultiPolygon, 4326) NOT NULL,
    "centroidLat" DOUBLE PRECISION NOT NULL,
    "centroidLon" DOUBLE PRECISION NOT NULL,
    "areaSqKm" DOUBLE PRECISION,
    "attributes" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskZoneScore" (
    "id" TEXT NOT NULL,
    "riskZoneId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "ingestionRunId" TEXT,
    "category" "RiskCategory" NOT NULL,
    "timeBucket" "RiskTimeBucket" NOT NULL DEFAULT 'ALL_HOURS',
    "dayType" "RiskDayType" NOT NULL DEFAULT 'ALL',
    "riskScore" DOUBLE PRECISION NOT NULL,
    "incidentCount" INTEGER,
    "severityIndex" DOUBLE PRECISION,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "features" JSONB,
    "sourceVersion" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskZoneScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RiskDataSource_code_key" ON "RiskDataSource"("code");

-- CreateIndex
CREATE INDEX "RiskIngestionRun_sourceId_startedAt_idx" ON "RiskIngestionRun"("sourceId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "City_slug_key" ON "City"("slug");

-- CreateIndex
CREATE INDEX "City_active_idx" ON "City"("active");

-- CreateIndex
CREATE INDEX "RiskZone_cityId_active_idx" ON "RiskZone"("cityId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "RiskZone_cityId_slug_key" ON "RiskZone"("cityId", "slug");

-- CreateIndex
CREATE INDEX "RiskZoneScore_riskZoneId_isCurrent_category_timeBucket_dayT_idx" ON "RiskZoneScore"("riskZoneId", "isCurrent", "category", "timeBucket", "dayType");

-- CreateIndex
CREATE INDEX "RiskZoneScore_sourceId_effectiveFrom_idx" ON "RiskZoneScore"("sourceId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "RiskZoneScore_ingestionRunId_idx" ON "RiskZoneScore"("ingestionRunId");

-- AddForeignKey
ALTER TABLE "RiskIngestionRun" ADD CONSTRAINT "RiskIngestionRun_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "RiskDataSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskZone" ADD CONSTRAINT "RiskZone_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskZoneScore" ADD CONSTRAINT "RiskZoneScore_riskZoneId_fkey" FOREIGN KEY ("riskZoneId") REFERENCES "RiskZone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskZoneScore" ADD CONSTRAINT "RiskZoneScore_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "RiskDataSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiskZoneScore" ADD CONSTRAINT "RiskZoneScore_ingestionRunId_fkey" FOREIGN KEY ("ingestionRunId") REFERENCES "RiskIngestionRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Spatial GIST indexes for PostGIS point-in-polygon queries
CREATE INDEX "City_boundary_gist_idx" ON "City" USING GIST ("boundary");
CREATE INDEX "RiskZone_boundary_gist_idx" ON "RiskZone" USING GIST ("boundary");

-- Partial unique index preventing conflicting current score snapshots
CREATE UNIQUE INDEX "RiskZoneScore_current_unique_idx"
  ON "RiskZoneScore"("riskZoneId", "sourceId", "category", "timeBucket", "dayType")
  WHERE "isCurrent" = true;

-- Domain CHECK constraints
ALTER TABLE "RiskZoneScore"
  ADD CONSTRAINT "RiskZoneScore_riskScore_check" CHECK ("riskScore" >= 0.0 AND "riskScore" <= 1.0),
  ADD CONSTRAINT "RiskZoneScore_confidence_check" CHECK ("confidence" >= 0.0 AND "confidence" <= 1.0),
  ADD CONSTRAINT "RiskZoneScore_incidentCount_check" CHECK ("incidentCount" IS NULL OR "incidentCount" >= 0),
  ADD CONSTRAINT "RiskZoneScore_effectiveWindow_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");

ALTER TABLE "City"
  ADD CONSTRAINT "City_centerLat_check" CHECK ("centerLat" >= -90.0 AND "centerLat" <= 90.0),
  ADD CONSTRAINT "City_centerLon_check" CHECK ("centerLon" >= -180.0 AND "centerLon" <= 180.0);

ALTER TABLE "RiskZone"
  ADD CONSTRAINT "RiskZone_centroidLat_check" CHECK ("centroidLat" >= -90.0 AND "centroidLat" <= 90.0),
  ADD CONSTRAINT "RiskZone_centroidLon_check" CHECK ("centroidLon" >= -180.0 AND "centroidLon" <= 180.0),
  ADD CONSTRAINT "RiskZone_areaSqKm_check" CHECK ("areaSqKm" IS NULL OR "areaSqKm" >= 0.0);

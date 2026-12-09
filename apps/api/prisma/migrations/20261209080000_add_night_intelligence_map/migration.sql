-- CreateEnum
CREATE TYPE "ReportCategory" AS ENUM (
  'POOR_LIGHTING',
  'ROAD_HAZARD',
  'BROKEN_STREETLIGHT',
  'UNSAFE_INFRASTRUCTURE',
  'VEHICLE_BREAKDOWN',
  'NEAR_MISS',
  'EMERGENCY_FACILITY_UNAVAILABLE',
  'ROAD_ACCIDENT',
  'HARASSMENT',
  'THEFT_ROBBERY',
  'ROAD_OBSTRUCTION',
  'MEDICAL_EMERGENCY',
  'OTHER'
);

-- CreateEnum
CREATE TYPE "ReportModerationStatus" AS ENUM (
  'UNVERIFIED',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'DISPUTED'
);

-- CreateEnum
CREATE TYPE "ReportSeverity" AS ENUM (
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL'
);

-- CreateEnum
CREATE TYPE "IntelligenceDataState" AS ENUM (
  'LIVE',
  'AGGREGATED',
  'HISTORICAL',
  'REPORTED',
  'ESTIMATED',
  'UNAVAILABLE'
);

-- CreateEnum
CREATE TYPE "CoordinatePrecision" AS ENUM (
  'EXACT_GPS',
  'STREET_SEGMENT',
  'APPROXIMATE_JUNCTION',
  'GRID_CELL_500M',
  'WARD_AGGREGATE'
);

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM (
  'VERIFIED',
  'UNVERIFIED',
  'PARTIAL',
  'DISPUTED'
);

-- CreateEnum
CREATE TYPE "FacilityCategory" AS ENUM (
  'HOSPITAL',
  'CLINIC',
  'POLICE_STATION',
  'PHARMACY',
  'PETROL_PUMP',
  'BUSINESS_24_7',
  'BUS_STOP',
  'RAILWAY_STATION',
  'PUBLIC_TOILET',
  'STREETLIGHT',
  'ROAD_HAZARD',
  'ASSISTANCE_PARTNER'
);

-- CreateTable
CREATE TABLE "CommunityReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "ReportCategory" NOT NULL,
    "severity" "ReportSeverity" NOT NULL DEFAULT 'MEDIUM',
    "description" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "gridCellId" TEXT NOT NULL,
    "coordinatePrecision" "CoordinatePrecision" NOT NULL DEFAULT 'EXACT_GPS',
    "imageUrl" TEXT,
    "consentGranted" BOOLEAN NOT NULL,
    "consentVersion" TEXT NOT NULL DEFAULT '1.0',
    "moderationStatus" "ReportModerationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "moderatedById" TEXT,
    "moderatedAt" TIMESTAMP(3),
    "moderationNotes" TEXT,
    "duplicateOfId" TEXT,
    "confirmationCount" INTEGER NOT NULL DEFAULT 1,
    "flagCount" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'COMMUNITY_USER_REPORT',
    "dataState" "IntelligenceDataState" NOT NULL DEFAULT 'REPORTED',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CommunityReport_lat_check" CHECK ("lat" >= -90 AND "lat" <= 90),
    CONSTRAINT "CommunityReport_lon_check" CHECK ("lon" >= -180 AND "lon" <= 180)
);

-- CreateTable
CREATE TABLE "ReportAbuseFlag" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportAbuseFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CachedMapFeature" (
    "id" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "category" "FacilityCategory" NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "coordinatePrecision" "CoordinatePrecision" NOT NULL DEFAULT 'EXACT_GPS',
    "source" TEXT NOT NULL,
    "license" TEXT NOT NULL,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'VERIFIED',
    "dataState" "IntelligenceDataState" NOT NULL DEFAULT 'HISTORICAL',
    "openingHours" TEXT,
    "isOpen24x7" BOOLEAN,
    "isAssistancePartner" BOOLEAN NOT NULL DEFAULT false,
    "partnerAgreementRef" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.75,
    "limitations" TEXT,
    "rawTags" JSONB,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CachedMapFeature_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CachedMapFeature_lat_check" CHECK ("lat" >= -90 AND "lat" <= 90),
    CONSTRAINT "CachedMapFeature_lon_check" CHECK ("lon" >= -180 AND "lon" <= 180)
);

-- CreateTable
CREATE TABLE "OverpassBboxCache" (
    "id" TEXT NOT NULL,
    "bboxKey" TEXT NOT NULL,
    "layerKey" TEXT NOT NULL,
    "featureCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OverpassBboxCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataProvenanceRecord" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "license" TEXT NOT NULL,
    "usageRestrictions" TEXT NOT NULL,
    "verificationStatus" "VerificationStatus" NOT NULL,
    "dataState" "IntelligenceDataState" NOT NULL,
    "coordinatePrecision" "CoordinatePrecision" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "limitations" TEXT NOT NULL,
    "refreshPolicy" TEXT NOT NULL,
    "lastUpdatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataProvenanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommunityReport_category_moderationStatus_occurredAt_idx" ON "CommunityReport"("category", "moderationStatus", "occurredAt");
CREATE INDEX "CommunityReport_lat_lon_idx" ON "CommunityReport"("lat", "lon");
CREATE INDEX "CommunityReport_gridCellId_idx" ON "CommunityReport"("gridCellId");
CREATE INDEX "CommunityReport_userId_createdAt_idx" ON "CommunityReport"("userId", "createdAt");
CREATE INDEX "CommunityReport_expiresAt_idx" ON "CommunityReport"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReportAbuseFlag_reportId_reporterUserId_key" ON "ReportAbuseFlag"("reportId", "reporterUserId");

-- CreateIndex
CREATE UNIQUE INDEX "CachedMapFeature_externalId_key" ON "CachedMapFeature"("externalId");
CREATE INDEX "CachedMapFeature_category_lat_lon_idx" ON "CachedMapFeature"("category", "lat", "lon");
CREATE INDEX "CachedMapFeature_isAssistancePartner_idx" ON "CachedMapFeature"("isAssistancePartner");
CREATE INDEX "CachedMapFeature_expiresAt_idx" ON "CachedMapFeature"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OverpassBboxCache_bboxKey_key" ON "OverpassBboxCache"("bboxKey");

-- CreateIndex
CREATE UNIQUE INDEX "DataProvenanceRecord_code_key" ON "DataProvenanceRecord"("code");

-- AddForeignKey
ALTER TABLE "CommunityReport" ADD CONSTRAINT "CommunityReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportAbuseFlag" ADD CONSTRAINT "ReportAbuseFlag_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "CommunityReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportAbuseFlag" ADD CONSTRAINT "ReportAbuseFlag_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed initial DataProvenanceRecord entries
INSERT INTO "DataProvenanceRecord" (
  "id", "code", "name", "source", "license", "usageRestrictions",
  "verificationStatus", "dataState", "coordinatePrecision", "confidence",
  "limitations", "refreshPolicy", "active"
) VALUES
  (
    gen_random_uuid()::text,
    'osm_overpass_pois',
    'OpenStreetMap Night Infrastructure & Safe Havens',
    'OpenStreetMap Contributors via Overpass API',
    'ODbL-1.0',
    'Attribution required (© OpenStreetMap contributors); respect Overpass rate limits and cache bboxes.',
    'VERIFIED',
    'HISTORICAL',
    'EXACT_GPS',
    0.78,
    'Community-mapped POIs; opening hours are only available where explicitly tagged. Commercial POIs are not emergency assistance partners unless contracted.',
    '24h bbox cache TTL',
    true
  ),
  (
    gen_random_uuid()::text,
    'aurangabad_risk_segments',
    'Chhatrapati Sambhajinagar Risk Corridors & Lokmat Black Spots',
    'Lokmat Times Black Spot Reports & NoctOwl Baseline Corridor Seed',
    'Internal / Public News Reference',
    'Approximate junction/corridor geometry; do not treat as exact municipal survey.',
    'PARTIAL',
    'HISTORICAL',
    'APPROXIMATE_JUNCTION',
    0.62,
    'Black spots use 2-3 decimal junction coordinates; urban corridors carry baseline lighting tags (poor/none/good) without municipal pole-level GPS.',
    'Static baseline refreshed on seed updates',
    true
  ),
  (
    gen_random_uuid()::text,
    'noctowl_trip_activity_grid',
    'NoctOwl Aggregated Trip & Workforce Grid',
    'NoctOwl TripLocation & UserRole Telemetry',
    'Internal First-Party Consent-Gated',
    'Strict k-anonymity threshold (k >= 5 distinct users per 500m grid cell); zero individual locations exposed.',
    'VERIFIED',
    'AGGREGATED',
    'GRID_CELL_500M',
    0.70,
    'Represents NoctOwl platform trips only, not total city footfall. High activity does not imply safety and low activity does not imply danger.',
    'Real-time query with 5-minute window aggregation',
    true
  ),
  (
    gen_random_uuid()::text,
    'noctowl_community_reports',
    'NoctOwl Community Safety & Hazard Reports',
    'Authenticated NoctOwl Users (Consent-Gated)',
    'NoctOwl User-Contributed Safety Data',
    'Explicit user consent required; unverified reports labelled clearly; auto-expiry & abuse moderation enforced.',
    'UNVERIFIED',
    'REPORTED',
    'EXACT_GPS',
    0.55,
    'Self-reported observations; unverified unless confirmed by moderators or corroborated.',
    'Category-based expiry (24h to 30d)',
    true
  ),
  (
    gen_random_uuid()::text,
    'csmc_ward_crosswalk_and_live_footfall',
    'CSMC Ward Polygons, Streetlight GPS & Live Crowd Density',
    'CSMC Open Data Portal (D01-D47) & Census 2011',
    'GODL-India (with unresolved ward crosswalk WR-01..WR-10)',
    'No spatial join without verified ward crosswalk; no fabricated coordinates or crowd counts.',
    'UNVERIFIED',
    'UNAVAILABLE',
    'WARD_AGGREGATE',
    0.0,
    'Live municipal crowd/footfall counts, verified 2019/2025 ward crosswalk boundaries, and pole-level municipal streetlight coordinates are unavailable.',
    'Pending municipal GIS & crosswalk release',
    true
  )
ON CONFLICT ("code") DO NOTHING;

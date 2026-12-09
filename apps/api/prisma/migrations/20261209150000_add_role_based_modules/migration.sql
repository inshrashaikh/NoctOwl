-- AlterEnum
ALTER TYPE "EscalationTrigger" ADD VALUE IF NOT EXISTS 'WORKPLACE_DURESS';
ALTER TYPE "EscalationTrigger" ADD VALUE IF NOT EXISTS 'HEALTHCARE_BUDDY_MISSED_CHECKIN';
ALTER TYPE "EscalationTrigger" ADD VALUE IF NOT EXISTS 'COMMUTER_MISSED_ARRIVAL';

-- Clean up deprecated SECURITY_GUARD role from AppRoleCode cleanly
DELETE FROM "OccupationProfile" WHERE "roleCode" = 'SECURITY_GUARD';
DELETE FROM "UserRole" WHERE "roleId" IN (SELECT "id" FROM "RoleDefinition" WHERE "code" = 'SECURITY_GUARD');
DELETE FROM "RoleDefinition" WHERE "code" = 'SECURITY_GUARD';
UPDATE "User" SET "activeRoleCode" = 'GENERAL_COMMUTER' WHERE "activeRoleCode" = 'SECURITY_GUARD';

CREATE TYPE "AppRoleCode_new" AS ENUM (
    'DRIVER',
    'DELIVERY_PARTNER',
    'NURSE',
    'DOCTOR',
    'HOSPITAL_STAFF',
    'NIGHT_SHIFT_WORKER',
    'STUDENT',
    'GENERAL_COMMUTER',
    'PASSENGER',
    'GUARDIAN',
    'ADMIN'
);
ALTER TABLE "User" ALTER COLUMN "activeRoleCode" TYPE "AppRoleCode_new" USING ("activeRoleCode"::text::"AppRoleCode_new");
ALTER TABLE "RoleDefinition" ALTER COLUMN "code" TYPE "AppRoleCode_new" USING ("code"::text::"AppRoleCode_new");
ALTER TABLE "OccupationProfile" ALTER COLUMN "roleCode" TYPE "AppRoleCode_new" USING ("roleCode"::text::"AppRoleCode_new");
DROP TYPE "AppRoleCode";
ALTER TYPE "AppRoleCode_new" RENAME TO "AppRoleCode";

-- CreateEnum
CREATE TYPE "DriverShiftStatus" AS ENUM ('ACTIVE', 'ON_BREAK', 'ENDED');

-- CreateEnum
CREATE TYPE "DriverFatigueAction" AS ENUM ('CHECK_IN', 'BREAK_START', 'BREAK_END', 'SHIFT_END');

-- CreateEnum
CREATE TYPE "EscortRequestType" AS ENUM ('STAFF_ESCORT', 'BUDDY_WALK');

-- CreateEnum
CREATE TYPE "BuddyRequestStatus" AS ENUM ('OPEN', 'ASSIGNED', 'ACKNOWLEDGED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DuressAlertStatus" AS ENUM ('ACTIVE', 'ACKNOWLEDGED', 'ESCALATED', 'RESOLVED', 'FALSE_ALARM');

-- CreateEnum
CREATE TYPE "HealthcareBuddySessionStatus" AS ENUM ('ACTIVE', 'OVERDUE', 'ESCALATED', 'ENDED');

-- CreateEnum
CREATE TYPE "ConfidentialIncidentCategory" AS ENUM ('HARASSMENT', 'THREATS', 'ASSAULT', 'UNSAFE_SITUATION', 'STALKING_INTRUSION', 'WORKPLACE_RETALIATION', 'OTHER');

-- CreateEnum
CREATE TYPE "ConfidentialIncidentStatus" AS ENUM ('SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'ESCALATED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "EvidenceAttachmentType" AS ENUM ('PHOTO_REF', 'AUDIO_REF', 'DOCUMENT_REF', 'WITNESS_REF');

-- CreateEnum
CREATE TYPE "SavedPlaceCategory" AS ENUM ('HOME', 'WORK', 'CAMPUS', 'HOSPITAL', 'FAVORITE');

-- CreateEnum
CREATE TYPE "CollectiveTimeWindow" AS ENUM ('EVENING', 'LATE_NIGHT', 'EARLY_MORNING', 'DAYTIME');

-- CreateEnum
CREATE TYPE "TransitLegMode" AS ENUM ('WALK', 'BUS', 'TRAIN_METRO', 'AUTO_CAB', 'ESCORT_LAST_MILE');

-- CreateEnum
CREATE TYPE "TransitLegStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'DELAYED');

-- CreateEnum
CREATE TYPE "CommuterJourneyStatus" AS ENUM ('PLANNED', 'ACTIVE', 'ARRIVED', 'OVERDUE', 'ASSISTANCE_REQUESTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "DriverShiftSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "DriverShiftStatus" NOT NULL DEFAULT 'ACTIVE',
    "vehicleLabel" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastBreakStartedAt" TIMESTAMP(3),
    "lastBreakEndedAt" TIMESTAMP(3),
    "totalBreakMinutes" INTEGER NOT NULL DEFAULT 0,
    "recommendedRestAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverShiftSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverFatigueCheckIn" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" "DriverFatigueAction" NOT NULL,
    "fatigueScore" INTEGER NOT NULL,
    "symptoms" TEXT[],
    "advisory" TEXT NOT NULL,
    "notes" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientId" TEXT,

    CONSTRAINT "DriverFatigueCheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffBuddyRequest" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "accepterId" TEXT,
    "requestType" "EscortRequestType" NOT NULL DEFAULT 'STAFF_ESCORT',
    "workplaceName" TEXT NOT NULL,
    "originLabel" TEXT NOT NULL,
    "destinationLabel" TEXT NOT NULL,
    "meetupNote" TEXT,
    "departureWindowStart" TIMESTAMP(3) NOT NULL,
    "departureWindowEnd" TIMESTAMP(3) NOT NULL,
    "status" "BuddyRequestStatus" NOT NULL DEFAULT 'OPEN',
    "assignedAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffBuddyRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkplaceDuressAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workplaceName" TEXT NOT NULL,
    "locationLabel" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "locationUpdatedAt" TIMESTAMP(3),
    "silentMode" BOOLEAN NOT NULL DEFAULT true,
    "ackTimeoutSeconds" INTEGER NOT NULL DEFAULT 120,
    "ackDeadlineAt" TIMESTAMP(3) NOT NULL,
    "escalatedAt" TIMESTAMP(3),
    "notifiedResponderIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "clientId" TEXT,
    "status" "DuressAlertStatus" NOT NULL DEFAULT 'ACTIVE',
    "responderId" TEXT,
    "responderName" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkplaceDuressAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthcareBuddySession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workplaceName" TEXT NOT NULL,
    "shiftLabel" TEXT NOT NULL,
    "buddyContactName" TEXT,
    "buddyContactPhone" TEXT,
    "checkInIntervalMinutes" INTEGER NOT NULL DEFAULT 30,
    "graceMinutes" INTEGER NOT NULL DEFAULT 5,
    "status" "HealthcareBuddySessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextCheckInDueAt" TIMESTAMP(3) NOT NULL,
    "lastCheckInAt" TIMESTAMP(3),
    "missedCount" INTEGER NOT NULL DEFAULT 0,
    "escalatedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "clientLastCheckInId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthcareBuddySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfidentialIncidentReport" (
    "id" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "workplaceName" TEXT NOT NULL,
    "locationArea" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "category" "ConfidentialIncidentCategory" NOT NULL,
    "severity" "ReportSeverity" NOT NULL DEFAULT 'HIGH',
    "description" TEXT NOT NULL,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT true,
    "status" "ConfidentialIncidentStatus" NOT NULL DEFAULT 'SUBMITTED',
    "assignedReviewerId" TEXT,
    "escalatedToTarget" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfidentialIncidentReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfidentialReportAttachment" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "attachmentType" "EvidenceAttachmentType" NOT NULL,
    "label" TEXT NOT NULL,
    "referenceValue" TEXT NOT NULL,
    "sha256Checksum" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfidentialReportAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfidentialReportAuditLog" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfidentialReportAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommuterJourney" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "linkedTripId" TEXT,
    "title" TEXT NOT NULL,
    "originLabel" TEXT NOT NULL,
    "destinationLabel" TEXT NOT NULL,
    "rendezvousPoint" TEXT,
    "expectedArrivalAt" TIMESTAMP(3) NOT NULL,
    "checkInGraceMinutes" INTEGER NOT NULL DEFAULT 10,
    "status" "CommuterJourneyStatus" NOT NULL DEFAULT 'PLANNED',
    "arrivedAt" TIMESTAMP(3),
    "assistedAt" TIMESTAMP(3),
    "assistanceNote" TEXT,
    "clientConfirmId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommuterJourney_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommuterJourneyLeg" (
    "id" TEXT NOT NULL,
    "journeyId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "mode" "TransitLegMode" NOT NULL,
    "fromLabel" TEXT NOT NULL,
    "toLabel" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "notes" TEXT,
    "status" "TransitLegStatus" NOT NULL DEFAULT 'PENDING',
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "CommuterJourneyLeg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedPlace" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category" "SavedPlaceCategory" NOT NULL DEFAULT 'FAVORITE',
    "address" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedPlace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectiveSegmentMemory" (
    "id" TEXT NOT NULL,
    "segmentKey" TEXT NOT NULL,
    "segmentName" TEXT NOT NULL,
    "timeWindow" "CollectiveTimeWindow" NOT NULL,
    "centerLat" DOUBLE PRECISION NOT NULL,
    "centerLon" DOUBLE PRECISION NOT NULL,
    "distinctContributorsCount" INTEGER NOT NULL DEFAULT 0,
    "weightedEvidenceScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastContributedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollectiveSegmentMemory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectiveSegmentContributor" (
    "id" TEXT NOT NULL,
    "segmentMemoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastContributedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollectiveSegmentContributor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DriverShiftSession_userId_status_startedAt_idx" ON "DriverShiftSession"("userId", "status", "startedAt");
CREATE INDEX "DriverFatigueCheckIn_sessionId_recordedAt_idx" ON "DriverFatigueCheckIn"("sessionId", "recordedAt");
CREATE UNIQUE INDEX "DriverFatigueCheckIn_userId_clientId_key" ON "DriverFatigueCheckIn"("userId", "clientId");

CREATE INDEX "StaffBuddyRequest_status_requestType_workplaceName_departureWindowStart_idx" ON "StaffBuddyRequest"("status", "requestType", "workplaceName", "departureWindowStart");
CREATE INDEX "StaffBuddyRequest_requesterId_idx" ON "StaffBuddyRequest"("requesterId");

CREATE UNIQUE INDEX "WorkplaceDuressAlert_userId_clientId_key" ON "WorkplaceDuressAlert"("userId", "clientId");
CREATE INDEX "WorkplaceDuressAlert_status_workplaceName_createdAt_idx" ON "WorkplaceDuressAlert"("status", "workplaceName", "createdAt");
CREATE INDEX "WorkplaceDuressAlert_userId_createdAt_idx" ON "WorkplaceDuressAlert"("userId", "createdAt");

CREATE UNIQUE INDEX "HealthcareBuddySession_userId_clientLastCheckInId_key" ON "HealthcareBuddySession"("userId", "clientLastCheckInId");
CREATE INDEX "HealthcareBuddySession_userId_status_startedAt_idx" ON "HealthcareBuddySession"("userId", "status", "startedAt");

CREATE UNIQUE INDEX "ConfidentialIncidentReport_referenceCode_key" ON "ConfidentialIncidentReport"("referenceCode");
CREATE INDEX "ConfidentialIncidentReport_reporterId_createdAt_idx" ON "ConfidentialIncidentReport"("reporterId", "createdAt");
CREATE INDEX "ConfidentialIncidentReport_status_createdAt_idx" ON "ConfidentialIncidentReport"("status", "createdAt");

CREATE INDEX "ConfidentialReportAttachment_reportId_idx" ON "ConfidentialReportAttachment"("reportId");
CREATE INDEX "ConfidentialReportAuditLog_reportId_createdAt_idx" ON "ConfidentialReportAuditLog"("reportId", "createdAt");

CREATE INDEX "CommuterJourney_userId_status_expectedArrivalAt_idx" ON "CommuterJourney"("userId", "status", "expectedArrivalAt");
CREATE UNIQUE INDEX "CommuterJourney_userId_clientConfirmId_key" ON "CommuterJourney"("userId", "clientConfirmId");

CREATE INDEX "CommuterJourneyLeg_journeyId_orderIndex_idx" ON "CommuterJourneyLeg"("journeyId", "orderIndex");

CREATE INDEX "SavedPlace_userId_category_createdAt_idx" ON "SavedPlace"("userId", "category", "createdAt");

CREATE UNIQUE INDEX "CollectiveSegmentMemory_segmentKey_timeWindow_key" ON "CollectiveSegmentMemory"("segmentKey", "timeWindow");
CREATE INDEX "CollectiveSegmentMemory_timeWindow_expiresAt_idx" ON "CollectiveSegmentMemory"("timeWindow", "expiresAt");
CREATE INDEX "CollectiveSegmentMemory_centerLat_centerLon_idx" ON "CollectiveSegmentMemory"("centerLat", "centerLon");

CREATE UNIQUE INDEX "CollectiveSegmentContributor_segmentMemoryId_userId_key" ON "CollectiveSegmentContributor"("segmentMemoryId", "userId");
CREATE INDEX "CollectiveSegmentContributor_userId_idx" ON "CollectiveSegmentContributor"("userId");
CREATE INDEX "CollectiveSegmentContributor_expiresAt_idx" ON "CollectiveSegmentContributor"("expiresAt");

-- AddForeignKey
ALTER TABLE "DriverShiftSession" ADD CONSTRAINT "DriverShiftSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverFatigueCheckIn" ADD CONSTRAINT "DriverFatigueCheckIn_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "DriverShiftSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriverFatigueCheckIn" ADD CONSTRAINT "DriverFatigueCheckIn_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StaffBuddyRequest" ADD CONSTRAINT "StaffBuddyRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffBuddyRequest" ADD CONSTRAINT "StaffBuddyRequest_accepterId_fkey" FOREIGN KEY ("accepterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkplaceDuressAlert" ADD CONSTRAINT "WorkplaceDuressAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkplaceDuressAlert" ADD CONSTRAINT "WorkplaceDuressAlert_responderId_fkey" FOREIGN KEY ("responderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "HealthcareBuddySession" ADD CONSTRAINT "HealthcareBuddySession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ConfidentialIncidentReport" ADD CONSTRAINT "ConfidentialIncidentReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReportAttachment" ADD CONSTRAINT "ConfidentialReportAttachment_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ConfidentialIncidentReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReportAuditLog" ADD CONSTRAINT "ConfidentialReportAuditLog_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ConfidentialIncidentReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CommuterJourney" ADD CONSTRAINT "CommuterJourney_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommuterJourney" ADD CONSTRAINT "CommuterJourney_linkedTripId_fkey" FOREIGN KEY ("linkedTripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommuterJourneyLeg" ADD CONSTRAINT "CommuterJourneyLeg_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "CommuterJourney"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SavedPlace" ADD CONSTRAINT "SavedPlace_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CollectiveSegmentContributor" ADD CONSTRAINT "CollectiveSegmentContributor_segmentMemoryId_fkey" FOREIGN KEY ("segmentMemoryId") REFERENCES "CollectiveSegmentMemory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CollectiveSegmentContributor" ADD CONSTRAINT "CollectiveSegmentContributor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed Role Module Permissions (idempotent)
INSERT INTO "Permission" ("id", "code", "description") VALUES
  (gen_random_uuid()::text, 'role:driver', 'Access Driver Shift Guardian safety module'),
  (gen_random_uuid()::text, 'role:healthcare', 'Access Hospital Night Guardian safety module')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "RoleDefinition" r
JOIN "Permission" p ON (
  (r."code" IN ('DRIVER', 'DELIVERY_PARTNER', 'ADMIN') AND p."code" = 'role:driver') OR
  (r."code" IN ('NURSE', 'DOCTOR', 'HOSPITAL_STAFF', 'ADMIN') AND p."code" = 'role:healthcare')
)
ON CONFLICT DO NOTHING;

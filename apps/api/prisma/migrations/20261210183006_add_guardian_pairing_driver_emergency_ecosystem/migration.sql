-- CreateEnum
CREATE TYPE "VehicleCategory" AS ENUM ('CAR', 'MOTORCYCLE', 'AUTO_RICKSHAW', 'OTHER');

-- CreateEnum
CREATE TYPE "DriverSensitivityMode" AS ENUM ('STANDARD', 'CONSERVATIVE');

-- CreateEnum
CREATE TYPE "PairingRequestStatus" AS ENUM ('PENDING_CLAIM', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "EmergencyEventSource" AS ENUM ('ACCIDENT_SENSOR', 'ROUTE_DEVIATION', 'MANUAL_SOS', 'INACTIVITY');

-- CreateEnum
CREATE TYPE "EmergencyEventState" AS ENUM ('DETECTED', 'AWAITING_CONFIRMATION', 'CANCELLED', 'ESCALATED', 'NOTIFIED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "EmergencyDeliveryChannel" AS ENUM ('PUSH', 'SMS', 'CALL', 'WEBSOCKET');

-- AlterEnum
ALTER TYPE "EscalationTrigger" ADD VALUE 'ACCIDENT_DETECTED';

-- AlterTable
ALTER TABLE "DataProvenanceRecord" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "WorkplaceDuressAlert" ALTER COLUMN "notifiedResponderIds" DROP DEFAULT;

-- CreateTable
CREATE TABLE "DriverSafetyProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "vehicleCategory" "VehicleCategory" NOT NULL DEFAULT 'CAR',
    "accidentDetectionConsent" BOOLEAN NOT NULL DEFAULT false,
    "emergencyLocationConsent" BOOLEAN NOT NULL DEFAULT false,
    "routeDeviationConsent" BOOLEAN NOT NULL DEFAULT true,
    "confirmationCountdownSec" INTEGER NOT NULL DEFAULT 25,
    "sensitivityMode" "DriverSensitivityMode" NOT NULL DEFAULT 'STANDARD',
    "primaryGuardianContactId" TEXT,
    "consentGrantedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverSafetyProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuardianPairingRequest" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "guardianUserId" TEXT,
    "guardianContactId" TEXT,
    "codeHash" TEXT NOT NULL,
    "codePrefix" TEXT NOT NULL,
    "guardianLabel" TEXT,
    "relationship" TEXT,
    "status" "PairingRequestStatus" NOT NULL DEFAULT 'PENDING_CLAIM',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuardianPairingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tripId" TEXT,
    "source" "EmergencyEventSource" NOT NULL,
    "state" "EmergencyEventState" NOT NULL DEFAULT 'DETECTED',
    "dedupeKey" TEXT,
    "clientId" TEXT,
    "confidenceScore" DOUBLE PRECISION,
    "sensorSummary" JSONB,
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "accuracyMeters" DOUBLE PRECISION,
    "locationCapturedAt" TIMESTAMP(3),
    "confirmationDeadlineAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByUserId" TEXT,
    "escalatedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolutionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyNotificationDelivery" (
    "id" TEXT NOT NULL,
    "emergencyEventId" TEXT NOT NULL,
    "guardianContactId" TEXT,
    "emergencyContactId" TEXT,
    "guardianUserId" TEXT,
    "channel" "EmergencyDeliveryChannel" NOT NULL,
    "recipientName" TEXT,
    "targetMasked" TEXT,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "externalMessageId" TEXT,
    "failureReason" TEXT,
    "lastAttemptAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyNotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverSafetyProfile_userId_key" ON "DriverSafetyProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "GuardianPairingRequest_codeHash_key" ON "GuardianPairingRequest"("codeHash");

-- CreateIndex
CREATE INDEX "GuardianPairingRequest_ownerUserId_status_idx" ON "GuardianPairingRequest"("ownerUserId", "status");

-- CreateIndex
CREATE INDEX "GuardianPairingRequest_guardianUserId_status_idx" ON "GuardianPairingRequest"("guardianUserId", "status");

-- CreateIndex
CREATE INDEX "GuardianPairingRequest_expiresAt_idx" ON "GuardianPairingRequest"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmergencyEvent_dedupeKey_key" ON "EmergencyEvent"("dedupeKey");

-- CreateIndex
CREATE INDEX "EmergencyEvent_userId_state_createdAt_idx" ON "EmergencyEvent"("userId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "EmergencyEvent_tripId_createdAt_idx" ON "EmergencyEvent"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "EmergencyEvent_confirmationDeadlineAt_idx" ON "EmergencyEvent"("confirmationDeadlineAt");

-- CreateIndex
CREATE INDEX "EmergencyNotificationDelivery_emergencyEventId_channel_idx" ON "EmergencyNotificationDelivery"("emergencyEventId", "channel");

-- CreateIndex
CREATE INDEX "EmergencyNotificationDelivery_guardianUserId_createdAt_idx" ON "EmergencyNotificationDelivery"("guardianUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "DriverSafetyProfile" ADD CONSTRAINT "DriverSafetyProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianPairingRequest" ADD CONSTRAINT "GuardianPairingRequest_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianPairingRequest" ADD CONSTRAINT "GuardianPairingRequest_guardianUserId_fkey" FOREIGN KEY ("guardianUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyEvent" ADD CONSTRAINT "EmergencyEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyEvent" ADD CONSTRAINT "EmergencyEvent_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyNotificationDelivery" ADD CONSTRAINT "EmergencyNotificationDelivery_emergencyEventId_fkey" FOREIGN KEY ("emergencyEventId") REFERENCES "EmergencyEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "StaffBuddyRequest_status_requestType_workplaceName_departureWin" RENAME TO "StaffBuddyRequest_status_requestType_workplaceName_departur_idx";

-- CreateEnum
CREATE TYPE "AppRoleCode" AS ENUM ('DRIVER', 'DELIVERY_PARTNER', 'NURSE', 'DOCTOR', 'HOSPITAL_STAFF', 'SECURITY_GUARD', 'NIGHT_SHIFT_WORKER', 'STUDENT', 'GENERAL_COMMUTER', 'PASSENGER', 'GUARDIAN', 'ADMIN');

-- CreateEnum
CREATE TYPE "ShiftType" AS ENUM ('DAY', 'EVENING', 'NIGHT', 'ROTATIONAL');

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "GuardianInviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED');

-- AlterTable
ALTER TABLE "GuardianContact" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "guardianUserId" TEXT,
ADD COLUMN     "status" "GuardianInviteStatus" NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "activeRoleCode" "AppRoleCode",
ADD COLUMN     "onboardingCompletedAt" TIMESTAMP(3),
ADD COLUMN     "onboardingStatus" "OnboardingStatus" NOT NULL DEFAULT 'NOT_STARTED',
ADD COLUMN     "onboardingStep" TEXT,
ADD COLUMN     "routePreferences" JSONB;

-- CreateTable
CREATE TABLE "RoleDefinition" (
    "id" TEXT NOT NULL,
    "code" "AppRoleCode" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateTable
CREATE TABLE "UserRole" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OccupationProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleCode" "AppRoleCode" NOT NULL,
    "workplaceName" TEXT,
    "workplaceType" TEXT,
    "workLocation" TEXT,
    "shiftType" "ShiftType",
    "deliveryPlatform" TEXT,
    "workCategory" TEXT,
    "driverCategory" TEXT,
    "vehicleType" TEXT,
    "institution" TEXT,
    "travelPurpose" TEXT,
    "preferences" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OccupationProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserConsent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "consentType" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "UserConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "deviceName" TEXT,
    "pushToken" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripShare" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "guardianContactId" TEXT NOT NULL,
    "guardianUserId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoringConfig" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScoringConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoleDefinition_code_key" ON "RoleDefinition"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_code_key" ON "Permission"("code");

-- CreateIndex
CREATE INDEX "UserRole_userId_isActive_idx" ON "UserRole"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "UserRole_userId_roleId_key" ON "UserRole"("userId", "roleId");

-- CreateIndex
CREATE INDEX "OccupationProfile_userId_idx" ON "OccupationProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OccupationProfile_userId_roleCode_key" ON "OccupationProfile"("userId", "roleCode");

-- CreateIndex
CREATE INDEX "UserConsent_userId_idx" ON "UserConsent"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserConsent_userId_consentType_key" ON "UserConsent"("userId", "consentType");

-- CreateIndex
CREATE INDEX "UserDevice_userId_idx" ON "UserDevice"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_userId_pushToken_key" ON "UserDevice"("userId", "pushToken");

-- CreateIndex
CREATE INDEX "TripShare_guardianUserId_active_idx" ON "TripShare"("guardianUserId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "TripShare_tripId_guardianContactId_key" ON "TripShare"("tripId", "guardianContactId");

-- CreateIndex
CREATE UNIQUE INDEX "ScoringConfig_version_key" ON "ScoringConfig"("version");

-- CreateIndex
CREATE INDEX "GuardianContact_guardianUserId_status_idx" ON "GuardianContact"("guardianUserId", "status");

-- AddForeignKey
ALTER TABLE "GuardianContact" ADD CONSTRAINT "GuardianContact_guardianUserId_fkey" FOREIGN KEY ("guardianUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "RoleDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "RoleDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OccupationProfile" ADD CONSTRAINT "OccupationProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserConsent" ADD CONSTRAINT "UserConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDevice" ADD CONSTRAINT "UserDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripShare" ADD CONSTRAINT "TripShare_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripShare" ADD CONSTRAINT "TripShare_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripShare" ADD CONSTRAINT "TripShare_guardianContactId_fkey" FOREIGN KEY ("guardianContactId") REFERENCES "GuardianContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripShare" ADD CONSTRAINT "TripShare_guardianUserId_fkey" FOREIGN KEY ("guardianUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed RoleDefinitions (idempotent)
INSERT INTO "RoleDefinition" ("id", "code", "name", "description", "isAdmin") VALUES
  (gen_random_uuid()::text, 'DRIVER', 'Driver', 'Cab, auto, or commercial vehicle driver', false),
  (gen_random_uuid()::text, 'DELIVERY_PARTNER', 'Delivery Partner', 'Food, parcel, or last-mile delivery partner', false),
  (gen_random_uuid()::text, 'NURSE', 'Nurse', 'Hospital or clinic nursing staff', false),
  (gen_random_uuid()::text, 'DOCTOR', 'Doctor', 'Physician or medical practitioner', false),
  (gen_random_uuid()::text, 'HOSPITAL_STAFF', 'Hospital Staff', 'Healthcare support and clinical staff', false),
  (gen_random_uuid()::text, 'SECURITY_GUARD', 'Security Guard', 'Night watchman or security personnel', false),
  (gen_random_uuid()::text, 'NIGHT_SHIFT_WORKER', 'Night-Shift Worker', 'Late-hour industrial, retail, or office worker', false),
  (gen_random_uuid()::text, 'STUDENT', 'Student', 'College or coaching student', false),
  (gen_random_uuid()::text, 'GENERAL_COMMUTER', 'General Commuter', 'Everyday night or evening traveler', false),
  (gen_random_uuid()::text, 'PASSENGER', 'Passenger', 'Ride passenger using shared or public transit', false),
  (gen_random_uuid()::text, 'GUARDIAN', 'Guardian', 'Trusted contact monitoring shared trips', false),
  (gen_random_uuid()::text, 'ADMIN', 'Administrator', 'System and safety operations administrator', true)
ON CONFLICT ("code") DO NOTHING;

-- Seed Permissions (idempotent)
INSERT INTO "Permission" ("id", "code", "description") VALUES
  (gen_random_uuid()::text, 'navigation:use', 'Use route planning, alternatives, and turn-by-turn navigation'),
  (gen_random_uuid()::text, 'trips:own', 'Create, view, update, and end own trips'),
  (gen_random_uuid()::text, 'sos:trigger', 'Trigger emergency SOS and guardian escalation'),
  (gen_random_uuid()::text, 'patterns:read', 'View personal journey pattern insights with consent'),
  (gen_random_uuid()::text, 'driver:tools', 'Access driver-specific journey context'),
  (gen_random_uuid()::text, 'delivery:tools', 'Access delivery-partner-specific journey context'),
  (gen_random_uuid()::text, 'guardian:view_shared', 'View trips explicitly shared by protected users'),
  (gen_random_uuid()::text, 'admin:users:read', 'View user directory and profiles'),
  (gen_random_uuid()::text, 'admin:users:write', 'Update user roles and activation state'),
  (gen_random_uuid()::text, 'admin:trips:read', 'View all trips in operations dashboard'),
  (gen_random_uuid()::text, 'admin:trips:write', 'Force-end active trips in operations dashboard'),
  (gen_random_uuid()::text, 'admin:analytics:read', 'View platform analytics and export reports')
ON CONFLICT ("code") DO NOTHING;

-- Grant common permissions to all non-admin roles
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "RoleDefinition" r
CROSS JOIN "Permission" p
WHERE r."code" <> 'ADMIN'
  AND p."code" IN ('navigation:use', 'trips:own', 'sos:trigger', 'patterns:read')
ON CONFLICT DO NOTHING;

-- Role-specific permissions
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "RoleDefinition" r
JOIN "Permission" p ON (
  (r."code" = 'DRIVER' AND p."code" = 'driver:tools') OR
  (r."code" = 'DELIVERY_PARTNER' AND p."code" = 'delivery:tools') OR
  (r."code" = 'GUARDIAN' AND p."code" = 'guardian:view_shared')
)
ON CONFLICT DO NOTHING;

-- Grant all permissions to ADMIN role
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "RoleDefinition" r
CROSS JOIN "Permission" p
WHERE r."code" = 'ADMIN'
ON CONFLICT DO NOTHING;

-- Safe non-destructive backfill for existing users who already set a profession
UPDATE "User"
SET
  "onboardingStatus" = 'COMPLETED',
  "onboardingCompletedAt" = COALESCE("onboardingCompletedAt", "updatedAt"),
  "activeRoleCode" = CASE "profession"
    WHEN 'DELIVERY' THEN 'DELIVERY_PARTNER'::"AppRoleCode"
    WHEN 'NURSE' THEN 'NURSE'::"AppRoleCode"
    WHEN 'STUDENT' THEN 'STUDENT'::"AppRoleCode"
    ELSE 'GENERAL_COMMUTER'::"AppRoleCode"
  END
WHERE "profession" IS NOT NULL AND "onboardingStatus" = 'NOT_STARTED';

-- Backfill UserRole for users who already completed profession onboarding
INSERT INTO "UserRole" ("id", "userId", "roleId", "isActive", "verified")
SELECT gen_random_uuid()::text, u."id", r."id", true, false
FROM "User" u
JOIN "RoleDefinition" r ON r."code" = u."activeRoleCode"
WHERE u."activeRoleCode" IS NOT NULL
ON CONFLICT ("userId", "roleId") DO NOTHING;

-- Backfill ADMIN UserRole ONLY for users who already hold Role = ADMIN
INSERT INTO "UserRole" ("id", "userId", "roleId", "isActive", "verified")
SELECT gen_random_uuid()::text, u."id", r."id", true, true
FROM "User" u
JOIN "RoleDefinition" r ON r."code" = 'ADMIN'
WHERE u."role" = 'ADMIN'
ON CONFLICT ("userId", "roleId") DO NOTHING;

-- Seed initial versioned ScoringConfig for Chhatrapati Sambhajinagar
INSERT INTO "ScoringConfig" ("id", "version", "name", "weights", "active")
VALUES (
  gen_random_uuid()::text,
  'v1.0.0',
  'Chhatrapati Sambhajinagar Configurable Night Safety Baseline',
  '{"accidentRisk":0.28,"verifiedHazard":0.20,"lightingDeficiency":0.16,"isolationEstimate":0.14,"pedestrianAccess":0.06,"publicVisibility":0.10,"congestionPenalty":0.03,"emergencyAccessBonus":0.08,"userHarshPenalty":0.05}'::jsonb,
  true
)
ON CONFLICT ("version") DO NOTHING;

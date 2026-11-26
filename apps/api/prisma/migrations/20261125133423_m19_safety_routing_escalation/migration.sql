-- CreateEnum
CREATE TYPE "Profession" AS ENUM ('DELIVERY', 'NURSE', 'WOMEN_SAFETY', 'STUDENT', 'GENERAL');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY');

-- CreateEnum
CREATE TYPE "EscalationTrigger" AS ENUM ('SOS', 'ROUTE_DEVIATION', 'INACTIVITY', 'GEOFENCE_EXIT');

-- CreateEnum
CREATE TYPE "EscalationTarget" AS ENUM ('PUSH', 'SMS', 'CALL');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "escalationConfig" JSONB,
ADD COLUMN     "gender" "Gender",
ADD COLUMN     "homeLat" DOUBLE PRECISION,
ADD COLUMN     "homeLon" DOUBLE PRECISION,
ADD COLUMN     "profession" "Profession";

-- CreateTable
CREATE TABLE "GuardianContact" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "relation" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuardianContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscalationEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tripId" TEXT,
    "triggerType" "EscalationTrigger" NOT NULL,
    "targetType" "EscalationTarget" NOT NULL,
    "targetPhone" TEXT,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "EscalationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AurangabadRiskSegment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "geometry" JSONB NOT NULL,
    "riskLevel" INTEGER NOT NULL,
    "nightRisk" BOOLEAN NOT NULL DEFAULT false,
    "accidentCount" INTEGER NOT NULL DEFAULT 0,
    "lighting" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AurangabadRiskSegment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GuardianContact_userId_phone_key" ON "GuardianContact"("userId", "phone");

-- AddForeignKey
ALTER TABLE "GuardianContact" ADD CONSTRAINT "GuardianContact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationEvent" ADD CONSTRAINT "EscalationEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

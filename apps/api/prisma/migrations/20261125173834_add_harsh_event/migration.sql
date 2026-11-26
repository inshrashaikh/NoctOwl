-- CreateEnum
CREATE TYPE "HarshEventType" AS ENUM ('HARSH_BRAKE', 'HARSH_ACCEL', 'HARSH_CORNER');

-- CreateTable
CREATE TABLE "HarshEvent" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "type" "HarshEventType" NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HarshEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HarshEvent_tripId_timestamp_idx" ON "HarshEvent"("tripId", "timestamp");

-- AddForeignKey
ALTER TABLE "HarshEvent" ADD CONSTRAINT "HarshEvent_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

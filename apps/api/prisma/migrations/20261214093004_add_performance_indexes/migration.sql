-- DropIndex
DROP INDEX "City_boundary_gist_idx";

-- DropIndex
DROP INDEX "RiskZone_boundary_gist_idx";

-- CreateIndex
CREATE INDEX "CachedMapFeature_lat_lon_expiresAt_idx" ON "CachedMapFeature"("lat", "lon", "expiresAt");

-- CreateIndex
CREATE INDEX "EscalationEvent_externalId_idx" ON "EscalationEvent"("externalId");

-- CreateIndex
CREATE INDEX "EscalationEvent_userId_tripId_targetType_status_idx" ON "EscalationEvent"("userId", "tripId", "targetType", "status");

-- CreateIndex
CREATE INDEX "HarshEvent_timestamp_idx" ON "HarshEvent"("timestamp");

-- CreateIndex
CREATE INDEX "OverpassBboxCache_expiresAt_idx" ON "OverpassBboxCache"("expiresAt");

-- CreateIndex
CREATE INDEX "TripLocation_timestamp_idx" ON "TripLocation"("timestamp");

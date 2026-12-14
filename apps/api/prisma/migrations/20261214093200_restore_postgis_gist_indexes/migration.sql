-- Restore PostGIS spatial GiST indexes declared outside Prisma schema DSL
CREATE INDEX IF NOT EXISTS "City_boundary_gist_idx" ON "City" USING GIST ("boundary");
CREATE INDEX IF NOT EXISTS "RiskZone_boundary_gist_idx" ON "RiskZone" USING GIST ("boundary");

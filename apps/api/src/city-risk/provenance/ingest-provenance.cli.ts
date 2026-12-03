/**
 * Local-development only CLI for CSMC provenance registration.
 *
 * This is intentionally NOT exposed through any controller/HTTP route.
 * It runs the existing ProvenanceIngestionService against the local
 * development database and prints the ingestion summary.
 *
 * Usage (from apps/api):
 *   npm run build
 *   node dist/city-risk/provenance/ingest-provenance.cli.js
 *   node dist/city-risk/provenance/ingest-provenance.cli.js --dry-run
 */
import { ConfigService } from "@nestjs/config";
import { config as loadEnv } from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { PrismaService } from "../../prisma/prisma.service";
import { ProvenanceIngestionService } from "./provenance-ingestion.service";

function findRepoRoot(): string {
  const starts = [process.cwd(), __dirname];
  for (const start of starts) {
    let current = path.resolve(start);
    for (let i = 0; i < 8; i++) {
      if (
        fs.existsSync(
          path.join(current, "data/processed/chhatrapati-sambhajinagar"),
        ) &&
        fs.existsSync(path.join(current, "apps/api/prisma/schema.prisma"))
      ) {
        return current;
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error("Unable to locate NoctOwl repository root");
}

function describeDatabase(databaseUrl: string | undefined): string {
  if (!databaseUrl) return "DATABASE_URL is not set";
  try {
    const url = new URL(databaseUrl);
    return `host=${url.hostname} port=${url.port || "default"} database=${url.pathname.replace(/^\//, "")}`;
  } catch {
    return "DATABASE_URL could not be parsed";
  }
}

async function main(): Promise<void> {
  const repoRoot = findRepoRoot();
  const envPath = path.join(repoRoot, ".env");
  if (fs.existsSync(envPath)) {
    loadEnv({ path: envPath, override: false, quiet: true });
  }
  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = "development";
  }

  const config = new ConfigService({
    ...process.env,
    REPO_ROOT: repoRoot,
  });
  const databaseUrl = config.get<string>("DATABASE_URL");
  const nodeEnv = config.get<string>("NODE_ENV");
  const dryRun =
    process.argv.includes("--dry-run") ||
    process.env.PROVENANCE_DRY_RUN === "true";

  console.log(`NODE_ENV=${nodeEnv ?? "<unset>"}`);
  console.log(`DATABASE=${describeDatabase(databaseUrl)}`);
  console.log(`REPO_ROOT=${repoRoot}`);
  console.log(`MODE=${dryRun ? "dry-run" : "live"}`);

  const prisma = new PrismaService(config);
  const service = new ProvenanceIngestionService(prisma, config);

  try {
    await prisma.$connect();
    const summary = await service.ingestAll({ dryRun });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.totals.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.onModuleDestroy();
  }
}

void main().catch((error: unknown) => {
  console.error(
    `Provenance ingestion CLI failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});

import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { RiskIngestionStatus } from "@prisma/client";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { PrismaService } from "../../prisma/prisma.service";
import { CSMC_PROCESSED_DATASETS } from "./csmc-processed-datasets.registry";
import { ProvenanceIngestionService } from "./provenance-ingestion.service";

describe("ProvenanceIngestionService", () => {
  const repoRoot = path.resolve(__dirname, "../../../../..");
  let prisma: any;
  let config: any;

  function makePrisma() {
    const tx = {
      riskIngestionRun: {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockImplementation(({ where, data }: any) => ({
          id: where.id,
          ...data,
        })),
      },
      riskDataSource: {
        update: jest.fn().mockImplementation(({ where, data }: any) => ({
          id: where.id,
          ...data,
        })),
      },
    };
    return {
      riskDataSource: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(({ where, create }: any) => ({
          id: "source-1",
          code: where.code ?? create.code,
        })),
        update: jest.fn(),
      },
      riskIngestionRun: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }: any) => ({
          id: "run-1",
          ...data,
        })),
        update: jest.fn().mockImplementation(({ where, data }: any) => ({
          id: where.id,
          ...data,
        })),
      },
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(tx)),
      __tx: tx,
    };
  }

  async function createService(overrides?: Record<string, string>) {
    config = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DATABASE_URL: "postgresql://user:pass@localhost:5432/noctowl",
          NODE_ENV: "test",
          REPO_ROOT: repoRoot,
          ...(overrides ?? {}),
        };
        return values[key];
      }),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ProvenanceIngestionService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    return moduleRef.get(ProvenanceIngestionService);
  }

  beforeEach(() => {
    prisma = makePrisma();
  });

  it("has 13 deterministic processed datasets with required guardrails", () => {
    expect(CSMC_PROCESSED_DATASETS).toHaveLength(13);
    for (const ds of CSMC_PROCESSED_DATASETS) {
      expect(ds.code).toMatch(/^[a-z0-9_]+$/);
      expect(ds.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(ds.expectedRowCount).toBeGreaterThan(0);
      expect(ds.expectedHeaders.length).toBeGreaterThan(0);
      expect(["USE", "USE_WITH_CAVEAT", "EXCLUDE"]).toContain(ds.usePolicy);
    }
    expect(
      CSMC_PROCESSED_DATASETS.find((d) => d.code.includes("d47"))?.usePolicy,
    ).toBe("EXCLUDE");
  });

  it("dry-run validates and reports COMPLETED for a valid dataset without DB writes", async () => {
    const service = await createService();
    const result = await service.ingestDataset(
      "csmc_d01_city_profile_2019_v1",
      {
        dryRun: true,
      },
    );

    expect(result.status).toBe("COMPLETED");
    expect(result.validation.ok).toBe(true);
    expect(result.recordsUpserted).toBe(1);
    expect(prisma.riskDataSource.upsert).not.toHaveBeenCalled();
    expect(prisma.riskIngestionRun.create).not.toHaveBeenCalled();
  });

  it("skips when COMPLETED provenance run exists for same source+datasetVersion+runType", async () => {
    prisma.riskDataSource.findUnique.mockResolvedValue({ id: "source-1" });
    prisma.riskIngestionRun.findFirst.mockResolvedValue({
      id: "run-existing",
      metadata: { runType: "PROVENANCE_REGISTRATION" },
    });
    const service = await createService();

    const result = await service.ingestDataset("csmc_d01_city_profile_2019_v1");

    expect(result.status).toBe("SKIPPED");
    expect(result.ingestionRunId).toBe("run-existing");
    expect(prisma.riskIngestionRun.create).not.toHaveBeenCalled();
  });

  it("registers provenance with RUNNING then COMPLETED lifecycle and source upsert in transaction", async () => {
    const service = await createService();
    const result = await service.ingestDataset("csmc_d01_city_profile_2019_v1");

    expect(result.status).toBe("COMPLETED");
    expect(result.recordsUpserted).toBe(1);
    expect(prisma.riskDataSource.upsert).toHaveBeenCalled();
    expect(prisma.riskIngestionRun.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: RiskIngestionStatus.RUNNING,
        }),
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.__tx.riskDataSource.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            scoringEligible: false,
            spatialEligible: false,
            ingestionMode: "PROVENANCE_ONLY",
          }),
        }),
      }),
    );
    expect(prisma.__tx.riskIngestionRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: RiskIngestionStatus.COMPLETED,
          recordsUpserted: 1,
          errorMessage: null,
        }),
      }),
    );
  });

  it("records FAILED run on validation failure (hash mismatch) without marking COMPLETED", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "noctowl-prov-"));
    try {
      const ds = CSMC_PROCESSED_DATASETS.find(
        (d) => d.code === "csmc_d01_city_profile_2019_v1",
      )!;
      const target = path.join(tmp, ds.processedPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.mkdirSync(path.join(tmp, "apps/api/prisma"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "apps/api/prisma/schema.prisma"), "x");
      fs.copyFileSync(path.join(repoRoot, ds.processedPath), target);
      fs.appendFileSync(target, "tampered\n");

      const service = await createService({ REPO_ROOT: tmp });
      const result = await service.ingestDataset(ds.code);

      expect(result.status).toBe("FAILED");
      expect(result.validation.ok).toBe(false);
      expect(result.validation.errors.join(" ")).toMatch(/SHA-256 mismatch/);
      expect(prisma.riskIngestionRun.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: RiskIngestionStatus.FAILED,
          }),
        }),
      );
      expect(prisma.__tx.riskIngestionRun.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: RiskIngestionStatus.COMPLETED,
          }),
        }),
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fails validation on header mismatch", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "noctowl-prov-"));
    try {
      const ds = CSMC_PROCESSED_DATASETS.find(
        (d) => d.code === "csmc_d35_intersections_2019_v1",
      )!;
      const target = path.join(tmp, ds.processedPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.mkdirSync(path.join(tmp, "apps/api/prisma"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "apps/api/prisma/schema.prisma"), "x");
      const original = fs.readFileSync(
        path.join(repoRoot, ds.processedPath),
        "utf8",
      );
      fs.writeFileSync(target, original.replace("city_name", "city"), "utf8");

      const service = await createService({ REPO_ROOT: tmp });
      const result = await service.ingestDataset(ds.code, { dryRun: true });

      expect(result.status).toBe("FAILED");
      expect(result.validation.errors.join(" ")).toMatch(
        /Header mismatch|SHA-256 mismatch/,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("refuses non-local DATABASE_URL by default", async () => {
    const service = await createService({
      DATABASE_URL: "postgresql://user:pass@prod.example.com:5432/noctowl",
    });
    await expect(
      service.ingestDataset("csmc_d01_city_profile_2019_v1", { dryRun: true }),
    ).rejects.toThrow(/local dev\/test/i);
  });

  it("refuses NODE_ENV=production", async () => {
    const service = await createService({ NODE_ENV: "production" });
    await expect(
      service.ingestDataset("csmc_d01_city_profile_2019_v1", { dryRun: true }),
    ).rejects.toThrow(/production/i);
  });

  it("dry-run ingestAll covers all 13 datasets", async () => {
    const service = await createService();
    const summary = await service.ingestAll({ dryRun: true });
    expect(summary.totals.datasets).toBe(13);
    expect(summary.totals.completed).toBe(13);
    expect(summary.totals.failed).toBe(0);
    expect(summary.results.every((r) => r.validation.ok)).toBe(true);
  });
});

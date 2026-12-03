import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, RiskIngestionStatus } from "@prisma/client";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { PrismaService } from "../../prisma/prisma.service";
import {
  CSMC_PROCESSED_DATASETS,
  CSMC_PROVENANCE_RUN_TYPE,
  CSMC_PROVENANCE_SCOPE,
} from "./csmc-processed-datasets.registry";
import {
  CsmcProcessedDataset,
  PROVENANCE_RUN_STATUS,
  PROVENANCE_SOURCE_TYPE,
  ProvenanceIngestionResult,
  ProvenanceIngestionSummary,
  ProvenanceValidationResult,
  RiskDataSourceProvenanceMetadata,
  RiskIngestionRunMetadata,
} from "./provenance-ingestion.types";

interface PreflightResult {
  validation: ProvenanceValidationResult;
  datasetVersion: string;
  rowCount: number;
  headers: string[];
  firstRow: Record<string, string> | null;
}

@Injectable()
export class ProvenanceIngestionService {
  private readonly logger = new Logger(ProvenanceIngestionService.name);
  private readonly repoRoot: string;
  private readonly allowNonLocalDb: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.repoRoot = this.resolveRepoRoot();
    this.allowNonLocalDb =
      this.configService.get<string>("ALLOW_NON_LOCAL_PROVENANCE_INGESTION") ===
      "true";
  }

  async ingestAll(options?: {
    dryRun?: boolean;
  }): Promise<ProvenanceIngestionSummary> {
    this.assertSafeDatabaseEnvironment();
    const startedAt = new Date().toISOString();
    const results: ProvenanceIngestionResult[] = [];

    for (const dataset of CSMC_PROCESSED_DATASETS) {
      results.push(await this.ingestDataset(dataset.code, options));
    }

    const finishedAt = new Date().toISOString();
    return {
      runType: CSMC_PROVENANCE_RUN_TYPE,
      startedAt,
      finishedAt,
      results,
      totals: {
        datasets: results.length,
        completed: results.filter((r) => r.status === "COMPLETED").length,
        skipped: results.filter((r) => r.status === "SKIPPED").length,
        failed: results.filter((r) => r.status === "FAILED").length,
        sourcesUpserted: results.reduce((sum, r) => sum + r.recordsUpserted, 0),
      },
    };
  }

  async ingestDataset(
    code: string,
    options?: { dryRun?: boolean },
  ): Promise<ProvenanceIngestionResult> {
    this.assertSafeDatabaseEnvironment();
    const dataset = CSMC_PROCESSED_DATASETS.find((d) => d.code === code);
    if (!dataset) {
      throw new Error(`Unknown CSMC processed dataset code: ${code}`);
    }

    const dryRun = options?.dryRun === true;
    const preflight = this.preflight(dataset);
    const datasetVersion = preflight.datasetVersion;

    if (!preflight.validation.ok) {
      if (dryRun) {
        return {
          sourceCode: dataset.code,
          datasetVersion,
          runType: CSMC_PROVENANCE_RUN_TYPE,
          status: "FAILED",
          recordsRead: preflight.rowCount,
          recordsUpserted: 0,
          recordsSkipped: preflight.rowCount,
          validation: preflight.validation,
          message: `Dry run: validation failed for ${dataset.code}`,
        };
      }
      return this.recordValidationFailure(dataset, preflight);
    }

    const existingSource = await this.prisma.riskDataSource.findUnique({
      where: { code: dataset.code },
      select: { id: true },
    });

    if (existingSource) {
      const existingCompleted = await this.prisma.riskIngestionRun.findFirst({
        where: {
          sourceId: existingSource.id,
          datasetVersion,
          status: RiskIngestionStatus.COMPLETED,
        },
        orderBy: { startedAt: "desc" },
        select: { id: true, metadata: true },
      });

      if (this.isMatchingProvenanceRun(existingCompleted?.metadata)) {
        return {
          sourceCode: dataset.code,
          datasetVersion,
          runType: CSMC_PROVENANCE_RUN_TYPE,
          status: "SKIPPED",
          sourceId: existingSource.id,
          ingestionRunId: existingCompleted?.id,
          recordsRead: preflight.rowCount,
          recordsUpserted: 0,
          recordsSkipped: preflight.rowCount,
          validation: preflight.validation,
          message: `Skipped: COMPLETED provenance run already exists for ${dataset.code}@${datasetVersion}`,
        };
      }
    }

    if (dryRun) {
      return {
        sourceCode: dataset.code,
        datasetVersion,
        runType: CSMC_PROVENANCE_RUN_TYPE,
        status: "COMPLETED",
        sourceId: existingSource?.id,
        recordsRead: preflight.rowCount,
        recordsUpserted: 1,
        recordsSkipped: preflight.rowCount,
        validation: preflight.validation,
        message: `Dry run: would register provenance for ${dataset.code}@${datasetVersion}`,
      };
    }

    return this.registerWithRun(dataset, preflight);
  }

  private async registerWithRun(
    dataset: CsmcProcessedDataset,
    preflight: PreflightResult,
  ): Promise<ProvenanceIngestionResult> {
    const datasetVersion = preflight.datasetVersion;
    const runMetadata = this.buildRunMetadata(dataset, preflight);

    const source = await this.upsertSourceShell(dataset, preflight, null);

    const startedRun = await this.prisma.riskIngestionRun.create({
      data: {
        sourceId: source.id,
        datasetVersion,
        status: RiskIngestionStatus.RUNNING,
        recordsRead: preflight.rowCount,
        recordsUpserted: 0,
        recordsSkipped: preflight.rowCount,
        metadata: runMetadata as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const duplicateCompleted = await tx.riskIngestionRun.findFirst({
          where: {
            sourceId: source.id,
            datasetVersion,
            status: RiskIngestionStatus.COMPLETED,
            id: { not: startedRun.id },
          },
          select: { id: true, metadata: true },
        });

        if (this.isMatchingProvenanceRun(duplicateCompleted?.metadata)) {
          await tx.riskIngestionRun.update({
            where: { id: startedRun.id },
            data: {
              status: RiskIngestionStatus.FAILED,
              completedAt: new Date(),
              errorMessage:
                "Duplicate COMPLETED provenance run detected during transaction; refusing to overwrite.",
              recordsUpserted: 0,
              metadata: {
                ...runMetadata,
                duplicateCompletedRunId: duplicateCompleted?.id,
              } as unknown as Prisma.InputJsonValue,
            },
          });
          return {
            status: "SKIPPED" as const,
            ingestionRunId: duplicateCompleted?.id,
            recordsUpserted: 0,
            message: `Skipped: duplicate COMPLETED provenance run detected for ${dataset.code}@${datasetVersion}`,
          };
        }

        const sourceMeta = this.buildSourceMetadata(dataset, preflight);
        await tx.riskDataSource.update({
          where: { id: source.id },
          data: {
            name: dataset.name,
            sourceType: PROVENANCE_SOURCE_TYPE,
            publisher: this.inferPublisher(dataset),
            url: this.inferUrl(dataset),
            license: this.inferLicense(dataset),
            refreshCadence: "STATIC_PROCESSED_SNAPSHOT",
            lastIngestedAt: new Date(),
            metadata: sourceMeta as unknown as Prisma.InputJsonValue,
            active: true,
          },
        });

        await tx.riskIngestionRun.update({
          where: { id: startedRun.id },
          data: {
            status: RiskIngestionStatus.COMPLETED,
            completedAt: new Date(),
            recordsRead: preflight.rowCount,
            recordsUpserted: 1,
            recordsSkipped: preflight.rowCount,
            errorMessage: null,
            metadata: {
              ...runMetadata,
              completedAt: new Date().toISOString(),
            } as unknown as Prisma.InputJsonValue,
          },
        });

        return {
          status: "COMPLETED" as const,
          ingestionRunId: startedRun.id,
          recordsUpserted: 1,
          message: `Registered provenance for ${dataset.code}@${datasetVersion}`,
        };
      });

      return {
        sourceCode: dataset.code,
        datasetVersion,
        runType: CSMC_PROVENANCE_RUN_TYPE,
        status: result.status,
        sourceId: source.id,
        ingestionRunId: result.ingestionRunId,
        recordsRead: preflight.rowCount,
        recordsUpserted: result.recordsUpserted,
        recordsSkipped: preflight.rowCount,
        validation: preflight.validation,
        message: result.message,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Provenance ingestion failed for ${dataset.code}@${datasetVersion}: ${message}`,
      );
      await this.markRunFailed(startedRun.id, runMetadata, message);
      return {
        sourceCode: dataset.code,
        datasetVersion,
        runType: CSMC_PROVENANCE_RUN_TYPE,
        status: "FAILED",
        sourceId: source.id,
        ingestionRunId: startedRun.id,
        recordsRead: preflight.rowCount,
        recordsUpserted: 0,
        recordsSkipped: preflight.rowCount,
        validation: preflight.validation,
        message: `Failed: ${message}`,
      };
    }
  }

  private async recordValidationFailure(
    dataset: CsmcProcessedDataset,
    preflight: PreflightResult,
  ): Promise<ProvenanceIngestionResult> {
    const datasetVersion = preflight.datasetVersion;
    const runMetadata = this.buildRunMetadata(dataset, preflight);

    try {
      const source = await this.upsertSourceShell(dataset, preflight, null);
      const run = await this.prisma.riskIngestionRun.create({
        data: {
          sourceId: source.id,
          datasetVersion,
          status: RiskIngestionStatus.FAILED,
          completedAt: new Date(),
          recordsRead: preflight.rowCount,
          recordsUpserted: 0,
          recordsSkipped: preflight.rowCount,
          errorMessage: preflight.validation.errors.join("; ").slice(0, 1000),
          metadata: runMetadata as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      return {
        sourceCode: dataset.code,
        datasetVersion,
        runType: CSMC_PROVENANCE_RUN_TYPE,
        status: "FAILED",
        sourceId: source.id,
        ingestionRunId: run.id,
        recordsRead: preflight.rowCount,
        recordsUpserted: 0,
        recordsSkipped: preflight.rowCount,
        validation: preflight.validation,
        message: `Validation failed: ${preflight.validation.errors[0] ?? "unknown error"}`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Failed to record validation failure for ${dataset.code}: ${message}`,
      );
      return {
        sourceCode: dataset.code,
        datasetVersion,
        runType: CSMC_PROVENANCE_RUN_TYPE,
        status: "FAILED",
        recordsRead: preflight.rowCount,
        recordsUpserted: 0,
        recordsSkipped: preflight.rowCount,
        validation: {
          ...preflight.validation,
          errors: [
            ...preflight.validation.errors,
            `Audit record failure: ${message}`,
          ],
        },
        message: `Validation failed and audit record could not be written: ${message}`,
      };
    }
  }

  private async upsertSourceShell(
    dataset: CsmcProcessedDataset,
    preflight: PreflightResult,
    lastIngestedAt: Date | null,
  ) {
    const metadata = this.buildSourceMetadata(dataset, preflight);
    return this.prisma.riskDataSource.upsert({
      where: { code: dataset.code },
      update: {
        name: dataset.name,
        sourceType: PROVENANCE_SOURCE_TYPE,
        publisher: this.inferPublisher(dataset),
        url: this.inferUrl(dataset),
        license: this.inferLicense(dataset),
        refreshCadence: "STATIC_PROCESSED_SNAPSHOT",
        lastIngestedAt: lastIngestedAt ?? undefined,
        metadata: metadata as unknown as Prisma.InputJsonValue,
        active: true,
      },
      create: {
        code: dataset.code,
        name: dataset.name,
        sourceType: PROVENANCE_SOURCE_TYPE,
        publisher: this.inferPublisher(dataset),
        url: this.inferUrl(dataset),
        license: this.inferLicense(dataset),
        refreshCadence: "STATIC_PROCESSED_SNAPSHOT",
        lastIngestedAt,
        metadata: metadata as unknown as Prisma.InputJsonValue,
        active: true,
      },
      select: { id: true, code: true },
    });
  }

  private async markRunFailed(
    runId: string,
    runMetadata: RiskIngestionRunMetadata,
    errorMessage: string,
  ): Promise<void> {
    try {
      await this.prisma.riskIngestionRun.update({
        where: { id: runId },
        data: {
          status: RiskIngestionStatus.FAILED,
          completedAt: new Date(),
          errorMessage: errorMessage.slice(0, 1000),
          recordsUpserted: 0,
          metadata: {
            ...runMetadata,
            failureAt: new Date().toISOString(),
          } as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      this.logger.error(
        `CRITICAL: failed to mark ingestion run ${runId} as FAILED: ${String(err)}`,
      );
    }
  }

  private preflight(dataset: CsmcProcessedDataset): PreflightResult {
    const filePath = path.resolve(this.repoRoot, dataset.processedPath);
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!fs.existsSync(filePath)) {
      errors.push(`Missing processed file: ${dataset.processedPath}`);
      return {
        validation: {
          ok: false,
          errors,
          warnings,
          filePath: dataset.processedPath,
        },
        datasetVersion: dataset.sha256,
        rowCount: 0,
        headers: [],
        firstRow: null,
      };
    }

    const content = fs.readFileSync(filePath);
    const actualSha256 = crypto
      .createHash("sha256")
      .update(content)
      .digest("hex");
    if (actualSha256 !== dataset.sha256) {
      errors.push(
        `SHA-256 mismatch for ${dataset.processedPath}: expected ${dataset.sha256}, got ${actualSha256}`,
      );
    }

    const text = content.toString("utf8");
    const parsed = this.parseCsv(text);
    const headers = parsed.headers;
    const rows = parsed.rows;
    const rowCount = rows.length;

    if (headers.length !== dataset.expectedHeaders.length) {
      errors.push(
        `Header count mismatch for ${dataset.code}: expected ${dataset.expectedHeaders.length}, got ${headers.length}`,
      );
    }
    for (let i = 0; i < dataset.expectedHeaders.length; i++) {
      if (headers[i] !== dataset.expectedHeaders[i]) {
        errors.push(
          `Header mismatch for ${dataset.code} at index ${i}: expected ${dataset.expectedHeaders[i]}, got ${headers[i] ?? "<missing>"}`,
        );
        break;
      }
    }

    if (rowCount !== dataset.expectedRowCount) {
      errors.push(
        `Row count mismatch for ${dataset.code}: expected ${dataset.expectedRowCount}, got ${rowCount}`,
      );
    }

    const firstRow = rows[0] ?? null;
    this.validateEligibilityMetadata(dataset, firstRow, errors);

    const validation: ProvenanceValidationResult = {
      ok: errors.length === 0,
      errors,
      warnings,
      filePath: dataset.processedPath,
      actualSha256,
      actualRowCount: rowCount,
      actualHeaders: headers,
    };

    return {
      validation,
      datasetVersion: dataset.sha256,
      rowCount,
      headers,
      firstRow,
    };
  }

  private validateEligibilityMetadata(
    dataset: CsmcProcessedDataset,
    firstRow: Record<string, string> | null,
    errors: string[],
  ): void {
    // Hard guardrails from approved plan.
    if (
      (dataset as unknown as { scoringEligible?: boolean }).scoringEligible ===
      true
    ) {
      errors.push(
        `Policy violation: ${dataset.code} cannot be scoringEligible=true`,
      );
    }
    if (
      (dataset as unknown as { spatialEligible?: boolean }).spatialEligible ===
      true
    ) {
      errors.push(
        `Policy violation: ${dataset.code} cannot be spatialEligible=true`,
      );
    }

    if (firstRow) {
      const usePolicy = firstRow["use_policy"];
      if (usePolicy && usePolicy !== dataset.usePolicy) {
        errors.push(
          `use_policy mismatch for ${dataset.code}: registry=${dataset.usePolicy}, csv=${usePolicy}`,
        );
      }
      if (
        dataset.code === "csmc_d47_crimes_2019_v1" &&
        usePolicy !== "EXCLUDE"
      ) {
        errors.push("D47 must remain EXCLUDE and never scoring-eligible");
      }
    }
  }

  private buildSourceMetadata(
    dataset: CsmcProcessedDataset,
    preflight: PreflightResult,
  ): RiskDataSourceProvenanceMetadata {
    const firstRow = preflight.firstRow;
    const qualityFlags = this.parseSemicolonList(firstRow?.["quality_flag"]);
    const excludedFrom = this.parseSemicolonList(firstRow?.["excluded_from"]);
    return {
      scope: CSMC_PROVENANCE_SCOPE,
      processedPath: dataset.processedPath,
      rawSourceFile: firstRow?.["source_file"] || undefined,
      datasetHashSha256: dataset.sha256,
      usePolicy: dataset.usePolicy,
      usePolicyNote: firstRow?.["use_policy_note"] || undefined,
      excludedFrom,
      qualityFlags,
      vintage: dataset.vintage,
      historicalNameNote: firstRow?.["historical_name_note"] || undefined,
      ingestionMode: "PROVENANCE_ONLY",
      scoringEligible: false,
      spatialEligible: false,
      aggregateEligible: dataset.aggregateEligible,
      reconciliationRefs: [
        "data/DATA_RECONCILIATION_PLAN.md",
        "data/reports/DATA_PREPARATION_REPORT.md",
        "data/reports/SAFE_INGESTION_PLAN.md",
      ],
      expectedRowCount: dataset.expectedRowCount,
      expectedHeaders: dataset.expectedHeaders,
      validation: {
        validatedAt: new Date().toISOString(),
        rowCount: preflight.rowCount,
        headerCount: preflight.headers.length,
      },
    };
  }

  private buildRunMetadata(
    dataset: CsmcProcessedDataset,
    preflight: PreflightResult,
  ): RiskIngestionRunMetadata {
    return {
      runType: CSMC_PROVENANCE_RUN_TYPE,
      runKey: `${dataset.code}:${dataset.sha256}:${CSMC_PROVENANCE_RUN_TYPE}`,
      sourceCode: dataset.code,
      processedPath: dataset.processedPath,
      datasetHashSha256: dataset.sha256,
      validation: preflight.validation,
      scoringEligible: false,
      spatialEligible: false,
    };
  }

  private isMatchingProvenanceRun(metadata: unknown): boolean {
    if (!metadata || typeof metadata !== "object") return false;
    const m = metadata as Record<string, unknown>;
    return m["runType"] === CSMC_PROVENANCE_RUN_TYPE;
  }

  private parseSemicolonList(value: string | undefined): string[] {
    if (!value || value === "NA") return [];
    return value
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private inferPublisher(dataset: CsmcProcessedDataset): string {
    if (dataset.code.startsWith("morth_")) return "MoRTH";
    if (dataset.code.startsWith("csmc_census_"))
      return "Office of the Registrar General & Census Commissioner, India";
    return "CSMC / data.gov.in (processed local copy)";
  }

  private inferUrl(dataset: CsmcProcessedDataset): string | undefined {
    if (dataset.code.startsWith("morth_")) {
      return "https://morth.nic.in/road-accident-in-india";
    }
    if (dataset.code.startsWith("csmc_census_")) {
      return "https://censusindia.gov.in/";
    }
    return undefined;
  }

  private inferLicense(dataset: CsmcProcessedDataset): string | undefined {
    if (dataset.code.startsWith("morth_"))
      return "Government of India publication";
    if (dataset.code.startsWith("csmc_census_")) return "Census of India";
    return "As per source portal terms";
  }

  private assertSafeDatabaseEnvironment(): void {
    const dbUrl = this.configService.get<string>("DATABASE_URL") ?? "";
    const nodeEnv = this.configService.get<string>("NODE_ENV") ?? "";
    if (nodeEnv === "production") {
      throw new Error(
        "Refusing provenance ingestion: NODE_ENV=production. Never run against production.",
      );
    }

    let host = "";
    try {
      host = new URL(dbUrl).hostname.toLowerCase();
    } catch {
      if (!this.allowNonLocalDb) {
        throw new Error(
          "Refusing provenance ingestion: DATABASE_URL cannot be parsed/confirmed as local dev/test.",
        );
      }
    }

    const localHosts = new Set([
      "localhost",
      "127.0.0.1",
      "::1",
      "postgres",
      "host.docker.internal",
    ]);

    if (!this.allowNonLocalDb && host && !localHosts.has(host)) {
      throw new Error(
        `Refusing provenance ingestion: DATABASE_URL host "${host}" is not confirmed local dev/test. Never run against production.`,
      );
    }

    if (!this.allowNonLocalDb && !host) {
      throw new Error(
        "Refusing provenance ingestion: DATABASE_URL host missing; cannot confirm local dev/test.",
      );
    }
  }

  private resolveRepoRoot(): string {
    const envRoot = this.configService.get<string>("REPO_ROOT");
    const candidates = [
      envRoot,
      process.cwd(),
      path.resolve(process.cwd(), "../.."),
      path.resolve(__dirname, "../../../../.."),
      path.resolve(__dirname, "../../../../../.."),
    ].filter((p): p is string => !!p);

    for (const candidate of candidates) {
      if (
        fs.existsSync(
          path.join(candidate, "data/processed/chhatrapati-sambhajinagar"),
        ) &&
        fs.existsSync(path.join(candidate, "apps/api/prisma/schema.prisma"))
      ) {
        return candidate;
      }
    }
    return path.resolve(process.cwd(), "../..");
  }

  private parseCsv(content: string): {
    headers: string[];
    rows: Record<string, string>[];
  } {
    const matrix: string[][] = [];
    let cur = "";
    let row: string[] = [];
    let inQuotes = false;
    for (let i = 0; i < content.length; i++) {
      const ch = content[i];
      const next = content[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cur);
        cur = "";
      } else if (ch === "\n") {
        row.push(cur);
        matrix.push(row);
        row = [];
        cur = "";
      } else if (ch === "\r") {
        // ignore
      } else {
        cur += ch;
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur);
      matrix.push(row);
    }
    if (matrix.length === 0) return { headers: [], rows: [] };
    const headers = matrix[0].map((h) => h.trim());
    const rows: Record<string, string>[] = [];
    for (let i = 1; i < matrix.length; i++) {
      const line = matrix[i];
      if (line.length === 1 && line[0].trim() === "") continue;
      const obj: Record<string, string> = {};
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = line[c] !== undefined ? line[c] : "";
      }
      rows.push(obj);
    }
    return { headers, rows };
  }
}

import { DataSourceType, RiskIngestionStatus } from "@prisma/client";

export type CsmcUsePolicy = "USE" | "USE_WITH_CAVEAT" | "EXCLUDE";
export type CsmcAggregateEligible =
  "contextual" | "excluded" | "historical" | "benchmark";

export interface CsmcProcessedDataset {
  code: string;
  name: string;
  vintage: string;
  usePolicy: CsmcUsePolicy;
  aggregateEligible: CsmcAggregateEligible;
  processedPath: string;
  sha256: string;
  expectedRowCount: number;
  expectedHeaders: string[];
}

export interface ProvenanceValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  filePath: string;
  actualSha256?: string;
  actualRowCount?: number;
  actualHeaders?: string[];
}

export interface ProvenanceIngestionResult {
  sourceCode: string;
  datasetVersion: string;
  runType: string;
  status: "SKIPPED" | "COMPLETED" | "FAILED";
  sourceId?: string;
  ingestionRunId?: string;
  recordsRead: number;
  recordsUpserted: number;
  recordsSkipped: number;
  validation: ProvenanceValidationResult;
  message: string;
}

export interface ProvenanceIngestionSummary {
  runType: string;
  startedAt: string;
  finishedAt: string;
  results: ProvenanceIngestionResult[];
  totals: {
    datasets: number;
    completed: number;
    skipped: number;
    failed: number;
    sourcesUpserted: number;
  };
}

export interface RiskDataSourceProvenanceMetadata {
  scope: "CSMC";
  processedPath: string;
  rawSourceFile?: string;
  datasetHashSha256: string;
  usePolicy: CsmcUsePolicy;
  usePolicyNote?: string;
  excludedFrom: string[];
  qualityFlags: string[];
  vintage: string;
  historicalNameNote?: string;
  ingestionMode: "PROVENANCE_ONLY";
  scoringEligible: false;
  spatialEligible: false;
  aggregateEligible: CsmcAggregateEligible;
  reconciliationRefs: string[];
  expectedRowCount: number;
  expectedHeaders: string[];
  validation: {
    validatedAt: string;
    rowCount: number;
    headerCount: number;
  };
}

export interface RiskIngestionRunMetadata {
  runType: string;
  runKey: string;
  sourceCode: string;
  processedPath: string;
  datasetHashSha256: string;
  validation: ProvenanceValidationResult;
  scoringEligible: false;
  spatialEligible: false;
}

export const PROVENANCE_SOURCE_TYPE: DataSourceType =
  DataSourceType.OFFICIAL_OPEN_DATA;
export const PROVENANCE_RUN_STATUS = RiskIngestionStatus;

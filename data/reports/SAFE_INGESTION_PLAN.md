# NoctOwl — Safe Ingestion Plan (CSMC, Read-Only Plan)

**Status:** Planning only — **NO IMPLEMENTATION PERFORMED**  
**Date:** 2026-12-03  
**Scope:** Chhatrapati Sambhajinagar (CSMC) existing processed datasets only  
**Governing inputs:** `data/reports/DATA_TO_DATABASE_MAPPING.md`, `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20261128093902_add_city_risk_database/migration.sql`, `data/DATA_RECONCILIATION_PLAN.md`, `data/reports/DATA_PREPARATION_REPORT.md`, `docs/CITY_RISK_ENGINE.md`

## 0. Hard constraints (must hold during any future implementation)

- **No Prisma schema or migration changes.**
- **No DB inserts/updates in this step.** This document is a plan only.
- **No application code or dataset modifications.**
- **No external data downloads/requests.**
- **No invented coordinates, ward mappings, segment IDs, or risk scores.**
- **D47 crime data is excluded from scoring/trends/rates**; never mapped to `RiskZoneScore.category=CRIME`.
- **Historical and current data kept separate** (2011 Census, 2019 AMC extracts, 2023-24 MoRTH benchmark).
- **City-level aggregates must not be represented as spatial `RiskZoneScore` records** without verified geometry and approved scoring formula.

## 1. Safe ingestion scope (existing Prisma models only)

| Model | Safe to populate now? | Allowed scope | Not allowed |
|---|---|---|---|
| `RiskDataSource` | **Yes (provenance only)** | Register processed dataset provenance, citation, use policy, quality flags, hashes, vintage, exclusions in `metadata` | Storing invented geometry, scores, or using source registration to imply scoring readiness |
| `RiskIngestionRun` | **Yes (provenance/audit only)** | Record validation/registration run lifecycle, dataset version/hash, counts, errors, status | Fabricating `recordsUpserted` for data not written; marking COMPLETED when validation failed |
| `City` | **Conditional / defer** | Only if canonical identity fields are already verified by approved source; slug upsert pattern | Fabricating `centerLat/centerLon/boundary`; guessing coordinates |
| `RiskZone` | **No** | None with current processed data | Any zone insert without verified boundary/centroid/approved mapping |
| `RiskZoneScore` | **No** | None with current processed data | Any numeric risk score from current aggregates; any D47-derived score; any spatial score without verified zone geometry |
| `AurangabadRiskSegment` | **No (model absent)** | None | Creating model, migration, or records |

## 2. Dataset classification for provenance ingestion

All 13 files under `data/processed/chhatrapati-sambhajinagar/`. **All 13 may be registered as `RiskDataSource` provenance records** if metadata clearly captures policy/exclusions. **None may be ingested as `RiskZoneScore`**.

| # | Dataset | Provenance registration (`RiskDataSource`/`RiskIngestionRun`) | Data-value ingestion | Classification | Rationale / guardrail |
|---:|---|---|---|---|---|
| 1 | `D01CityProfile_6.processed.csv` | **Safe** | **Not safe** | Excluded for scoring/denominators | Unit mismatch, gender sum mismatch, 2011 reference unresolved; do not use as population denominator. |
| 2 | `D05-PublicAmenities_3.processed.csv` | **Safe** | Contextual-only, no DB aggregate model exists | Contextual only | City aggregate; toilet coverage excluded; portal size mismatch caveat. |
| 3 | `D06-CommunityFacilities_5.processed.csv` | **Safe** | **Not safe** | Excluded | Unconfirmed counts/capacity; portal size mismatch. Provenance only. |
| 4 | `D07-CitizenFacilitationCenters_5.processed.csv` | **Safe** | Contextual-only, no DB aggregate model exists | Contextual only | Zone aggregates; no facility IDs/addresses/coords. |
| 5 | `D08-HealthInfrastructure_11.processed.csv` | **Safe** | Contextual-only, no facility/zone model fit | Contextual only | No coordinates; Masnatpur unresolved; zone 5/6 collision; midwife/ambulance NA. |
| 6 | `D11-WaterandSanitation_10.processed.csv` | **Safe** | Contextual-only, no DB aggregate model exists | Contextual only | Zone aggregate; toilet definition conflict; D05/D11 comparison excluded. |
| 7 | `D23-Roads_4.processed.csv` | **Safe** | Contextual-only, no DB aggregate model exists | Contextual only | Zone aggregate; H-4 component anomaly; component shares/footpaths excluded. |
| 8 | `D24StreetLights_8.processed.csv` | **Safe** | Contextual-only, no DB aggregate model exists | Contextual only | Indicative poles only; duplicate Sanjay nagar unresolved; LED/density/adequacy excluded. |
| 9 | `D35-Intersections.processed.csv` | **Safe** | **Not safe** | Excluded | Identifier columns contain counts, not IDs. |
| 10 | `D47-Crimes_12.processed.csv` | **Safe (provenance only, marked EXCLUDED)** | **Never for scoring/trends/rates** | Excluded | Crime-type coverage changes 1-6..1-9 by year; not comparable. |
| 11 | `DDW_PCA2719_2011_AMC_town.processed.csv` | **Safe** | Contextual-only historical reference | Historical contextual | 2011 vintage; not current denominator; no coords. |
| 12 | `DDW_PCA2719_2011_AMC_wards.processed.csv` | **Safe** | Contextual-only historical reference | Historical contextual | 2011 vintage, 99 wards; no crosswalk; no geometry. |
| 13 | `morth_road_accidents_2024_table6_2_aurangabad.processed.csv` | **Safe** | Contextual-only benchmark | Benchmark contextual | City-level benchmark only; not local segment/road risk. |

## 3. Source registration plan (`RiskDataSource`)

### 3.1 Registration principle

- Register **one `RiskDataSource` per processed dataset identity** (or per approved dataset family/version rule), not per row.
- Use `RiskDataSource` for provenance/audit metadata only. No scores.
- `sourceType` mapping (proposed): official/portal/government extracts -> `OFFICIAL_OPEN_DATA`; MoRTH extract -> `OFFICIAL_OPEN_DATA`. Do not use `SYNTHETIC_BASELINE` for these real processed sources.

### 3.2 Proposed deterministic source codes (plan only)

Codes must be stable, lowercase, namespaced, and version-aware. Final codes require approval before implementation.

| Dataset | Proposed `code` | Proposed `name` | Vintage/reference | Use policy |
|---|---|---|---|---|
| D01 | `csmc_d01_city_profile_2019_v1` | CSMC D01 City Profile (Processed) | 2019 extract | EXCLUDE |
| D05 | `csmc_d05_public_amenities_2019_v1` | CSMC D05 Public Amenities (Processed) | 2019 extract | USE_WITH_CAVEAT |
| D06 | `csmc_d06_community_facilities_2019_v1` | CSMC D06 Community Facilities (Processed) | 2019 extract | EXCLUDE |
| D07 | `csmc_d07_citizen_facilitation_2019_v1` | CSMC D07 Citizen Facilitation Centers (Processed) | 2019 extract | USE_WITH_CAVEAT |
| D08 | `csmc_d08_health_infrastructure_2019_v1` | CSMC D08 Health Infrastructure (Processed) | 2019 extract | USE_WITH_CAVEAT |
| D11 | `csmc_d11_water_sanitation_2019_v1` | CSMC D11 Water and Sanitation (Processed) | 2019 extract | USE_WITH_CAVEAT |
| D23 | `csmc_d23_roads_2019_v1` | CSMC D23 Roads (Processed) | 2019 extract | USE_WITH_CAVEAT |
| D24 | `csmc_d24_streetlights_2019_v1` | CSMC D24 Streetlights (Processed) | 2019 extract | USE_WITH_CAVEAT |
| D35 | `csmc_d35_intersections_2019_v1` | CSMC D35 Intersections (Processed) | 2019 extract | EXCLUDE |
| D47 | `csmc_d47_crimes_2019_v1` | CSMC D47 Crimes (Processed) | 2019 extract | EXCLUDE |
| Census town | `csmc_census_pca_town_2011_v1` | CSMC Census PCA Town 2011 (Processed Extract) | 2011 | USE_WITH_CAVEAT (historical) |
| Census wards | `csmc_census_pca_wards_2011_v1` | CSMC Census PCA Wards 2011 (Processed Extract) | 2011 | USE_WITH_CAVEAT (historical) |
| MoRTH T6.2 | `morth_road_accidents_table6_2_aurangabad_2024_v1` | MoRTH Road Accidents 2024 Table 6.2 Aurangabad (Processed Extract) | 2023-2024 | USE (benchmark only) |

### 3.3 Minimum metadata to store in `RiskDataSource.metadata` (plan)

```json
{
  "scope": "CSMC",
  "processedPath": "data/processed/chhatrapati-sambhajinagar/<file>",
  "rawSourceFile": "<from CSV>",
  "datasetHashSha256": "<from processed_manifest/logs>",
  "usePolicy": "USE|USE_WITH_CAVEAT|EXCLUDE",
  "usePolicyNote": "...",
  "excludedFrom": ["..."],
  "qualityFlags": ["..."],
  "vintage": "2011|2019|2023-2024",
  "historicalNameNote": "...",
  "ingestionMode": "PROVENANCE_ONLY",
  "scoringEligible": false,
  "spatialEligible": false,
  "aggregateEligible": "contextual|excluded|historical|benchmark",
  "reconciliationRefs": [
    "data/DATA_RECONCILIATION_PLAN.md",
    "data/reports/DATA_PREPARATION_REPORT.md"
  ]
}
```

**Guardrail:** `scoringEligible` must be `false` for all current 13 datasets until an approved scoring model and required evidence exist.

## 4. Ingestion run lifecycle (`RiskIngestionRun`)

### 4.1 Lifecycle states

Use existing enum: `PENDING -> RUNNING -> COMPLETED|FAILED`.

| State | Meaning | Allowed transition | Required fields/actions |
|---|---|---|---|
| `PENDING` | Run record created, preflight not started/complete | -> `RUNNING`, -> `FAILED` | `sourceId`, `datasetVersion`, `startedAt` default; metadata may include planned checks |
| `RUNNING` | Validation/registration in progress | -> `COMPLETED`, -> `FAILED` | Lock/claim by application logic; no concurrent COMPLETED run for same source+datasetVersion |
| `COMPLETED` | All required checks passed; provenance registration committed | terminal | `completedAt` set; counts/error fields consistent; `errorMessage` null |
| `FAILED` | Validation or transaction failure | terminal | `completedAt` set; `errorMessage` populated; no partial provenance commit |

### 4.2 Run scope for current phase

- A "provenance ingestion run" validates file presence, hash, schema/columns, row counts, reconciliation flags, and registers/updates `RiskDataSource` metadata.
- It **must not** create `RiskZone`, `RiskZoneScore`, or segment records.
- `recordsRead` = CSV data rows read. `recordsUpserted` = provenance records upserted (expected 0 or 1 per dataset run). `recordsSkipped` = rows intentionally not ingested as data records (for provenance-only runs, can equal data rows; must be explained in metadata).

### 4.3 Dataset version

- `datasetVersion` must be deterministic and content-addressed where possible: prefer processed file SHA-256 from `data/logs/processed_manifest.json` or an equivalent immutable manifest hash.
- Do not use timestamps alone as datasetVersion.

## 5. Idempotency, duplicate prevention, transaction boundaries, failure handling

### 5.1 Existing Prisma constraints to rely on

| Constraint | Source | Use in plan |
|---|---|---|
| `RiskDataSource.code` UNIQUE | schema/migration | Upsert key for provenance registration; prevents duplicate source rows. |
| `RiskIngestionRun.sourceId` FK + index (`sourceId, startedAt`) | schema/migration | Audit trail; not a natural idempotency key. |
| `RiskZoneScore_current_unique_idx` partial unique (`riskZoneId,sourceId,category,timeBucket,dayType` WHERE `isCurrent=true`) | migration | Must be respected if any future score ingestion ever occurs; current plan creates no scores. |
| `RiskZoneScore` CHECKs (`riskScore` 0..1, `confidence` 0..1, `incidentCount>=0`, `effectiveTo>=effectiveFrom`) | migration | Block invalid score rows; reinforces "no invented scores". |
| `City.slug` unique, `RiskZone(cityId,slug)` unique | schema/migration | Relevant only for deferred/non-scope entity creation; no fabrication. |

### 5.2 Idempotency rules

| Operation | Idempotency key | Duplicate prevention | Notes |
|---|---|---|---|
| Register source | `RiskDataSource.code` | `upsert` by `code` | Re-running with same datasetVersion should be no-op or metadata refresh only. |
| Create ingestion run | deterministic `runKey` in metadata: `sourceCode + datasetVersion + runType` | Before creating RUNNING/COMPLETED run, check for existing COMPLETED run with same `sourceId+datasetVersion+runType`; skip if present | `RiskIngestionRun` has no unique constraint; application-level guard required until/unless schema change approved. |
| Processed CSV row identity (future row-level ingest) | (`source_file`,`source_row_number`,`dataset_hash`) | Store provenance; dedupe by deterministic key | Not used in provenance-only phase. |
| D24 duplicate ward names | **No dedupe by name** | Preserve both rows as distinct provenance facts | Duplicate `Sanjay nagar` is unresolved; no collapse. |

### 5.3 Transaction boundaries (proposed)

| Boundary | Included operations | Commit condition | Rollback condition |
|---|---|---|---|
| **TX-A: Preflight (read-only)** | Read manifest/hash, read CSV header/rows, validate schema, validate reconciliation flags, compute counts | N/A (no DB writes) | Any validation failure -> no DB write; create FAILED run in separate TX-B |
| **TX-B: Run start** | Insert `RiskIngestionRun` as `PENDING`/`RUNNING` with datasetVersion and preflight metadata | Preflight metadata captured | If insert fails, abort with error; no source upsert |
| **TX-C: Source registration** | Upsert `RiskDataSource` by `code`; update run to `COMPLETED` with counts/timestamps | All validations passed and upsert succeeded | Any error -> rollback TX-C; then TX-D marks run FAILED |
| **TX-D: Failure finalization** | Mark run `FAILED`, set `completedAt`, `errorMessage`, error metadata | After TX-C failure or validation failure | If TX-D fails, log critical alert; operator intervention required; no partial COMPLETED state allowed |

**Rule:** Never mark a run `COMPLETED` outside the same transaction/atomic outcome as successful source registration.

### 5.4 Failure handling

| Failure | Detection | Handling | Data safety |
|---|---|---|---|
| Missing processed file | Preflight file existence check | FAIL run; no upsert | Safe |
| Hash mismatch vs manifest | SHA-256 compare | FAIL run; flag possible tamper/drift | Safe |
| Header/column mismatch | Exact header compare against expected schema | FAIL run; no upsert | Safe |
| Row count mismatch vs validation log | Compare counts | FAIL run unless approved tolerance rule documented | Safe |
| Reconciliation policy violation (e.g., D47 marked scoring-eligible) | Metadata/policy guard | FAIL run; block registration | Safe |
| DB unique/FK/CHECK violation | Prisma/DB error | Rollback TX-C; mark FAILED in TX-D | Safe; no partial commit |
| Concurrent run for same source+datasetVersion | Application-level check/lock | Skip or wait per policy; never duplicate COMPLETED provenance | Safe |
| Partial write/uncertain commit | Transaction error/timeout | Treat as FAILED; reconcile by `sourceId+datasetVersion+runType` before retry | Safe |

## 6. Validation checks (pre-ingestion and post-ingestion)

### 6.1 Pre-ingestion checks (mandatory)

- [ ] File exists under `data/processed/chhatrapati-sambhajinagar/`.
- [ ] SHA-256 matches `data/logs/processed_manifest.json` / approved manifest.
- [ ] CSV header matches expected processed schema exactly.
- [ ] Row count matches `data/logs/validation.json`.
- [ ] No ragged rows; encoding UTF-8 readable.
- [ ] `use_policy`, `excluded_from`, `quality_flag`, provenance columns present where expected.
- [ ] Reconciliation policy loaded; excluded datasets cannot be marked scoring/spatial eligible.
- [ ] `datasetVersion` computed and deterministic.
- [ ] No target model outside `RiskDataSource`/`RiskIngestionRun` for this phase.

### 6.2 Post-ingestion checks (mandatory)

- [ ] Exactly one `RiskDataSource` per `code` (unique constraint holds).
- [ ] Registered metadata includes `usePolicy`, `vintage`, `datasetHashSha256`, `scoringEligible=false`, `spatialEligible=false`.
- [ ] `RiskIngestionRun` terminal state is `COMPLETED` or `FAILED`, never ambiguous.
- [ ] `COMPLETED` run has `completedAt`, consistent counts, null `errorMessage`.
- [ ] `FAILED` run has `completedAt`, `errorMessage`, no partial source corruption.
- [ ] No `RiskZoneScore`, `RiskZone`, `City` boundary/coordinate, or `AurangabadRiskSegment` records created by this phase.
- [ ] Re-running same source+datasetVersion+runType does not create duplicate effective provenance state.

## 7. Rollback strategy

| Scenario | Rollback action | Rationale |
|---|---|---|
| Preflight failure | No DB rollback needed (no writes) | Read-only validation |
| TX-C failure (source upsert/run completion) | DB transaction rollback; execute TX-D to mark run FAILED | Prevent partial source/run state |
| Post-commit audit failure detected | Mark affected run FAILED in new transaction; create corrective follow-up run; do **not** delete audit history | Preserve audit trail; forward-fix only |
| Bad metadata registered (logic bug) | New corrective run with new datasetVersion/code policy only if approved; otherwise upsert same code with corrected metadata via approved patch run | `RiskDataSource.code` unique supports controlled upsert; avoid duplicate sources |
| Operator needs full reversal of test ingestion | Delete only provenance rows created by approved test run in isolated environment; never delete in shared/prod without backup/approval | RiskDataSource has FK restrict from RiskZoneScore; provenance-only phase has no dependent scores |

**No schema rollback needed** because no schema/migration changes are allowed.

## 8. Separation: city-level aggregates vs future spatial risk segments

| Dimension | City-level aggregates (current processed data) | Future spatial risk segments (`AurangabadRiskSegment` or equivalent) |
|---|---|---|
| Current status | Available as processed CSVs/provenance only | **Not implementable now** (model absent, evidence missing) |
| Geometry | None verified | Required verified EPSG:4326 geometry |
| DB target today | `RiskDataSource`/`RiskIngestionRun` metadata only | None |
| Numeric risk score | **Not allowed** from current evidence | Only after approved model/formula/evidence |
| D47 crime | Excluded from scoring/trends/rates | Cannot be used until coverage-comparable, located, approved |
| MoRTH Table 6.2 | City benchmark contextual only | Not segment risk; cannot be attributed to segments |
| Ward/zone mapping | No 2011/2019/2025-26 crosswalk; no guessing | Requires official crosswalk/boundaries if used |
| Idempotency | source code + dataset hash + runType | future segment ID scheme + geometry/version keys (TBD, approved) |
| Failure mode | Fail validation/run; no DB partials | Must reject missing geometry/ID/score justification |

**Rule:** Aggregate/context provenance may be ingested now (metadata-only). Spatial segment risk ingestion is a separate, blocked future phase.

## 9. Prerequisites for any future `AurangabadRiskSegment` model

`AurangabadRiskSegment` is absent in schema/migrations. Before any design/implementation:

1. **Approved schema design & migration** (explicit approval required; out of scope now).
2. **Stable segment identifier scheme** (official source-defined IDs; no invented IDs).
3. **Verified geometry** (EPSG:4326 LineString/Polygon/Multi* as approved), sourced and auditable; no fabrication.
4. **Official segment-to-road mapping** and road network provenance.
5. **Verified location/time evidence** for risk factors (accidents, lighting, crime, infrastructure) at segment-compatible granularity.
6. **Defensible, explainable scoring formula** with weights, normalization, confidence, and exclusion rules.
7. **Temporal/versioning model** (effectiveFrom/effectiveTo, isCurrent or equivalent, datasetVersion/sourceVersion).
8. **Idempotency/uniqueness constraints** (natural key + current snapshot rule) designed and reviewed.
9. **Ward/zone crosswalk decision** only if needed, using official approved mapping; no guessing.
10. **Quality gates** preventing D47 misuse, D01 denominator misuse, D23/D24 excluded-field misuse, and historical-as-current misuse.
11. **Rollback/migration/backfill plan** and test coverage.

## 10. Implementation readiness checklist (for approval gate only)

- [ ] Approve deterministic `RiskDataSource.code` naming.
- [ ] Approve datasetVersion/hash source (`processed_manifest.json`).
- [ ] Approve provenance-only metadata schema and `scoringEligible=false` guard.
- [ ] Approve application-level idempotency guard for `RiskIngestionRun` (no schema unique exists).
- [ ] Approve transaction/failure policy and operator runbook.
- [ ] Confirm no DB writes occur until approval.
- [ ] Confirm future aggregate model / `AurangabadRiskSegment` remain out of scope.

## 11. Conclusion

- **Safe now (plan scope):** provenance registration/audit for all 13 processed datasets via `RiskDataSource` + `RiskIngestionRun`, with strict metadata guardrails (`scoringEligible=false`, `spatialEligible=false`, use-policy/exclusion/vintage).
- **Contextual-only/excluded:** D01/D06/D35/D47 excluded for data-value/scoring use; D05/D07/D08/D11/D23/D24/MoRTH/XLSX contextual/historical/benchmark only; none become `RiskZoneScore`.
- **Blocked:** `City`/`RiskZone` geometry-dependent records, `RiskZoneScore` numeric ingestion, any `AurangabadRiskSegment` work.
- **No implementation performed.** Await approval before any code/schema/DB/data changes.

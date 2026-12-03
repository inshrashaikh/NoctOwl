# NoctOwl City Risk Engine (CSMC Baseline)

## Scope

- **City:** Chhatrapati Sambhajinagar (CSMC) only.
- **Data policy:** Uses only existing processed datasets in `data/processed/chhatrapati-sambhajinagar/`.
- **No external actions:** No downloads, no external requests, no scraping.
- **No fabrication:** No fabricated coordinates, no invented missing values, no invented risk observations.
- **Raw/processed source data:** Not modified by this engine.

## Existing Implementation Audit (Phase 1)

### Inspected files

- `apps/api/src/city-risk/city-risk.controller.ts`
- `apps/api/src/city-risk/city-risk.service.ts`
- `apps/api/src/city-risk/city-risk.module.ts`
- `apps/api/src/city-risk/dto/lookup-risk-zone-query.dto.ts`
- `apps/api/src/city-risk/city-risk.service.spec.ts`
- `apps/api/src/city-risk/city-risk.controller.e2e-spec.ts`
- `apps/api/src/ai/ai.controller.ts`
- `apps/api/src/ai/ai.service.ts`
- `apps/api/src/ai/dto/assess-risk.dto.ts`
- `apps/ai-service/app/services/risk_engine.py`
- `apps/ai-service/app/routers/risk.py`
- `apps/ai-service/app/schemas/risk.py`
- `apps/ai-service/tests/test_risk.py`
- `apps/api/prisma/schema.prisma` (City, RiskZone, RiskZoneScore, RiskDataSource, enums)
- `apps/api/src/app.module.ts`
- `data/reports/DATA_PREPARATION_REPORT.md`
- `data/DATA_RECONCILIATION_PLAN.md`
- `data/DATASET_MANIFEST.md`
- `data/DATA_QUALITY_REPORT.md`
- `data/logs/validation.json`
- `data/processed/chhatrapati-sambhajinagar/*`

### What was already implemented

- **DB spatial city risk lookup:** `GET /risk/zones/lookup` (`CityRiskController`/`CityRiskService`) performs PostGIS point-in-polygon lookup against `City` and `RiskZone`, returns current `RiskZoneScore` rows. Auth-protected (JWT). Existing unit and e2e tests present.
- **Trip AI risk assessment:** `POST /trips/:tripId/risk-assess` and `GET /trips/:tripId/risk-assessments` via `AiService` calling FastAPI `/risk/assess`; deterministic rule-based trip risk, persisted as `RiskAssessment`.
- **Data preparation:** Processed CSMC CSVs, validation logs, and reconciliation report exist under `data/processed/`, `data/logs/`, `data/reports/`.

### Gaps identified

- No explainable city-risk engine consuming processed CSMC datasets.
- No API response distinguishing calculated risk, contextual indicators, missing information, confidence, explanation, and limitations.
- No explicit `INSUFFICIENT_DATA` response for unsupported location/spatial scoring based on processed data constraints.
- No feature-availability guardrails for excluded/unsafe datasets (D01, D06, D35, D47 trends/rates, D24 LED/density, D23 components, D05/D11 toilet coverage comparison, no spatial scoring).

### Existing API contracts / DB dependencies

- **Preserved:** `GET /risk/zones/lookup` query/response contract unchanged.
- **DB dependencies:** `City`, `RiskZone`, `RiskZoneScore`, `RiskDataSource` used by lookup. No Prisma schema change required for baseline engine.
- **New endpoint:** additive only; does not change existing routes.

## Risk Engine Design (Phase 2)

### Methodology

- **Type:** Rule-based, explainable baseline.
- **Engine version:** `1.0.0-baseline`.
- **Scope:** `CSMC`.
- **Output:** Always separates `calculatedRisk`, `contextualIndicators`, `missingInformation`, `dataConfidence`, `explanation`, `limitations`, `sources`.

### Calculated risk policy

- **City/location calculated spatial score:** `INSUFFICIENT_DATA`.
- Reason: processed datasets lack verified coordinates/boundaries for spatial joins; several datasets are aggregate-only or excluded by reconciliation policy. A numeric spatial risk score would be unsupported.

### Location query policy

- `GET /risk/city-assessment?lat=...&lon=...` validates coordinates.
- If coordinates are provided, engine returns `status=INSUFFICIENT_DATA` with `calculatedRisk.status=INSUFFICIENT_DATA` and explicit explanation. No spatial score is generated.

## Risk Feature Availability Table

| Feature / Domain                                   | Source(s)               |               Status | Used as              | Reason / limitation                                                                           |
| -------------------------------------------------- | ----------------------- | -------------------: | -------------------- | --------------------------------------------------------------------------------------------- |
| Location-specific spatial risk score               | All processed datasets  |          Unavailable | `INSUFFICIENT_DATA`  | No verified coordinates/boundaries; no fabrication allowed                                    |
| City-wide calculated numeric risk score            | All processed datasets  |          Unavailable | `INSUFFICIENT_DATA`  | Aggregate/excluded/misaligned data; unsupported for numeric scoring                           |
| Health facility inventory context                  | D08                     |           Contextual | Contextual indicator | No coordinates/catchment; Masnatpur ward unresolved; midwife/ambulance NA; zone 5/6 collision |
| Road total length context                          | D23                     |           Contextual | Contextual indicator | Zone aggregate only; no geometry; component shares/footpaths/H-4 excluded                     |
| Road type share / footpath / H-4 component scoring | D23                     |             Excluded | Not calculated       | Arithmetic anomalies and reconciliation exclusion                                             |
| Streetlight pole totals                            | D24                     |           Contextual | Contextual indicator | Indicative only; duplicate Sanjay nagar unresolved; no ward number/coordinates                |
| Streetlight LED share / density / adequacy         | D24                     |             Excluded | Not calculated       | LED+conventional mismatch and missing road/street data                                        |
| Public amenities aggregate (non-toilet)            | D05                     |           Contextual | Contextual indicator | City aggregate only; portal size mismatch; toilet coverage excluded                           |
| Citizen facilitation zone aggregates               | D07                     |           Contextual | Contextual indicator | Zone aggregates only; no facility addresses/coordinates                                       |
| Water/sanitation zone aggregates                   | D11                     |           Contextual | Contextual indicator | Zone aggregates only; toilet definition conflict; no cross-source coverage                    |
| Toilet coverage scoring (D05/D11)                  | D05, D11                |             Excluded | Not calculated       | Definition/count conflict unresolved                                                          |
| MoRTH accident benchmark                           | MoRTH Table 6.2 extract |           Contextual | Contextual benchmark | City-level benchmark only; not local road-segment risk                                        |
| Crime trend/rate/score                             | D47                     |             Excluded | Not calculated       | Crime-type coverage changes by year (1-6..1-9)                                                |
| Population denominator / per-capita risk           | D01, XLSX 2011          | Excluded/Unavailable | Not calculated       | D01 excluded; 2011 Census is historical only, not current denominator                         |
| Intersections/ward-normalized density              | D35                     |             Excluded | Not calculated       | Identifier columns contain counts, not IDs                                                    |
| Community facilities counts/capacity scoring       | D06                     |             Excluded | Not calculated       | Aggregate extract; unconfirmed counts/capacity; portal size mismatch                          |
| Ward crosswalk-based scoring                       | WARD reconciliation     |          Unavailable | Missing information  | 2011/2019/2025-26 crosswalk unresolved                                                        |

## Scoring Methodology

1. **Load processed datasets** from `data/processed/chhatrapati-sambhajinagar/` (read-only). Configurable by `CITY_RISK_DATA_DIR`; defaults resolve from repo/workdir.
2. **Validate request**. City-scope: no coords. Location-scope: lat/lon required together and validated as latitude/longitude.
3. **Apply reconciliation rules**. Excluded/unsafe fields are never converted into calculated scores.
4. **Build contextual indicators** only from allowed fields:
   - D08: facility inventory counts/sums (beds/doctors/nurses) as contextual.
   - D23: published total road length sum as contextual.
   - D24: indicative total poles as contextual.
   - D05/D07/D11: aggregate contextual indicators, toilet coverage excluded.
   - MoRTH: city benchmark contextual indicator.
5. **Emit explicit exclusions** for D01/D06/D35/D47 as `EXCLUDED` indicators with explanations.
6. **Set calculated risk** to `INSUFFICIENT_DATA` (no numeric score).
7. **Compute confidence** as LOW with factorized rationale (spatial coverage, source verification, temporal alignment, completeness).
8. **Return traceability**: source file, use policy, limitations, explanation, missing information.

## Data Limitations

- No verified coordinates/boundaries in processed datasets; spatial scoring unavailable.
- Processed CSV portal size mismatches exist for D05/D06/D07/D23/D47.
- Temporal mismatch: 2011 Census, 2019 AMC extracts, 2023-2024 MoRTH benchmark.
- D01 excluded for population/denominators; 2011 Census not current.
- D47 excluded for trends/rates/scores.
- D24 LED share/density/adequacy excluded; duplicate Sanjay nagar unresolved.
- D23 component shares/footpaths/H-4 excluded.
- D05/D11 toilet coverage comparison excluded.
- Ward crosswalk 2011/2019/2025-26 unresolved.
- MoRTH is a city benchmark, not local road-segment risk.

## API

### Existing endpoint (preserved)

`GET /risk/zones/lookup?lat=<lat>&lon=<lon>&category?&timeBucket?&dayType?`

- Unchanged behavior and contract.

### New endpoint (additive)

`GET /risk/city-assessment`

Auth: JWT Bearer (same as city-risk controller).

Query params:

| Param |   Type | Required | Description                                                                                               |
| ----- | -----: | -------: | --------------------------------------------------------------------------------------------------------- |
| `lat` | number |       no | Latitude. Must be paired with `lon`. If present, response returns INSUFFICIENT_DATA for location scoring. |
| `lon` | number |       no | Longitude. Must be paired with `lat`.                                                                     |

#### Example: city-scope assessment

```http
GET /risk/city-assessment
Authorization: Bearer <jwt>
```

Response (shape excerpt):

```json
{
  "engine": {
    "name": "NoctOwl City Risk Engine",
    "version": "1.0.0-baseline",
    "scope": "CSMC",
    "methodology": "RULE_BASED_EXPLAINABLE_BASELINE"
  },
  "requested": { "scope": "city" },
  "status": "PARTIAL",
  "calculatedRisk": {
    "available": false,
    "status": "INSUFFICIENT_DATA",
    "score": null,
    "level": null,
    "reason": "No calculated city spatial risk score is produced..."
  },
  "contextualIndicators": [
    {
      "id": "morth_accident_benchmark",
      "domain": "accidents",
      "status": "CONTEXTUAL",
      "value": "2023=619, 2024=582",
      "confidence": "MEDIUM",
      "explanation": "...",
      "limitations": ["City-level benchmark only; not local road-segment risk."]
    }
  ],
  "missingInformation": [...],
  "dataConfidence": { "overall": "LOW", "factors": [...] },
  "explanation": [...],
  "limitations": [...],
  "sources": [...]
}
```

#### Example: location query (unsupported spatial scoring)

```http
GET /risk/city-assessment?lat=19.8762&lon=75.3433
Authorization: Bearer <jwt>
```

Response (shape excerpt):

```json
{
  "requested": { "lat": 19.8762, "lon": 75.3433, "scope": "location" },
  "status": "INSUFFICIENT_DATA",
  "calculatedRisk": {
    "available": false,
    "status": "INSUFFICIENT_DATA",
    "score": null,
    "level": null,
    "reason": "Location-specific risk scoring is not supported..."
  }
}
```

#### Example: invalid location input

```http
GET /risk/city-assessment?lat=19.8762
Authorization: Bearer <jwt>
```

Response: `400 Bad Request` - `Both lat and lon must be provided together for location assessment`.

Invalid lat/lon values are rejected by DTO validation (`400`).

## Files Changed / Added

### Added

- `apps/api/src/city-risk/city-risk-engine.service.ts` - explainable baseline engine reading processed CSMC datasets.
- `apps/api/src/city-risk/city-risk-engine.service.spec.ts` - unit tests for engine.
- `apps/api/src/city-risk/city-risk.controller.spec.ts` - controller unit tests.
- `apps/api/src/city-risk/dto/city-risk-assessment-query.dto.ts` - query DTO.
- `docs/CITY_RISK_ENGINE.md` - this document.

### Modified

- `apps/api/src/city-risk/city-risk.controller.ts` - additive `GET /risk/city-assessment` endpoint; existing lookup unchanged.
- `apps/api/src/city-risk/city-risk.module.ts` - registers/exports `CityRiskEngineService`.

### Not modified

- Raw datasets (`data/raw/**`) untouched.
- Processed datasets (`data/processed/**`) untouched.
- Prisma schema unchanged.
- Existing `/risk/zones/lookup` contract unchanged.
- No commits/pushes.

## Test Results

### Executed

Command:

```bash
cd apps/api
npx jest src/city-risk --runInBand --testPathIgnorePatterns="e2e-spec"
```

Result:

- **Test Suites:** 3 passed, 3 total
- **Tests:** 22 passed, 22 total
- **Suites:** `city-risk-engine.service.spec.ts`, `city-risk.controller.spec.ts`, `city-risk.service.spec.ts` (existing)

### TypeScript check

Command:

```bash
cd apps/api
npx tsc --noEmit
```

Result:

- Fails with pre-existing unrelated error: `src/app.controllers.spec.ts(495,26): error TS2554: Expected 2 arguments, but got 1.` (file was already modified in worktree before this task; not caused by City Risk Engine changes).

### Not executed

- `city-risk.controller.e2e-spec.ts` - requires running Postgres/test DB; not executed in this environment. Existing e2e contract for `/risk/zones/lookup` was not modified.

## Scoring Limitations (Summary)

- No numeric calculated spatial/city risk score is produced (`INSUFFICIENT_DATA` by design).
- No location-specific scoring without verified coordinates.
- Excluded datasets/fields are never used for scoring.
- Outputs are contextual/baseline indicators with explicit confidence and limitations, suitable for transparent reporting, not for spatial risk decisions.

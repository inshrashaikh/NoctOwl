# NoctOwl — Offline ML Feasibility Report

**Audit date:** 2026-12-03  
**Mode:** Read-only feasibility audit. No model was trained. No code, database, schema, migration, raw dataset or processed dataset was modified. No external data was downloaded, requested or contacted. The database was not contacted.  
**Data scope:** Local files under `data/` and the existing FastAPI/NestJS risk implementations.  
**Overall classification:** **NOT FEASIBLE** — a legitimate ML risk model cannot be trained from the currently available local data. A narrow **LIMITED** classification applies only to descriptive profiling or non-risk unsupervised smoke tests; those would not be safety models.

## 1. Executive verdict

| Question                                                  | Finding                                                                                                                                                                                             | Classification                           |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Can local datasets legitimately support ML training?      | They support tabular staging and contextual reporting. They do not contain outcome labels aligned to trips, segments, wards or times.                                                               | **NOT FEASIBLE for supervised training** |
| Are there usable labels, features and sample sizes?       | Features exist, but the largest feature table has 115 rows and the label-like tables have 1–4 aggregate rows. No local incident, crime-at-location, trip-outcome or emergency-outcome labels exist. | **LIMITED**                              |
| Is supervised learning feasible?                          | No target variable exists. Using engine-generated `riskScore` values as labels would be circular.                                                                                                   | **NOT FEASIBLE**                         |
| Is unsupervised learning feasible?                        | Algorithms could be run on small numeric tables, but clusters would reflect administrative aggregates/reporting defects, not validated risk.                                                        | **LIMITED — descriptive only**           |
| Is a trainable baseline model supported?                  | No. The only defensible baseline is the existing deterministic rule engine, not a fitted model.                                                                                                     | **NOT FEASIBLE for ML**                  |
| Can evaluation and explainability be specified?           | Yes, as a design contract for future labeled data. No accuracy, AUC, recall or other performance number is claimed here.                                                                            | **SPECIFIABLE, NOT MEASURED**            |
| Can offline storage and FastAPI integration be specified? | Yes, as requirements. The current service has neither model artifacts, an ML runtime dependency, nor model-version persistence.                                                                     | **REQUIREMENTS ONLY**                    |

**Bottom line:** No accuracy figure, trained model, model artifact or ML-generated label is presented because none exists locally and none was created for this audit.

## 2. What was inspected

- Raw inventory: `data/raw/chhatrapati-sambhajinagar/` (10 CSVs, 1 XLSX, 1 PDF).
- Processed inventory: `data/processed/chhatrapati-sambhajinagar/` (13 CSVs).
- Audit/log records: `data/DATASET_MANIFEST.md`, `data/DATA_QUALITY_REPORT.md`, `data/DATA_RECONCILIATION_PLAN.md`, `data/reports/DATA_PREPARATION_REPORT.md`, `data/logs/inventory.json`, `data/logs/validation.json`, `data/logs/transformations.json`, `data/logs/processed_manifest.json`.
- Acquisition specifications and status: `data/official_requests/DATA_REQUIREMENTS_SPEC.md`, `data/official_requests/DATA_REQUEST_TRACKER.md`.
- Risk engine and integration: `apps/ai-service/app/services/risk_engine.py`, `apps/ai-service/app/routers/risk.py`, `apps/ai-service/app/schemas/risk.py`, `apps/ai-service/app/main.py`, `apps/ai-service/app/config.py`, `apps/ai-service/app/metrics.py`, `apps/ai-service/requirements.txt`, `apps/ai-service/Dockerfile`, `apps/api/src/ai/ai.service.ts`, `apps/api/src/ai/dto/assess-risk.dto.ts`, `apps/api/prisma/schema.prisma`, `docker-compose.yml`.
- Existing city-risk design: `docs/CITY_RISK_ENGINE.md`, `apps/api/src/city-risk/city-risk-engine.service.ts`, `apps/api/src/city-risk/provenance/provenance-ingestion.service.ts`, `apps/api/src/city-risk/provenance/csmc-processed-datasets.registry.ts`.
- Prior implementation audit: `docs/PERSON_1_FULL_PROJECT_AUDIT.md`, `.planning/codebase/CONCERNS.md`, `.planning/codebase/STACK.md`.

Read-only verification performed during this audit: all 13 processed CSV row counts and SHA-256 values matched `data/logs/processed_manifest.json`. No file was written except this report.

## 3. Local datasets and legitimate ML support

Source use policies below are those already recorded in `data/DATA_RECONCILIATION_PLAN.md` and `data/reports/DATA_PREPARATION_REPORT.md`. “Processed rows” are the validated row counts in `data/logs/validation.json`, re-verified during this audit.

| Dataset                                                                                 |    Processed rows | Legitimate feature content                                                                           | Outcome label available?                  | Quality constraint                                                                                                                                          | ML training verdict                   |
| --------------------------------------------------------------------------------------- | ----------------: | ---------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| D01 City Profile (`D01CityProfile_6.processed.csv`)                                     |                 1 | City area only, with population/sex fields quarantined                                               | No                                        | Population unit mismatch, sex sum differs by 84, 2011 mismatch; `EXCLUDE`                                                                                   | Not usable                            |
| D05 Public Amenities (`D05-PublicAmenities_3.processed.csv`)                            |                 1 | City-level school/college/library/park/amenity counts                                                | No                                        | Aggregate only; toilet field excluded; portal size mismatch; `USE_WITH_CAVEAT`                                                                              | Context only                          |
| D06 Community Facilities (`D06-CommunityFacilities_5.processed.csv`)                    |                 4 | Four category labels; embedded counts and capacity unverified                                        | No                                        | `All Wards`, no ward IDs, city-name typo, ambiguous counts/capacity; `EXCLUDE`                                                                              | Not usable                            |
| D07 Citizen Facilitation Centres (`D07-CitizenFacilitationCenters_5.processed.csv`)     |                 9 | Zone aggregate staff, services, footfall, yes/no facility attributes                                 | No                                        | Zone aggregates only; ward/address `NA` 9/9; no coordinates; `USE_WITH_CAVEAT`                                                                              | Context only                          |
| D08 Health Infrastructure (`D08-HealthInfrastructure_11.processed.csv`)                 |                33 | Facility type/class/level, pharmacy, beds, doctors, nurses, patient footfall, ambulance availability | No                                        | Midwives and ambulance count `NA` 33/33; one blank ward; zones 5/6 share a name; no coordinates; `USE_WITH_CAVEAT`                                          | Context only; too small and unlabeled |
| D11 Water & Sanitation (`D11-WaterandSanitation_10.processed.csv`)                      |                 9 | Zone households, sewerage connection, household toilets, public toilet counts                        | No                                        | Ward ID `NA` 9/9; one zone free-toilet blank, one paid-toilet `NA`; D05 toilet conflict; `USE_WITH_CAVEAT`                                                  | Context only                          |
| D23 Roads (`D23-Roads_4.processed.csv`)                                                 |                 9 | Published zone total road length only                                                                | No                                        | Footpaths `NA` 9/9; tar/concrete arithmetic anomalies including H-4; no geometry; `USE_WITH_CAVEAT`                                                         | Total-length context only             |
| D24 Street Lights (`D24StreetLights_8.processed.csv`)                                   |               115 | Ward name and indicative pole totals                                                                 | No                                        | 114 distinct ward names for 115 rows; duplicate `Sanjay nagar`; LED+conventional ≠ poles in 114/115 rows; 574 `NA` cells; no coordinates; `USE_WITH_CAVEAT` | Indicative context only               |
| D35 Intersections (`D35-Intersections.processed.csv`)                                   |                 1 | City-wide 46/46 intersection counts                                                                  | No                                        | Zone/ward identifier columns contain counts, not IDs; `EXCLUDE`                                                                                             | Not usable                            |
| D47 Crimes (`D47-Crimes_12.processed.csv`)                                              |                 4 | Four yearly city totals                                                                              | Not a usable label                        | Crime-type range changes by year (1–6 … 1–9); cross-year comparison excluded; `EXCLUDE`                                                                     | Not usable                            |
| 2011 Census XLSX extracts (`DDW_PCA2719_2011_AMC_*.processed.csv`)                      | 1 town + 99 wards | 2011 demographic, literacy, work and household counts                                                | No                                        | Internally consistent but historical; 99 wards vs current 115/29 systems; no coordinates; `USE_WITH_CAVEAT`                                                 | Historical context only               |
| MoRTH Table 6.2 extract (`morth_road_accidents_2024_table6_2_aurangabad.processed.csv`) |                 2 | 2023/2024 accidents, killed, injured and ranks for Aurangabad                                        | Aggregate benchmark, not a training label | City-level only, no local locations or features; `USE` as benchmark                                                                                         | Benchmark only                        |

### 3.1 Available labels

There is **no aligned supervised target** in the local data. Specifically:

- No incident-level or segment-level safety outcome exists for any trip, ward, zone, road or facility.
- D47 yearly crime totals and MoRTH 2023/2024 accident/killed/injured counts are aggregate statistics, not labeled observations. D47 is explicitly excluded from trend and rate calculation; MoRTH is explicitly a city benchmark.
- `RiskAssessment.riskScore` in `apps/api/prisma/schema.prisma` is written by `AiService` from the FastAPI score. It is a deterministic engine output, not an observed outcome. Training on it would teach the model to reproduce the hand-coded rules.
- `RiskZoneScore` has `incidentCount`, `severityIndex`, `riskScore`, `confidence` and `features` fields, but the existing provenance ingestion path registers source/run metadata and does not create labels; this audit did not query the database to assume any populated rows. A prior audit reported 0 zones/scores after provenance ingestion.
- `SafeZone`/`GeofenceEvent` records describe user-defined zone entry/exit events, not verified danger outcomes.
- Categorical fields such as pharmacy availability, road type or yes/no facility attributes are features, not labels.

### 3.2 Sample sizes and data quality summary

| Processed file          | Rows | Columns | `NA` cells | Ragged rows |
| ----------------------- | ---: | ------: | ---------: | ----------: |
| D01                     |    1 |      21 |          7 |           0 |
| D05                     |    1 |      28 |          2 |           0 |
| D06                     |    4 |      16 |          6 |           0 |
| D07                     |    9 |      24 |         27 |           0 |
| D08                     |   33 |      27 |         68 |           0 |
| D11                     |    9 |      20 |         22 |           0 |
| D23                     |    9 |      19 |         36 |           0 |
| D24                     |  115 |      21 |        574 |           0 |
| D35                     |    1 |      15 |          0 |           0 |
| D47                     |    4 |      13 |          0 |           0 |
| 2011 AMC town extract   |    1 |     105 |          0 |           0 |
| 2011 AMC wards extract  |   99 |     105 |          0 |           0 |
| MoRTH Table 6.2 extract |    2 |      24 |          6 |           0 |

The 9 raw CSVs total 186 rows. The raw PDF has 266 pages, and the XLSX has 1,634 data rows overall, of which the processed AMC town/ward extracts use 1 + 99. None of the 12 raw sources contains latitude/longitude. Temporal coverage is mixed: 2011 Census, “as on Jan 2019” municipal extracts, 2014–18 city crime totals, and 2023/2024 MoRTH benchmark rows. Ward systems are unreconciled across 2011 (99 wards), 2019 (115 wards) and 2025–26 (29 election wards).

## 4. Supervised and unsupervised feasibility

### 4.1 Supervised learning — **NOT FEASIBLE**

Supervised learning requires a target variable observed at the same unit of analysis as the features. No such target exists here. The available feature tables are static inventories or aggregates; the only outcome-like tables are city-wide yearly totals or a two-year benchmark. There is no way to join them to trip/segment features without fabricating ward keys, coordinates or incident labels, all of which are prohibited by the project data policy.

The sample sizes would also be inadequate even with labels: 9 zones, 33 facilities, 115 ward-name rows and 99 historical wards are far below what is needed to fit and evaluate a safety classifier with any credible generalization claim. The data covers one city, mostly one 2019 snapshot, with unresolved provenance for several files.

**Conclusion:** No supervised classifier, regressor or ranking model can be legitimately trained from the current local datasets.

### 4.2 Unsupervised learning — **LIMITED, descriptive only**

It is mechanically possible to compute descriptive statistics, outlier scores or clusters from a subset of numeric columns, for example D08 facility counts or D24 pole totals. This is not a legitimate risk model:

- There is no outcome to validate any cluster against.
- Missingness is structural and high (for example D24's 574 `NA` cells).
- Key columns are unreliable or excluded (D24 duplicate ward name and pole arithmetic; D23 component anomalies; D47 coverage changes).
- Without coordinates or boundaries, clusters cannot be interpreted as spatial risk zones.
- administrative aggregates would dominate any distance metric.

**Conclusion:** Unsupervised techniques may be used only for exploratory, clearly labelled descriptive smoke tests. Their outputs must not be called risk scores, must not enter safety decisions, and must not be presented as validated model performance.

## 5. Suitable baseline model

**No trainable ML baseline is supported by the data.** The only defensible baseline currently available is the existing deterministic implementation:

- `apps/ai-service/app/services/risk_engine.py` computes `risk_score` from fixed contributions: base `0.2`, nighttime `0.15`, speed contribution `min(speed/400, 0.3)`, road type `0.2` for rural/unpaved/mountain or `0.1` for urban, and late-night hour `0.15` (00:00–04:00) or `0.1` (22:00–23:59), clamped to `[0, 1]`.
- The code explicitly states that factors are approximate rule contributions, **not trained SHAP values**.
- `apps/api/src/city-risk/city-risk-engine.service.ts` returns `INSUFFICIENT_DATA` for calculated city/location spatial risk and exposes only contextual indicators, exclusions, missing information, low confidence, explanation and limitations.
- `apps/ai-service/requirements.txt` declares `numpy` but no ML training/inference framework; the prior audit found `numpy` unused. No model artifacts exist in any common format (`.pkl`, `.joblib`, `.onnx`, `.pt`, `.tflite`, `.h5`, `.safetensors`).

If future incident-labeled, spatially verified data were supplied through an approved channel, a **regularized logistic regression** would be the appropriate first supervised baseline for a small tabular safety outcome: one-hot encoded categoricals, scaled numerics, calibrated probabilities, and SHAP explanations. A tree ensemble should only be considered after sample size and coverage materially improve. This is a future design option, **not a recommendation to train now and not a claim of current performance**.

## 6. Evaluation strategy and explainability

No evaluation was executed. No accuracy, precision, recall, AUC, calibration score or confidence interval is reported because no labels exist and no model was trained.

The following strategy would be required before any future model could be considered for use:

1. **Define the target explicitly.** Example: verified incident or emergency event within a defined trip segment and time window. Proxy labels from heuristic scores, ward names or aggregate totals are not acceptable.
2. **Freeze data provenance.** Record source hashes, extraction dates, units, null semantics and approved use policy for every feature. Keep excluded fields out of the feature matrix.
3. **Prevent leakage.** Split by time and spatial unit (ward/zone/trip), not by random row, so nearby locations and repeated trips do not appear in both train and test sets. Keep 2011 Census and MoRTH benchmark data out of training; they are historical/contextual only.
4. **Compare against baselines.** Compare any future model against the existing deterministic rule engine and a simple prevalence/constant baseline on the same holdout set.
5. **Use appropriate metrics.** For rare safety events, emphasize precision–recall AUC, recall at a fixed false-alert budget, precision, calibration (reliability curve, Brier score or expected calibration error), and decision utility. Report uncertainty with bootstrap intervals and subgroup results by zone, road type, time bucket and day type. Do not report a single “accuracy” as a safety claim.
6. **Validate drift and abstention.** Monitor feature availability and distribution shift; require an explicit `INSUFFICIENT_DATA` or low-confidence path whenever required features, coordinates or source provenance are missing.
7. **Explainability.** For any future model, provide per-prediction explanations with feature names, directions and magnitudes (for example SHAP values), plus global feature dependence, source file/row provenance, use policy, model version and limitations. Keep rule contributions distinct from model attributions. The response shape should follow the existing city-risk engine pattern: `calculatedRisk`, `contextualIndicators`, `missingInformation`, `dataConfidence`, `explanation`, `limitations` and `sources`.

## 7. Offline model storage and FastAPI integration requirements

### 7.1 Current state

- `POST /risk/assess` accepts `lat`, `lon`, `timestamp`, optional `speed_kmh`, `heading`, `road_type`, `is_night`; `RiskResponse` returns `risk_score` and `factors`.
- `lat`, `lon` and `heading` are accepted but unused by the risk engine. Invalid timestamps are silently ignored for the late-night factor.
- `AiService` calls `${AI_SERVICE_URL}/risk/assess` with a 5-second timeout and default base URL `http://ai-service:8000`; it maps `risk_score`/`factors`, persists `RiskAssessment` and converts all transport errors to `ServiceUnavailableException`.
- `RiskAssessment` stores `riskScore`, `factors` and `assessedAt` but no engine version, model version, dataset version or feature provenance.
- Cross-service e2e coverage mocks `HttpService`; FastAPI tests use `TestClient`. No real end-to-end integration test exists.
- The AI service Dockerfile copies only `app/`; `docker-compose.yml` defines no model volume or model-path environment variable. There is currently no offline artifact to load.
- Mobile offline storage contains `offline_queue`, `trip_locations` and `auth` tables only. There is no on-device model bundle or inference path.

### 7.2 Requirements before any model artifact is introduced

| Area               | Requirement                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Artifact layout    | Versioned, read-only directory such as `apps/ai-service/models/<model-name>/<semver>/` containing the serialized model, `metadata.json`, `model.card.md`, feature schema, training data manifest hash and `sha256sums`.         |
| Runtime dependency | Add only pinned inference dependencies actually required by the chosen artifact format. Do not assume scikit-learn, ONNX Runtime or a mobile runtime is already installed.                                                      |
| Image/build        | Update the AI Dockerfile to copy the model directory into the image, or mount a read-only volume in Compose. The current non-root `appuser` must be able to read the files. No network fetch at startup or inference.           |
| Configuration      | Add explicit settings such as `RISK_MODEL_PATH`, `RISK_MODEL_VERSION`, `RISK_MODEL_SHA256` and `RISK_MODEL_ENABLED`; keep `AI_SERVICE_URL` as the API-side service locator.                                                     |
| Startup validation | Verify artifact hash, schema version and expected feature list before enabling the model. On mismatch, do not silently use a stale model; return an explicit `UNAVAILABLE`/`FALLBACK_RULE_BASED` status.                        |
| Inference path     | Keep `/risk/assess` contract-compatible. Add model/engine version, feature availability, explanation, confidence and limitations to the response without removing existing `risk_score`/`factors` fields.                       |
| Feature provenance | Only verified, policy-approved features may be used. City-risk datasets cannot be joined to `lat`/`lon` without an official coordinate/boundary source; no geocoding or synthetic coordinates may be added.                     |
| Persistence        | Extend `RiskAssessment` with engine version, model version, dataset version and provenance metadata so every stored score is reproducible. This is a future schema change and was not made in this audit.                       |
| Offline behavior   | If a future offline/on-device model is required, ship a separately versioned, verified artifact with an Expo-compatible runtime. Do not derive it from mobile trip data until labeled outcomes and consent/licence terms exist. |
| Testing            | Add artifact hash/load tests, response-contract tests, a real API↔FastAPI integration test, and offline evaluation against a frozen holdout set before enabling any model.                                                      |

## 8. Prerequisites that would change the verdict

The classification would need to be revisited only if new, approved local data provided all of the following:

1. An explicit, observed safety outcome at incident/segment/ward-time level, with a documented definition and null semantics.
2. Stable identifiers and an approved crosswalk between the 2011, 2019 and 2025–26 ward systems.
3. Verified coordinates/boundaries from an approved licensed source, with no fabricated points.
4. Incident-level or ward/time-level features aligned to the label and covering more than a handful of observations.
5. Source hashes, licence/attribution, reference dates and a data dictionary for every delivered file.
6. A frozen evaluation protocol with spatial/temporal holdout and comparison against the existing rule baseline.

No such data is present locally. The request packages in `data/official_requests/` are drafts, not received datasets.

## 9. Conclusion

The repository has a well-documented, read-only local data preparation pipeline and an explainable deterministic risk engine. It does **not** have the labeled observations, spatial alignment, sample sizes or verified feature/target relationship required for supervised ML. Unsupervised work is mechanically possible but cannot support a safety claim.

**Final classification: NOT FEASIBLE** for training or deploying an offline ML risk model from the current local data. **LIMITED** applies only to descriptive data profiling and non-safety unsupervised smoke tests. No model was trained, no performance numbers are claimed, and no code, dataset, schema or database was changed.

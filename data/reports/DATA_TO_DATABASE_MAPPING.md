# NoctOwl — Data-to-Database Mapping (CSMC, Step 2)

**Status:** Read-only audit / mapping proposal  
**Date:** 2026-12-03  
**Scope:** Chhatrapati Sambhajinagar (CSMC) only; existing processed datasets and existing Prisma models only  
**No actions taken:** no DB inserts, no migrations, no Prisma schema changes, no application code changes, no raw/processed dataset modifications, no external requests.

## 1. Inputs inspected

| Type                 | Path                                                                                                                       | Notes                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Prisma schema        | `apps/api/prisma/schema.prisma`                                                                                            | Reviewed relevant models/enums/constraints                              |
| Prisma migrations    | `apps/api/prisma/migrations/`                                                                                              | 7 migrations; city-risk DB migration inspected in detail                |
| City-risk migration  | `apps/api/prisma/migrations/20261128093902_add_city_risk_database/migration.sql`                                           | PostGIS, tables, FKs, GIST, partial unique, CHECK constraints           |
| City-risk module     | `apps/api/src/city-risk/city-risk.controller.ts`                                                                           | Existing `GET /risk/zones/lookup`, additive `GET /risk/city-assessment` |
| City-risk module     | `apps/api/src/city-risk/city-risk.service.ts`                                                                              | DB spatial lookup against `City`/`RiskZone`/`RiskZoneScore`             |
| City-risk module     | `apps/api/src/city-risk/city-risk-engine.service.ts`                                                                       | Processed-data explainable baseline; no DB writes                       |
| City-risk module     | `apps/api/src/city-risk/city-risk.module.ts`                                                                               | Module wiring                                                           |
| City-risk DTOs       | `apps/api/src/city-risk/dto/lookup-risk-zone-query.dto.ts`, `apps/api/src/city-risk/dto/city-risk-assessment-query.dto.ts` | Query contracts                                                         |
| Processed data       | `data/processed/chhatrapati-sambhajinagar/*.csv`                                                                           | 13 processed CSVs; headers inspected                                    |
| Data prep report     | `data/reports/DATA_PREPARATION_REPORT.md`                                                                                  | Validation/reconciliation summary                                       |
| Reconciliation plan  | `data/DATA_RECONCILIATION_PLAN.md`                                                                                         | Exclusion/caveat policy                                                 |
| City risk engine doc | `docs/CITY_RISK_ENGINE.md`                                                                                                 | Current baseline behavior/limitations                                   |

## 2. Relevant existing Prisma models and fields

### 2.1 `City` (`apps/api/prisma/schema.prisma`)

| Field         | Type                                          | Null/Default           | Constraints/notes            |
| ------------- | --------------------------------------------- | ---------------------- | ---------------------------- |
| `id`          | `String`                                      | `@id @default(uuid())` | PK                           |
| `slug`        | `String`                                      | required, unique       | `@@unique`/`@unique`         |
| `name`        | `String`                                      | required               |                              |
| `countryCode` | `String`                                      | required               |                              |
| `region`      | `String?`                                     | nullable               |                              |
| `timezone`    | `String`                                      | required               |                              |
| `centerLat`   | `Float`                                       | required               | CHECK -90..90 in migration   |
| `centerLon`   | `Float`                                       | required               | CHECK -180..180 in migration |
| `boundary`    | `Unsupported("geometry(MultiPolygon,4326)")?` | nullable               | GIST index in migration      |
| `active`      | `Boolean`                                     | default `true`         | indexed                      |
| `createdAt`   | `DateTime`                                    | default `now()`        |                              |
| `updatedAt`   | `DateTime`                                    | `@updatedAt`           |                              |
| `zones`       | `RiskZone[]`                                  | relation               |                              |

### 2.2 `RiskZone`

| Field         | Type                                         | Null/Default           | Constraints/notes                           |
| ------------- | -------------------------------------------- | ---------------------- | ------------------------------------------- |
| `id`          | `String`                                     | `@id @default(uuid())` | PK                                          |
| `cityId`      | `String`                                     | required               | FK -> `City.id`, cascade                    |
| `slug`        | `String`                                     | required               | unique with `cityId`                        |
| `name`        | `String`                                     | required               |                                             |
| `zoneType`    | `RiskZoneType`                               | default `LOCALITY`     | enum: `LOCALITY, WARD, PRECINCT, GRID_CELL` |
| `boundary`    | `Unsupported("geometry(MultiPolygon,4326)")` | required               | GIST index                                  |
| `centroidLat` | `Float`                                      | required               | CHECK -90..90                               |
| `centroidLon` | `Float`                                      | required               | CHECK -180..180                             |
| `areaSqKm`    | `Float?`                                     | nullable               | CHECK null or >=0                           |
| `attributes`  | `Json?`                                      | nullable               | flexible metadata                           |
| `active`      | `Boolean`                                    | default `true`         | indexed with `cityId`                       |
| `createdAt`   | `DateTime`                                   | default `now()`        |                                             |
| `updatedAt`   | `DateTime`                                   | `@updatedAt`           |                                             |
| `scores`      | `RiskZoneScore[]`                            | relation               |                                             |

### 2.3 `RiskDataSource`

| Field            | Type                 | Null/Default           | Constraints/notes                                                      |
| ---------------- | -------------------- | ---------------------- | ---------------------------------------------------------------------- |
| `id`             | `String`             | `@id @default(uuid())` | PK                                                                     |
| `code`           | `String`             | required, unique       | natural idempotency key                                                |
| `name`           | `String`             | required               |                                                                        |
| `sourceType`     | `DataSourceType`     | required               | enum: `OFFICIAL_OPEN_DATA, OSM_DERIVED, COMMUNITY, SYNTHETIC_BASELINE` |
| `publisher`      | `String?`            | nullable               |                                                                        |
| `url`            | `String?`            | nullable               |                                                                        |
| `license`        | `String?`            | nullable               |                                                                        |
| `refreshCadence` | `String?`            | nullable               |                                                                        |
| `lastIngestedAt` | `DateTime?`          | nullable               |                                                                        |
| `metadata`       | `Json?`              | nullable               |                                                                        |
| `active`         | `Boolean`            | default `true`         |                                                                        |
| `createdAt`      | `DateTime`           | default `now()`        |                                                                        |
| `updatedAt`      | `DateTime`           | `@updatedAt`           |                                                                        |
| `ingestionRuns`  | `RiskIngestionRun[]` | relation               |                                                                        |
| `scores`         | `RiskZoneScore[]`    | relation               |                                                                        |

### 2.4 `RiskIngestionRun`

| Field             | Type                  | Null/Default           | Constraints/notes                           |
| ----------------- | --------------------- | ---------------------- | ------------------------------------------- |
| `id`              | `String`              | `@id @default(uuid())` | PK                                          |
| `sourceId`        | `String`              | required               | FK -> `RiskDataSource.id`, cascade          |
| `datasetVersion`  | `String`              | required               |                                             |
| `status`          | `RiskIngestionStatus` | default `PENDING`      | enum: `PENDING, RUNNING, COMPLETED, FAILED` |
| `recordsRead`     | `Int`                 | default 0              |                                             |
| `recordsUpserted` | `Int`                 | default 0              |                                             |
| `recordsSkipped`  | `Int`                 | default 0              |                                             |
| `startedAt`       | `DateTime`            | default `now()`        | indexed with `sourceId`                     |
| `completedAt`     | `DateTime?`           | nullable               |                                             |
| `errorMessage`    | `String?`             | nullable               |                                             |
| `metadata`        | `Json?`               | nullable               |                                             |
| `scores`          | `RiskZoneScore[]`     | relation               |                                             |

### 2.5 `RiskZoneScore`

| Field            | Type             | Null/Default           | Constraints/notes                                          |
| ---------------- | ---------------- | ---------------------- | ---------------------------------------------------------- |
| `id`             | `String`         | `@id @default(uuid())` | PK                                                         |
| `riskZoneId`     | `String`         | required               | FK -> `RiskZone.id`, cascade                               |
| `sourceId`       | `String`         | required               | FK -> `RiskDataSource.id`, restrict                        |
| `ingestionRunId` | `String?`        | nullable               | FK -> `RiskIngestionRun.id`, set null                      |
| `category`       | `RiskCategory`   | required               | enum: `OVERALL, CRIME, ACCIDENT, LIGHTING, INFRASTRUCTURE` |
| `timeBucket`     | `RiskTimeBucket` | default `ALL_HOURS`    | enum: `ALL_HOURS, DAY, EVENING, LATE_NIGHT`                |
| `dayType`        | `RiskDayType`    | default `ALL`          | enum: `ALL, WEEKDAY, WEEKEND`                              |
| `riskScore`      | `Float`          | required               | CHECK 0..1                                                 |
| `incidentCount`  | `Int?`           | nullable               | CHECK null or >=0                                          |
| `severityIndex`  | `Float?`         | nullable               |                                                            |
| `confidence`     | `Float`          | default 1.0            | CHECK 0..1                                                 |
| `features`       | `Json?`          | nullable               |                                                            |
| `sourceVersion`  | `String?`        | nullable               |                                                            |
| `effectiveFrom`  | `DateTime`       | default `now()`        |                                                            |
| `effectiveTo`    | `DateTime?`      | nullable               | CHECK null or >= effectiveFrom                             |
| `isCurrent`      | `Boolean`        | default `true`         | partial unique current snapshot                            |
| `createdAt`      | `DateTime`       | default `now()`        |                                                            |

**Migration-level protections (critical):**

- `RiskZoneScore_current_unique_idx` UNIQUE on (`riskZoneId`,`sourceId`,`category`,`timeBucket`,`dayType`) WHERE `isCurrent=true`.
- GIST indexes on `City.boundary`, `RiskZone.boundary`.
- CHECK constraints for lat/lon, score/confidence, incidentCount, effective window, area.

### 2.6 `AurangabadRiskSegment`

- **Not present** in `apps/api/prisma/schema.prisma`.
- **Not present** in any migration under `apps/api/prisma/migrations/`.
- No application code references found by schema/migration inspection. Any mapping to `AurangabadRiskSegment` is currently **unsupported** until a schema/model is explicitly designed and approved.

## 3. Processed CSV inventory (actual columns)

All paths below are under `data/processed/chhatrapati-sambhajinagar/`.

|   # | Processed file                                                | Rows (validation) | Columns | Actual columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --: | ------------------------------------------------------------- | ----------------: | ------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `D01CityProfile_6.processed.csv`                              |                 1 |      21 | `city_name, zone_name, ward_name, ward_no, area_in_sq_km, total_population_in_thousands, population_male_in_thousands, population_female_in_thousands, population_children_aged_0_14_in_thousands, population_youth_aged_15_24_in_thousands, population_adults_aged_25_60_in_thousands, population_senior_citizens_aged_60_in_thousands, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag`                                                                                                                                                               |
|   2 | `D05-PublicAmenities_3.processed.csv`                         |                 1 |      28 | `city_name, zone_name, ward_name, ward_no, no_of_public_primary_schools, no_of_public_secondary_schools, no_of_public_higher_secondary_schools, no_of_kindergartens, no_of_schools_for_specially_abled_blind_deaf_autistic, no_of_graduation_colleges, no_of_post_graduation_colleges, no_of_public_toilets, no_of_dispensaries_primary_hospitals, no_of_public_hospitals, no_of_libraries, no_of_community_centers, no_of_parks_and_gardens, no_of_aadhar_enrollment_centers, no_of_licensed_hawkers, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag` |
|   3 | `D06-CommunityFacilities_5.processed.csv`                     |                 4 |      16 | `city_name, zone_name, ward_name, ward_no, type_community_hall_auditorium_convention_center_swimming_pools_sports_ground_theatre, facility_name, capacity_wherever_applicable, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag`                                                                                                                                                                                                                                                                                                                         |
|   4 | `D07-CitizenFacilitationCenters_5.processed.csv`              |                 9 |      24 | `city_name, zone_name, ward_name, ward_no, name_and_address, staff_count_deployed, total_no_citizen_services_available, facilities_for_specially_abled_person_available_yes_no, drinking_water_available_yes_no, digital_payments_modes_and_channels_available_yes_no, average_monthly_footfall, self_service_kiosk_available_yes_no, wi_fi_availability_yes_no, queue_management_system_available_yes_no, helpdesk_services_available_yes_no, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag`                                                         |
|   5 | `D08-HealthInfrastructure_11.processed.csv`                   |                33 |      27 | `city_name, zone_no, zone_name, ward_name, ward_no, facility_name, type_hospital_nursing_home_lab, class_public_private, level_primary_secondary_tertiary, pharmacy_available_yes_no, number_of_beds_in_emergency_wards, number_of_beds_in_facility_type, number_of_doctors_physicians, number_of_nurses, number_of_midwives_professional, average_monthly_patient_footfall, ambulance_service_available, count_of_ambulance, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag`                                                                          |
|   6 | `D11-WaterandSanitation_10.processed.csv`                     |                 9 |      20 | `city_name, zone_name, ward_name, ward_no, total_number_of_households_hh, hh_part_of_the_city_sewerage_network, number_of_households_with_toilets, number_of_free_public_toilets_female, number_of_free_public_toilets_male, number_of_paid_public_toilets_female, number_of_paid_public_toilets_male, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag`                                                                                                                                                                                                 |
|   7 | `D23-Roads_4.processed.csv`                                   |                 9 |      19 | `city_name, zone_name, ward_name, ward_no, length_of_roads_in_km, length_of_tar_roads_in_km, length_of_concrete_roads_in_km, length_of_roads_with_footpaths_on_both_sides_in_km, length_of_roads_with_footpaths_on_one_side_in_km, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag, road_component_diff_km`                                                                                                                                                                                                                                             |
|   8 | `D24StreetLights_8.processed.csv`                             |               115 |      21 | `city_name, zone_name, ward_name, number_of_poles, no_of_poles_of_led_bulbs, no_of_poles_with_conventional_non_led_lights, total_length_of_roads_in_km, number_of_street_lights_poles_per_km_of_road, total_no_of_streets, no_of_streets_with_adequate_street_lighting_facilties, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag, led_plus_conventional, led_conv_matches_poles`                                                                                                                                                                       |
|   9 | `D35-Intersections.processed.csv`                             |                 1 |      15 | `city_name, zone_name, ward_name, ward_no, no_of_intersections_junctions, total_number_of_operational_signalized_intersections, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag`                                                                                                                                                                                                                                                                                                                                                                        |
|  10 | `D47-Crimes_12.processed.csv`                                 |                 4 |      13 | `city_name, year, total_number_of_crimes_recorded, source_file, source_row_number, source_city_name_raw, historical_name_note, use_policy, use_policy_note, excluded_from, processing_timestamp_utc, quality_flag, crime_type_range_raw`                                                                                                                                                                                                                                                                                                                                                                                                                               |
|  11 | `DDW_PCA2719_2011_AMC_town.processed.csv`                     |                 1 |     105 | Census PCA columns (`state`..`non_work_f`) + `source_file, source_sheet, source_extract, source_row_in_extract, historical_vintage, historical_name_note, use_policy, use_policy_note, excluded_from, quality_flag, processing_timestamp_utc`                                                                                                                                                                                                                                                                                                                                                                                                                          |
|  12 | `DDW_PCA2719_2011_AMC_wards.processed.csv`                    |                99 |     105 | Same schema as AMC town extract, 99 ward rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
|  13 | `morth_road_accidents_2024_table6_2_aurangabad.processed.csv` |                 2 |      24 | `source_file, source_table, source_page_pdf_1_based, source_page_printed, row_label, historical_name_note, accidents_2023, accidents_2024, accidents_rank_2023, accidents_rank_2024, killed_2023, killed_2024, killed_rank_2023, killed_rank_2024, injured_2023, injured_2024, injured_rank_2023, injured_rank_2024, unit, use_policy, use_policy_note, excluded_from, quality_flag, processing_timestamp_utc`                                                                                                                                                                                                                                                         |

## 4. Source-to-model mapping table

Classification legend: **Directly mappable** | **Requires transformation** | **Contextual only** | **Excluded** | **Unsupported**.

### 4.1 Dataset-level mapping

| Source path                                                                                            | Target model(s)                                                                   | Mapping classification              | Safe fit                              | Key mapping decision                                                                                                                  | Limitations                                                                         |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `data/processed/chhatrapati-sambhajinagar/D01CityProfile_6.processed.csv`                              | `RiskDataSource` metadata only; no `RiskZoneScore`                                | Excluded (for scoring/denominators) | No for score/zone                     | Keep only as source provenance; do not map population to scoring fields                                                               | Unit mismatch, gender sum mismatch, 2011 reference unresolved                       |
| `data/processed/chhatrapati-sambhajinagar/D05-PublicAmenities_3.processed.csv`                         | `RiskDataSource`, optional `City`/aggregate context (no existing aggregate table) | Contextual only                     | Partial                               | May populate source metadata and future aggregate context; not `RiskZoneScore`                                                        | City aggregate; no wards/zones; toilet coverage excluded                            |
| `data/processed/chhatrapati-sambhajinagar/D06-CommunityFacilities_5.processed.csv`                     | `RiskDataSource` metadata only                                                    | Excluded                            | No                                    | Provenance only; do not ingest as counts/capacity facts                                                                               | Aggregate extract, unconfirmed counts/capacity, portal size mismatch                |
| `data/processed/chhatrapati-sambhajinagar/D07-CitizenFacilitationCenters_5.processed.csv`              | `RiskDataSource`, optional aggregate context                                      | Contextual only                     | Partial                               | Zone aggregates can be stored only in a separate aggregate/context model or JSON metadata, not as spatial zone scores                 | No facility IDs/addresses/coords; portal size mismatch                              |
| `data/processed/chhatrapati-sambhajinagar/D08-HealthInfrastructure_11.processed.csv`                   | `RiskDataSource`; future facility model (not present)                             | Contextual only                     | Partial                               | Inventory fields usable as contextual records; cannot become `RiskZone`/`RiskZoneScore` without verified geometry and ward resolution | No coordinates; Masnatpur ward unresolved; zone 5/6 collision; midwife/ambulance NA |
| `data/processed/chhatrapati-sambhajinagar/D11-WaterandSanitation_10.processed.csv`                     | `RiskDataSource`, optional aggregate context                                      | Contextual only                     | Partial                               | Zone aggregates contextual only; keep separate from D05                                                                               | Toilet definition conflict; zone aggregate                                          |
| `data/processed/chhatrapati-sambhajinagar/D23-Roads_4.processed.csv`                                   | `RiskDataSource`, optional aggregate context                                      | Contextual only                     | Partial                               | Only `length_of_roads_in_km` total may be contextual; components excluded                                                             | No geometry; H-4 and component shares excluded                                      |
| `data/processed/chhatrapati-sambhajinagar/D24StreetLights_8.processed.csv`                             | `RiskDataSource`, optional aggregate context                                      | Contextual only                     | Partial                               | Only indicative `number_of_poles` may be contextual; LED/density/adequacy excluded                                                    | No ward number/zone/coords; duplicate Sanjay nagar                                  |
| `data/processed/chhatrapati-sambhajinagar/D35-Intersections.processed.csv`                             | `RiskDataSource` metadata only                                                    | Excluded                            | No                                    | City context quote only; no model field mapping                                                                                       | Identifier columns are counts, not IDs                                              |
| `data/processed/chhatrapati-sambhajinagar/D47-Crimes_12.processed.csv`                                 | `RiskDataSource` metadata only                                                    | Excluded                            | No                                    | **Do not map to `RiskZoneScore.category=CRIME` or any scoring field**                                                                 | Changing crime-type coverage by year; not comparable                                |
| `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_town.processed.csv`                     | `RiskDataSource` metadata / historical reference store                            | Contextual only (historical)        | No for current `City`/`RiskZoneScore` | Keep as historical 2011 baseline only; never current denominator                                                                      | 2011 vintage, 99-ward system, no coords                                             |
| `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_wards.processed.csv`                    | `RiskDataSource` metadata / historical reference store                            | Contextual only (historical)        | No for current `RiskZone`             | No ward crosswalk; cannot map to current 115/29 systems                                                                               | Historical only; no geometry                                                        |
| `data/processed/chhatrapati-sambhajinagar/morth_road_accidents_2024_table6_2_aurangabad.processed.csv` | `RiskDataSource`, optional benchmark context                                      | Contextual only (benchmark)         | Partial                               | Benchmark metadata/context only; not `RiskZoneScore` and not road-segment risk                                                        | City-level benchmark, no local coordinates/segments                                 |

### 4.2 Field-level mapping (representative, by model target)

#### A. `RiskDataSource` (best-fit existing model for provenance)

| Source field (common)                   | Target                                                                | Classification          | Transform                                                 | Notes                                                 |
| --------------------------------------- | --------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------- | ----------------------------------------------------- |
| `source_file`                           | `RiskDataSource.code` / `metadata.sourceFile`                         | Requires transformation | Normalize to stable code, e.g. `csmc_d08_health_infra_v1` | Do not use raw filename alone if versioning needed    |
| `use_policy`                            | `RiskDataSource.metadata.usePolicy`                                   | Directly mappable       | none                                                      | Preserve as audit metadata                            |
| `use_policy_note`                       | `RiskDataSource.metadata.usePolicyNote`                               | Directly mappable       | none                                                      |                                                       |
| `excluded_from`                         | `RiskDataSource.metadata.excludedFrom`                                | Directly mappable       | none                                                      |                                                       |
| `quality_flag`                          | `RiskDataSource.metadata.qualityFlags`                                | Requires transformation | split by `;` into array                                   |                                                       |
| `processing_timestamp_utc`              | `RiskDataSource.metadata.processingTimestampUtc` / ingestion metadata | Requires transformation | parse ISO timestamp                                       | Not same as `lastIngestedAt` unless actually ingested |
| `historical_name_note`                  | `RiskDataSource.metadata.historicalNameNote`                          | Directly mappable       | none                                                      |                                                       |
| `historical_vintage` (XLSX extracts)    | `RiskDataSource.metadata.historicalVintage`                           | Directly mappable       | none                                                      | Keep historical                                       |
| `source_table`, `source_page_*` (MoRTH) | `RiskDataSource.metadata.citation`                                    | Directly mappable       | none                                                      |                                                       |

#### B. `RiskIngestionRun` (if/when ingestion is built)

| Source/context                        | Target                               | Classification          | Transform                           | Notes                          |
| ------------------------------------- | ------------------------------------ | ----------------------- | ----------------------------------- | ------------------------------ |
| Processed file SHA256 / manifest hash | `datasetVersion`                     | Requires transformation | use manifest hash or version string | Must be stable for idempotency |
| CSV row count                         | `recordsRead`                        | Directly mappable       | count rows                          |                                |
| Upsert outcome                        | `recordsUpserted` / `recordsSkipped` | Requires transformation | compute during ingest               | No ingestion performed now     |
| Validation errors                     | `errorMessage` / `metadata.errors`   | Requires transformation | structured error capture            |                                |
| Run status                            | `status`                             | Directly mappable       | lifecycle-managed                   |                                |

#### C. `City` (CSMC record only)

| Source field                      | Target                     | Classification                  | Transform                                                           | Notes                                   |
| --------------------------------- | -------------------------- | ------------------------------- | ------------------------------------------------------------------- | --------------------------------------- |
| `city_name` / known CSMC identity | `City.name`                | Requires transformation         | canonicalize to "Chhatrapati Sambhajinagar (CSMC)" or approved name | Raw sources use historical "Aurangabad" |
| constant                          | `City.slug`                | Requires transformation         | stable slug e.g. `chhatrapati-sambhajinagar-csmc`                   | Idempotency key                         |
| constant                          | `City.countryCode`         | Requires transformation         | `IN`                                                                |                                         |
| constant                          | `City.timezone`            | Requires transformation         | `Asia/Kolkata`                                                      |                                         |
| none in processed datasets        | `City.centerLat/centerLon` | Unsupported from processed data | requires verified source                                            | **Do not fabricate**                    |
| none in processed datasets        | `City.boundary`            | Unsupported from processed data | requires verified geometry                                          | **Do not fabricate**                    |

#### D. `RiskZone`

| Source field               | Target                             | Classification                | Transform                                               | Notes                                      |
| -------------------------- | ---------------------------------- | ----------------------------- | ------------------------------------------------------- | ------------------------------------------ |
| D08/D11/D23 `zone_name`    | `RiskZone.name`                    | Requires transformation       | normalize zone naming; resolve zone 5/6 collision first | Current labels inconsistent across sources |
| D08 `zone_no`              | `RiskZone.slug`/attributes         | Requires transformation       | only after official zone master confirmation            | Zone 5/6 same name in D08                  |
| D24 `ward_name`            | `RiskZone.name` candidate          | Unsupported for direct ingest | needs official ward master + geometry                   | No ward number; duplicate Sanjay nagar     |
| D08 `ward_no`/`ward_name`  | `RiskZone` candidate               | Unsupported for direct ingest | needs official 2019 master + geometry                   | 32 facility wards only, not complete 115   |
| XLSX 2011 wards            | `RiskZone` historical only         | Excluded for current zone     | historical reference only                               | 99 wards, 2011 vintage                     |
| none in processed datasets | `RiskZone.boundary`                | Unsupported                   | verified geometry required                              | required field in schema                   |
| none in processed datasets | `RiskZone.centroidLat/centroidLon` | Unsupported                   | verified geometry required                              | required fields                            |

#### E. `RiskZoneScore` (most constrained)

| Source                | Target                                        | Classification                                 | Transform                                         | Notes                                                           |
| --------------------- | --------------------------------------------- | ---------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| D47 crime totals      | `category=CRIME`, `incidentCount`/`riskScore` | **Excluded**                                   | none allowed                                      | Changing crime-type coverage; do not use for scoring            |
| D23 road totals       | `category=INFRASTRUCTURE` score               | Contextual only / Unsupported as numeric score | would require defensible scoring model + geometry | Aggregate only; no spatial zone; component anomalies            |
| D24 streetlights      | `category=LIGHTING` score                     | Contextual only / Unsupported as numeric score | would require defensible scoring model + geometry | LED/density/adequacy excluded                                   |
| D08 health inventory  | `category=INFRASTRUCTURE`/`OVERALL` score     | Unsupported as numeric score                   | would require verified locations + normalization  | No coordinates; incomplete coverage semantics                   |
| MoRTH benchmark       | `category=ACCIDENT` city benchmark            | Contextual only                                | cannot map to local `RiskZoneScore`               | Not local segment/zone risk                                     |
| any processed dataset | `riskScore`                                   | Unsupported/Requires transformation (future)   | only with approved formula + evidence             | Current baseline returns INSUFFICIENT_DATA for calculated score |
| source metadata       | `sourceVersion`, `features`, `confidence`     | Requires transformation                        | explicit provenance packaging                     | Confidence must not be fabricated as high                       |

## 5. Field classification summary

| Classification          |   Count (dataset-level) | Datasets/fields                                                                                                                                                                                                         |
| ----------------------- | ----------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directly mappable       |                 Limited | Provenance metadata fields (`use_policy`, notes, citation fields) to `RiskDataSource.metadata`/JSON; row counts to ingestion run counters when ingested                                                                 |
| Requires transformation |                Moderate | Source codes, timestamps, quality flag splitting, CSMC canonical identity, dataset version/hash, any future aggregate packaging                                                                                         |
| Contextual only         |              7 datasets | D05, D07, D08, D11, D23, D24, MoRTH benchmark; XLSX historical reference only                                                                                                                                           |
| Excluded                | 4 datasets / key fields | D01 denominators; D06 counts/capacity; D35 identifiers; D47 crime scoring/trends/rates; D23 components/H-4; D24 LED/density/adequacy; D05/D11 toilet coverage comparison                                                |
| Unsupported             |           Cross-cutting | Any spatial mapping without verified coordinates/boundaries; `City.boundary/center`, `RiskZone.boundary/centroid` from processed data; `AurangabadRiskSegment`; numeric `RiskZoneScore` from current processed evidence |

## 6. Can city-level aggregates fit existing models safely?

| Existing model     | Safe fit for city-level aggregates?            | Assessment                                                                                                                                                                                | Conditions                                                                                |
| ------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `City`             | **Partial**                                    | Can hold canonical CSMC identity, but not aggregate metrics.                                                                                                                              | `centerLat/centerLon/boundary` require verified geometry; do not fabricate.               |
| `RiskZone`         | **No (for current aggregates)**                | Requires polygon boundary + centroid; processed data has no verified geometry.                                                                                                            | Would need verified boundary source and approved zone definition.                         |
| `RiskZoneScore`    | **No / Unsafe for current aggregate-as-score** | Requires `riskZoneId`, numeric `riskScore` 0..1, confidence semantics, and current-snapshot uniqueness. Current processed data does not support defensible numeric zone/city risk scores. | Only possible after verified zones + approved scoring formula + provenance; D47 excluded. |
| `RiskDataSource`   | **Yes**                                        | Best existing fit for provenance/metadata about processed datasets.                                                                                                                       | Store dataset identifiers, citations, use policy, quality flags, hashes in metadata.      |
| `RiskIngestionRun` | **Yes**                                        | Fit for ingestion audit trail.                                                                                                                                                            | Only when ingestion is implemented; must record datasetVersion/hash and counts.           |

**Conclusion:** City-level aggregates **cannot be safely represented as `RiskZoneScore` records** with current evidence. They can be safely represented as **provenance/metadata** (`RiskDataSource`, `RiskIngestionRun`) or as a dedicated aggregate/context model if persistence is required.

## 7. Is a separate aggregate model necessary?

**Recommendation: Yes, if aggregate persistence is required.**

Reasoning:

- `RiskZoneScore` is spatial/zone-scoped and semantically implies a numeric risk score with confidence and current-snapshot uniqueness. Current CSMC aggregates are mostly contextual, excluded, or unsupported for numeric scoring.
- `City.attributes`/`RiskDataSource.metadata` can hold small provenance, but not a clean queryable aggregate model with per-indicator traceability, exclusions, and vintage separation.
- A separate model (e.g., `CityRiskAggregate` / `CityContextIndicator` - name TBD, **not created now**) would avoid overloading `RiskZoneScore`, preserve explainability, and keep historical/current separation explicit.

**Minimum fields a future aggregate model would need (design recommendation only):**

- `id`, `cityId`, `sourceId`, `ingestionRunId?`
- `indicatorKey` (stable), `domain`, `status` (`CONTEXTUAL|EXCLUDED|UNSUPPORTED|INSUFFICIENT_DATA`)
- `valueNumeric?`, `valueText?`, `unit?`
- `vintage` / `referencePeriod` / `effectiveFrom` / `effectiveTo`
- `confidence`, `usePolicy`, `qualityFlags[]`, `explanation`, `limitations`
- `sourceFile`, `sourceRowNumber?`, `rawRef` JSON
- Unique/idempotency key on (`cityId`,`sourceId`,`indicatorKey`,`referencePeriod`,`datasetVersion`)

**Do not create this model now** without approval.

## 8. Idempotency keys and duplicate protection requirements

| Entity                       | Existing protection                                                                                                | Required idempotency key (recommended)                                                                                                   | Duplicate protection requirement                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RiskDataSource`             | `code` unique                                                                                                      | `code = csmc:<dataset>:<vintage-or-version>`                                                                                             | Upsert by `code`; never create duplicate source rows for same dataset version identity.                                                                               |
| `RiskIngestionRun`           | index only; no natural unique                                                                                      | (`sourceId`,`datasetVersion`,`startedAt`) not sufficient; prefer deterministic `runKey` in metadata or new unique column **if approved** | Prevent duplicate completed runs for same source+dataset hash; at minimum check existing COMPLETED run with same `datasetVersion`.                                    |
| `City`                       | `slug` unique                                                                                                      | `slug=chhatrapati-sambhajinagar-csmc`                                                                                                    | Upsert by slug.                                                                                                                                                       |
| `RiskZone`                   | (`cityId`,`slug`) unique                                                                                           | slug namespaced by vintage/system: `csmc-2019-zone-a1`, `csmc-ward-2011-0001` etc.                                                       | Do not merge vintages; no positional/fuzzy mapping.                                                                                                                   |
| `RiskZoneScore`              | partial unique current snapshot (`riskZoneId,sourceId,category,timeBucket,dayType` WHERE `isCurrent=true`); CHECKs | same key + `sourceVersion/effectiveFrom` policy                                                                                          | On ingest, close previous current snapshot (`isCurrent=false`, set `effectiveTo`) before inserting new current; transactional. Reject out-of-range scores/confidence. |
| Processed CSV row provenance | none in DB currently                                                                                               | (`source_file`,`source_row_number`,`dataset_hash`)                                                                                       | For any future row-level ingestion, store provenance and dedupe on deterministic row key.                                                                             |
| D24 duplicate ward name      | N/A                                                                                                                | do not dedupe by name                                                                                                                    | `Sanjay nagar` appears twice with different values; cannot be collapsed without official ward master.                                                                 |
| D47 yearly rows              | N/A                                                                                                                | (`source_file`,`year`,`crime_type_range_raw`)                                                                                            | Excluded from scoring; if stored for provenance, keep year+coverage range distinct.                                                                                   |

## 9. Missing data required for `AurangabadRiskSegment` records

`AurangabadRiskSegment` is **not present** in Prisma schema or migrations. Therefore no records can be mapped or inserted. If such a model is planned, the following minimum data would be required before any record creation:

| Required data                                                          | Why required                               | Present in processed data?           |       Status        |
| ---------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------ | :-----------------: |
| Approved Prisma model/schema & migration                               | No table/model exists                      | N/A                                  |       Missing       |
| Stable segment identifier scheme                                       | Idempotency/dedupe                         | No                                   |       Missing       |
| Verified segment geometry (LineString/Polygon/Multi*), CRS EPSG:4326   | Spatial risk/joins; no fabrication allowed | No                                   |       Missing       |
| Segment-to-road mapping (official)                                     | Link risk to actual road segments          | No                                   |       Missing       |
| Verified coordinates/boundaries for source features                    | Spatial attribution                        | No                                   |       Missing       |
| Temporal coverage metadata                                             | Historical/current separation              | Partial in source metadata           |     Incomplete      |
| Defensible scoring formula & feature weights                           | `riskScore`/confidence must be explainable | No                                   |       Missing       |
| Source provenance & dataset version/hash                               | Auditability/idempotency                   | Partial (processing metadata exists) |       Partial       |
| Quality gates / exclusion rules                                        | Prevent unsafe D47/D01/D23/D24 misuse      | Documented in reconciliation         | Needs formalization |
| Official ward/zone crosswalk (if segment aggregation needed)           | Avoid wrong joins                          | No                                   |       Missing       |
| Local accident/crime/lighting observations with verified location/time | Segment-level risk evidence                | No (MoRTH is city benchmark only)    |       Missing       |

**Do not create `AurangabadRiskSegment` records or schema changes without explicit approval.**

## 10. Recommendations (no implementation performed)

1. **Keep current DB spatial model for what it is:** `City/RiskZone/RiskZoneScore` are suitable for verified, geometry-backed, precomputed zone scores. Do not force unverified city aggregates into `RiskZoneScore`.
2. **Use `RiskDataSource` + `RiskIngestionRun` for provenance first:** register processed datasets with stable codes, hashes, use policy, and quality flags.
3. **Add a separate aggregate/context model only with approval:** if CSMC aggregate indicators must be queryable from DB, design a dedicated model; do not overload `RiskZoneScore`.
4. **Do not ingest D47 as crime score/rate/trend.** Keep only as excluded provenance if needed.
5. **Do not infer geometry.** Any `RiskZone`/segment ingestion requires verified boundary/coordinate source.
6. **Formalize idempotency:** dataset hash as version, deterministic source codes, transactional current-snapshot rollover for `RiskZoneScore`.
7. **Historical/current separation:** 2011 Census and 2023-24 MoRTH benchmark must be labeled by vintage/reference period; never used as current denominators or local segment risk.

## 11. Audit conclusion

- Existing relevant models: `City`, `RiskZone`, `RiskZoneScore`, `RiskDataSource`, `RiskIngestionRun`.
- `AurangabadRiskSegment`: **absent**.
- Processed datasets: 13 CSVs inspected; all have provenance columns and reconciliation flags.
- Safe direct DB fit today: **provenance/ingestion metadata only** (`RiskDataSource`, `RiskIngestionRun`).
- Unsafe/unsupported today: numeric `RiskZoneScore` ingestion from current processed CSMC aggregates; any geometry-dependent `City`/`RiskZone`/segment mapping; any D47 scoring use.
- Separate aggregate model: **recommended if persistence is required**, but not created.

_End of read-only mapping audit. Awaiting approval before any schema/migration/ingestion implementation._

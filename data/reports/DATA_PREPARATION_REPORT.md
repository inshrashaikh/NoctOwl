# NoctOwl — Data Preparation Report (Available Data Only)

**Generated (UTC):** 2026-12-02T20:30:13.548187+00:00  
**Mode:** Available Data Only Execution Mode  
**Scope:** Existing local datasets in `data/raw/chhatrapati-sambhajinagar/`  
**No actions taken:** no external requests, no downloads, no scraping, no DB/Docker, no app/schema changes, no commits/pushes.

## 1. Phase 1 — Inventory

### 1.1 Raw file inventory and SHA-256 verification

| File | Type | Size (bytes) | SHA-256 | Matches manifest/quality hash | Policy | Issues |
|------|------|-------------:|---------|:-----------------------------:|--------|--------|
| `D01CityProfile_6.csv` | CSV | 419 | `cc9f1288dd86695aa5501de12438fd52de9becd78b9f38bfa2f89bbc10321987` | YES | EXCLUDE | R2 |
| `D05-PublicAmenities_3.csv` | CSV | 583 | `99216fc6e6a35136694a9bd82ead745e1f8897a82142c097f3eae34df4e87643` | YES | USE_WITH_CAVEAT | A2 |
| `D06-CommunityFacilities_5.csv` | CSV | 597 | `f79d676b3e8992f3f67ff81d2c1109adca390a6f8101e0f2fc41d146e961118c` | YES | EXCLUDE | R5 |
| `D07-CitizenFacilitationCenters_5.csv` | CSV | 1104 | `28f92d798f5348e34fe413034b40586865b8696bc8c3cbe09672eaf3983d08ca` | YES | USE_WITH_CAVEAT | R6 |
| `D08-HealthInfrastructure_11.csv` | CSV | 4887 | `57279e1341ab2e6e2a3ba30e33aa1991f6143c6b77332b601c646e7f9bbe7c61` | YES | USE_WITH_CAVEAT | A3, R7 |
| `D11-WaterandSanitation_10.csv` | CSV | 807 | `fe09be4ed15dc866706077f0cda76757da1bbf5cdfded87efe28dd654e800565` | YES | USE_WITH_CAVEAT | A2 |
| `D23-Roads_4.csv` | CSV | 726 | `b2bed108b489ae29f241908c0b3f2c945e3899da3a1e451fce77756a8fe7e5d5` | YES | USE_WITH_CAVEAT | R4 |
| `D24StreetLights_8.csv` | CSV | 7487 | `414432ac20f4063ac7f42c656f24b98bd4f2ae7dff468ef24bc2b9add7c0ba46` | YES | USE_WITH_CAVEAT | R3, R7 |
| `D35-Intersections.csv` | CSV | 205 | `d81b7b7721e868b80190e9c253ad5125be50c25e83a4c9e14851d4117702521d` | YES | EXCLUDE | R1 |
| `D47-Crimes_12.csv` | CSV | 272 | `f9884686f2a85d73bbf3b6bb11717941eac30c2c6d465e9b25f3a3911b32913f` | YES | EXCLUDE | A1 |
| `DDW_PCA2719_2011_MDDS with UI.xlsx` | XLSX | 806070 | `f6563fc4baa3e1bae60f596499f0dad85283d82c9dbb215588d5e04ce25e54aa` | YES | USE_WITH_CAVEAT | A4 |
| `Road Accidents in India - 2024.pdf` | PDF | 37592211 | `70a2cf4a92c7074d13502a84ce25d606ce4655d4e7e79d49740c97fd908600ea` | YES | USE | - |

All 12 raw files are present and their SHA-256 hashes match the hashes recorded in `DATASET_MANIFEST.md` Appendix A and `DATA_QUALITY_REPORT.md` Appendix A.

### 1.2 Usable source identification

| Source | Format | Usable for preparation | Preliminary risk-analysis support | Notes |
|--------|--------|------------------------|-----------------------------------|-------|
| D01 City Profile | CSV | Processed copy with EXCLUDE flags | No (population denominators excluded) | Unit mismatch, gender sum mismatch, 2011 mismatch unresolved |
| D05 Public Amenities | CSV | Processed copy with caveats | Limited/contextual (non-toilet amenity counts only) | Toilet coverage excluded; aggregate only; portal size mismatch |
| D06 Community Facilities | CSV | Processed copy with EXCLUDE flags | No | Aggregate extract, counts/capacity unconfirmed; portal size mismatch |
| D07 Citizen Facilitation Centers | CSV | Processed copy with caveats | Limited/contextual (zone aggregates only) | Not facility-level; no addresses; portal size mismatch |
| D08 Health Infrastructure | CSV | Processed copy with caveats | Yes (facility inventory only) | No coordinates; Masnatpur ward unresolved; midwife/ambulance NA |
| D11 Water & Sanitation | CSV | Processed copy with caveats | Limited/contextual (zone sanitation/HH indicators) | Toilet definition conflict; zone aggregate |
| D23 Roads | CSV | Processed copy with caveats | Limited/contextual (zone road total only) | Component arithmetic anomalies; H-4 excluded; no geometry |
| D24 Street Lights | CSV | Processed copy with caveats | Limited/contextual (indicative pole totals only) | Duplicate Sanjay nagar; LED/share/density excluded; no coordinates |
| D35 Intersections | CSV | Processed copy with EXCLUDE flags | No (city context only) | Identifier columns contain counts, not IDs |
| D47 Crimes | CSV | Processed copy with EXCLUDE flags | No (trend/rate excluded) | Crime-type coverage changes by year; portal size mismatch |
| DDW PCA 2011 XLSX | XLSX | Extracted AMC town/ward CSVs | Historical baseline only | 2011 vintage, 99 wards; not current; no coordinates |
| MoRTH Road Accidents 2024 PDF | PDF | Extracted Table 6.2 CSV | Yes (external benchmark only) | Table 6.2 verified; no local spatial detail |

## 2. Phase 2 — CSV Preparation

### 2.1 Rules applied

- Raw files were not modified, renamed, or deleted.
- Processed files were created as separate copies in `data/processed/chhatrapati-sambhajinagar/`.
- Column names were standardized to snake_case; original headers are recorded in transformation logs.
- Missing values were normalized transparently: blank -> `NA`, literal `NA`/`na` -> `NA`, other values trimmed and preserved.
- No duplicates were removed. Exact duplicate-row detection was run and recorded; no exact duplicate rows were found in CSV inputs. D24 has a duplicate ward name with different values and was retained with flags.
- Source identifiers and provenance columns were added: `source_file`, `source_row_number`, `source_city_name_raw`, `historical_name_note`, `use_policy`, `use_policy_note`, `excluded_from`, `quality_flag`, `processing_timestamp_utc`.
- All transformations were recorded in `data/logs/transformations.json`.

### 2.2 Processed outputs

| Processed file | Rows | Columns | Policy | Key caveats |
|----------------|-----:|--------:|--------|-------------|
| `data/processed/chhatrapati-sambhajinagar/D01CityProfile_6.processed.csv` | 1 | 21 | EXCLUDE | Population, sex, age, density, per-capita denominators; any direct calculation use |
| `data/processed/chhatrapati-sambhajinagar/D05-PublicAmenities_3.processed.csv` | 1 | 28 | USE_WITH_CAVEAT | Toilet coverage, ward/zone joins, cross-source toilet comparison |
| `data/processed/chhatrapati-sambhajinagar/D06-CommunityFacilities_5.processed.csv` | 4 | 16 | EXCLUDE | Facility counts, capacity, ward coverage, map layers |
| `data/processed/chhatrapati-sambhajinagar/D07-CitizenFacilitationCenters_5.processed.csv` | 9 | 24 | USE_WITH_CAVEAT | Facility-level records, addresses, maps, per-centre metrics |
| `data/processed/chhatrapati-sambhajinagar/D08-HealthInfrastructure_11.processed.csv` | 33 | 27 | USE_WITH_CAVEAT | Masnatpur ward-level assignment, midwife/ambulance metrics, zone 5/6 joins until disambiguated |
| `data/processed/chhatrapati-sambhajinagar/D11-WaterandSanitation_10.processed.csv` | 9 | 20 | USE_WITH_CAVEAT | Cross-source toilet coverage, D05↔D11 comparison |
| `data/processed/chhatrapati-sambhajinagar/D23-Roads_4.processed.csv` | 9 | 19 | USE_WITH_CAVEAT | Tar/concrete shares, footpath coverage, H-4 component calculations |
| `data/processed/chhatrapati-sambhajinagar/D24StreetLights_8.processed.csv` | 115 | 21 | USE_WITH_CAVEAT | LED share, conventional share, poles-per-km, lighting adequacy, per-ward comparison involving Sanjay nagar duplicate |
| `data/processed/chhatrapati-sambhajinagar/D35-Intersections.processed.csv` | 1 | 15 | EXCLUDE | Ward/zone identifiers, per-ward normalization, intersection density, map layers |
| `data/processed/chhatrapati-sambhajinagar/D47-Crimes_12.processed.csv` | 4 | 13 | EXCLUDE | Trends, year-over-year comparisons, crime rates, safety scores |
| `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_town.processed.csv` | 1 | 105 | USE_WITH_CAVEAT | Historical 2011 only; not current; no coordinates |
| `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_wards.processed.csv` | 99 | 105 | USE_WITH_CAVEAT | Historical 2011 only; not current; no coordinates |
| `data/processed/chhatrapati-sambhajinagar/morth_road_accidents_2024_table6_2_aurangabad.processed.csv` | 2 | 24 | USE | Benchmark only; no local spatial detail |

## 3. Phase 3 — Data Reconciliation

Reconciliation followed `DATA_RECONCILIATION_PLAN.md`. No ward mappings were guessed. No coordinates were fabricated. Unsafe/excluded fields were flagged and excluded from calculation use. Aggregate and facility-level data were kept separate.

| Issue | Dataset | Action taken in processed outputs | Status |
|-------|---------|-----------------------------------|--------|
| R1 D35 identifier misalignment | D35 | Preserved row; added EXCLUDE flags; no ward/zone join fields derived | EXCLUDED from calculations |
| R2 D01 unit/gender/2011 mismatch | D01 | Preserved values; added mismatch and unit-conflict flags; no denominator use | EXCLUDED from calculations |
| R3 D24 arithmetic/duplicate | D24 | Preserved rows; flagged duplicate Sanjay nagar; added LED+conventional check; density excluded | USE_WITH_CAVEAT (poles only) |
| R4 D23 road arithmetic | D23 | Preserved values; added component diff and H-4 anomaly flags; no component-share use | USE_WITH_CAVEAT (total only) |
| R5 D06 aggregate extract | D06 | Preserved rows; flagged aggregate/count/capacity uncertainty | EXCLUDED from calculations |
| R6 D07 zone aggregates | D07 | Preserved rows; flagged zone-aggregate/facility-missing; no facility-level use | USE_WITH_CAVEAT (zone aggregate) |
| R7 No coordinates | All | No coordinates added; `no_coordinates`/caveats recorded where relevant | EXCLUDED from spatial use |
| A1 D47 crime-type conflation | D47 | Preserved rows; extracted crime-type range as raw text; flagged trend exclusion | EXCLUDED from trends/rates |
| A2 D05 vs D11 toilets | D05,D11 | Kept separate; flagged toilet definition conflict and cross-source exclusion | EXCLUDED from toilet coverage calc |
| A3 D08 ward/zone gaps | D08 | Preserved Masnatpur row; flagged ward unresolved, zone 5/6 collision, midwife/ambulance NA | USE_WITH_CAVEAT (inventory only) |
| A4 XLSX 2011 historical | XLSX | Extracted only AMC town/99 wards; labeled HISTORICAL_2011_ONLY | USE_WITH_CAVEAT (historical) |

## 4. Phase 4 — Available Data Integration Preparation

### 4.1 Prepared datasets by domain

| Domain | Processed dataset(s) | Readiness | Supported preliminary use | Unsupported / unavailable |
|--------|----------------------|-----------|---------------------------|---------------------------|
| Roads | `D23-Roads_4.processed.csv` | Limited | Zone-level published total road length context | Road geometry, road-type shares, footpaths, H-4 components, routing |
| Streetlights | `D24StreetLights_8.processed.csv` | Limited | Indicative ward-name pole totals only | LED share, density, adequacy, duplicate ward identity, coordinates |
| Hospitals/health facilities | `D08-HealthInfrastructure_11.processed.csv` | Limited | Facility inventory context (name/type/level/beds/staff/footfall/availability) | Coordinates, catchment, ward-level Masnatpur, midwife/ambulance metrics |
| Public amenities | `D05-PublicAmenities_3.processed.csv`, `D07-CitizenFacilitationCenters_5.processed.csv`, `D11-WaterandSanitation_10.processed.csv` | Limited | City/zone aggregate context, kept separate by source | Toilet coverage comparisons, facility-level amenity locations, map layers |
| Accidents | `morth_road_accidents_2024_table6_2_aurangabad.processed.csv` | Benchmark only | External 2023/2024 city benchmark context | Local accident locations, hotspots, temporal/local street-level analysis |
| Historical demographics | `DDW_PCA2719_2011_AMC_town.processed.csv`, `DDW_PCA2719_2011_AMC_wards.processed.csv` | Historical only | 2011 baseline context | Current population, current ward joins, 2019/2025 crosswalk |

### 4.2 Preliminary city-risk analysis support

Supported with strong caveats (context/benchmark only, no spatial scoring):
- **External accident benchmark:** MoRTH Table 6.2 gives Aurangabad 2023/2024 accident/killed/injured counts and ranks.
- **Health facility inventory context:** D08 provides facility-level inventory fields, but no coordinates and unresolved ward/zone issues prevent spatial coverage scoring.
- **Zone/city infrastructure context:** D23 total road length, D24 indicative pole totals, D05/D07/D11 aggregate service counts can be used only as contextual indicators, not spatial risk inputs.

Not supported / explicitly unavailable:
- Spatial risk maps, geofences, nearest-facility distance, route risk, or ward-level spatial joins (no coordinates/boundaries).
- Current population denominators or per-capita risk rates (D01 excluded; XLSX historical only).
- Crime trend/rate scoring (D47 excluded for comparison).
- Streetlight adequacy/LED coverage scoring (D24 excluded fields).
- Road safety scoring from road type/footpath coverage (D23 excluded fields).
- Toilet coverage scoring across sources (D05/D11 definition conflict).
- Any 2019↔2025↔2011 ward crosswalk-based analysis (no official crosswalk).

## 5. Phase 5 — Validation

Validation artifacts: `data/logs/inventory.json`, `data/logs/transformations.json`, `data/logs/validation.json`, `data/logs/processed_manifest.json`. Every processed CSV was validated for row/column counts, missing-value summaries, and ragged-row checks.

| Processed file | Rows | Cols | Ragged rows | NA cells (total) |
|----------------|-----:|-----:|------------:|-----------------:|
| `data/processed/chhatrapati-sambhajinagar/D01CityProfile_6.processed.csv` | 1 | 21 | 0 | 7 |
| `data/processed/chhatrapati-sambhajinagar/D05-PublicAmenities_3.processed.csv` | 1 | 28 | 0 | 2 |
| `data/processed/chhatrapati-sambhajinagar/D06-CommunityFacilities_5.processed.csv` | 4 | 16 | 0 | 6 |
| `data/processed/chhatrapati-sambhajinagar/D07-CitizenFacilitationCenters_5.processed.csv` | 9 | 24 | 0 | 27 |
| `data/processed/chhatrapati-sambhajinagar/D08-HealthInfrastructure_11.processed.csv` | 33 | 27 | 0 | 68 |
| `data/processed/chhatrapati-sambhajinagar/D11-WaterandSanitation_10.processed.csv` | 9 | 20 | 0 | 22 |
| `data/processed/chhatrapati-sambhajinagar/D23-Roads_4.processed.csv` | 9 | 19 | 0 | 36 |
| `data/processed/chhatrapati-sambhajinagar/D24StreetLights_8.processed.csv` | 115 | 21 | 0 | 574 |
| `data/processed/chhatrapati-sambhajinagar/D35-Intersections.processed.csv` | 1 | 15 | 0 | 0 |
| `data/processed/chhatrapati-sambhajinagar/D47-Crimes_12.processed.csv` | 4 | 13 | 0 | 0 |
| `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_town.processed.csv` | 1 | 105 | 0 | 0 |
| `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_wards.processed.csv` | 99 | 105 | 0 | 0 |
| `data/processed/chhatrapati-sambhajinagar/morth_road_accidents_2024_table6_2_aurangabad.processed.csv` | 2 | 24 | 0 | 6 |

### 5.1 Source traceability

Every processed row includes `source_file` and `source_row_number` (CSV inputs) or `source_file`/`source_extract`/`source_table` (XLSX/PDF extracts). Raw source hashes are recorded in `data/logs/inventory.json`.

### 5.2 Transformation log summary

| Source | Output(s) | Action | Rows in | Rows out | Duplicates removed |
|--------|-----------|--------|--------:|---------:|-------------------:|
| `D01CityProfile_6.csv` | `data/processed/chhatrapati-sambhajinagar/D01CityProfile_6.processed.csv` | processed_csv_copy | 1 | 1 | 0 |
| `D05-PublicAmenities_3.csv` | `data/processed/chhatrapati-sambhajinagar/D05-PublicAmenities_3.processed.csv` | processed_csv_copy | 1 | 1 | 0 |
| `D06-CommunityFacilities_5.csv` | `data/processed/chhatrapati-sambhajinagar/D06-CommunityFacilities_5.processed.csv` | processed_csv_copy | 4 | 4 | 0 |
| `D07-CitizenFacilitationCenters_5.csv` | `data/processed/chhatrapati-sambhajinagar/D07-CitizenFacilitationCenters_5.processed.csv` | processed_csv_copy | 9 | 9 | 0 |
| `D08-HealthInfrastructure_11.csv` | `data/processed/chhatrapati-sambhajinagar/D08-HealthInfrastructure_11.processed.csv` | processed_csv_copy | 33 | 33 | 0 |
| `D11-WaterandSanitation_10.csv` | `data/processed/chhatrapati-sambhajinagar/D11-WaterandSanitation_10.processed.csv` | processed_csv_copy | 9 | 9 | 0 |
| `D23-Roads_4.csv` | `data/processed/chhatrapati-sambhajinagar/D23-Roads_4.processed.csv` | processed_csv_copy | 9 | 9 | 0 |
| `D24StreetLights_8.csv` | `data/processed/chhatrapati-sambhajinagar/D24StreetLights_8.processed.csv` | processed_csv_copy | 115 | 115 | 0 |
| `D35-Intersections.csv` | `data/processed/chhatrapati-sambhajinagar/D35-Intersections.processed.csv` | processed_csv_copy | 1 | 1 | 0 |
| `D47-Crimes_12.csv` | `data/processed/chhatrapati-sambhajinagar/D47-Crimes_12.processed.csv` | processed_csv_copy | 4 | 4 | 0 |
| `DDW_PCA2719_2011_MDDS with UI.xlsx` | `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_town.processed.csv`, `data/processed/chhatrapati-sambhajinagar/DDW_PCA2719_2011_AMC_wards.processed.csv` | xlsx_extract_to_csv | - | town=1, wards=99 | 0 |
| `Road Accidents in India - 2024.pdf` | `data/processed/chhatrapati-sambhajinagar/morth_road_accidents_2024_table6_2_aurangabad.processed.csv` | pdf_table_extract_to_csv |  | 2 | 0 |

## 6. Outputs

- Processed CSVs: `data/processed/chhatrapati-sambhajinagar/`
- Logs: `data/logs/inventory.json`, `data/logs/transformations.json`, `data/logs/validation.json`, `data/logs/processed_manifest.json`
- Report: `data/reports/DATA_PREPARATION_REPORT.md`

## 7. Explicit limitations

- No external data was requested, downloaded, scraped, or contacted.
- No ward mappings were guessed; 2011/2019/2025-26 ward systems remain unreconciled.
- No coordinates were fabricated; all spatial/routing/geofence uses remain unavailable.
- Aggregate and facility-level datasets were kept separate.
- Unsafe/excluded fields remain excluded from calculation use; processed copies are for transparent staging only.
- Raw files remain unchanged.

# NoctOwl — Data Requirements Specification (CSMC Acquisition Package)

**Status:** DRAFT — technical contract for the request documents in this folder
**Prepared:** 2026-12-03
**Scope:** every dataset requested from CSMC, ASCDCL, Chhatrapati Sambhajinagar City Police, and MoRTH/iRAD
**Companion documents:** `CSMC_GIS_DATA_REQUEST.md`, `AMC_DATA_CLARIFICATION_REQUEST.md`, `CHHATRAPATI_SAMBHAJINAGAR_POLICE_DATA_REQUEST.md`, `MORTH_IRAD_CSMC_DATA_REQUEST.md`, `CSMC_EMERGENCY_FACILITIES_REQUEST.md`, `DATA_REQUEST_TRACKER.md`

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

This specification defines what “good” looks like for each requested dataset. It does not assert that the authority collects every field. Where a field is not collected, the supplier should mark it **not collected**; NoctOwl will not infer it.

---

## 1. Conformance rules

Every delivered dataset must satisfy these rules or state an exception in writing.

1. **Scope.** The dataset is clipped or filtered to the notified CSMC boundary. A district, state, or metropolitan-region extract is not an acceptable substitute.
2. **Provenance.** The delivering authority, department, source system, and extraction date are recorded.
3. **Metadata.** Every layer or table ships with a data dictionary and a licence/attribution statement.
4. **Identifiers.** Every record has a stable, source-issued identifier. Row numbers and names are not identifiers.
5. **Temporal labels.** Every time-sensitive value has an effective date or reference period.
6. **Null semantics.** Blank, `NA`, `0`, `not collected`, and `unknown` are defined and used consistently.
7. **No silent repair.** The supplier must not overwrite anomalies. A correction is recorded as a correction with a reason and date.
8. **No synthetic fill.** Missing coordinates, wards, or values are not to be estimated on NoctOwl's behalf.

## 2. General requirements

### 2.1 Geometry and CRS

| Item              | Requirement                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------- |
| Exchange CRS      | EPSG:4326 (WGS 84), decimal degrees, longitude then latitude                                                   |
| Measurement CRS   | EPSG:32643 (WGS 84 / UTM zone 43N) for length and area checks                                                  |
| Source CRS        | Must be stated if different; include the `.prj` for shapefiles                                                 |
| Geometry types    | Boundary and wards: `Polygon` or `MultiPolygon`; roads: `LineString` or `MultiLineString`; facilities: `Point` |
| Geometry validity | No self-intersections, no zero-area polygons, no null geometries; `ST_IsValid` must pass                       |
| Precision         | State the capture method and positional accuracy in metres                                                     |
| Topology          | Ward polygons must not overlap and must cover the boundary without gaps, or the exceptions must be listed      |

Do not reproject silently. If a layer is supplied in a local CRS, state it and let the recipient transform it.

### 2.2 Unique identifiers

| Entity            | Identifier requirement                                                  |
| ----------------- | ----------------------------------------------------------------------- |
| Boundary          | Official boundary/notification ID plus version                          |
| Ward              | Ward number as notified plus a namespaced key, e.g. `CSMC2019:ward:082` |
| Zone              | Zone number and name, with effective dates                              |
| Road              | Road ID from the municipal register, not a name                         |
| Junction          | Junction ID, if maintained                                              |
| Street-light pole | Pole/asset ID, not a row number                                         |
| Facility          | Facility ID from the health/fire register                               |
| Incident          | Anonymised incident ID, stable across extracts                          |
| Crosswalk         | Source ward key, target ward key, method, and approval reference        |

Never use a bare `ward_id` across vintages. A bare `82` is ambiguous between 2011, 2019, and 2025–26 systems.

### 2.3 Temporal requirements

Every dataset must state:

- **reference date** (the date the values describe);
- **effective date** (when the boundary or classification took legal effect);
- **extraction date** (when the file was produced);
- **update frequency**;
- **revision policy** (whether historical values are restated).

For a boundary or ward layer, the effective-from and effective-to dates are mandatory. A ward layer without an effective date is not usable for joins.

### 2.4 Data dictionary

Each dictionary entry must include:

| Element          | Description                                          |
| ---------------- | ---------------------------------------------------- |
| `field_name`     | Exact source name, including spaces and misspellings |
| `description`    | Plain-language meaning                               |
| `data_type`      | String, integer, decimal, date, boolean, geometry    |
| `unit`           | Metres, kilometres, persons, count, yes/no, code     |
| `allowed_values` | Code list or range                                   |
| `null_meaning`   | Blank, `NA`, `0`, not collected, unknown             |
| `mandatory`      | Whether the field is required in the source system   |
| `version`        | Definition change and date, if any                   |

### 2.5 Licence and attribution

| Case                       | Requirement                                                        |
| -------------------------- | ------------------------------------------------------------------ |
| Already GODL-India         | Confirm the licence and supply the attribution string              |
| Not under GODL-India       | Written permission for academic research and NoctOwl prototype use |
| Personal or sensitive data | Do not supply; supply anonymised or aggregated records only        |
| Derived outputs            | State whether derived indicators may be published                  |

The preferred attribution pattern is: “Source: Chhatrapati Sambhajinagar Municipal Corporation, [layer name], [year]. Used for non-commercial research.”

## 3. Dataset specifications

Legend: **R** = required, **P** = preferred, **NC** = not collected (supplier to confirm).

### 3.1 Administrative boundaries

#### G1 — Official CSMC municipal boundary

| Item                 | Requirement                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| Scope                | The officially notified CSMC limit                                                             |
| Geometry             | `Polygon` / `MultiPolygon`                                                                     |
| CRS                  | EPSG:4326; source CRS stated                                                                   |
| Required attributes  | boundary name; notification number; notification date; effective date; area (sq m); version    |
| Preferred attributes | ward count at that date; source scale; survey method                                           |
| Granularity          | One feature (or a multipart feature)                                                           |
| Unique ID            | notification ID + version                                                                      |
| Temporal             | effective-from and effective-to                                                                |
| Licence              | GODL-India or written permission                                                               |
| Non-assumption       | Do not assume the 2019, 2011, or current boundary is identical. Each vintage must be labelled. |

#### G2 — 2019 ward master and boundaries (115 wards)

| Item                 | Requirement                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Scope                | 115-ward system referenced by the 2019 open data, if officially confirmed                                                    |
| Geometry             | `Polygon` / `MultiPolygon` per ward                                                                                          |
| Required attributes  | ward number; ward name; zone number; zone name; effective date; reservation category if notified                             |
| Preferred attributes | ward area; boundary notification; population if officially assigned                                                          |
| Granularity          | Ward                                                                                                                         |
| Unique ID            | `CSMC2019:ward:<number>`                                                                                                     |
| Temporal             | effective-from / effective-to                                                                                                |
| Licence              | GODL-India or written permission                                                                                             |
| Non-assumption       | The 2019 datasets do not contain a complete ward master. Do not reconstruct it from D08's 32 partial IDs or D24's 115 names. |

#### G3 — Current 2025–26 ward master and boundaries (29 wards)

| Item                 | Requirement                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| Scope                | The election-ward framework published for 2025–26, `Ward No. 01`–`29`, 115 elected members                   |
| Geometry             | `Polygon` / `MultiPolygon` per ward                                                                          |
| Required attributes  | ward number; ward name; elected-member allocation; effective date; order/gazette reference                   |
| Preferred attributes | zone grouping; reservation category; area                                                                    |
| Granularity          | Ward                                                                                                         |
| Unique ID            | `CSMC2025:ward:<two-digit number>`                                                                           |
| Temporal             | order dated 01/10/2025 or later if amended                                                                   |
| Licence              | GODL-India or written permission                                                                             |
| Non-assumption       | The 29 election wards are not the 2019 115 wards and are not the 2011 99 Census wards. Do not map by number. |

#### G4 — Official historical ward crosswalk

| Item                 | Requirement                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Any officially approved 2011 ↔ 2019 ↔ 2025–26 mapping                                                                                                |
| Geometry             | Optional; area-overlap table is acceptable                                                                                                           |
| Required attributes  | source ward key; target ward key; method (exact, split, merge, overlap); overlap area or share; approval reference; effective date                   |
| Preferred attributes | reviewer; confidence; notes on non-matching areas                                                                                                    |
| Granularity          | Source-ward to target-ward pair                                                                                                                      |
| Unique ID            | composite key                                                                                                                                        |
| Temporal             | version and approval date                                                                                                                            |
| Licence              | GODL-India or written permission                                                                                                                     |
| Non-assumption       | If no official crosswalk exists, the answer “none” is preferable to an inferred mapping. NoctOwl will not map by position, adjacency, or fuzzy name. |

### 3.2 Road network

#### G5 — Road network

| Item                 | Requirement                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Roads inside CSMC limits, including national/state highways within the municipal boundary                                                           |
| Geometry             | `LineString` / `MultiLineString`                                                                                                                    |
| CRS                  | EPSG:4326; source CRS stated                                                                                                                        |
| Required attributes  | road ID; road name; classification; surface; length (m); one-way flag; ward/zone; effective date                                                    |
| Preferred attributes | carriageway count; bridge/culvert flag; owner (CSMC, PWD, NHAI); condition; last improvement date                                                   |
| Granularity          | Road segment                                                                                                                                        |
| Unique ID            | road ID + segment ID                                                                                                                                |
| Temporal             | reference date and update date                                                                                                                      |
| Licence              | GODL-India or written permission                                                                                                                    |
| Non-assumption       | Do not assume every road has a name, a class, or a maintained surface. Do not derive road length from the line geometry and present it as official. |

### 3.3 Street lighting

#### G6 — Street-light assets

| Item                 | Requirement                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Poles and luminaires inside CSMC limits                                                                                                                                       |
| Geometry             | `Point` per pole or asset                                                                                                                                                     |
| CRS                  | EPSG:4326; source CRS stated                                                                                                                                                  |
| Required attributes  | pole/asset ID; latitude; longitude; ward; zone; lamp type (LED / conventional / other); operational status; status date                                                       |
| Preferred attributes | height; wattage; feeder/circuit; installation date; last maintenance date                                                                                                     |
| Granularity          | Asset                                                                                                                                                                         |
| Unique ID            | municipal pole/asset ID                                                                                                                                                       |
| Temporal             | reference date and update date                                                                                                                                                |
| Licence              | GODL-India or written permission                                                                                                                                              |
| Non-assumption       | Do not assume `LED + conventional = total poles` is true. The published 2019 file fails that identity in 114 of 115 rows. Do not assume a ward name identifies a single ward. |

### 3.4 Police

#### G7 — Police station locations and jurisdiction

| Item                 | Requirement                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Stations whose jurisdiction intersects CSMC; jurisdiction clipped to CSMC where possible                                                                |
| Geometry             | `Point` for station; `Polygon` for jurisdiction                                                                                                         |
| CRS                  | EPSG:4326; source CRS stated                                                                                                                            |
| Required attributes  | station ID; station name; address; latitude; longitude; jurisdiction polygon if published; effective date                                               |
| Preferred attributes | staff strength; beat structure; 24×7 status; contact                                                                                                    |
| Granularity          | Station; jurisdiction polygon                                                                                                                           |
| Unique ID            | station ID                                                                                                                                              |
| Temporal             | jurisdiction effective date                                                                                                                             |
| Licence              | Written permission from police; not assumed to be GODL-India                                                                                            |
| Non-assumption       | Police jurisdiction is not municipal coverage. A station polygon may extend beyond CSMC; the outside portion must be clipped, not treated as city data. |

### 3.5 Fire

#### G8 — Fire stations and service coverage

| Item                 | Requirement                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope                | Fire stations and coverage areas serving CSMC                                                                                              |
| Geometry             | `Point`; optional coverage `Polygon`                                                                                                       |
| CRS                  | EPSG:4326                                                                                                                                  |
| Required attributes  | station ID; name; address; latitude; longitude; operating status; status date                                                              |
| Preferred attributes | staffed/volunteer; appliances; response radius; coverage polygon; 24×7 status                                                              |
| Granularity          | Station; coverage zone                                                                                                                     |
| Unique ID            | station ID                                                                                                                                 |
| Temporal             | reference date                                                                                                                             |
| Licence              | GODL-India or written permission                                                                                                           |
| Non-assumption       | A district or regional fire list is not a CSMC list. Stations outside CSMC must be flagged as outside, even if they respond into the city. |

### 3.6 Health and emergency facilities

#### G9 — Hospitals and emergency facilities

| Item                 | Requirement                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Public and private facilities physically inside CSMC                                                                                                          |
| Geometry             | `Point`                                                                                                                                                       |
| CRS                  | EPSG:4326; source CRS stated                                                                                                                                  |
| Required attributes  | facility ID; name; type; ownership; public/private; address; ward; latitude; longitude; operating status; status date; emergency services                     |
| Preferred attributes | level; 24×7 status; beds (total/emergency/ICU); ambulance intake; contact                                                                                     |
| Granularity          | Facility                                                                                                                                                      |
| Unique ID            | facility ID                                                                                                                                                   |
| Temporal             | reference date and update date                                                                                                                                |
| Licence              | GODL-India or written permission                                                                                                                              |
| Non-assumption       | A district hospital directory includes facilities outside CSMC. Ownership must be recorded, not inferred. A private hospital is not a public emergency asset. |

### 3.7 Road accidents

#### P1 — City Police accident extract

| Item                 | Requirement                                                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Accidents inside CSMC                                                                                                                              |
| Geometry             | `Point` (or coarsened point / junction)                                                                                                            |
| CRS                  | EPSG:4326                                                                                                                                          |
| Required attributes  | anonymised incident ID; date; killed; injured; severity; police station; location                                                                  |
| Preferred attributes | time; coordinates; road name; junction; collision type; road class; surface; lighting; weather; vehicle types                                      |
| Granularity          | Incident                                                                                                                                           |
| Unique ID            | anonymised incident ID                                                                                                                             |
| Temporal             | coverage start/end; update frequency; revision policy                                                                                              |
| Licence              | Written permission; anonymised or aggregate release only                                                                                           |
| Non-assumption       | Do not assume coordinates exist. Do not assume station area equals CSMC. Do not assume “fatal” and “grievous” definitions are stable across years. |

#### I1 — iRAD/eDAR accident extract

| Item                 | Requirement                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Scope                | Accidents inside CSMC                                                                                                                |
| Geometry             | `Point`                                                                                                                              |
| CRS                  | EPSG:4326                                                                                                                            |
| Required attributes  | anonymised incident ID; date; killed; injured; severity; road; location; district                                                    |
| Preferred attributes | time; coordinates; collision type; road class; surface; lighting; weather; junction type; police station; inside-municipal flag      |
| Granularity          | Incident                                                                                                                             |
| Unique ID            | anonymised incident ID                                                                                                               |
| Temporal             | iRAD coverage start; roll-out date for Chhatrapati Sambhajinagar; update frequency                                                   |
| Licence              | Written permission; anonymised or aggregate release only                                                                             |
| Non-assumption       | iRAD is role-based. Do not assume public bulk access. Do not assume iRAD totals equal the MoRTH report totals; reconcile explicitly. |

### 3.8 Crime

#### C1 — City Police crime extract

| Item                 | Requirement                                                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope                | Crimes inside CSMC                                                                                                                                 |
| Geometry             | `Point` (or coarsened location)                                                                                                                    |
| CRS                  | EPSG:4326                                                                                                                                          |
| Required attributes  | anonymised incident ID; crime category; date; police station; ward (if recorded)                                                                   |
| Preferred attributes | time band; coordinates; location description; case status category                                                                                 |
| Granularity          | Incident, or ward-month aggregate                                                                                                                  |
| Unique ID            | anonymised incident ID                                                                                                                             |
| Temporal             | coverage start/end; classification version by year                                                                                                 |
| Licence              | Written permission; anonymised or aggregate release only                                                                                           |
| Non-assumption       | Do not assume the published `Crime Types 1 to N` ranges are stable. Do not assume a station area is a ward. Do not request victim or accused data. |

### 3.9 Demographic and open-data corrections

#### A1 — D01 population correction

| Item                 | Requirement                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| Scope                | CSMC area only                                                                                     |
| Granularity          | City-level, with ward-level if available                                                           |
| Required attributes  | reference date; boundary version; total, male, female; unit; source table                          |
| Preferred attributes | age bands; household count; ward-level population                                                  |
| Unique ID            | boundary version + reference date                                                                  |
| Licence              | GODL-India or written permission                                                                   |
| Non-assumption       | Do not assume “in thousands” is literal. Do not assume the 2011 Census total equals the D01 total. |

#### A2 — Open-data resource corrections (D05, D06, D07, D23, D24, D35, D47)

| Item                 | Requirement                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| Scope                | CSMC area                                                                                            |
| Granularity          | As published, or ward/zone level if the full resource exists                                         |
| Required attributes  | resource nid; filename; field dictionary; corrected values; correction authority; correction date    |
| Preferred attributes | complete published file; checksum; replacement URL                                                   |
| Unique ID            | resource nid + version                                                                               |
| Licence              | GODL-India                                                                                           |
| Non-assumption       | A correction is not a reinterpretation. If a value cannot be confirmed, it stays flagged, not fixed. |

## 4. Coordinate reference system rules

1. Exchange all vector data in EPSG:4326 unless the authority's source system uses a different CRS.
2. If a different CRS is used, supply the EPSG code and the `.prj`.
3. NoctOwl will transform to EPSG:32643 for length and area checks; the source file remains unchanged.
4. Do not supply coordinates in a local grid without the transformation parameters.
5. Record whether coordinates are surveyed, GPS-captured, address-geocoded, or digitised from a map, and the stated accuracy.

## 5. Identifier and join rules

1. Namespace every ward key by source and vintage (see `WARD_RECONCILIATION.md` §9).
2. Never join on a bare ward name across sources.
3. Never join D08 numeric ward IDs to D24 ward names without an official crosswalk.
4. Keep the duplicate `Sanjay nagar` rows separate until the official key resolves them.
5. Keep `Masnatpur` unassigned until AMC confirms its ward.
6. Do not use `All 115 Wards` or `Total 9 zones` as identifiers.
7. Do not carry a 2019 number into 2025–26.

## 6. Temporal rules

1. A boundary or ward layer with no effective date is a **HOLD**.
2. A dataset with no reference period is a **HOLD** for time-sensitive calculations.
3. A “current” dataset must state the extraction date; “current” is not a date.
4. Historical series must state whether definitions changed between years.
5. Do not compute trend lines across definition changes without a documented adjustment.

## 7. Null and missing-data rules

| Value           | Meaning                                            | NoctOwl treatment                      |
| --------------- | -------------------------------------------------- | -------------------------------------- |
| Blank           | Not recorded, unless the dictionary says otherwise | Unknown; do not treat as zero          |
| `NA`            | Not applicable or not available, per dictionary    | Unknown; do not treat as zero          |
| `0`             | A measured zero                                    | Zero                                   |
| `not collected` | The authority does not collect the field           | Exclude the field from the calculation |
| `unknown`       | Value exists but is not known                      | Unknown                                |

Do not backfill a null with a mean, a nearest neighbour, a ward centroid, or a synthetic point.

## 8. Acceptance tests

A dataset is accepted into the staging layer only if:

1. the file hash and receipt date are recorded;
2. the boundary clip is verified, with inside/outside counts;
3. the row count matches the supplier's stated count;
4. the unique identifier is unique, or duplicates are explained;
5. geometry validity passes;
6. sums reconcile where the source claims a total, or the difference is documented;
7. the data dictionary covers every field;
8. the licence and attribution are recorded;
9. the reference date and effective date are present;
10. every unresolved anomaly is carried as a flag, not silently corrected.

## 9. Explicit non-assumptions

NoctOwl must not assume that an authority maintains:

- a complete 2019 115-ward master;
- a machine-readable 2025–26 29-ward master with names;
- a ward-level population table for 2019 or 2025–26;
- coordinates for every facility, pole, or incident;
- street-light pole IDs;
- police station jurisdiction polygons;
- a municipal flag on police or iRAD records;
- stable crime or accident definitions across years;
- a licence that permits redistribution.

Where a field is not maintained, the correct answer is “not collected”. It is not a reason to estimate.

## 10. Minimum viable delivery

If only a subset can be supplied, the minimum useful package is:

1. G1 boundary polygon;
2. G3 current ward polygons with numbers and names;
3. G2 2019 ward polygons, or a written statement that no official master exists;
4. G9 public health facility points;
5. G8 fire station points;
6. G5 road centrelines;
7. P1 or I1 accident records for at least three recent years;
8. a data dictionary and licence statement for each.

Without item 1, no spatial join is permitted. Without item 2 or 3, no ward-level aggregation is permitted.

## 11. Geographic validation rules

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

1. Ward-level data must identify the ward structure and effective date.
2. Historical ward numbers must not be mapped to current wards without an official crosswalk.
3. Police station jurisdiction is not automatically municipal coverage.
4. District hospital directories must be filtered by actual municipal location.
5. Surrounding industrial and rural areas must be excluded unless confirmed inside CSMC limits.
6. Waluj, Daulatabad, and other surrounding areas are out of scope unless confirmed inside CSMC limits.

# NoctOwl — Data Reconciliation Plan

**Status:** Planning document only. No raw data has been changed.  
**Audit date:** 2026-12-03  
**Authoritative evidence:** `DATA_QUALITY_REPORT.md` (file-level audit) and `DATASET_MANIFEST.md` (provenance/verification)  
**Scope:** the 12 raw files in `data/raw/chhatrapati-sambhajinagar/`

## 0. Purpose and boundaries

This plan records, for every confirmed data issue, what the source actually shows, what must be clarified, whether official confirmation is required, whether the data can be used without correction, and whether it must be excluded from initial NoctOwl calculations.

It does **not** authorise any of the following:

- editing, cleaning, renaming, deleting, or overwriting a raw file;
- creating synthetic records, coordinates, wards, or population values;
- merging datasets or joining them on unverified names/numbers;
- running migrations, seeds, or database writes;
- modifying application code or the Prisma schema.

Reconciliation is a separate, reviewable step. Until it is approved, the raw files remain the immutable evidence and the affected fields are quarantined in any calculation.

## 1. Decision rules

A field may enter initial NoctOwl calculations only when all of the following are true:

1. Its source is identified and its local copy is provenance-consistent.
2. Its unit and reference period are known.
3. Its internal arithmetic is plausible, or the anomaly is isolated to a field that can be excluded.
4. Its identifiers (city, zone, ward, facility) are valid for the intended join.
5. Its use does not require an unverified crosswalk or geocode.

If any condition fails, the **affected field** is excluded, not necessarily the whole file. A file may be partially usable.

Decision labels used in this document:

| Label               | Meaning                                                                                |
| ------------------- | -------------------------------------------------------------------------------------- |
| **USE**             | Usable in initial calculations as published, with source attribution.                  |
| **USE WITH CAVEAT** | Usable only for the stated narrow purpose, with the limitation recorded in the output. |
| **HOLD**            | Do not calculate until a named clarification is received.                              |
| **EXCLUDE**         | Do not use in initial NoctOwl calculations.                                            |

## 2. Issue register

| ID  | Source    | Issue                                                                                                      | Official confirmation needed?                              | Usable without correction?                        | Exclude from initial calculations?                               |
| --- | --------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| R1  | D35       | Zone/ward identifier columns contain counts, not IDs                                                       | Yes — AMC traffic/engineering                              | Numeric 46/46 only as city context                | **Yes** — all identifier use and per-ward normalisation          |
| R2  | D01       | “in thousands” headers vs absolute values; male+female ≠ total; 2011 mismatch                              | Yes — AMC + Census/ORGI                                    | No for population; area only with boundary caveat | **Yes** — population, sex, age denominators                      |
| R3  | D24       | LED + conventional ≠ poles in 114/115 rows; duplicate ward name; missing density inputs                    | Yes — AMC street lighting                                  | Pole totals as indicative only                    | **Yes** — LED share, density, duplicate identity                 |
| R4  | D23       | Tar + concrete ≠ total; H-4 components exceed total; large residuals                                       | Yes — AMC roads                                            | Per-zone totals only as published                 | **Yes** — road-type shares, footpaths, H-4                       |
| R5  | D06       | Ward IDs absent; category counts embedded in text; capacity ambiguous; local file much smaller than portal | Yes — AMC                                                  | No for facility/ward counts                       | **Yes** — facility counts, capacity, ward coverage               |
| R6  | D07       | Zone-level aggregates with no ward/address identifiers                                                     | Yes — AMC                                                  | Zone aggregates with caveat                       | **Yes** — facility-level, address, map use                       |
| R7  | All 12    | No latitude/longitude anywhere                                                                             | Yes — AMC GIS / Survey of India / licensed boundary source | Tabular use only                                  | **Yes** — maps, geofences, distances, spatial joins              |
| A1  | D47       | City field embeds changing crime-type range `1 to N`                                                       | Yes — AMC/police/NCRB                                      | Single-year totals as published only              | **Yes** — cross-year trend/comparison                            |
| A2  | D05 + D11 | 48 public toilets vs 94 known free+paid units                                                              | Yes — AMC                                                  | Each source separately, with definitions          | **Yes** — cross-source toilet coverage                           |
| A3  | D08       | Masnatpur blank ward; Zones 5/6 same name; midwives/ambulance all `NA`                                     | Yes — AMC health                                           | Facility inventory except those fields            | **Yes** — ward-level use of Masnatpur, midwife/ambulance metrics |
| A4  | XLSX      | 2011 Census with 99 wards, not current                                                                     | Yes — Census/ORGI + AMC                                    | Historical 2011 analysis only                     | **Yes** — current population/ward denominators                   |

---

## 3. Required issues

### R1 — D35 column shift and unusable ward/zone identifiers

**Actual source evidence**

The file has one data row and six columns:

| Header                                                 | Actual value                                        |
| ------------------------------------------------------ | --------------------------------------------------- |
| `City Name`                                            | `Aurangabad, Maharashtra ` (comma + trailing space) |
| `Zone Name`                                            | `All Zones A to I`                                  |
| `Ward Name`                                            | `Total 9 zones`                                     |
| `Ward No.`                                             | `All 115 Wards`                                     |
| `No. of intersections / junctions`                     | `46`                                                |
| `Total number of operational signalized intersections` | `46`                                                |

`Total 9 zones` is a zone count sitting in `Ward Name`. `All 115 Wards` is a ward count sitting in `Ward No.`. Neither is an identifier. The two numeric values are counts and are internally consistent (46 total = 46 signalized), but the row cannot be joined to any zone or ward.

**Clarification needed**

1. Are `46` and `46` city-wide totals for the AMC area, or for a subset (e.g., major junctions only)?
2. Does “operational signalized” mean all 46 are signalized, or that 46 of a larger set are operational?
3. What is the reference boundary and date: 2019 AMC limits, 9 zones, 115 wards?
4. Are the two numbers independent counts or the same count repeated by mistake?

**Official confirmation needed?**

Yes. AMC traffic/engineering department, with the 2019 zone/ward boundary definition. The portal metadata alone is not sufficient to reinterpret the columns.

**Usable without correction?**

Only the numeric pair, and only as annotated city-level context. The identifier fields are unusable.

**Exclude from initial NoctOwl calculations?**

**Yes.** Exclude D35 from all ward/zone joins, per-ward normalisation, intersection-density calculations, and any map layer. If a city-level intersection count is needed, it may be quoted as “D35 reports 46 intersections / 46 signalized, identifier columns unusable” and nothing more.

---

### R2 — D01 unit mismatch and gender-total discrepancy

**Actual source evidence**

- Headers say population is “in thousands”:
  - `Total Population (in thousands)`
  - `Population - Male (in thousands)`
  - `Population - female (in thousands)`
  - all four age-band columns also say “(in thousands)”.
- Values are absolute counts, not thousands:
  - total = `1,228,032`
  - male = `641,006`
  - female = `587,110`
- Male + female = `641,006 + 587,110 = 1,228,116`.
- Stated total = `1,228,032`.
- Difference = **84** (the sex sum is 84 higher than the total).
- All four age-band columns are `NA`.
- Area = `75.65` sq km.
- The XLSX Census 2011 AMC town total is `1,175,116`.
- Difference between D01 total and Census 2011 AMC = `1,228,032 − 1,175,116 = 52,916`.

The portal resource is titled `Demographic Profile : AURANGABAD 2011` with the note `AS PER CENSUS 2011`, but the local values do not match the Census 2011 AMC town row. The true reference year and boundary of D01 are therefore **UNKNOWN**.

**Clarification needed**

1. What is the exact reference date and municipal boundary for `1,228,032`?
2. Are the values absolute persons, or thousands, or a mixed unit?
3. Why does male + female exceed the total by 84? Is the total a rounded/projected figure, or does it exclude/include a group?
4. Are the age-band columns genuinely unavailable, or omitted by the export?
5. Is the area `75.65` sq km the AMC boundary at the same reference date?

**Official confirmation needed?**

Yes. AMC (demographic/statistics cell) and, for the Census comparison, the Office of the Registrar General & Census Commissioner (ORGI). The portal note is not enough because it conflicts with the local content.

**Usable without correction?**

No for population, sex, or age. The area could be used only if the boundary and date are confirmed; otherwise it is also a **HOLD**.

**Exclude from initial NoctOwl calculations?**

**Yes.** Exclude D01 from population denominators, sex ratios, age structure, per-capita rates, and population-density calculations. Do not silently reinterpret “thousands” as absolute and call it corrected; that is a hypothesis, not a confirmed fix.

---

### R3 — D24 street-light arithmetic

**Actual source evidence**

- 115 data rows, 115 `Ward Name` values, but only **114 distinct names**.
- `Sanjay nagar` appears twice (CSV lines 57–58) with different values:
  - line 57: poles `226`, LED `32`, conventional `235`
  - line 58: poles `199`, LED `47`, conventional `177`
- In **114 of 115 rows**, `LED + conventional ≠ Number of Poles`. Only `Nageshwarwadi` matches (`242 = 134 + 108`).
- Examples:

| Ward              | Number of Poles | LED | Conventional | LED + Conventional |
| ----------------- | --------------: | --: | -----------: | -----------------: |
| Harsul            |             154 |  18 |          220 |                238 |
| Bhagatsingh nagar |             183 | 129 |          174 |                303 |
| Yadav nagar       |             132 | 146 |          516 |                662 |
| Wankhede nagar    |             477 | 348 |          170 |                518 |
| Nageshwarwadi     |             242 | 134 |          108 |                242 |

- `Zone Name` = `NA` for 115/115 rows.
- `Total length of roads (in km)` = `NA` for 115/115 rows.
- `Total no of streets` = `NA` for 115/115 rows.
- `No of streets with adequate street lighting facilties` = `NA` for 115/115 rows.
- `Number of street lights / poles per km of road` = `NA` for 114/115 rows; only Harsul has `50`.
- There is no `Ward No` column, so the duplicate cannot be disambiguated.

**Clarification needed**

1. What does `Number of Poles` count: physical poles, fixtures, or something else?
2. Are `LED` and `conventional` mutually exclusive subsets of poles, or counts of lights/fixtures that can exceed pole count?
3. Are the two `Sanjay nagar` rows the same ward, two wards with the same name, or a duplicate with one wrong row?
4. How was Harsul’s `50` poles/km calculated when road length is `NA`?
5. Why are road length, total streets, and adequately lit streets entirely `NA`?

**Official confirmation needed?**

Yes. AMC street-lighting department, plus the 2019 ward list that can distinguish the two `Sanjay nagar` entries.

**Usable without correction?**

Only the `Number of Poles` column as an indicative per-ward-name total, and only with the duplicate left unresolved. The LED/conventional split, density, and adequacy columns are not usable.

**Exclude from initial NoctOwl calculations?**

**Yes** for LED share, conventional share, poles-per-km, lighting adequacy, and any per-ward comparison involving `Sanjay nagar`. Total pole counts may be staged with a caveat if a “published as-is” inventory is needed.

---

### R4 — D23 road-length arithmetic

**Actual source evidence**

| Zone | Total (km) | Tar (km) | Concrete (km) | Tar + Concrete | Difference (total − sum) |
| ---- | ---------: | -------: | ------------: | -------------: | -----------------------: |
| A-1  |     167.45 |   138.77 |         20.10 |         158.87 |                **+8.58** |
| G-2  |     115.00 |    92.00 |         23.00 |         115.00 |                     0.00 |
| C-3  |      12.38 |    10.00 |          2.38 |          12.38 |                     0.00 |
| H-4  |      32.87 |    14.30 |         32.72 |          47.02 |               **−14.15** |
| B-5  |     116.54 |    69.40 |         47.14 |         116.54 |                     0.00 |
| E-6  |     143.75 |   103.00 |         40.75 |         143.75 |                     0.00 |
| F-7  |     246.90 |   185.10 |         47.00 |         232.10 |               **+14.80** |
| I-8  |     204.10 |    80.80 |         15.50 |          96.30 |              **+107.80** |
| D-9  |     272.00 |    49.00 |        175.00 |         224.00 |               **+48.00** |

`H-4` is internally impossible if tar and concrete are exclusive subsets of total road length: the components (`47.02`) exceed the total (`32.87`) by `14.15` km. The positive residuals in A-1, F-7, I-8, and D-9 could be other road types, but that is **not confirmed**. Both footpath columns are `NA` for all 9 zones.

**Clarification needed**

1. Are tar and concrete mutually exclusive categories?
2. Does `Length of Roads` include earthen/other/unpaved roads not listed?
3. Is H-4 a typo in total, tar, or concrete? Which value is wrong?
4. Are the positive residuals deliberate “other” length, or missing categories?
5. Are footpath lengths genuinely unavailable, or omitted?

**Official confirmation needed?**

Yes. AMC roads/engineering department. Do not “fix” H-4 by assuming which number is wrong.

**Usable without correction?**

Per-zone total length is usable only as a published figure with an anomaly flag. Tar/concrete components, component shares, and footpath coverage are not usable.

**Exclude from initial NoctOwl calculations?**

**Yes** for tar/concrete shares, footpath coverage, road-type comparisons, and H-4. If a city-level road total is needed, it may be computed only as “sum of published zone totals” with a caveat; it is not an independent verified total.

---

### R5 — D06 missing ward identifiers, city typo, and aggregate records

**Actual source evidence**

- 4 data rows, all with:
  - `City Name` = `AURANGABD  MUICIPAL CORPORATION` — misspelled, with a double space;
  - `Zone Name` = `All Zones`;
  - `Ward Name` = `All Wards`;
  - `Ward  No ` = `NA`.
- The rows are not facilities. They are category aggregates with counts embedded in the type text:
  - `Community Hall -02` → count 02
  - `Auditorium          -02` → count 02
  - `Swimming pool (AMC) -01` → count 01
  - `Convention Centre  (Sabha grah) Small/Medium -148` → count 148
- `Capacity (wherever applicable)`:
  - Community Hall = `1100`
  - Auditorium = `NA`
  - Swimming pool = `150`
  - Convention Centre = `NA`
- It is unclear whether capacity is per facility or a total.
- The portal resource is 19,346 bytes; the local file is 597 bytes. The portal note says the catalogue gives “ward wise details of the community facilities and … name and capacity”. The local file does not contain ward-wise facility records.

**Clarification needed**

1. Are the four rows category totals for the whole city, or one row per category with a count?
2. Are the embedded numbers (`02`, `02`, `01`, `148`) facility counts, capacity counts, or something else?
3. Is capacity per facility or aggregate?
4. Where are the ward-wise records promised by the portal note?
5. Is the local 597-byte file an extract of a larger official file? If so, what extraction rule was used?

**Official confirmation needed?**

Yes. AMC community facilities cell. The portal note and the local content conflict, so both need reconciliation.

**Usable without correction?**

No for facility counts, ward coverage, or capacity. The four category labels and embedded counts may be quoted only as “as published, meaning unconfirmed”.

**Exclude from initial NoctOwl calculations?**

**Yes.** Exclude D06 from facility counts, ward-level coverage, capacity calculations, and any map layer. Do not infer missing ward IDs from `All Wards`.

---

### R6 — D07 zone-level aggregate records and missing identifiers

**Actual source evidence**

- 9 data rows, one per zone.
- Zone labels are `A 1`, `B 5`, `C 3`, `D 9`, `E 6`, `F 7`, `G 2`, `H 4`, `I 8`.
- `Ward Name`, `Ward No`, and `Name and Address` are `NA` on all 9 rows.
- The file contains zone-level totals for staff, services, footfall, and yes/no facility attributes.
- The city name is `AURANGABAD MAHARASHTRA`; **there is no city-name typo in D07**. The typo `AURANGABD  MUICIPAL CORPORATION` belongs to D06.
- The portal resource is 21,896 bytes; the local file is 1,104 bytes. The local file may be a zone-level extract of a larger centre-level file.

**Clarification needed**

1. Is each row one citizen facilitation centre per zone, or an aggregate of multiple centres?
2. What are the actual centre names and addresses?
3. What period does “Average Monthly Footfall” cover?
4. Are staff counts and footfall sums across centres, or values for a single centre?
5. Is the local file an extract of a larger official file?

**Official confirmation needed?**

Yes. AMC citizen facilitation/e-governance cell. The 9-zone scheme also needs an official key.

**Usable without correction?**

Zone-level aggregates may be used with a caveat for broad comparisons, but they cannot be treated as facility-level records or mapped to addresses.

**Exclude from initial NoctOwl calculations?**

**Yes** for facility counts, address-based services, map layers, and any per-centre metric. Zone-level aggregates may be staged separately with the limitation recorded.

---

### R7 — Missing coordinates in all 12 files

**Actual source evidence**

- None of the 12 files contains latitude or longitude.
- D08 has 33 facility names and ward names, but no coordinates.
- D24 has ward names, but no coordinates or boundaries.
- The XLSX has census geography codes, but no coordinates.
- The PDF has no coordinates.
- There is no boundary file, shapefile, GeoJSON, or geocoder output in `data/`.

**Clarification needed**

1. What is the authoritative source for AMC ward boundaries and facility locations?
2. Will coordinates be facility points, building centroids, ward centroids, or addresses to be geocoded?
3. What coordinate reference system and precision are required?
4. What licence applies to the boundary/geocoder output?
5. Who approves a geocode when a facility name is ambiguous (e.g., `Masnatpur`, duplicate `Sanjay nagar`)?

**Official confirmation needed?**

Yes. AMC GIS cell, Survey of India, or another licensed boundary source. A commercial geocoder may be used only with a documented licence and a review step.

**Usable without correction?**

No for spatial joins, maps, geofences, nearest-facility calculations, or distance-based risk. Tabular analysis remains possible.

**Exclude from initial NoctOwl calculations?**

**Yes.** Exclude all 12 files from any map, geofence, spatial join, distance, catchment, or location-based risk calculation until an authoritative, licensed coordinate/boundary source is approved.

---

## 4. Additional confirmed issues carried from the audit

### A1 — D47 crime-type conflation

**Actual source evidence**

```text
Aurangabad Maharashtra Crime Types 1 to 6,2017-18,6871
Aurangabad Maharashtra Crime Types 1 to 7,2016-17,8825
Aurangabad Maharashtra Crime Types 1 to 8,2015-16,7845
Aurangabad Maharashtra Crime Types 1 to 9,2014-15,5848
```

The `City Name` field includes a crime-type range that changes by year: 6 types in 2017-18, 7 in 2016-17, 8 in 2015-16, and 9 in 2014-15. There are no standalone values `1`, `6`, `7`, `8`, `9` in separate columns; the numbers are part of the text. The totals are therefore not comparable across years.

**Clarification needed**

1. What are crime types 1–9?
2. Why does the number of included types change by year?
3. Can the city field be split into `City` and `Crime Type Range` on a documented rule?
4. Are the totals complete for the city, or only for the listed types?

**Official confirmation needed?**

Yes. AMC/police/NCRB, with a documented extraction rule.

**Usable without correction?**

Only as four individual published totals. No cross-year trend, rate, or ranking.

**Exclude from initial NoctOwl calculations?**

**Yes** for trends, year-over-year comparisons, crime rates, and safety scores. Individual totals may be displayed as “as published, coverage differs by year” if needed.

---

### A2 — D05 vs D11 toilet counts

**Actual source evidence**

- D05 has one aggregate `No. of Public Toilets` = `48`.
- D11 has four free/paid, female/male columns. Treating blank/`NA` as zero, the known free + paid values sum to **94** across zones.
- D11 Zone F free-toilet counts are blank; Zone I paid-toilet counts are `NA`.
- The definitions (“toilet block”, “seat”, “unit”) are not recorded.

**Clarification needed**

1. Does D05 count toilet blocks/facilities, while D11 counts seats/units?
2. Are free and paid toilets disjoint?
3. Should blank/`NA` be treated as zero, missing, or not applicable?
4. Why do the totals differ by a factor of roughly two?

**Official confirmation needed?**

Yes. AMC sanitation department.

**Usable without correction?**

Each source separately, with its own definition caveat. Not usable as a cross-source coverage measure.

**Exclude from initial NoctOwl calculations?**

**Yes** for toilet coverage, toilet-per-household ratios, and any D05↔D11 comparison.

---

### A3 — D08 ward/zone gaps

**Actual source evidence**

- 33 facilities: 29 `UPHC / health center` + 4 `Hospital`; all `Public`.
- Row 34, facility `Masnatpur`, has a blank `Ward Name` and `Ward No. = NA`.
- Zone No `5` and Zone No `6` both use the name `Beside Income tax office`.
- `Number of Midwives Professional` = `NA` on 33/33 rows.
- `Count of Ambulance` = `NA` on 33/33 rows.
- The 32 numeric ward numbers are unique; ward names are unique among the non-blank rows.

**Clarification needed**

1. What ward contains `Masnatpur`?
2. Are Zones 5 and 6 genuinely distinct zones that share an office label, or is one a duplicate?
3. Are midwife and ambulance counts truly unavailable, or omitted?
4. Which facility classification is correct where D05’s 28 dispensaries + 5 hospitals differs from D08’s 29 UPHC + 4 hospitals?

**Official confirmation needed?**

Yes. AMC health department.

**Usable without correction?**

The facility inventory is usable for names, facility type, public/private, level, beds, doctors, and nurses. `Masnatpur` cannot be assigned to a ward; midwife and ambulance metrics are unusable.

**Exclude from initial NoctOwl calculations?**

**Yes** for ward-level aggregation involving `Masnatpur`, for midwife/ambulance metrics, and for zone-level joins until Zones 5/6 are disambiguated. Facility-level inventory may proceed with those exclusions.

---

### A4 — XLSX is 2011 historical data, not current

**Actual source evidence**

- 2011 Census, 99 AMC wards (town code `802765`).
- AMC town population `1,175,116`; district total `3,701,282`.
- The 2019 CSVs reference 115 wards.
- The current 2025–26 framework is 29 election wards (see `WARD_RECONCILIATION.md`).

**Clarification needed**

1. Which historical vintage should NoctOwl use for baseline demographics?
2. Is a current or 2019 ward-level population table available?
3. Should 2011 ward populations be redistributed to 2019/2025 boundaries, and by what official method?

**Official confirmation needed?**

Yes. Census/ORGI for 2011; AMC/State Election Commission for current wards.

**Usable without correction?**

Yes, strictly as 2011 Census history. Not as current population or current ward data.

**Exclude from initial NoctOwl calculations?**

**Yes** from current population denominators, current ward joins, and current risk scoring. It may be used for historical trend/context with the 2011 label.

---

## 5. Initial calculation policy by dataset

| Dataset | Initial policy      | Allowed use                                             | Not allowed                                       |
| ------- | ------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| D01     | **EXCLUDE**         | None for population                                     | Population, sex, age, density, per-capita         |
| D05     | **USE WITH CAVEAT** | City-level amenity counts except toilets                | Toilet coverage; ward/zone joins                  |
| D06     | **EXCLUDE**         | Quote category labels only                              | Facility counts, capacity, ward coverage          |
| D07     | **USE WITH CAVEAT** | Zone-level aggregate counts                             | Facility-level, addresses, maps                   |
| D08     | **USE WITH CAVEAT** | Facility inventory (names, type, beds, doctors, nurses) | Masnatpur ward, midwife/ambulance, zone 5/6 joins |
| D11     | **USE WITH CAVEAT** | Zone-level household/sewerage/toilet counts             | Cross-source toilet coverage                      |
| D23     | **USE WITH CAVEAT** | Per-zone total road length as published                 | Tar/concrete shares, footpaths, H-4               |
| D24     | **USE WITH CAVEAT** | Total poles per ward name                               | LED share, density, duplicate identity            |
| D35     | **EXCLUDE**         | Quote 46/46 as city context                             | Ward/zone identifiers, density                    |
| D47     | **EXCLUDE**         | Quote individual yearly totals                          | Trends, rates, comparisons                        |
| XLSX    | **USE WITH CAVEAT** | 2011 historical demographics                            | Current population or current ward joins          |
| PDF     | **USE**             | Table 6.2 as a 2023/2024 benchmark                      | Anything not read from the cited table            |

**Best-quality source in the set:** MoRTH PDF Table 6.2, because it contains an explicit `Aurangabad` million-plus-city row for 2023 and 2024, with national totals for context. It is the recommended external benchmark.

## 6. Reconciliation sequence

1. **Freeze and hash (done).** All 12 local files are hashed in `DATASET_MANIFEST.md` Appendix A. No further raw edits.
2. **Obtain byte-identical official copies.** Portal downloads are currently HTTP 403. Obtain D05, D06, D07, D23, and D47 through an approved channel and compare SHA-256. D01, D08, D11, D24, and D35 need hash confirmation, not just size.
3. **Obtain the official 2019 ward master.** Requires ward numbers, names, zones, and boundaries for the 115-ward system.
4. **Obtain the official 2025–26 election master.** 29 wards (Ward No. 01–29), 115 members, per `WARD_RECONCILIATION.md`.
5. **Build a reviewed crosswalk.** Do not map by position or fuzzy name. Record every accepted/rejected match with evidence.
6. **Resolve units and arithmetic.** D01 units/date, D23 components, D24 pole definitions, D05/D11 toilet definitions.
7. **Geocode with an approved source.** Facility points and ward boundaries; record precision, CRS, licence, and reviewer.
8. **Stage, validate, sign off.** Load only the approved fields into a staging layer; run row counts, sums, and null checks; obtain data-owner sign-off.
9. **Promote.** Only after sign-off may the reconciled layer feed application calculations.

## 7. Acceptance criteria

| Item              | Acceptance criterion                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| CSV provenance    | SHA-256 matches an official download, or the field is marked HOLD                                                                          |
| D01 population    | Official reference date, boundary, and unit confirmed; male+female reconciles to total or the difference is explained                      |
| D23 roads         | For every zone, tar + concrete ≤ total, or other categories are defined; H-4 corrected by the source owner                                 |
| D24 street lights | Pole/LED/conventional definitions confirmed; LED + conventional reconciles or the columns are redefined; duplicate `Sanjay nagar` resolved |
| D06 facilities    | Ward-wise facility records obtained, or the four aggregate rows are confirmed as the complete published dataset                            |
| D07 centres       | Centre-level records and addresses obtained, or the zone aggregates are confirmed as the complete published dataset                        |
| D35 identifiers   | Zone/ward fields replaced with valid identifiers, or the file is permanently limited to city-level context                                 |
| Ward mapping      | Official crosswalk approved; no positional or fuzzy-only matches                                                                           |
| Coordinates       | Licensed source, documented CRS, precision, and review; no synthetic points                                                                |
| D47 crimes        | Crime-type definitions and extraction rule documented; coverage comparable across years                                                    |
| Toilets           | D05 and D11 definitions reconciled, or the two sources are never combined                                                                  |

## 8. Explicit prohibitions

- Do not repair H-4 by assuming which number is wrong.
- Do not split the D47 `City Name` field by an assumed rule.
- Do not treat blank/`NA` as zero without a documented decision.
- Do not map D08 numeric wards to D24 names by position, adjacency, or fuzzy match.
- Do not assume the 2011 Census 99 wards, the 2019 115 wards, and the 2025–26 29 wards are the same units.
- Do not use the district population `3,701,282` as the city population.
- Do not merge D08 and D24 on exact ward names without an official crosswalk.
- Do not backfill coordinates, ward IDs, or facility addresses from memory or web search.
- Do not load any excluded field into application calculations.
- Do not modify the raw files during reconciliation.

## 9. Questions for data owners

1. What is the exact reference date and boundary for D01’s population?
2. Why does D01’s male + female sum differ from its total by 84?
3. What does D05’s `No. of Public Toilets = 48` count, and why does D11’s free+paid total reach 94?
4. What do D06’s embedded counts (`-02`, `-02`, `-01`, `-148`) and capacities mean?
5. Where are D06’s and D07’s promised ward-wise/facility records?
6. What do D24’s pole, LED, and conventional columns each count?
7. Are the two `Sanjay nagar` rows the same ward?
8. Is H-4’s total or one of its components wrong?
9. Which ward contains `Masnatpur`, and are Zones 5 and 6 distinct?
10. What are `Crime Types 1–9`, and why does the range change by year?
11. Can AMC provide the 2019 115-ward master and the 2025–26 29-ward election master with boundaries?
12. What licensed source may NoctOwl use for facility coordinates and ward boundaries?

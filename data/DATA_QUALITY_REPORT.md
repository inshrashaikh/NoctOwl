# NoctOwl — Raw Dataset Verification & Data Quality Audit

**Audit date:** 2026-12-03  
**Scope:** `data/raw/chhatrapati-sambhajinagar/`  
**Mode:** Read-only audit. Docker was not started. PostgreSQL was not contacted. No migrations, seeds, application code, Prisma schema, or raw files were modified.

**Naming note:** "Aurangabad" in these sources is the historical name of present-day **Chhatrapati Sambhajinagar**. It is the same city. Source names are preserved verbatim in this report.

**Method:** All 9 CSVs were parsed directly from disk (UTF-8, CRLF, no BOM). Row counts exclude the header. Blank cells and `NA` are reported separately. The XLSX was read with `openpyxl` in read-only mode. The PDF was read with `pypdf` text extraction; page references give both the PDF page index and the printed page number. SHA-256 hashes are recorded in Appendix A to demonstrate that raw files were not changed.

---

## 1. File inventory

| #   | File                                   | Type | Bytes      | Data rows / pages | Source URL recorded?                                                            |
| --- | -------------------------------------- | ---- | ---------- | ----------------- | ------------------------------------------------------------------------------- |
| 1   | `D01CityProfile_6.csv`                 | CSV  | 419        | 1 data row        | **Not recorded**                                                                |
| 2   | `D05-PublicAmenities_3.csv`            | CSV  | 583        | 1 data row        | **Not recorded**                                                                |
| 3   | `D06-CommunityFacilities_5.csv`        | CSV  | 597        | 4 data rows       | **Not recorded**                                                                |
| 4   | `D07-CitizenFacilitationCenters_5.csv` | CSV  | 1,104      | 9 data rows       | **Not recorded**                                                                |
| 5   | `D08-HealthInfrastructure_11.csv`      | CSV  | 4,887      | 33 data rows      | **Not recorded**                                                                |
| 6   | `D11-WaterandSanitation_10.csv`        | CSV  | 807        | 9 data rows       | **Not recorded**                                                                |
| 7   | `D23-Roads_4.csv`                      | CSV  | 726        | 9 data rows       | **Not recorded**                                                                |
| 8   | `D24StreetLights_8.csv`                | CSV  | 7,487      | 115 data rows     | **Not recorded**                                                                |
| 9   | `D35-Intersections.csv`                | CSV  | 205        | 1 data row        | **Not recorded**                                                                |
| 10  | `D47-Crimes_12.csv`                    | CSV  | 272        | 4 data rows       | **Not recorded**                                                                |
| 11  | `DDW_PCA2719_2011_MDDS with UI.xlsx`   | XLSX | 806,070    | 1,634 data rows   | **Not recorded** (sheet `EB-2719`)                                              |
| 12  | `Road Accidents in India - 2024.pdf`   | PDF  | 37,592,211 | 266 PDF pages     | **No exact URL recorded**; cover identifies MoRTH, p.2 lists `www.morth.gov.in` |

There is no metadata/source-URL file anywhere in `data/` and no repository reference to these filenames or to `data.gov.in`. Provenance cannot be confirmed from the dataset itself.

**CSV totals:** 9 CSVs, **186 data rows** in total.  
**CSV encoding:** all UTF-8 without BOM, CRLF line endings.

### CSV audit summary

| File                             | Rows | Granularity                                      | Contains Aurangabad?    | Lat/Lon? | Exact duplicate rows? | Main missingness                                                                                         |
| -------------------------------- | ---- | ------------------------------------------------ | ----------------------- | -------- | --------------------- | -------------------------------------------------------------------------------------------------------- |
| D01 City Profile                 | 1    | City-level                                       | Yes (historical name)   | No       | No                    | Zone/Ward + all 4 age bands = `NA`                                                                       |
| D05 Public Amenities             | 1    | City-level aggregate (`All Zones` / `All Wards`) | Yes                     | No       | No                    | Ward No = `NA`; licensed hawkers = `NA`                                                                  |
| D06 Community Facilities         | 4    | City-level category aggregates                   | Yes (typo in city name) | No       | No                    | Ward No = `NA` (4/4); capacity = `NA` (2/4)                                                              |
| D07 Citizen Facilitation Centres | 9    | Zone-level aggregates                            | Yes                     | No       | No                    | Ward Name/No and Name-and-Address = `NA` (9/9)                                                           |
| D08 Health Infrastructure        | 33   | Facility-level                                   | Yes                     | No       | No                    | Ward Name blank (1); Ward No `NA` (1); midwives/ambulance count `NA` (33/33)                             |
| D11 Water & Sanitation           | 9    | Zone-level (A–I)                                 | Yes                     | No       | No                    | Ward Name/No = `NA` (9/9); free toilets blank (1); paid toilets `NA` (1)                                 |
| D23 Roads                        | 9    | Zone-level                                       | Yes                     | No       | No                    | Ward Name/No + both footpath columns = `NA` (9/9)                                                        |
| D24 Street Lights                | 115  | Ward-name-level                                  | Yes                     | No       | No                    | Zone Name, road length, total streets, adequately-lit streets = `NA` (115/115); density = `NA` (114/115) |
| D35 Intersections                | 1    | City-level summary                               | Yes                     | No       | No                    | None; zone/ward columns are misaligned                                                                   |
| D47 Crimes                       | 4    | City-level yearly totals                         | Yes                     | No       | No                    | None; city field conflates crime-type range                                                              |

**Latitude/longitude:** **none of the 9 CSVs contains latitude or longitude columns.** D08 has facility names and ward names but no coordinates. The XLSX also has no coordinates. The PDF has no coordinates. Any spatial join to `City` / `RiskZone` will require geocoding or an external boundary source.

---

## 2. Per-file CSV audit

### D01CityProfile_6.csv

**Source URL:** Not recorded.  
**Actual headers (12):**

```text
City Name | Zone Name | Ward Name | Ward No | Area (in sq km) | Total Population (in thousands) | Population - Male (in thousands) | Population - female (in thousands) | population - children aged 0-14 (in thousands) | Population - youth aged 15-24 (in thousands) | Population - adults aged 25-60 (in thousands) | Population - Senior citizens aged 60+ (in thousands)
```

**Rows:** 1. **Granularity:** city-level. **Aurangabad records:** yes, `Aurangabad Maharashtra`.  
**Sample record:**

```text
Aurangabad Maharashtra,NA,NA,NA,75.65,1228032,641006,587110,NA,NA,NA,NA
```

**Missing values:** `Zone Name`, `Ward Name`, `Ward No` = `NA`; all four age-band columns = `NA`.  
**Duplicate rows:** none.  
**Notes/evidence:** Headers say "(in thousands)" but values are absolute counts. Male + female = `641006 + 587110 = 1,228,116`, which differs from the stated total `1,228,032` by **84**. The 1,228,032 figure differs from the Census 2011 AMC town total in the XLSX (1,175,116), so the reference year is probably different; do not reconcile without a source.

### D05-PublicAmenities_3.csv

**Source URL:** Not recorded.  
**Actual headers (19):**

```text
City Name | Zone Name | Ward Name | Ward No | No. of Public Primary Schools | No. of Public Secondary Schools | No. of Public Higher Secondary Schools | No. of kindergartens | No of Schools for Specially Abled (Blind / Deaf / Autistic)  | No. of Graduation Colleges | No. of Post Graduation Colleges | No. of Public Toilets | No. of Dispensaries / Primary Hospitals | No. of Public Hospitals | No. of Libraries | No. of Community Centers | No. of Parks and Gardens | No. of Aadhar Enrollment centers | No. of Licensed Hawkers
```

Header anomaly: the school-for-specially-abled header is `'No of Schools for Specially Abled (Blind / Deaf / Autistic) '` (trailing space; no period after `No`).

**Rows:** 1. **Granularity:** city-level aggregate. **Aurangabad records:** yes, `AURANGABAD MAHARASHTRA`.  
**Sample record:**

```text
AURANGABAD MAHARASHTRA,All Zones,All Wards,NA,72,16,0,94,14,397,150,48,28,5,22,2,108,23,NA
```

**Missing values:** `Ward No` = `NA`; `No. of Licensed Hawkers` = `NA`.  
**Duplicate rows:** none.  
**Notes/evidence:** This is a broad amenities table, not a free-toilet table. It has one aggregate column, `No. of Public Toilets` = **48**, with no free/paid split. The free/paid split exists only in D11 columns 8–11.

### D06-CommunityFacilities_5.csv

**Source URL:** Not recorded.  
**Actual headers (7):**

```text
City Name | Zone Name | Ward Name | Ward  No  | Type: Community Hall / Auditorium / Convention Center / Swimming Pools / Sports Ground / Theatre | Facility Name | Capacity (wherever applicable)
```

Header anomaly: `'Ward  No '` (two spaces between `Ward` and `No`, plus a trailing space).

**Rows:** 4. **Granularity:** city-level category aggregates. **Aurangabad records:** yes, but the city name is misspelled `AURANGABD  MUICIPAL CORPORATION`.  
**Sample records (all 4):**

```text
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Community Hall -02,Community Hall,1100
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Auditorium          -02,Auditorium,NA
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Swimming pool (AMC) -01,Swimming pool,150
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Convention Centre  (Sabha grah) Small/Medium -148,Convention Centre,NA
```

**Missing values:** `Ward No` = `NA` (4/4); `Capacity` = `NA` (2/4). `Ward Name` is **not blank** — all 4 rows contain `All Wards`.  
**Duplicate rows:** none.  
**Notes/evidence:** This is not facility-level data. `Facility Name` is a category, and the counts are embedded in the type text (`-02`, `-02`, `-01`, `-148`). Capacity is ambiguous (per facility or total) and missing for half the rows.

### D07-CitizenFacilitationCenters_5.csv

**Source URL:** Not recorded.  
**Actual headers (15):**

```text
City Name | Zone Name | Ward Name | Ward No | Name and Address | Staff Count - Deployed | Total No. Citizen Services available | Facilities for Specially Abled Person available [Yes / No] | Drinking Water available [Yes / No] | Digital Payments Modes and Channels available [Yes / No] | Average Monthly Footfall | Self Service Kiosk Available [Yes / No] | Wi-Fi Availability [Yes / No] | Queue Management System available [Yes / No] | HelpDesk Services available [Yes / No]
```

**Rows:** 9. **Granularity:** zone-level aggregates (9 zones), despite the "Centers" filename. **Aurangabad records:** yes, `AURANGABAD MAHARASHTRA`.  
**Sample records (first 5):**

```text
AURANGABAD MAHARASHTRA,A 1,NA,NA,NA,299,6,YES,YES,YES,3305,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,B 5,NA,NA,NA,160,6,YES,YES,YES,3060,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,C 3,NA,NA,NA,223,6,YES,YES,YES,1754,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,D 9,NA,NA,NA,280,6,YES,YES,YES,2859,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,E 6,NA,NA,NA,189,6,YES,YES,YES,2509,NO,NO,YES,NO
```

**Missing values:** `Ward Name`, `Ward No`, `Name and Address` = `NA` (9/9).  
**Duplicate rows:** none.  
**Notes/evidence:** No facility address or ward identifier is present. The 9 zone labels are `A 1`, `B 5`, `C 3`, `D 9`, `E 6`, `F 7`, `G 2`, `H 4`, `I 8`.

### D08-HealthInfrastructure_11.csv

**Source URL:** Not recorded.  
**Actual headers (18):**

```text
City Name | Zone No | Zone Name | Ward Name | Ward No. | Facility Name | Type  (Hospital / Nursing Home / Lab) |  Class : (Public / Private) | Level (Primary / Secondary / Tertiary) | Pharmacy Available : Yes/No | Number of Beds in Emergency Wards  | Number of Beds in facility type | Number of Doctors / Physicians | Number of Nurses | Number of Midwives Professional  | Average Monthly Patient Footfall | Ambulance Service Available | Count of Ambulance
```

Header anomalies (repr): `'Type  (Hospital / Nursing Home / Lab)'`, `' Class : (Public / Private)'`, `'Number of Beds in Emergency Wards '`, `'Number of Midwives Professional '` (double spaces and/or trailing spaces). `City Name` has trailing spaces on all 33 rows; `Zone Name` has trailing spaces on 11 rows.

**Rows:** 33. **Granularity:** facility-level. **Aurangabad records:** yes, `AURANGABAD MAHARASHTRA ` (trailing space).  
**Sample records (first 4 + the one incomplete row):**

```text
AURANGABAD MAHARASHTRA ,4,Harsul ,Yadav nagar,3,Cidco N-11,Hospital,Public,Secondary,Yes,0,6,2,5,NA,5720,Yes,NA
AURANGABAD MAHARASHTRA ,3,Central naka LBT campus,Kaiserncolony,45,Kaiser Colony,Hospital,Public,Secondary,Yes,0,6,1,8,NA,2080,Yes,NA
AURANGABAD MAHARASHTRA ,6,Beside Income tax office,Ambikanagar,82,Ambikanagar,UPHC / health center,Public,Primary,Yes,0,0,1,4,NA,1040,No,NA
AURANGABAD MAHARASHTRA ,2,old Mondha,Aurangpura,53,Aurangpura,UPHC / health center,Public,Primary,Yes,0,0,1,5,NA,910,No,NA
AURANGABAD MAHARASHTRA ,6,Beside Income tax office,,NA,Masnatpur,UPHC / health center,Public,Primary,Yes,0,0,1,2,NA,390,No,NA
```

**Missing values:** `Ward Name` blank in the last row (row 34, facility `Masnatpur`); `Ward No.` = `NA` in that same row; `Number of Midwives Professional` = `NA` (33/33); `Count of Ambulance` = `NA` (33/33).  
**Duplicate rows:** none. Ward Nos are unique among the 32 numeric rows; Ward Names are unique.  
**Notes/evidence:** 33 facilities: **29 `UPHC / health center` + 4 `Hospital`**, all `Public`. Zone mapping has a conflict: Zone No **5** and Zone No **6** both use the name **`Beside Income tax office`**. The 9 zone numbers 1–9 are present.

### D11-WaterandSanitation_10.csv

**Source URL:** Not recorded.  
**Actual headers (11):**

```text
City Name | Zone Name | Ward Name | Ward No | Total number of households (HH) | HH part of the city sewerage network | Number of Households with toilets | Number of free public toilets - Female | Number of free public toilets - Male | Number of paid public toilets - Female | Number of paid public toilets - Male
```

**Rows:** 9. **Granularity:** zone-level (zones A–I). **Aurangabad records:** yes, `Aurangabad Maharashtra`.  
**Sample records (first 5):**

```text
Aurangabad Maharashtra,A,NA,NA,22550,16913,5638,6,6,4,3
Aurangabad Maharashtra,B,NA,NA,24896,18672,6224,2,2,3,3
Aurangabad Maharashtra,C,NA,NA,15752,11814,3938,1,1,1,1
Aurangabad Maharashtra,D,NA,NA,23241,17431,5810,5,5,3,3
Aurangabad Maharashtra,E,NA,NA,23771,17828,5943,1,1,3,3
```

**Missing values:** `Ward Name` and `Ward No` = `NA` (9/9); Zone F free-toilet counts are **blank**; Zone I paid-toilet counts are `NA`.  
**Duplicate rows:** none.  
**Notes/evidence:** This is the only CSV with a free/paid toilet split. Treating blank/`NA` as zero, the known free+paid counts sum to **94** across zones, while D05 reports **48** public toilets. This is a definition/reporting mismatch, not yet an error.

### D23-Roads_4.csv

**Source URL:** Not recorded.  
**Actual headers (9):**

```text
City Name | Zone Name | Ward Name | Ward No. | Length of Roads (in km) | Length of Tar Roads (in km) | Length of Concrete Roads (in km) | Length of Roads with footpaths on both sides (in km) | Length of Roads with footpaths on one side (in km)
```

**Rows:** 9. **Granularity:** zone-level. **Aurangabad records:** yes, `AURANGABAD MAHARASHTRA`.  
**Sample records (first 5):**

```text
AURANGABAD MAHARASHTRA,A-1,NA,NA,167.45,138.77,20.1,NA,NA
AURANGABAD MAHARASHTRA,G-2,NA,NA,115,92,23,NA,NA
AURANGABAD MAHARASHTRA,C-3,NA,NA,12.38,10,2.38,NA,NA
AURANGABAD MAHARASHTRA,H-4,NA,NA,32.87,14.3,32.72,NA,NA
AURANGABAD MAHARASHTRA,B-5,NA,NA,116.54,69.4,47.14,NA,NA
```

**Missing values:** `Ward Name`, `Ward No.`, both footpath columns = `NA` (9/9).  
**Duplicate rows:** none.  
**Notes/evidence:** Zone labels are `A-1`, `G-2`, `C-3`, `H-4`, `B-5`, `E-6`, `F-7`, `I-8`, `D-9`. Tar + concrete does not always equal total: H-4 has `14.3 + 32.72 = 47.02` against a stated total of `32.87` (components exceed the total). A-1, F-7, I-8 and D-9 have unexplained positive residuals (8.58, 14.8, 107.8, 48.0 km), which may be other road types.

### D24StreetLights_8.csv

**Source URL:** Not recorded.  
**Actual headers (10):**

```text
City Name | Zone Name | Ward Name | Number of Poles | No of poles of LED Bulbs | No of poles with conventional / non LED Lights | Total length of roads (in km) | Number of street lights / poles per km of road | Total no of streets | No of streets with adequate street lighting facilties
```

**Rows:** 115. **Granularity:** ward-name-level. **Aurangabad records:** yes, `Aurangabad Maharashtra`.  
**Sample records (first 5):**

```text
Aurangabad Maharashtra,NA,Harsul,154,18,220,NA,50,NA,NA
Aurangabad Maharashtra,NA,Bhagatsingh nagar,183,129,174,NA,NA,NA,NA
Aurangabad Maharashtra,NA,Ekta nagar,331,131,260,NA,NA,NA,NA
Aurangabad Maharashtra,NA,Chetana nagar,239,23,258,NA,NA,NA,NA
Aurangabad Maharashtra,NA,Wankhede nagar,477,348,170,NA,NA,NA,NA
```

**Missing values:** `Zone Name` = `NA` (115/115); `Total length of roads` = `NA` (115/115); `Total no of streets` = `NA` (115/115); `No of streets with adequate street lighting` = `NA` (115/115); street-lights-per-km = `NA` (114/115; only Harsul has `50`).  
**Duplicate rows:** no exact duplicate rows, but **`Ward Name` is duplicated**: `Sanjay nagar` appears twice (rows 57 and 58) with different values (`226/32/235` vs `199/47/177`).  
**Notes/evidence:** This is not a clean 115-ward master: 115 rows but only **114 distinct ward names**. There is no Ward No column, so the duplicate cannot be disambiguated. Pole arithmetic is internally inconsistent in **114 of 115 rows**: `LED + conventional != Number of Poles`; most sums exceed the pole count. Only `Nageshwarwadi` matches (`242 = 134 + 108`). Examples: Harsul `18 + 220 = 238` vs 154; Yadav nagar `146 + 516 = 662` vs 132.

### D35-Intersections.csv

**Source URL:** Not recorded.  
**Actual headers (6):**

```text
City Name | Zone Name | Ward Name | Ward No. | No. of intersections / junctions | Total number of operational signalized intersections
```

**Rows:** 1. **Granularity:** city-level summary. **Aurangabad records:** yes, `Aurangabad, Maharashtra ` (comma + trailing space).  
**Sample record:**

```text
"Aurangabad, Maharashtra ",All Zones A to I,Total 9 zones,All 115 Wards,46,46
```

**Missing values:** none.  
**Duplicate rows:** none.  
**Notes/evidence:** The zone/ward values are shifted one column to the right. `Zone Name` contains "All Zones A to I"; `Ward Name` contains "Total 9 zones"; `Ward No.` contains "All 115 Wards". Neither is a valid ward identifier. The numeric values (46 intersections, 46 signalized) are internally plausible, but the identifiers are not usable as-is.

### D47-Crimes_12.csv

**Source URL:** Not recorded.  
**Actual headers (3):**

```text
City Name | Year | Total number of crimes recorded
```

**Rows:** 4. **Granularity:** city-level yearly totals. **Aurangabad records:** yes, but the city field includes a crime-type suffix.  
**Sample records (all 4):**

```text
Aurangabad Maharashtra Crime Types 1 to 6,2017-18,6871
Aurangabad Maharashtra Crime Types 1 to 7,2016-17,8825
Aurangabad Maharashtra Crime Types 1 to 8,2015-16,7845
Aurangabad Maharashtra Crime Types 1 to 9,2014-15,5848
```

**Missing values:** none.  
**Duplicate rows:** none.  
**Notes/evidence:** The file parses cleanly into exactly 3 columns. The numbers 1, 6, 7, 8, 9 are **not standalone values in the City Name column**; they are part of the suffix `Crime Types 1 to N`. See §4.1.

---

## 3. Cross-file naming, units, and scope

### City-name variants (confirmed)

Six forms appear:

1. `Aurangabad Maharashtra` — D01, D11, D24
2. `AURANGABAD MAHARASHTRA` — D05, D07, D23
3. `AURANGABAD MAHARASHTRA ` (trailing space) — D08
4. `AURANGABD  MUICIPAL CORPORATION` (typo, double space) — D06
5. `Aurangabad, Maharashtra ` (comma + trailing space) — D35
6. `Aurangabad Maharashtra Crime Types 1 to N` — D47

No file uses `Chhatrapati Sambhajinagar` or `Sambhajinagar`. All are historical-name records for the same city.

### Granularity warning

- D01, D05, D06, D35, D47 are **city-level** (or city-aggregate) data.
- D07, D11, D23 are **zone-level** (9 zones).
- D08 is **facility-level**.
- D24 is **ward-name-level** but has no ward numbers and no zone.
- The XLSX contains district, sub-district, town, ward, and village census rows. Its **district total must not be used as municipal city data**; use the `Aurangabad (M Corp.)` town/ward rows instead.

---

## 4. Reported-issue investigations

### 4.1 Crimes CSV: values 1, 6, 7, 8, 9 in `City Name`

**Actual raw file (all lines):**

```text
City Name,Year,Total number of crimes recorded
Aurangabad Maharashtra Crime Types 1 to 6,2017-18,6871
Aurangabad Maharashtra Crime Types 1 to 7,2016-17,8825
Aurangabad Maharashtra Crime Types 1 to 8,2015-16,7845
Aurangabad Maharashtra Crime Types 1 to 9,2014-15,5848
```

**Confirmed:**

- The file has exactly 3 comma-separated columns and 4 well-formed data rows. There are no quotes, embedded commas, or extra delimiters.
- There are **no standalone values** `1`, `6`, `7`, `8`, `9` in `City Name`. The numbers occur only inside the strings `Crime Types 1 to 6/7/8/9`.
- This is **not a delimiter/quoting/header-parsing issue** in the file.

**Likely cause (not confirmed):** The city name and crime-type descriptor were concatenated in the source export, or the original source used one field for both. Because no source URL or metadata is recorded, the root cause cannot be proven. Do not split the field by assumption; the range changes by year:

- 2017-18: crime types 1–6 (6 types)
- 2016-17: crime types 1–7 (7 types)
- 2015-16: crime types 1–8 (8 types)
- 2014-15: crime types 1–9 (9 types)

**Impact:** The totals are not directly comparable across years because the number of included crime types changes. The file cannot be used as a clean city-only key without a documented extraction rule.

### 4.2 Public Amenities D05: actual columns and "free-toilet only" claim

**Confirmed:** D05 has **19 columns**, covering schools, colleges, toilets, health facilities, libraries, community centres, parks, Aadhaar centres, and licensed hawkers. It does **not** contain only free-toilet counts. It has one aggregate `No. of Public Toilets` column with value **48**.

The free/paid split is in **D11**, columns:

- `Number of free public toilets - Female`
- `Number of free public toilets - Male`
- `Number of paid public toilets - Female`
- `Number of paid public toilets - Male`

**Possible issue:** D05 reports 48 public toilets; D11's known free+paid counts sum to 94 (treating blank/`NA` as zero). This may be a difference between "toilet blocks/facilities" and "toilet seats/units"; the definitions are not recorded.

**Health cross-check (possible, not confirmed):** D05 reports `28` dispensaries/primary hospitals + `5` public hospitals = 33. D08 has 33 public facilities, but classified as `29` UPHC/health centres + `4` hospitals. The totals match; one facility's classification differs.

### 4.3 Community Facilities D06: blank `Ward Name`

**Reported issue not reproducible.** All four D06 rows contain `All Wards` in `Ward Name`; none is blank. The `Ward No` column (`'Ward  No '`, two spaces + trailing space) contains `NA` for all four rows.

The actual blank `Ward Name` in the dataset is **D08, row 34, facility `Masnatpur`** (with `Ward No. = NA`). That is the only blank Ward Name found in any CSV.

**Confirmed D06 characteristics:**

- City name typo: `AURANGABD  MUICIPAL CORPORATION`.
- Four aggregate category rows, not individual facilities: `Community Hall -02`, `Auditorium -02`, `Swimming pool (AMC) -01`, `Convention Centre ... -148`.
- Capacity is `NA` for 2 of 4 rows; it is unclear whether values are per facility or totals.

### 4.4 Ward identifiers: `Ward No`, `Ward No.`, spacing, and naming

**Header variants (confirmed):**

| File | Ward header (repr)    | Ward values                          | Zone representation          |
| ---- | --------------------- | ------------------------------------ | ---------------------------- |
| D01  | `'Ward No'`           | `NA`                                 | `NA` / `NA`                  |
| D05  | `'Ward No'`           | `NA`                                 | `All Zones`                  |
| D06  | `'Ward  No '`         | `NA` (4/4)                           | `All Zones`                  |
| D07  | `'Ward No'`           | `NA` (9/9)                           | `A 1` … `I 8`                |
| D08  | `'Ward No.'`          | Numeric 2–115 (32 unique) + `NA` (1) | Numeric 1–9 + locality names |
| D11  | `'Ward No'`           | `NA` (9/9)                           | `A` … `I`                    |
| D23  | `'Ward No.'`          | `NA` (9/9)                           | `A-1` … `D-9`                |
| D24  | **No Ward No column** | 115 `Ward Name` values; 114 distinct | `NA` (115/115)               |
| D35  | `'Ward No.'`          | `All 115 Wards` (a count, not an ID) | `All Zones A to I`           |
| D47  | No Ward column        | n/a                                  | n/a                          |

**Confirmed inconsistencies:**

- Three header spellings exist: `Ward No`, `Ward No.`, and `Ward  No ` (double space + trailing).
- D24 has no ward number at all; it only has names.
- D35's `Ward No.` contains `All 115 Wards`, which is a count, not an identifier.
- D08 has numeric ward IDs; D24 has names. **There is no authoritative mapping in the dataset to join them.**
- D08 has 13 exact-name overlaps with D24 (`Ambikanagar`, `Aurangpura`, `Bhagatsingh nagar`, `Chikalthana`, `Ganesh nagar`, `Jawahar colony`, `Kanchanwadi`, `Mayurban colony`, `Misarwadi`, `Mukundwadi`, `Satara`, `Vishranti nagar`, `Yadav nagar`). D08 has 19 names absent from D24. D24 has 114 distinct names, including the duplicate `Sanjay nagar`.
- Zone representations differ: D11 uses letters A–I; D07 uses `A 1` style; D23 uses `A-1` style; D08 uses numbers 1–9 plus locality names; D24 has no zone. The count of 9 zones is consistent across D07/D08/D11/D23/D35, but the keys are not formally defined.
- D08 zone names conflict: Zone No 5 and Zone No 6 both map to `Beside Income tax office`.

**Do not merge different wards on assumptions.** In particular:

- Do not map D08 numeric wards to D24 ward names by position or by nearby names.
- Do not treat D07/D23 zone labels (`A 1` vs `A-1`) as proven identical without an external ward/zone master.
- Do not treat the two `Sanjay nagar` rows as one ward or as duplicates; they have different values and no ward number.
- Do not assume the 99 census wards in the XLSX are the current 115 wards referenced by D08/D24/D35.

---

## 5. Other confirmed issues

### C1. D35 column shift

The single row has:

| Header                                                 | Actual value               |
| ------------------------------------------------------ | -------------------------- |
| `City Name`                                            | `Aurangabad, Maharashtra ` |
| `Zone Name`                                            | `All Zones A to I`         |
| `Ward Name`                                            | `Total 9 zones`            |
| `Ward No.`                                             | `All 115 Wards`            |
| `No. of intersections / junctions`                     | `46`                       |
| `Total number of operational signalized intersections` | `46`                       |

`Total 9 zones` is a zone count sitting in `Ward Name`; `All 115 Wards` is a ward count sitting in `Ward No.`. This is a confirmed misalignment, not a valid identifier row.

### C2. D01 unit mismatch and gender-sum discrepancy

- Headers say population is **"in thousands"**, but values are absolute: total `1,228,032`, male `641,006`, female `587,110`.
- Male + female = `1,228,116`; stated total = `1,228,032`; difference = **84**.
- All age-band columns are `NA`, so the age structure is unavailable.
- City-level only; Zone/Ward are `NA`.

### C3. D23 road arithmetic

| Zone | Total (km) | Tar (km) | Concrete (km) | Tar+Concrete | Difference (total − sum) |
| ---- | ---------: | -------: | ------------: | -----------: | -----------------------: |
| A-1  |     167.45 |   138.77 |         20.10 |       158.87 |                    +8.58 |
| G-2  |     115.00 |    92.00 |         23.00 |       115.00 |                     0.00 |
| C-3  |      12.38 |    10.00 |          2.38 |        12.38 |                     0.00 |
| H-4  |      32.87 |    14.30 |         32.72 |        47.02 |               **−14.15** |
| B-5  |     116.54 |    69.40 |         47.14 |       116.54 |                     0.00 |
| E-6  |     143.75 |   103.00 |         40.75 |       143.75 |                     0.00 |
| F-7  |     246.90 |   185.10 |         47.00 |       232.10 |                   +14.80 |
| I-8  |     204.10 |    80.80 |         15.50 |        96.30 |                  +107.80 |
| D-9  |     272.00 |    49.00 |        175.00 |       224.00 |                   +48.00 |

H-4 is internally impossible if tar and concrete are exclusive subsets. Positive residuals may be other road types; that is **possible, not confirmed**.

### C4. D24 street-light arithmetic

In **114 of 115 rows**, `No of poles of LED Bulbs` + `No of poles with conventional / non LED Lights` does not equal `Number of Poles`; most sums exceed the pole total. Only `Nageshwarwadi` matches (`242 = 134 + 108`).

Examples:

| Ward              | Number of Poles | LED | Conventional | LED+Conventional |
| ----------------- | --------------: | --: | -----------: | ---------------: |
| Harsul            |             154 |  18 |          220 |              238 |
| Bhagatsingh nagar |             183 | 129 |          174 |              303 |
| Yadav nagar       |             132 | 146 |          516 |              662 |
| Wankhede nagar    |             477 | 348 |          170 |              518 |
| Nageshwarwadi     |             242 | 134 |          108 |              242 |

This is a confirmed internal inconsistency or a sign that the columns mix "poles" and "lights." Road length, total streets, and adequately-lit streets are `NA` for all 115 rows, so street-light density is unverifiable except for Harsul's lone `50`.

### C5. D08 missing ward and duplicate zone label

- Row 34 (`Masnatpur`) has a **blank `Ward Name`** and `Ward No. = NA`.
- Zone No **5** and Zone No **6** both have the name **`Beside Income tax office`**.
- `Number of Midwives Professional` and `Count of Ambulance` are `NA` on all 33 rows, so those two fields are unusable.

### C6. No coordinates anywhere

None of the 9 CSVs has latitude/longitude. D08 has facility names and ward names but no coordinates. The XLSX has no coordinates. The PDF has no coordinates. Spatial enrichment requires geocoding or an external boundary/ward map.

### C7. No provenance recorded

No source URL, download date, license, or metadata file is present in `data/`. The filenames (`D01`…`D47`) suggest a source question numbering, but this is not documented. Provenance is **unresolved**.

---

## 6. Possible issues / not confirmed

| ID  | Possible issue                                                                      | Why it is not confirmed                                                    |
| --- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| P1  | D05 public toilets (48) vs D11 free+paid total (94)                                 | Definitions may differ (blocks vs seats); D11 has blanks/`NA`              |
| P2  | D05 health breakdown (28 dispensaries + 5 hospitals) vs D08 (29 UPHC + 4 hospitals) | Totals match at 33; one facility may be classified differently             |
| P3  | D01 population 1,228,032 vs Census 2011 AMC 1,175,116                               | Reference years/sources are unknown; do not reconcile                      |
| P4  | D23 positive residuals (A-1, F-7, I-8, D-9)                                         | May represent other road types not listed                                  |
| P5  | D24 duplicate `Sanjay nagar`                                                        | Could be two distinct wards sharing a name; no ward number to disambiguate |
| P6  | D47 root cause (source export vs portal field)                                      | No source URL/metadata; the defect itself is confirmed                     |
| P7  | D06 capacity semantics                                                              | Unclear whether capacity is per facility or aggregate                      |
| P8  | D08 zone 5/6 same name                                                              | Could be intentional shared office label; ambiguous                        |
| P9  | D07 `A 1` vs D23 `A-1` zone labels                                                  | Likely the same 9-zone scheme, but not stated anywhere                     |

---

## 7. MoRTH PDF verification

**File:** `Road Accidents in India - 2024.pdf`  
**Publisher/cover:** Ministry of Road Transport and Highways (Transport Research Wing), Government of India.  
**Pages:** 266 PDF pages. Text layer is present; 27 pages have no extractable text (cover/blank-like pages). No OCR was needed for the relevant table.

### Explicit Aurangabad row: verified

**Table 6.2 — "Number of road accidents, persons killed and injured in Million-Plus Cities during 2023 and 2024"**  
**Location:** printed page **79**, PDF page **120**.  
**Row:** `6 Aurangabad` (historical name; present-day Chhatrapati Sambhajinagar).

| Metric          | 2023 | 2024 | Rank 2023 | Rank 2024 |
| --------------- | ---: | ---: | --------: | --------: |
| Total accidents |  619 |  582 |        35 |        36 |
| Persons killed  |  203 |  188 |        36 |        38 |
| Persons injured |  431 |  447 |        40 |        39 |

For context, the table total row is `81,144` accidents in 2023 and `82,127` in 2024; `17,255` / `17,186` killed; `73,476` / `75,056` injured. The Aurangabad row is therefore an explicit million-plus-city record, not a state or district aggregate.

Aurangabad also appears in later annexure tables (e.g., junction-type tables around PDF pages 239–249), but those pages are affected by the duplication described below.

### PDF structural anomaly: duplicated/mirrored pages

- **42 pairs** of pages have identical normalized extracted text, from PDF pages **165/166** through **247/248** (e.g., 239/240 both show "Annexure 45", printed page 187).
- The decompressed content streams differ at byte 95 by a horizontal-transform sign (`297.0000` vs `-297.0000`) and by object references; the text and fonts are the same.
- This appears to be a PDF production/merge artifact (metadata producer: `iLovePDF`), not genuine distinct content.
- Printed page numbers repeat within each pair. When citing the PDF, use the printed page number **and** the PDF page index; do not assume they are unique.
- The relevant Table 6.2 page (PDF page 120 / printed 79) is **not** part of the duplicated range.

---

## 8. XLSX source file

**File:** `DDW_PCA2719_2011_MDDS with UI.xlsx`  
**Sheet:** `EB-2719` (only sheet)  
**Dimensions:** 1,635 rows × 94 columns (1 header + **1,634 data rows**)  
**Content:** Census 2011 enumeration-block (EB) primary census abstract for Aurangabad district; columns include `State`, `District`, `Subdistt`, `Town/Village`, `Ward`, `EB`, `Level`, `Name`, `TRU`, household and population counts.

**Level counts:**

| Level        |  Rows |
| ------------ | ----: |
| DISTRICT     |     3 |
| SUB-DISTRICT |    27 |
| VILLAGE      | 1,356 |
| TOWN         |    16 |
| WARD         |   232 |

**Validated internal consistency:**

- `Aurangabad (M Corp.)` town row: population **1,175,116**, households 236,659.
- The 99 AMC ward rows sum to **1,175,116**, exactly matching the town total; ward numbers are 1–99 with no duplicates.
- The 16 town rows sum to **1,620,170**, exactly matching the district `Urban` row.
- The 1,356 village rows sum to **2,081,112**, exactly matching the district `Rural` row.

**Important limitations:**

- This is **2011 Census** data with **99 AMC wards**, not the current **115-ward** system referenced by D08/D24/D35.
- Do **not** use the district total (`3,701,282`) as the city population. Use the `Aurangabad (M Corp.)` town/ward rows if 2011 municipal data is required.
- No latitude/longitude.
- No source URL recorded.
- A few village names have trailing spaces (e.g., `Mundwadi Tanda `, `Navadi `); this is a minor naming hygiene issue.

---

## 9. Unresolved questions

1. What is the exact source URL, download date, and license for each of the 9 CSVs, the XLSX, and the PDF? No provenance is recorded.
2. What reference year/vintage applies to D01, D05–D24? D01's population and the 2011 Census XLSX do not match.
3. What does `No. of Public Toilets` in D05 count, and why does it differ from D11's free+paid toilet counts?
4. What do `Crime Types 1 to N` mean, and why does the set change by year? Can the city field be split, and on what documented rule?
5. Where is the authoritative current ward master (names ↔ 115 ward numbers) needed to join D08 and D24?
6. Are the two `Sanjay nagar` rows in D24 the same ward or two different wards?
7. Are `A 1` (D07) and `A-1` (D23) the same zone keys? The dataset does not define the zone scheme.
8. Why are pages 165–248 of the PDF duplicated/mirrored, and which page index should be treated as canonical?
9. In D06, are the embedded counts (e.g., `-148`) facilities, and are capacities per facility or totals?
10. What do D24's pole columns actually count (poles vs lights), given that LED + conventional frequently exceeds `Number of Poles`?

---

## 10. Audit conclusion

The raw files are present and readable, and all 9 CSVs contain historical Aurangabad records for the same city (present-day Chhatrapati Sambhajinagar). The dataset is **not ready for direct database ingestion** without source/provenance resolution and identifier reconciliation:

- **Use with care:** D08 (facility-level, but missing ward for one row and two unusable fields), D11 (zone-level, blanks), D24 (ward names only, duplicate name, pole arithmetic), D23 (road totals with one impossible row).
- **Do not use as-is:** D47 (city/crime-type conflation and changing coverage), D35 (column shift), D01 (unit mismatch), D05/D11 without resolving toilet definitions.
- **Good benchmark:** MoRTH PDF Table 6.2 gives an explicit Aurangabad city row for 2023/2024.
- **Historical only:** the XLSX is internally consistent 2011 Census data with 99 AMC wards; it is not current 115-ward data.

No raw file was renamed, cleaned, merged, transformed, or overwritten.

---

## Appendix A. SHA-256 of raw files (unchanged)

```text
cc9f1288dd86695aa5501de12438fd52de9becd78b9f38bfa2f89bbc10321987  D01CityProfile_6.csv
99216fc6e6a35136694a9bd82ead745e1f8897a82142c097f3eae34df4e87643  D05-PublicAmenities_3.csv
f79d676b3e8992f3f67ff81d2c1109adca390a6f8101e0f2fc41d146e961118c  D06-CommunityFacilities_5.csv
28f92d798f5348e34fe413034b40586865b8696bc8c3cbe09672eaf3983d08ca  D07-CitizenFacilitationCenters_5.csv
57279e1341ab2e6e2a3ba30e33aa1991f6143c6b77332b601c646e7f9bbe7c61  D08-HealthInfrastructure_11.csv
fe09be4ed15dc866706077f0cda76757da1bbf5cdfded87efe28dd654e800565  D11-WaterandSanitation_10.csv
b2bed108b489ae29f241908c0b3f2c945e3899da3a1e451fce77756a8fe7e5d5  D23-Roads_4.csv
414432ac20f4063ac7f42c656f24b98bd4f2ae7dff468ef24bc2b9add7c0ba46  D24StreetLights_8.csv
d81b7b7721e868b80190e9c253ad5125be50c25e83a4c9e14851d4117702521d  D35-Intersections.csv
f9884686f2a85d73bbf3b6bb11717941eac30c2c6d465e9b25f3a3911b32913f  D47-Crimes_12.csv
f6563fc4baa3e1bae60f596499f0dad85283d82c9dbb215588d5e04ce25e54aa  DDW_PCA2719_2011_MDDS with UI.xlsx
70a2cf4a92c7074d13502a84ce25d606ce4655d4e7e79d49740c97fd908600ea  Road Accidents in India - 2024.pdf
```

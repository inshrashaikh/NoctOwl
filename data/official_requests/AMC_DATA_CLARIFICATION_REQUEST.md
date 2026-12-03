# AMC — Open Data Clarification Request

**Status:** DRAFT — NOT SUBMITTED
**Request type:** General data clarification and correction request to the data contributor and publisher (RTI is a fallback)
**Prepared:** 2026-12-03
**Prepared by:** NoctOwl project — independent research prototype
**Researcher / institution:** [TO BE COMPLETED BEFORE SUBMISSION]
**Reference:** NOCTOWL-AMC-OD-2026-002

**To:**

- The Municipal Commissioner, Chhatrapati Sambhajinagar Municipal Corporation (CSMC), as data contributor for the Aurangabad datasets on the Smart Cities Open Data portal.
- The Chief Data Officer / nodal officer for Aurangabad datasets, CSMC.
- The Mission Director, Smart Cities Mission, Ministry of Housing and Urban Affairs (MoHUA), as publisher of `smartcities.data.gov.in` (copy).

**Subject:** Clarification and corrected municipal-area extracts for ten Aurangabad open-data resources on `smartcities.data.gov.in`.

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

This request concerns datasets published under the historical label **Aurangabad**, which is the same city as present-day **Chhatrapati Sambhajinagar**. Source names are reproduced verbatim, including misspellings, because the request is about the published records.

No endorsement by CSMC, ASCDCL, MoHUA, or the Smart Cities Mission is claimed or implied.

---

## 1. Purpose

We are auditing the ten Aurangabad CSV resources for academic research and the NoctOwl night-travel safety prototype. The audit found internal arithmetic inconsistencies, missing identifiers, unit ambiguity, and a mismatch between the local copies and the portal's recorded file sizes.

We are not asking for a reinterpretation of the data. We are asking the data owner to confirm what each field means, provide the complete published file where the local copy appears to be an extract, and provide a corrected CSMC-area extract where a defect is confirmed.

**No raw file has been modified.** Local copies are retained unchanged with SHA-256 hashes in `DATASET_MANIFEST.md`.

## 2. Resources covered

All ten resources are published on `https://smartcities.data.gov.in`, contributed by Aurangabad Municipal Corporation (AMC), and licensed at portal level under GODL-India / NDSAP.

| Ref | Resource title (verbatim)                                 | Catalogue nid | Resource nid | Original filename                      | Local bytes | Portal bytes | Local vs portal        |
| --- | --------------------------------------------------------- | ------------: | -----------: | -------------------------------------- | ----------: | -----------: | ---------------------- |
| D01 | Demographic Profile : AURANGABAD 2011                     |     602907597 |    602907600 | `D01CityProfile_6.csv`                 |         419 |          419 | match                  |
| D05 | Public Amenities Data: AURANGABAD : As on Jan 2019        |     602909224 |    602909236 | `D05-PublicAmenities_3.csv`            |         583 |          695 | **local smaller**      |
| D06 | Community Facilities Data: AURANGABAD : As on Jan 2019    |     602909492 |    602909499 | `D06-CommunityFacilities_5.csv`        |         597 |       19,346 | **local much smaller** |
| D07 | Citizen Facilitation Center : AURANGABAD : As on Jan 2019 |     602910621 |    602910623 | `D07-CitizenFacilitationCenters_5.csv` |       1,104 |       21,896 | **local much smaller** |
| D08 | Health Infrastucture Data : AURANGABAD : As on Jan 2019   |     602907807 |    602907813 | `D08-HealthInfrastructure_11.csv`      |       4,887 |        4,887 | match                  |
| D11 | Public Toilets Data: AURANGABAD : As on Jan 2019          |     602908064 |    602908069 | `D11-WaterandSanitation_10.csv`        |         807 |          807 | match                  |
| D23 | Condition of Roads: AURANGABAD : As on Jan 2019           |     602908136 |    602908149 | `D23-Roads_4.csv`                      |         726 |       25,413 | **local much smaller** |
| D24 | Street Lights Data : AURANGABAD : As on Jan 2019          |     602907692 |    602907697 | `D24StreetLights_8.csv`                |       7,487 |        7,487 | match                  |
| D35 | Intersections : As on Jan 2019                            |     602907556 |    602907561 | `D35-Intersections.csv`                |         205 |          205 | match                  |
| D47 | Crimes Data : AURANGABAD 2014-18                          |     602908384 |    602908391 | `D47-Crimes_12.csv`                    |         272 |       23,195 | **local much smaller** |

Portal resource publication dates are 2019-02-14 to 2019-03-14. Direct downloads from `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/...` returned HTTP 403 on 2026-12-03, so the local file hashes could not be compared with the portal files.

**First question for all ten resources:** is the local file byte-identical to the currently published resource? For D05, D06, D07, D23, and D47 the size difference suggests the local copy may be a derived extract. Please provide the complete published file, or confirm that the smaller file is the complete published resource.

## 3. D01 — population reference year and units

**Resource:** `Demographic Profile : AURANGABAD 2011`, resource nid `602907600`, filename `D01CityProfile_6.csv`, 419 bytes, 1 data row.

**Observed evidence**

- Population headers end in “(in thousands)”, for example `Total Population (in thousands)`.
- The values are absolute counts, not thousands:
  - total `1,228,032`
  - male `641,006`
  - female `587,110`
- `641,006 + 587,110 = 1,228,116`, which is **84 higher** than the stated total `1,228,032`.
- The four age-band columns are `NA`.
- Area is `75.65` sq km.
- The portal note says `AS PER CENSUS 2011`, but the Census 2011 AMC town total is `1,175,116`. The difference is **52,916**.

**Questions**

1. What is the exact reference date and municipal boundary for `1,228,032`?
2. Are the population values absolute persons, thousands, or a mixed unit?
3. Why does male + female exceed the total by 84? Is the total rounded, projected, or missing a group?
4. Are the age-band columns genuinely unavailable?
5. Is `75.65` sq km the CSMC area at the same reference date?
6. Which Census 2011 table should be used to reconcile this row with the AMC town total?

**Requested outcome:** a corrected CSMC-area row with an explicit reference date, boundary definition, unit, and a statement of whether it supersedes the portal file. If no corrected row exists, please confirm the correct interpretation of the published row.

## 4. D05 — public amenities definitions and coverage

**Resource:** `Public Amenities Data: AURANGABAD : As on Jan 2019`, resource nid `602909236`, filename `D05-PublicAmenities_3.csv`, 583 bytes locally vs 695 bytes on the portal.

**Observed evidence**

- One city-level row: `AURANGABAD MAHARASHTRA,All Zones,All Wards,NA,72,16,0,94,14,397,150,48,28,5,22,2,108,23,NA`.
- `No. of Public Toilets = 48`.
- `No. of Licensed Hawkers = NA`.
- Zone and ward fields are `All Zones` / `All Wards` / `NA`.

**Related evidence from D11:** `Public Toilets Data: AURANGABAD : As on Jan 2019`, resource nid `602908069`, filename `D11-WaterandSanitation_10.csv` (807 bytes local and portal). Summing known free and paid toilet counts across its nine zones gives **94**. Zone F free-toilet counts are blank; Zone I paid-toilet counts are `NA`.

**Questions**

1. Does `No. of Public Toilets = 48` count toilet blocks/facilities, seats, or units?
2. Does D11 count the same object, or seats/units within blocks?
3. Are free and paid toilets disjoint sets?
4. Why does D05 report 48 while known D11 free + paid values sum to 94?
5. Do the D05 counts cover the full CSMC area as of January 2019, or a subset?
6. What does `NA` for licensed hawkers mean — zero, not collected, or not applicable?

**Requested outcome:** definitions for each count column, the coverage boundary, and a corrected CSMC-area extract. Also state whether D05 and D11 may ever be combined.

## 5. D06 — missing ward identifiers, city-name typo, and embedded counts

**Resource:** `Community Facilities Data: AURANGABAD : As on Jan 2019`, resource nid `602909499`, filename `D06-CommunityFacilities_5.csv`, 597 bytes locally vs 19,346 bytes on the portal.

**Observed evidence**

All four rows contain:

- `City Name = AURANGABD  MUICIPAL CORPORATION` — misspelled, with a double space;
- `Zone Name = All Zones`;
- `Ward Name = All Wards`;
- header `Ward  No ` (two spaces between “Ward” and “No”, plus a trailing space), value `NA`.

The rows are category aggregates, not facility records. Counts are embedded in the type text:

- `Community Hall -02` → count 02
- `Auditorium          -02` → count 02
- `Swimming pool (AMC) -01` → count 01
- `Convention Centre  (Sabha grah) Small/Medium -148` → count 148

Capacity is `1100` for Community Hall, `150` for Swimming pool, and `NA` for Auditorium and Convention Centre.

The portal note claims “ward wise details of the community facilities and … name and capacity”, but the local file contains no ward-level records and no individual facility names.

**Questions**

1. Are the four rows city-wide category totals, or one row per category with an embedded count?
2. Are `02`, `02`, `01`, `148` facility counts, capacity counts, or something else?
3. Is `Capacity` per facility or an aggregate?
4. Where are the ward-wise records described in the portal note?
5. Is the local 597-byte file an extract of the 19,346-byte resource? If so, what extraction rule was used?
6. What is the correct spelling of the corporation name for reuse?

**Requested outcome:** the complete published file, or confirmation that the four aggregate rows are the complete resource; a data dictionary for the embedded counts; and a corrected city-name string.

## 6. D07 — zone aggregates and identifiers

**Resource:** `Citizen Facilitation Center : AURANGABAD : As on Jan 2019`, resource nid `602910623`, filename `D07-CitizenFacilitationCenters_5.csv`, 1,104 bytes locally vs 21,896 bytes on the portal.

**Observed evidence**

- Nine data rows, one per zone.
- Zone labels are `A 1`, `B 5`, `C 3`, `D 9`, `E 6`, `F 7`, `G 2`, `H 4`, `I 8`.
- `Ward Name`, `Ward No`, and `Name and Address` are `NA` on all nine rows.
- The file contains zone-level staff, services, footfall, and yes/no facility attributes.

**Correction to a common assumption:** there is **no city-name typo in D07**. The city name is `AURANGABAD MAHARASHTRA`. The typo `AURANGABD  MUICIPAL CORPORATION` belongs to D06. This request does not ask for a D07 city-name correction.

**Questions**

1. Is each row one citizen facilitation centre per zone, or an aggregate of several centres?
2. What are the actual centre names and addresses?
3. What period does `Average Monthly Footfall` cover?
4. Are staff and footfall values per centre or summed per zone?
5. Is the local file a zone-level extract of the larger published file?
6. What is the official key for the nine zone labels?

**Requested outcome:** centre-level records with names and addresses if they exist, or confirmation that zone aggregates are the complete published resource; plus the official zone key and effective date.

## 7. D23 — road-length arithmetic and H-4

**Resource:** `Condition of Roads: AURANGABAD : As on Jan 2019`, resource nid `602908149`, filename `D23-Roads_4.csv`, 726 bytes locally vs 25,413 bytes on the portal.

**Observed evidence**

| Zone | Total km | Tar km | Concrete km | Tar + concrete | Total − sum |
| ---- | -------: | -----: | ----------: | -------------: | ----------: |
| A-1  |   167.45 | 138.77 |       20.10 |         158.87 |       +8.58 |
| G-2  |   115.00 |  92.00 |       23.00 |         115.00 |        0.00 |
| C-3  |    12.38 |  10.00 |        2.38 |          12.38 |        0.00 |
| H-4  |    32.87 |  14.30 |       32.72 |      **47.02** |  **−14.15** |
| B-5  |   116.54 |  69.40 |       47.14 |         116.54 |        0.00 |
| E-6  |   143.75 | 103.00 |       40.75 |         143.75 |        0.00 |
| F-7  |   246.90 | 185.10 |       47.00 |         232.10 |      +14.80 |
| I-8  |   204.10 |  80.80 |       15.50 |          96.30 |     +107.80 |
| D-9  |   272.00 |  49.00 |      175.00 |         224.00 |      +48.00 |

H-4 is internally impossible if tar and concrete are exclusive subsets of total road length: the components exceed the total by 14.15 km. Both footpath columns are `NA` for all nine zones.

**Questions**

1. Are tar and concrete mutually exclusive categories?
2. Does `Length of Roads` include earthen, other, or unpaved length not listed?
3. Is H-4 a typo in the total, tar, or concrete value? Which value is correct?
4. Are the positive residuals deliberate “other” length, or missing categories?
5. Are footpath lengths genuinely unavailable?
6. Does the 25,413-byte portal file contain road-level records, and is the local file an aggregate extract?

**Requested outcome:** corrected H-4 (or the correct interpretation), road-type definitions, footpath data if held, and the complete published file or confirmation that nine zone rows are complete.

## 8. D24 — pole definitions, duplicate Sanjay nagar, and Masnatpur

**Resource:** `Street Lights Data : AURANGABAD : As on Jan 2019`, resource nid `602907697`, filename `D24StreetLights_8.csv`, 7,487 bytes local and portal.

**Observed evidence**

- 115 data rows, 115 `Ward Name` values, but only 114 distinct names.
- `Sanjay nagar` appears twice, on CSV lines 57 and 58:
  - line 57: poles `226`, LED `32`, conventional `235`
  - line 58: poles `199`, LED `47`, conventional `177`
- In **114 of 115 rows**, LED + conventional does not equal `Number of Poles`. Only `Nageshwarwadi` matches (`242 = 134 + 108`).
- There is no ward-number column, so the duplicate cannot be disambiguated.
- `Zone Name` is `NA` on all 115 rows.
- Road length, total streets, and adequately lit streets are `NA` on all 115 rows.
- Poles per km is `NA` on 114 rows; only Harsul has `50`.

**About `Masnatpur`:** it is **not a D24 record**. It is D08 row 34 (facility `Masnatpur`), where the ward name is blank and `Ward No. = NA`. It is included here because the same municipal asset register is likely to resolve it. `Masnatpur` cannot be assigned to a D24 ward without an official key.

**Questions**

1. What does `Number of Poles` count: physical poles, fixtures, or something else?
2. Are LED and conventional mutually exclusive subsets of poles, or counts of lights that may exceed the pole total?
3. Are the two `Sanjay nagar` rows the same ward, two wards with the same name, or a duplicate with one wrong row?
4. How was Harsul's `50` poles/km calculated when road length is `NA`?
5. Why are road length, street totals, and adequacy values entirely `NA`?
6. What is the official ward identity for each D24 row, and which ward contains `Masnatpur`?

**Requested outcome:** pole/LED definitions, the official 115-ward key with numbers, the correct `Sanjay nagar` identity, and the correct ward for `Masnatpur`.

## 9. D35 — column alignment and invalid ward identifiers

**Resource:** `Intersections : As on Jan 2019`, resource nid `602907561`, filename `D35-Intersections.csv`, 205 bytes local and portal.

**Observed evidence**

The single row reads:

```text
"Aurangabad, Maharashtra ",All Zones A to I,Total 9 zones,All 115 Wards,46,46
```

`Ward Name` contains `Total 9 zones` and `Ward No.` contains `All 115 Wards`. These are counts, not identifiers. The two numeric fields are both `46`.

**Questions**

1. Are `46` and `46` city-wide totals for the CSMC area, or for a subset such as major junctions only?
2. Does “operational signalized” mean all 46 are signalized, or that 46 of a larger set are operational?
3. What is the reference boundary and date: 2019 AMC limits, 9 zones, 115 wards?
4. Are the two numbers independent counts or the same count repeated?
5. Can zone- or ward-level intersection counts be provided?

**Requested outcome:** corrected column alignment or a data dictionary that explains the row, plus zone/ward-level intersection counts if maintained.

## 10. D47 — crime-type definitions and column interpretation

**Resource:** `Crimes Data : AURANGABAD 2014-18`, resource nid `602908391`, filename `D47-Crimes_12.csv`, 272 bytes locally vs 23,195 bytes on the portal.

**Observed evidence**

All four rows:

```text
Aurangabad Maharashtra Crime Types 1 to 6,2017-18,6871
Aurangabad Maharashtra Crime Types 1 to 7,2016-17,8825
Aurangabad Maharashtra Crime Types 1 to 8,2015-16,7845
Aurangabad Maharashtra Crime Types 1 to 9,2014-15,5848
```

The `City Name` field embeds a crime-type range that changes by year: 6 types in 2017-18, 7 in 2016-17, 8 in 2015-16, and 9 in 2014-15. There is no separate crime-type column.

**Questions**

1. What are crime types 1–9?
2. Why does the number of included types change by year?
3. Can the city field be split into `City` and `Crime Type Range` on a documented rule?
4. Do the totals cover the full CSMC area, or only the listed types?
5. Does the 23,195-byte portal file contain type-level or station-level records?

**Requested outcome:** the crime-type list for each year, the extraction rule, and a corrected CSMC-area series with consistent definitions. If only the four totals exist, please confirm that.

## 11. Questions to the publisher (Smart Cities Mission / data.gov.in)

1. Can the portal provide SHA-256 checksums for the ten resources so integrity can be verified without downloading?
2. For D05, D06, D07, D23, and D47, is the published resource the larger file recorded in the portal metadata, or a smaller extract?
3. Can the portal provide a data dictionary for each resource?
4. What is the stated update frequency and last-update date for these Aurangabad resources?
5. What attribution string does GODL-India require for reuse?
6. Which office should be contacted for a corrected municipal-area extract or a resource replacement?

## 12. Response format requested

| Item           | What we need                                                                              |
| -------------- | ----------------------------------------------------------------------------------------- |
| Resource       | nid and filename                                                                          |
| Completeness   | Is the local file the complete published resource? Yes/No                                 |
| Definitions    | Meaning and unit of each ambiguous field                                                  |
| Corrections    | Corrected value and the authority for the correction                                      |
| Ward level     | Are ward-level records available? Yes/No; if yes, which ward structure and effective date |
| Reference date | Date and boundary for each time-sensitive value                                           |
| Format         | CSV/XLSX plus data dictionary                                                             |
| Licence        | GODL-India confirmation or other terms                                                    |

Please do not replace unknown values with estimates. If a value is not collected, mark it as not collected rather than zero.

## 13. Geographic validation rules

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

1. Ward-level data must identify the ward structure and effective date.
2. Historical ward numbers must not be mapped to current wards without an official crosswalk.
3. Police station jurisdiction is not automatically municipal coverage.
4. District hospital directories must be filtered by actual municipal location.
5. Surrounding industrial and rural areas must be excluded unless confirmed inside CSMC limits.
6. The 2019 datasets reference 115 wards; the 2025–26 framework uses 29 election wards. A corrected extract must state which structure it uses.

## 14. Contacts and submission

| Authority                    | Role                                     | Verified channel (2026-12-03)                                                                                                                                                                                                                                                                                                                |
| ---------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSMC                         | Data contributor; municipal record owner | `contact@aurangabadmahapalika.org`, `contact@chhsambhajinagarmc.org`; Main Building, Town Hall, behind Post Office, Chhatrapati Sambhajinagar 431001; `02402333536`                                                                                                                                                                          |
| CSMC                         | RTI fallback                             | `https://rtionline.maharashtra.gov.in/`                                                                                                                                                                                                                                                                                                      |
| Smart Cities Mission (MoHUA) | Portal publisher                         | Contact page `https://smartcities.data.gov.in/contact-us` lists, for “Mission Director, Smart Cities”: `+91 11 26530361`, email shown obfuscated as `Rajeevk[At]Nic[Dot]In`, Room 502, C Wing, Shastri Bhawan, New Delhi 110001. A separate PMU entry (Rajeev Kumar) is also listed. Name–email pairing as displayed; verify before sending. |
| data.gov.in (NIC)            | OGD platform operator                    | Direct contact page returned HTTP 403 on 2026-12-03; **UNKNOWN** — use the Smart Cities portal feedback form instead                                                                                                                                                                                                                         |

**Not verified:** the name and direct email of the AMC Chief Data Officer or the officer responsible for each dataset. Address by designation.

### Submission record

| Field                  | Value                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| Submission method      | Email to CSMC with copy to the Smart Cities Mission portal contact; portal feedback form as backup |
| Submission date        | — (not submitted)                                                                                  |
| Acknowledgement number | —                                                                                                  |
| Follow-up date         | —                                                                                                  |
| Received files         | —                                                                                                  |

## 15. Declaration

This request is for clarification and correction of published records, not for a reinterpretation of them. It does not claim government endorsement or institutional approval. No raw file has been edited.

**Signature:** ______________________________
**Name:** [TO BE COMPLETED]
**Institution:** [TO BE COMPLETED]
**Date:** ______________________________

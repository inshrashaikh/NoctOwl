# NoctOwl — Dataset Source Manifest

**Status:** Provenance and verification record  
**Audit date:** 2026-12-03  
**Scope:** `data/raw/chhatrapati-sambhajinagar/` — 12 immutable source files  
**Companion documents:** `DATA_QUALITY_REPORT.md`, `DATA_RECONCILIATION_PLAN.md`, `WARD_RECONCILIATION.md`

## 0. Rules used for this manifest

- No raw file was edited, renamed, deleted, cleaned, merged, or overwritten.
- Source names are reproduced verbatim, including misspellings and trailing spaces.
- “Aurangabad” in these sources is the historical name of present-day **Chhatrapati Sambhajinagar**. It is the same city. No source uses the new name.
- `UNKNOWN` means “not verified from an official source”, not “guessed”. No URL, date, licence, or publisher has been invented.
- File hashes in Appendix A describe the local copies only. They do not prove that a local copy is byte-identical to a current portal download unless a download comparison is explicitly stated.

## 1. Verification status legend

| Status                                                | Meaning                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **VERIFIED — byte-identical**                         | Official URL was fetched and the local SHA-256 equals the official file SHA-256.                                                                                                                                                                                     |
| **VERIFIED — metadata + size match**                  | Official catalogue/resource metadata and URL were verified; local byte size equals the portal’s recorded `file_size`. Content hash could not be compared because the portal blocked automated download. This is strong, but not cryptographic, evidence of identity. |
| **PARTIAL — metadata verified; size mismatch**        | Official catalogue/resource metadata and URL were verified, but the local byte size differs from the portal’s recorded `file_size`. The local file is not demonstrably the currently published resource; it may be a derived extract.                                |
| **PARTIAL — metadata verified; download unavailable** | Official metadata/URL was identified, but the file could not be fetched from this environment, so content identity is unconfirmed.                                                                                                                                   |
| **UNKNOWN**                                           | Provenance could not be verified from an official source.                                                                                                                                                                                                            |

**Portal download limitation (2026-12-03):** every direct request to `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/...` returned **HTTP 403 Forbidden**, including requests with browser user-agent, referer, and `curl`. Therefore no CSV could be downloaded and hashed against the local copy. Portal metadata was read through the portal’s public API instead.

## 2. Summary inventory

| ID   | Local file                             | Type | Local bytes | Local rows / pages          | Publisher                                     | Reference date                    | Geography                           | Granularity                      | Licence                   | Verification                                               |
| ---- | -------------------------------------- | ---- | ----------: | --------------------------- | --------------------------------------------- | --------------------------------- | ----------------------------------- | -------------------------------- | ------------------------- | ---------------------------------------------------------- |
| D01  | `D01CityProfile_6.csv`                 | CSV  |         419 | 1 data row                  | MoHUA / Smart Cities Mission; AMC contributor | Portal note: “AS PER CENSUS 2011” | Aurangabad city                     | City-level                       | GODL-India / NDSAP        | VERIFIED — metadata + size match                           |
| D05  | `D05-PublicAmenities_3.csv`            | CSV  |         583 | 1 data row                  | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad city                     | City-level aggregate             | GODL-India / NDSAP        | PARTIAL — metadata verified; size mismatch (portal 695)    |
| D06  | `D06-CommunityFacilities_5.csv`        | CSV  |         597 | 4 data rows                 | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad city                     | City-level category aggregates   | GODL-India / NDSAP        | PARTIAL — metadata verified; size mismatch (portal 19,346) |
| D07  | `D07-CitizenFacilitationCenters_5.csv` | CSV  |       1,104 | 9 data rows                 | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad, 9 zones                 | Zone-level aggregates            | GODL-India / NDSAP        | PARTIAL — metadata verified; size mismatch (portal 21,896) |
| D08  | `D08-HealthInfrastructure_11.csv`      | CSV  |       4,887 | 33 data rows                | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad, 9 zones / wards         | Facility-level                   | GODL-India / NDSAP        | VERIFIED — metadata + size match                           |
| D11  | `D11-WaterandSanitation_10.csv`        | CSV  |         807 | 9 data rows                 | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad, 9 zones                 | Zone-level                       | GODL-India / NDSAP        | VERIFIED — metadata + size match                           |
| D23  | `D23-Roads_4.csv`                      | CSV  |         726 | 9 data rows                 | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad, 9 zones                 | Zone-level                       | GODL-India / NDSAP        | PARTIAL — metadata verified; size mismatch (portal 25,413) |
| D24  | `D24StreetLights_8.csv`                | CSV  |       7,487 | 115 data rows               | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad, ward names              | Ward-name-level                  | GODL-India / NDSAP        | VERIFIED — metadata + size match                           |
| D35  | `D35-Intersections.csv`                | CSV  |         205 | 1 data row                  | MoHUA / Smart Cities Mission; AMC contributor | As on Jan 2019                    | Aurangabad, city summary            | City-level summary               | GODL-India / NDSAP        | VERIFIED — metadata + size match                           |
| D47  | `D47-Crimes_12.csv`                    | CSV  |         272 | 4 data rows                 | MoHUA / Smart Cities Mission; AMC contributor | 2014-15 to 2017-18                | Aurangabad city                     | City-level yearly totals         | GODL-India / NDSAP        | PARTIAL — metadata verified; size mismatch (portal 23,195) |
| XLSX | `DDW_PCA2719_2011_MDDS with UI.xlsx`   | XLSX |     806,070 | 1,634 data rows; 94 columns | ORGI, Ministry of Home Affairs                | 2011                              | Aurangabad district; AMC town/wards | District / town / ward / village | Not stated in NADA record | VERIFIED — byte-identical                                  |
| PDF  | `Road Accidents in India - 2024.pdf`   | PDF  |  37,592,211 | 266 PDF pages               | MoRTH, Transport Research Wing                | Report year 2024; released 2026   | India; million-plus cities          | National / city tables           | Not stated in file        | PARTIAL — metadata verified; download unavailable          |

## 3. Common provenance — the 10 CSV files

All 10 CSVs are published on the **Smart Cities Mission Data Portal**, `https://smartcities.data.gov.in`, a domain of the Government of India’s Open Government Data platform.

| Field                         | Value                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portal                        | `https://smartcities.data.gov.in`                                                                                                                                                                                                                                                                               |
| Publisher                     | Ministry of Housing and Urban Affairs (MoHUA), Government of India; Smart Cities Mission                                                                                                                                                                                                                        |
| Data contributor              | Aurangabad Municipal Corporation (AMC), contact `contact [at] aurangabadmahapalika [dot] org`                                                                                                                                                                                                                   |
| State / jurisdiction metadata | Maharashtra; Aurangabad                                                                                                                                                                                                                                                                                         |
| Licence                       | **Government Open Data License – India (GODL-India)**. Portal footer: “All datasets/resources including metadata published on smartcities.data.gov.in are licensed under the Government Open Data License – India.” Catalogues state: “Released Under: National Data Sharing and Accessibility Policy (NDSAP).” |
| Verification method           | Portal public API `https://smartcities.data.gov.in/backend/dmspublic/v1/catalogs` and `/resources`, filtered by catalogue `nid` and `catalog_reference`. Resource title, resource `nid`, `datafile` URL, `file_size`, `created`, `published_date`, `granularity`, and `note` were matched to each local file.   |
| Publication window            | 2019-02-14 to 2019-03-14 (portal resource `published_date`, UTC).                                                                                                                                                                                                                                               |
| Reference period              | “As on Jan 2019” for D05, D06, D07, D08, D11, D23, D24, D35; “2014-18” for D47; “AS PER CENSUS 2011” for D01 metadata.                                                                                                                                                                                          |

**Licence note:** GODL-India is the portal-level licence. The portal does not attach a separate licence file to each resource. Reuse must retain attribution and comply with the GODL-India terms. This manifest records the portal statement; it is not a legal opinion.

**Portal metadata anomaly:** the resource titles and notes are not always consistent with the local content. In particular, D06’s portal note says the catalogue gives “ward wise details of the community facilities and … name and capacity”, while the local file has four city-level category aggregate rows. D01’s portal title says “2011”, while its local population does not match the Census 2011 AMC town total. These conflicts are recorded, not resolved.

## 4. Per-file source records

### D01 — `D01CityProfile_6.csv`

| Field                      | Value                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 419 bytes; 1 data row                                                                                                                                                                                         |
| SHA-256                    | `cc9f1288dd86695aa5501de12438fd52de9becd78b9f38bfa2f89bbc10321987`                                                                                                                                            |
| Catalogue                  | `City Profile : AURANGABAD` — `https://smartcities.data.gov.in/catalog/city-profile-aurangabad` (catalogue nid `602907597`)                                                                                   |
| Resource                   | `Demographic Profile : AURANGABAD 2011` (resource nid `602907600`) — `https://smartcities.data.gov.in/resource/demographic-profile-aurangabad-2011`                                                           |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D01CityProfile_6.csv`                                                                                                                     |
| Portal file size           | 419 bytes — matches local size                                                                                                                                                                                |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                             |
| Published / reference date | Portal resource published 2019-02-14; portal note `AS PER CENSUS 2011`                                                                                                                                        |
| Geography                  | Aurangabad city (present-day Chhatrapati Sambhajinagar), Maharashtra                                                                                                                                          |
| Granularity                | City-level; Zone/Ward fields are `NA`                                                                                                                                                                         |
| Units                      | Area in sq km. Population headers say “(in thousands)”, but the values are absolute persons — see reconciliation plan R2.                                                                                     |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                            |
| Verification               | **VERIFIED — metadata + size match**; direct download returned HTTP 403, so no byte-hash comparison                                                                                                           |
| Content caveat             | Local total population `1,228,032` does not match the Census 2011 AMC town total `1,175,116` in the XLSX (difference `52,916`). The metadata says 2011; the local values’ true reference year is **UNKNOWN**. |

**Original columns (12), exact order:**

```text
1.  City Name
2.  Zone Name
3.  Ward Name
4.  Ward No
5.  Area (in sq km)
6.  Total Population (in thousands)
7.  Population - Male (in thousands)
8.  Population - female (in thousands)
9.  population - children aged 0-14 (in thousands)
10. Population - youth aged 15-24 (in thousands)
11. Population - adults aged 25-60 (in thousands)
12. Population - Senior citizens aged 60+ (in thousands)
```

**Local row (verbatim):**

```text
Aurangabad Maharashtra,NA,NA,NA,75.65,1228032,641006,587110,NA,NA,NA,NA
```

---

### D05 — `D05-PublicAmenities_3.csv`

| Field                      | Value                                                                                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 583 bytes; 1 data row                                                                                                                                                         |
| SHA-256                    | `99216fc6e6a35136694a9bd82ead745e1f8897a82142c097f3eae34df4e87643`                                                                                                            |
| Catalogue                  | `Public Amenities: AURANGABAD` — `https://smartcities.data.gov.in/catalog/public-amenities-aurangabad` (catalogue nid `602909224`)                                            |
| Resource                   | `Public Amenities Data: AURANGABAD : As on Jan 2019` (resource nid `602909236`) — `https://smartcities.data.gov.in/resource/public-amenities-data-aurangabad-jan-2019`        |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D05-PublicAmenities_3.csv`                                                                                |
| Portal file size           | 695 bytes — **differs** from local 583 bytes                                                                                                                                  |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                             |
| Published / reference date | Published 2019-02-16; “As on Jan 2019”                                                                                                                                        |
| Geography                  | Aurangabad city                                                                                                                                                               |
| Granularity                | City-level aggregate (`All Zones` / `All Wards`)                                                                                                                              |
| Units                      | Counts of facilities/persons. No physical units. “Licensed Hawkers” is `NA`.                                                                                                  |
| Licence                    | GODL-India / NDSAP                                                                                                                                                            |
| Verification               | **PARTIAL — metadata verified; size mismatch**; content relationship to the published file is **UNKNOWN**; direct download returned HTTP 403                                  |
| Content caveat             | Portal metadata is 112 bytes larger than the local file. The local file may be a derived extract. Do not describe it as an unmodified official download without confirmation. |

**Original columns (19), exact order:**

```text
1.  City Name
2.  Zone Name
3.  Ward Name
4.  Ward No
5.  No. of Public Primary Schools
6.  No. of Public Secondary Schools
7.  No. of Public Higher Secondary Schools
8.  No. of kindergartens
9.  No of Schools for Specially Abled (Blind / Deaf / Autistic)
10. No. of Graduation Colleges
11. No. of Post Graduation Colleges
12. No. of Public Toilets
13. No. of Dispensaries / Primary Hospitals
14. No. of Public Hospitals
15. No. of Libraries
16. No. of Community Centers
17. No. of Parks and Gardens
18. No. of Aadhar Enrollment centers
19. No. of Licensed Hawkers
```

**Header anomaly (repr):** column 9 is `'No of Schools for Specially Abled (Blind / Deaf / Autistic) '` — trailing space; no period after `No`.

**Local row (verbatim):**

```text
AURANGABAD MAHARASHTRA,All Zones,All Wards,NA,72,16,0,94,14,397,150,48,28,5,22,2,108,23,NA
```

---

### D06 — `D06-CommunityFacilities_5.csv`

| Field                      | Value                                                                                                                                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 597 bytes; 4 data rows                                                                                                                                                                                                                                                                                                                |
| SHA-256                    | `f79d676b3e8992f3f67ff81d2c1109adca390a6f8101e0f2fc41d146e961118c`                                                                                                                                                                                                                                                                    |
| Catalogue                  | `Community Facilities : AURANGABAD ` — `https://smartcities.data.gov.in/catalog/community-facilities-aurangabad-0` (catalogue nid `602909492`)                                                                                                                                                                                        |
| Resource                   | `Community Facilities Data: AURANGABAD : As on Jan 2019` (resource nid `602909499`) — `https://smartcities.data.gov.in/resource/community-facilities-data-aurangabad-jan-2019`                                                                                                                                                        |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D06-CommunityFacilities_5.csv`                                                                                                                                                                                                                                    |
| Portal file size           | 19,346 bytes — **differs** from local 597 bytes                                                                                                                                                                                                                                                                                       |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                                                                                                                                                     |
| Published / reference date | Published 2019-02-16; “As on Jan 2019”                                                                                                                                                                                                                                                                                                |
| Geography                  | Aurangabad city; city name is misspelled in the file                                                                                                                                                                                                                                                                                  |
| Granularity                | City-level category aggregates (`All Zones`, `All Wards`); not facility-level                                                                                                                                                                                                                                                         |
| Units                      | Counts embedded in text (`-02`, `-02`, `-01`, `-148`); capacity in persons (unit not stated); capacity is `NA` for 2 of 4 rows                                                                                                                                                                                                        |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                                                                                                                                                    |
| Verification               | **PARTIAL — metadata verified; size mismatch**; direct download returned HTTP 403                                                                                                                                                                                                                                                     |
| Content caveat             | The portal note claims “ward wise details … name and capacity”, but the local file has four aggregate category rows with no ward IDs. The 19,346-byte portal file is 32× larger than the local 597-byte file. The local file is very likely a derived extract, not the published resource. This is a material provenance uncertainty. |

**Original columns (7), exact order:**

```text
1. City Name
2. Zone Name
3. Ward Name
4. Ward  No
5. Type: Community Hall / Auditorium / Convention Center / Swimming Pools / Sports Ground / Theatre
6. Facility Name
7. Capacity (wherever applicable)
```

**Header anomaly (repr):** column 4 is `'Ward  No '` — two spaces between `Ward` and `No`, plus a trailing space.

**Local rows (all 4, verbatim):**

```text
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Community Hall -02,Community Hall,1100
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Auditorium          -02,Auditorium,NA
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Swimming pool (AMC) -01,Swimming pool,150
AURANGABD  MUICIPAL CORPORATION,All Zones,All Wards,NA,Convention Centre  (Sabha grah) Small/Medium -148,Convention Centre,NA
```

---

### D07 — `D07-CitizenFacilitationCenters_5.csv`

| Field                      | Value                                                                                                                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 1,104 bytes; 9 data rows                                                                                                                                                                                                          |
| SHA-256                    | `28f92d798f5348e34fe413034b40586865b8696bc8c3cbe09672eaf3983d08ca`                                                                                                                                                                |
| Catalogue                  | `Citizen Facilities : AURANGABAD` — `https://smartcities.data.gov.in/catalog/citizen-facilities-aurangabad` (catalogue nid `602910621`)                                                                                           |
| Resource                   | `Citizen Facilitation Center : AURANGABAD : As on Jan 2019` (resource nid `602910623`) — `https://smartcities.data.gov.in/resource/citizen-facilitation-center-aurangabad-jan-2019`                                               |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D07-CitizenFacilitationCenters_5.csv`                                                                                                                         |
| Portal file size           | 21,896 bytes — **differs** from local 1,104 bytes                                                                                                                                                                                 |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                                                 |
| Published / reference date | Published 2019-02-16; “As on Jan 2019”                                                                                                                                                                                            |
| Geography                  | Aurangabad, 9 zones                                                                                                                                                                                                               |
| Granularity                | Zone-level aggregates, despite the “Centers” filename                                                                                                                                                                             |
| Units                      | Staff count = persons; services = count; footfall = persons per month (month not stated); yes/no fields                                                                                                                           |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                                                |
| Verification               | **PARTIAL — metadata verified; size mismatch**; direct download returned HTTP 403                                                                                                                                                 |
| Content caveat             | The local 1,104-byte file is far smaller than the 21,896-byte portal resource. The local file may be a zone-level extract, not the published facility-level file. There is **no city-name typo in D07**; the typo belongs to D06. |

**Original columns (15), exact order:**

```text
1.  City Name
2.  Zone Name
3.  Ward Name
4.  Ward No
5.  Name and Address
6.  Staff Count - Deployed
7.  Total No. Citizen Services available
8.  Facilities for Specially Abled Person available [Yes / No]
9.  Drinking Water available [Yes / No]
10. Digital Payments Modes and Channels available [Yes / No]
11. Average Monthly Footfall
12. Self Service Kiosk Available [Yes / No]
13. Wi-Fi Availability [Yes / No]
14. Queue Management System available [Yes / No]
15. HelpDesk Services available [Yes / No]
```

**Local sample rows (first 5, verbatim):**

```text
AURANGABAD MAHARASHTRA,A 1,NA,NA,NA,299,6,YES,YES,YES,3305,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,B 5,NA,NA,NA,160,6,YES,YES,YES,3060,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,C 3,NA,NA,NA,223,6,YES,YES,YES,1754,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,D 9,NA,NA,NA,280,6,YES,YES,YES,2859,NO,NO,YES,NO
AURANGABAD MAHARASHTRA,E 6,NA,NA,NA,189,6,YES,YES,YES,2509,NO,NO,YES,NO
```

---

### D08 — `D08-HealthInfrastructure_11.csv`

| Field                      | Value                                                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 4,887 bytes; 33 data rows                                                                                                                                                                                                       |
| SHA-256                    | `57279e1341ab2e6e2a3ba30e33aa1991f6143c6b77332b601c646e7f9bbe7c61`                                                                                                                                                              |
| Catalogue                  | `Health Infrastructure : AURANGABAD` — `https://smartcities.data.gov.in/catalog/health-infrastructure-aurangabad` (catalogue nid `602907807`)                                                                                   |
| Resource                   | `Health Infrastucture Data : AURANGABAD : As on Jan 2019` (resource nid `602907813`; portal title contains the typo “Infrastucture”) — `https://smartcities.data.gov.in/resource/health-infrastucture-data-aurangabad-jan-2019` |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D08-HealthInfrastructure_11.csv`                                                                                                                            |
| Portal file size           | 4,887 bytes — matches local size                                                                                                                                                                                                |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                                               |
| Published / reference date | Published 2019-02-15; “As on Jan 2019”                                                                                                                                                                                          |
| Geography                  | Aurangabad, 9 zones; ward name/number where present                                                                                                                                                                             |
| Granularity                | Facility-level; 33 public facilities                                                                                                                                                                                            |
| Units                      | Beds, doctors, nurses, midwives = counts; patient footfall = persons per month; ambulance count = vehicles                                                                                                                      |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                                              |
| Verification               | **VERIFIED — metadata + size match**; direct download returned HTTP 403                                                                                                                                                         |
| Content caveat             | One facility (`Masnatpur`) has a blank ward name and `Ward No. = NA`; midwives and ambulance count are `NA` on all 33 rows; Zones 5 and 6 share the name `Beside Income tax office`.                                            |

**Original columns (18), exact order:**

```text
1.  City Name
2.  Zone No
3.  Zone Name
4.  Ward Name
5.  Ward No.
6.  Facility Name
7.  Type  (Hospital / Nursing Home / Lab)
8.   Class : (Public / Private)
9.  Level (Primary / Secondary / Tertiary)
10. Pharmacy Available : Yes/No
11. Number of Beds in Emergency Wards
12. Number of Beds in facility type
13. Number of Doctors / Physicians
14. Number of Nurses
15. Number of Midwives Professional
16. Average Monthly Patient Footfall
17. Ambulance Service Available
18. Count of Ambulance
```

**Header anomalies (repr):**

```text
7.  'Type  (Hospital / Nursing Home / Lab)'      # two spaces
8.  ' Class : (Public / Private)'                # leading space
11. 'Number of Beds in Emergency Wards '         # trailing space
15. 'Number of Midwives Professional '           # trailing space
```

**Local sample rows (first 4 + the incomplete row, verbatim):**

```text
AURANGABAD MAHARASHTRA ,4,Harsul ,Yadav nagar,3,Cidco N-11,Hospital,Public,Secondary,Yes,0,6,2,5,NA,5720,Yes,NA
AURANGABAD MAHARASHTRA ,3,Central naka LBT campus,Kaiserncolony,45,Kaiser Colony,Hospital,Public,Secondary,Yes,0,6,1,8,NA,2080,Yes,NA
AURANGABAD MAHARASHTRA ,6,Beside Income tax office,Ambikanagar,82,Ambikanagar,UPHC / health center,Public,Primary,Yes,0,0,1,4,NA,1040,No,NA
AURANGABAD MAHARASHTRA ,2,old Mondha,Aurangpura,53,Aurangpura,UPHC / health center,Public,Primary,Yes,0,0,1,5,NA,910,No,NA
AURANGABAD MAHARASHTRA ,6,Beside Income tax office,,NA,Masnatpur,UPHC / health center,Public,Primary,Yes,0,0,1,2,NA,390,No,NA
```

---

### D11 — `D11-WaterandSanitation_10.csv`

| Field                      | Value                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 807 bytes; 9 data rows                                                                                                                                                                            |
| SHA-256                    | `fe09be4ed15dc866706077f0cda76757da1bbf5cdfded87efe28dd654e800565`                                                                                                                                |
| Catalogue                  | `Water & Sanitation: AURANGABAD` — `https://smartcities.data.gov.in/catalog/water-sanitation-aurangabad` (catalogue nid `602908064`)                                                              |
| Resource                   | `Public Toilets Data: AURANGABAD : As on Jan 2019` (resource nid `602908069`) — `https://smartcities.data.gov.in/resource/public-toilets-data-aurangabad-jan-2019`                                |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D11-WaterandSanitation_10.csv`                                                                                                |
| Portal file size           | 807 bytes — matches local size                                                                                                                                                                    |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                 |
| Published / reference date | Published 2019-02-15; “As on Jan 2019”                                                                                                                                                            |
| Geography                  | Aurangabad, 9 zones (A–I)                                                                                                                                                                         |
| Granularity                | Zone-level                                                                                                                                                                                        |
| Units                      | Households; toilet counts. Whether a “toilet” is a block, seat, or unit is **UNKNOWN**                                                                                                            |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                |
| Verification               | **VERIFIED — metadata + size match**; direct download returned HTTP 403                                                                                                                           |
| Content caveat             | Zone F free-toilet counts are blank; Zone I paid-toilet counts are `NA`. Summing known free+paid values gives 94, while D05 reports 48 public toilets. Definitions differ or one source is wrong. |

**Original columns (11), exact order:**

```text
1.  City Name
2.  Zone Name
3.  Ward Name
4.  Ward No
5.  Total number of households (HH)
6.  HH part of the city sewerage network
7.  Number of Households with toilets
8.  Number of free public toilets - Female
9.  Number of free public toilets - Male
10. Number of paid public toilets - Female
11. Number of paid public toilets - Male
```

**Local sample rows (first 5, verbatim):**

```text
Aurangabad Maharashtra,A,NA,NA,22550,16913,5638,6,6,4,3
Aurangabad Maharashtra,B,NA,NA,24896,18672,6224,2,2,3,3
Aurangabad Maharashtra,C,NA,NA,15752,11814,3938,1,1,1,1
Aurangabad Maharashtra,D,NA,NA,23241,17431,5810,5,5,3,3
Aurangabad Maharashtra,E,NA,NA,23771,17828,5943,1,1,3,3
```

---

### D23 — `D23-Roads_4.csv`

| Field                      | Value                                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 726 bytes; 9 data rows                                                                                                                                                                                                                                                      |
| SHA-256                    | `b2bed108b489ae29f241908c0b3f2c945e3899da3a1e451fce77756a8fe7e5d5`                                                                                                                                                                                                          |
| Catalogue                  | `Roads: AURANGABAD` — `https://smartcities.data.gov.in/catalog/roads-aurangabad-0` (catalogue nid `602908136`)                                                                                                                                                              |
| Resource                   | `Condition of Roads: AURANGABAD : As on Jan 2019` (resource nid `602908149`) — `https://smartcities.data.gov.in/resource/condition-roads-aurangabad-jan-2019`                                                                                                               |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D23-Roads_4.csv`                                                                                                                                                                                        |
| Portal file size           | 25,413 bytes — **differs** from local 726 bytes                                                                                                                                                                                                                             |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                                                                                           |
| Published / reference date | Published 2019-02-16; “As on Jan 2019”                                                                                                                                                                                                                                      |
| Geography                  | Aurangabad, 9 zones                                                                                                                                                                                                                                                         |
| Granularity                | Zone-level                                                                                                                                                                                                                                                                  |
| Units                      | Kilometres (km)                                                                                                                                                                                                                                                             |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                                                                                          |
| Verification               | **PARTIAL — metadata verified; size mismatch**; direct download returned HTTP 403                                                                                                                                                                                           |
| Content caveat             | The local file is far smaller than the portal resource and contains only 9 zone aggregates. The portal may publish road-level records. Do not treat the local file as the complete official file. Road arithmetic has one impossible row and four large positive residuals. |

**Original columns (9), exact order:**

```text
1. City Name
2. Zone Name
3. Ward Name
4. Ward No.
5. Length of Roads (in km)
6. Length of Tar Roads (in km)
7. Length of Concrete Roads (in km)
8. Length of Roads with footpaths on both sides (in km)
9. Length of Roads with footpaths on one side (in km)
```

**Local sample rows (first 5, verbatim):**

```text
AURANGABAD MAHARASHTRA,A-1,NA,NA,167.45,138.77,20.1,NA,NA
AURANGABAD MAHARASHTRA,G-2,NA,NA,115,92,23,NA,NA
AURANGABAD MAHARASHTRA,C-3,NA,NA,12.38,10,2.38,NA,NA
AURANGABAD MAHARASHTRA,H-4,NA,NA,32.87,14.3,32.72,NA,NA
AURANGABAD MAHARASHTRA,B-5,NA,NA,116.54,69.4,47.14,NA,NA
```

---

### D24 — `D24StreetLights_8.csv`

| Field                      | Value                                                                                                                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 7,487 bytes; 115 data rows                                                                                                                                                                                                                                          |
| SHA-256                    | `414432ac20f4063ac7f42c656f24b98bd4f2ae7dff468ef24bc2b9add7c0ba46`                                                                                                                                                                                                  |
| Catalogue                  | `Street Lights: AURANGABAD` — `https://smartcities.data.gov.in/catalog/street-lights-aurangabad` (catalogue nid `602907692`)                                                                                                                                        |
| Resource                   | `Street Lights Data : AURANGABAD : As on Jan 2019` (resource nid `602907697`) — `https://smartcities.data.gov.in/resource/street-lights-data-aurangabad-jan-2019`                                                                                                   |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D24StreetLights_8.csv`                                                                                                                                                                          |
| Portal file size           | 7,487 bytes — matches local size                                                                                                                                                                                                                                    |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                                                                                   |
| Published / reference date | Published 2019-02-14; “As on Jan 2019”                                                                                                                                                                                                                              |
| Geography                  | Aurangabad, ward names                                                                                                                                                                                                                                              |
| Granularity                | Ward-name-level; no Ward No column                                                                                                                                                                                                                                  |
| Units                      | Pole counts; km; poles per km; street counts                                                                                                                                                                                                                        |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                                                                                  |
| Verification               | **VERIFIED — metadata + size match**; direct download returned HTTP 403                                                                                                                                                                                             |
| Content caveat             | 115 rows but only 114 distinct names; `Sanjay nagar` appears twice (CSV lines 57–58) with different values. LED + conventional does not equal Number of Poles in 114 of 115 rows. Road length, total streets, and adequately lit streets are `NA` for all 115 rows. |

**Original columns (10), exact order:**

```text
1.  City Name
2.  Zone Name
3.  Ward Name
4.  Number of Poles
5.  No of poles of LED Bulbs
6.  No of poles with conventional / non LED Lights
7.  Total length of roads (in km)
8.  Number of street lights / poles per km of road
9.  Total no of streets
10. No of streets with adequate street lighting facilties
```

**Header anomaly (repr):** column 10 is `'No of streets with adequate street lighting facilties'` — “facilties” is misspelled in the source.

**Local rows for the duplicated name (verbatim):**

```text
Aurangabad Maharashtra,NA,Sanjay nagar,226,32,235,NA,NA,NA,NA
Aurangabad Maharashtra,NA,Sanjay nagar,199,47,177,NA,NA,NA,NA
```

---

### D35 — `D35-Intersections.csv`

| Field                      | Value                                                                                                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows          | 205 bytes; 1 data row                                                                                                                                                                                             |
| SHA-256                    | `d81b7b7721e868b80190e9c253ad5125be50c25e83a4c9e14851d4117702521d`                                                                                                                                                |
| Catalogue                  | `Traffic: AURANGABAD` — `https://smartcities.data.gov.in/catalog/traffic-aurangabad` (catalogue nid `602907556`)                                                                                                  |
| Resource                   | `Intersections : As on Jan 2019` (resource nid `602907561`) — `https://smartcities.data.gov.in/resource/intersections-jan-2019`                                                                                   |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D35-Intersections.csv`                                                                                                                        |
| Portal file size           | 205 bytes — matches local size                                                                                                                                                                                    |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                                                 |
| Published / reference date | Published 2019-03-14; “As on Jan 2019”                                                                                                                                                                            |
| Geography                  | Aurangabad, city summary                                                                                                                                                                                          |
| Granularity                | City-level summary; one row                                                                                                                                                                                       |
| Units                      | Counts of intersections                                                                                                                                                                                           |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                                                |
| Verification               | **VERIFIED — metadata + size match**; direct download returned HTTP 403                                                                                                                                           |
| Content caveat             | `Ward Name` contains `Total 9 zones` and `Ward No.` contains `All 115 Wards`. These are counts, not identifiers. The numeric values `46` and `46` may be usable as city totals, but the zone/ward fields are not. |

**Original columns (6), exact order:**

```text
1. City Name
2. Zone Name
3. Ward Name
4. Ward No.
5. No. of intersections / junctions
6. Total number of operational signalized intersections
```

**Local row (verbatim):**

```text
"Aurangabad, Maharashtra ",All Zones A to I,Total 9 zones,All 115 Wards,46,46
```

---

### D47 — `D47-Crimes_12.csv`

| Field                      | Value                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local size / rows          | 272 bytes; 4 data rows                                                                                                                                                                     |
| SHA-256                    | `f9884686f2a85d73bbf3b6bb11717941eac30c2c6d465e9b25f3a3911b32913f`                                                                                                                         |
| Catalogue                  | `Crimes : AURANGABAD` — `https://smartcities.data.gov.in/catalog/crimes-aurangabad` (catalogue nid `602908384`)                                                                            |
| Resource                   | `Crimes Data : AURANGABAD 2014-18` (resource nid `602908391`) — `https://smartcities.data.gov.in/resource/crimes-data-aurangabad-2014-18`                                                  |
| Direct file URL            | `https://www.data.gov.in/files/ogd20/ogdpv2dms/s3fs-public/datafile/D47-Crimes_12.csv`                                                                                                     |
| Portal file size           | 23,195 bytes — **differs** from local 272 bytes                                                                                                                                            |
| Publisher / contributor    | MoHUA / Smart Cities Mission; AMC                                                                                                                                                          |
| Published / reference date | Published 2019-02-14; period 2014-15 to 2017-18                                                                                                                                            |
| Geography                  | Aurangabad city                                                                                                                                                                            |
| Granularity                | City-level yearly totals                                                                                                                                                                   |
| Units                      | Count of recorded crimes                                                                                                                                                                   |
| Licence                    | GODL-India / NDSAP                                                                                                                                                                         |
| Verification               | **PARTIAL — metadata verified; size mismatch**; direct download returned HTTP 403                                                                                                          |
| Content caveat             | The local file is much smaller than the portal resource. The `City Name` field embeds a changing crime-type range: `Crime Types 1 to 6/7/8/9`. The totals are not comparable across years. |

**Original columns (3), exact order:**

```text
1. City Name
2. Year
3. Total number of crimes recorded
```

**Local rows (all 4, verbatim):**

```text
Aurangabad Maharashtra Crime Types 1 to 6,2017-18,6871
Aurangabad Maharashtra Crime Types 1 to 7,2016-17,8825
Aurangabad Maharashtra Crime Types 1 to 8,2015-16,7845
Aurangabad Maharashtra Crime Types 1 to 9,2014-15,5848
```

---

### XLSX — `DDW_PCA2719_2011_MDDS with UI.xlsx`

| Field             | Value                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local size / rows | 806,070 bytes; sheet `EB-2719`; 1,635 rows × 94 columns = 1 header + 1,634 data rows                                                                                                                    |
| SHA-256           | `f6563fc4baa3e1bae60f596499f0dad85283d82c9dbb215588d5e04ce25e54aa`                                                                                                                                      |
| Catalogue         | Census of India 2011 NADA catalogue 6706 — `https://censusindia.gov.in/nada/index.php/catalog/6706`                                                                                                     |
| Direct file URL   | `https://censusindia.gov.in/nada/index.php/catalog/6706/download/9783/DDW_PCA2719_2011_MDDS%20with%20UI.xlsx`                                                                                           |
| Publisher         | Office of the Registrar General & Census Commissioner, India (ORGI), Ministry of Home Affairs                                                                                                           |
| Citation          | `Office of the Registrar General & Census Commissioner, India. Population Census 2011. Table PCA TV: Primary census abstract at town, village and ward level, Maharashtra - District Aurangabad - 2011` |
| Date              | Created / published 2011 (NADA record)                                                                                                                                                                  |
| Geography         | Aurangabad district, Maharashtra; includes district, sub-district, town, ward, and village rows                                                                                                         |
| Granularity       | District / sub-district / town / ward / village / enumeration block                                                                                                                                     |
| Units             | Persons and households (counts)                                                                                                                                                                         |
| Licence           | **Not stated** in the NADA catalogue record. Census data is Government of India data, but no explicit reuse licence is recorded here. Do not assume GODL-India.                                         |
| Verification      | **VERIFIED — byte-identical.** Official download on 2026-12-03 returned 806,070 bytes with SHA-256 `f6563fc4baa3e1bae60f596499f0dad85283d82c9dbb215588d5e04ce25e54aa`, exactly matching the local file. |
| Content caveat    | 2011 Census with 99 AMC wards, not the 115-ward system referenced by the 2019 CSVs. District total is 3,701,282; AMC town total is 1,175,116. Do not use the district total as city population.         |

**Level counts in the local file:**

| Level        |  Rows |
| ------------ | ----: |
| DISTRICT     |     3 |
| SUB-DISTRICT |    27 |
| VILLAGE      | 1,356 |
| TOWN         |    16 |
| WARD         |   232 |

Of the 232 `WARD` rows, **99** belong to `Aurangabad (M Corp.)` (town code `802765`) and sum to **1,175,116**, exactly matching the town row.

**Original columns (94), exact order:**

```text
1. State
2. District
3. Subdistt
4. Town/Village
5. Ward
6. EB
7. Level
8. Name
9. TRU
10. No_HH
11. TOT_P
12. TOT_M
13. TOT_F
14. P_06
15. M_06
16. F_06
17. P_SC
18. M_SC
19. F_SC
20. P_ST
21. M_ST
22. F_ST
23. P_LIT
24. M_LIT
25. F_LIT
26. P_ILL
27. M_ILL
28. F_ILL
29. TOT_WORK_P
30. TOT_WORK_M
31. TOT_WORK_F
32. MAINWORK_P
33. MAINWORK_M
34. MAINWORK_F
35. MAIN_CL_P
36. MAIN_CL_M
37. MAIN_CL_F
38. MAIN_AL_P
39. MAIN_AL_M
40. MAIN_AL_F
41. MAIN_HH_P
42. MAIN_HH_M
43. MAIN_HH_F
44. MAIN_OT_P
45. MAIN_OT_M
46. MAIN_OT_F
47. MARGWORK_P
48. MARGWORK_M
49. MARGWORK_F
50. MARG_CL_P
51. MARG_CL_M
52. MARG_CL_F
53. MARG_AL_P
54. MARG_AL_M
55. MARG_AL_F
56. MARG_HH_P
57. MARG_HH_M
58. MARG_HH_F
59. MARG_OT_P
60. MARG_OT_M
61. MARG_OT_F
62. MARGWORK_3_6_P
63. MARGWORK_3_6_M
64. MARGWORK_3_6_F
65. MARG_CL_3_6_P
66. MARG_CL_3_6_M
67. MARG_CL_3_6_F
68. MARG_AL_3_6_P
69. MARG_AL_3_6_M
70. MARG_AL_3_6_F
71. MARG_HH_3_6_P
72. MARG_HH_3_6_M
73. MARG_HH_3_6_F
74. MARG_OT_3_6_P
75. MARG_OT_3_6_M
76. MARG_OT_3_6_F
77. MARGWORK_0_3_P
78. MARGWORK_0_3_M
79. MARGWORK_0_3_F
80. MARG_CL_0_3_P
81. MARG_CL_0_3_M
82. MARG_CL_0_3_F
83. MARG_AL_0_3_P
84. MARG_AL_0_3_M
85. MARG_AL_0_3_F
86. MARG_HH_0_3_P
87. MARG_HH_0_3_M
88. MARG_HH_0_3_F
89. MARG_OT_0_3_P
90. MARG_OT_0_3_M
91. MARG_OT_0_3_F
92. NON_WORK_P
93. NON_WORK_M
94. NON_WORK_F
```

**Census column key (standard PCA abbreviations):** `P` = persons, `M` = male, `F` = female, `SC` = scheduled caste, `ST` = scheduled tribe, `LIT` = literate, `ILL` = illiterate, `WORK` = workers, `MAIN` = main workers, `MARG` = marginal workers, `CL` = cultivators, `AL` = agricultural labourers, `HH` = household industry, `OT` = other workers, `NON_WORK` = non-workers. `3_6` and `0_3` are marginal-worker duration bands.

---

### PDF — `Road Accidents in India - 2024.pdf`

| Field                        | Value                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local size / pages           | 37,592,211 bytes; 266 PDF pages                                                                                                                                                                                                                              |
| SHA-256                      | `70a2cf4a92c7074d13502a84ce25d606ce4655d4e7e79d49740c97fd908600ea`                                                                                                                                                                                           |
| Title                        | `Road Accidents in India 2024`                                                                                                                                                                                                                               |
| Publisher                    | Ministry of Road Transport and Highways (MoRTH), Transport Research Wing, Government of India                                                                                                                                                                |
| Cover address                | IDA Building, Jamnagar House, Shahjahan Road, New Delhi 110011                                                                                                                                                                                               |
| Official domain on p.2       | `www.morth.gov.in`                                                                                                                                                                                                                                           |
| Exact PDF URL                | `https://morth.gov.in/backend/documents/uploaded/1781177676_V1gUW8tJWT.pdf` — identified through a search index of the official MoRTH domain; direct connection from this environment failed (timeout), so the URL is **not independently fetched/verified** |
| Publication / reference date | Report year **2024**; released in **2026** (media reports dated 2026-06-12; the PDF itself does not print a release date). Exact date: **UNKNOWN**.                                                                                                          |
| Geography                    | India, with state/UT and million-plus-city tables                                                                                                                                                                                                            |
| Granularity                  | National, state/UT, city; tabular                                                                                                                                                                                                                            |
| Units                        | Counts of accidents, persons killed, persons injured                                                                                                                                                                                                         |
| Licence                      | **Not stated** in the file. MoRTH copyright/reuse terms are **UNKNOWN**; verify before redistribution.                                                                                                                                                       |
| Verification                 | **PARTIAL — metadata verified; download unavailable.** Local content was read with `pypdf`; Table 6.2 was verified directly.                                                                                                                                 |
| Content caveat               | 42 pairs of pages (PDF pages 165/166 through 247/248) have identical normalized text — a PDF production artifact. Table 6.2 (printed p.79 / PDF p.120) is outside the duplicated range.                                                                      |

**Table 6.2 — “Number of road accidents, persons killed and injured in Million-Plus Cities during 2023 and 2024”**  
Location: printed page 79, PDF page 120. Aurangabad row: `6 Aurangabad`.

| Measure         | 2023 | 2024 | Rank 2023 | Rank 2024 |
| --------------- | ---: | ---: | --------: | --------: |
| Total accidents |  619 |  582 |        35 |        36 |
| Persons killed  |  203 |  188 |        36 |        38 |
| Persons injured |  431 |  447 |        40 |        39 |

The PDF has no CSV-style column schema. The measures above are the table’s columns, as used in the audit.

## 5. Cross-file provenance findings

### 5.1 Local size vs portal metadata

| ID  | Local bytes | Portal `file_size` | Difference | Interpretation                              |
| --- | ----------: | -----------------: | ---------: | ------------------------------------------- |
| D01 |         419 |                419 |          0 | Consistent with direct download             |
| D05 |         583 |                695 |       −112 | Local smaller; content relationship unknown |
| D06 |         597 |             19,346 |    −18,749 | Local far smaller; likely derived extract   |
| D07 |       1,104 |             21,896 |    −20,792 | Local far smaller; likely derived extract   |
| D08 |       4,887 |              4,887 |          0 | Consistent with direct download             |
| D11 |         807 |                807 |          0 | Consistent with direct download             |
| D23 |         726 |             25,413 |    −24,687 | Local far smaller; likely derived extract   |
| D24 |       7,487 |              7,487 |          0 | Consistent with direct download             |
| D35 |         205 |                205 |          0 | Consistent with direct download             |
| D47 |         272 |             23,195 |    −22,923 | Local far smaller; likely derived extract   |

**Consequence:** D01, D08, D11, D24, and D35 have size-consistent provenance. D05, D06, D07, D23, and D47 do **not**; their local content must not be described as the complete published resource until a byte-identical copy is obtained and compared.

### 5.2 No coordinates in any file

None of the 12 files contains latitude or longitude. D08 has facility names and ward names but no coordinates. The XLSX has no coordinates. The PDF has no coordinates. Any map, geofence, or distance calculation needs an external, licensed boundary/geocoder source; that source is **not present** in this dataset.

### 5.3 Current ward master is separate

The 2019 CSVs reference a 115-ward system. The 2011 Census XLSX has 99 AMC wards. The current 2025–26 official framework is 29 election wards (Ward No. 01–29). These are three different vintages/constructs. No official crosswalk is present. See `WARD_RECONCILIATION.md`.

### 5.4 Unverified items

| Item                                       | Status      | Why                                                                              |
| ------------------------------------------ | ----------- | -------------------------------------------------------------------------------- |
| Byte identity of any CSV                   | **UNKNOWN** | Portal returns HTTP 403 to automated download; only size comparison was possible |
| True reference year of D01 population      | **UNKNOWN** | Portal note says 2011; local total does not match Census 2011 AMC                |
| Exact MoRTH PDF URL                        | **PARTIAL** | Official-domain URL found via search index; direct fetch timed out               |
| MoRTH PDF release date                     | **UNKNOWN** | PDF prints only report year 2024; media date is secondary                        |
| MoRTH PDF licence                          | **UNKNOWN** | No licence statement in file                                                     |
| Census XLSX licence                        | **UNKNOWN** | NADA record does not state a reuse licence                                       |
| Meaning of D06 counts/capacity             | **UNKNOWN** | Counts embedded in text; capacity missing for 2/4 rows                           |
| Meaning of D24 pole columns                | **UNKNOWN** | LED + conventional ≠ poles in 114/115 rows                                       |
| Meaning of D47 crime-type ranges           | **UNKNOWN** | `Crime Types 1 to N` changes by year; no definition                              |
| Current 2025–26 ward names ↔ 2019 ward IDs | **UNKNOWN** | No official crosswalk; different constructs                                      |

## Appendix A — SHA-256 of local raw files

These hashes match Appendix A of `DATA_QUALITY_REPORT.md` and demonstrate that the local files were not changed during this work.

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

## Appendix B — Verification queries used

Portal catalogue search (Aurangabad jurisdiction):

```text
https://smartcities.data.gov.in/backend/dmspublic/v1/catalogs?filters[field_asset_jurisdiction:name]=Aurangabad&limit=100
```

Portal resources for a catalogue:

```text
https://smartcities.data.gov.in/backend/dmspublic/v1/resources?filters[catalog_reference]=<catalog_nid>&limit=100
```

Census catalogue and file:

```text
https://censusindia.gov.in/nada/index.php/catalog/6706
https://censusindia.gov.in/nada/index.php/catalog/6706/download/9783/DDW_PCA2719_2011_MDDS%20with%20UI.xlsx
```

Both were fetched on 2026-12-03. The Census file hash matched the local XLSX exactly. Portal CSV downloads returned HTTP 403 and could not be hashed.

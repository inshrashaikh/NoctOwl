# CSMC — Official GIS Data Request

**Status:** DRAFT — NOT SUBMITTED
**Request type:** General data request + GIS/data reuse permission request (RTI is a fallback; see §10)
**Prepared:** 2026-12-03
**Prepared by:** NoctOwl project — independent research prototype
**Researcher / institution:** [TO BE COMPLETED BEFORE SUBMISSION]
**Reference:** NOCTOWL-CSMC-GIS-2026-001

**To:**

- The Municipal Commissioner, Chhatrapati Sambhajinagar Municipal Corporation (CSMC), Main Building, Town Hall, behind Post Office, Chhatrapati Sambhajinagar, Maharashtra 431001.
- The Chief Executive Officer, Chhatrapati Sambhajinagar Smart City Development Corporation Limited (ASCDCL), Smart City Office, War Room, Dr. Babasaheb Ambedkar Research Center, near Aamkhas Maidan, Chhatrapati Sambhajinagar 431001.

**Subject:** Request for GIS layers and registers covering only the officially notified CSMC municipal area, for non-commercial academic research and the NoctOwl night-travel safety prototype.

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

No endorsement by CSMC, ASCDCL, the Smart Cities Mission, or any government body is claimed or implied by this request.

---

## 1. Purpose and intended use

NoctOwl is an independent, safety-oriented night-travel companion prototype. It needs authoritative municipal geometry and asset registers to:

1. establish the municipal boundary as the single geographic reference;
2. associate facilities, roads, and street lights with the correct ward and vintage;
3. avoid inferring locations from names, positions, or third-party geocoders;
4. test whether public transport, walking, and emergency-access risk indicators can be computed within CSMC limits.

The data is for **academic research and prototype evaluation only**. It is not for resale, advertising, surveillance, enforcement, or any commercial redistribution of raw records.

## 2. What we are requesting

We request only layers that CSMC or ASCDCL already maintain. If a layer does not exist, please say so rather than creating one for this request.

| ID  | Dataset                                         | What we need                                                                                                                                                       | Priority |
| --- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| G1  | Official CSMC municipal boundary                | Polygon of the officially notified municipal limits, with notification number, notification date, and effective date.                                              | Critical |
| G2  | 2019 ward master and boundaries (115)           | Ward number, ward name, zone number, zone name, effective date, reservation category if published, and polygon. Only if a 115-ward master is officially confirmed. | Critical |
| G3  | Current 2025–26 ward master and boundaries (29) | Ward No. `01`–`29`, ward name, elected-member allocation (the published framework records 115 elected members), effective date, and polygon.                       | Critical |
| G4  | Official historical ward crosswalk              | Any official 2011 (99 wards) ↔ 2019 (115 wards) ↔ 2025–26 (29 wards) crosswalk, including area-overlap method and approval reference.                              | High     |
| G5  | Road network                                    | Road/junction ID, name, classification, surface, length, one-way status, and centreline geometry.                                                                  | High     |
| G6  | Street-light assets                             | Pole ID, coordinates, ward, lamp type (LED or conventional), operational status, and installation/update date.                                                     | High     |
| G7  | Police stations and municipal jurisdiction      | Station name, location, and jurisdiction polygon **where published**. We understand police jurisdiction is not municipal coverage.                                 | Medium   |
| G8  | Fire stations and service coverage              | Station name, location, coverage or response zone, and equipment/crew summary.                                                                                     | Medium   |
| G9  | Hospitals and emergency facilities              | Facility name, public/private status, level, emergency services, bed counts where held, 24×7 status, address, and coordinates.                                     | High     |
| G10 | Layer metadata                                  | Coordinate reference system, source scale, capture method, last update date, update frequency, custodian, and licence for every layer above.                       | Critical |

### 2.1 Items we specifically need resolved

These come from an audit of the public Smart Cities Open Data resources. They are not assumptions about CSMC's internal records.

1. **Two ward vintages.** The 2019 open datasets reference 115 wards. The officially published 2025–26 election framework uses 29 wards (`Ward No. 01`–`29`) with 115 elected members. These are different constructs. Please confirm the ward structure and effective date for each, and whether a 115-ward master exists as a formal layer.
2. **No official crosswalk.** We have found no official mapping between the 2011 Census 99 wards, the 2019 115 wards, and the 2025–26 29 wards. Please provide one if it exists, or confirm that none is published.
3. **Facility completeness.** The public health dataset (resource nid `602907813`, `D08-HealthInfrastructure_11.csv`) contains 33 public facilities (29 UPHC / health centres and 4 hospitals). One facility, `Masnatpur`, has no ward name and `Ward No. = NA`. Zones 5 and 6 share the label `Beside Income tax office`. We need the authoritative facility register and ward assignment.
4. **Street-light identity.** The public street-light dataset (resource nid `602907697`, `D24StreetLights_8.csv`) has 115 rows but 114 distinct ward names; `Sanjay nagar` appears twice with different values. It has no ward-number column. We need pole/ward identity from the municipal register, not a name match.
5. **Existing public GIS portal.** We are aware of `https://gis.chhsambhajinagarmc.org/ascdlcitygis`. If the layers we request are already published there, a bulk download or licensed extract plus a licence statement is preferable to scraping the portal.

## 3. Required and preferred attributes

The full technical contract is in `DATA_REQUIREMENTS_SPEC.md` (same package). In summary:

**Every layer**

- layer name and version;
- source custodian and department;
- capture date, effective date, and last update date;
- coordinate reference system (EPSG code) and axis order;
- geometry type and precision;
- licence and attribution string;
- data dictionary with field name, description, unit, allowed values, and null meaning.

**Administrative layers**

- stable ward/zone identifier, name exactly as notified, parent zone, effective-from and effective-to dates;
- notification/order reference for boundary changes;
- area in square metres computed in an equal-area projection.

**Asset layers**

- stable asset ID (not a row number);
- coordinates in decimal degrees and, if available, the source projected coordinates;
- operational status and status date;
- ward and zone keys consistent with the administrative layers;
- `public` / `private` / `other` ownership where applicable.

**Roads**

- road ID, name, class, surface, carriageway, one-way flag, length, and geometry;
- junction ID and junction type for intersections, if maintained.

## 4. Formats and delivery

Preferred, in order:

1. **GeoPackage** (`.gpkg`) — one file per theme, with CRS metadata.
2. **GeoJSON** (`.geojson`, EPSG:4326) — for boundaries and small layers.
3. **Shapefile** (`.shp` with `.shx`, `.dbf`, `.prj`, `.cpg`) — acceptable if GeoPackage is not possible.
4. **CSV** with explicit latitude/longitude columns and EPSG:4326 — acceptable for point registers.
5. **XLSX** — acceptable for non-spatial registers, with a data dictionary sheet.

PDF is acceptable only for the legal notification or order that establishes a boundary or ward. If a layer is already in a municipal GIS, an export from that system is preferable to a manually rekeyed spreadsheet.

Delivery by email link, secure file transfer, or physical media is acceptable. Please state any size or handling constraints.

## 5. Licence, attribution, and permission requested

We request **written permission** for:

1. academic research use of the supplied layers;
2. use of the layers in the non-commercial NoctOwl prototype, including internal analysis, demonstration, and academic publication of aggregated results;
3. storage of the supplied files for the duration of the research and a documented retention period.

We request a non-exclusive, royalty-free licence. We do **not** request ownership, exclusivity, or the right to redistribute raw records.

We will:

- attribute the source as directed, e.g. “© Chhatrapati Sambhajinagar Municipal Corporation (year), supplied for research”;
- not publish raw facility, asset, or incident records;
- publish only aggregated or derived indicators that do not identify individuals or premises;
- not attempt to re-identify any person or household;
- not use the data for enforcement, advertising, or resale.

If the layers are already licensed under the Government Open Data License – India (GODL-India), please confirm that licence and the required attribution wording. If a separate institutional agreement is required, please indicate the correct authority and format.

## 6. What we are not asking for

- We are not asking for personal data, household-level records, or any identifier that could identify a person.
- We are not asking for data covering Waluj, Daulatabad, or other surrounding areas unless those areas are confirmed to fall inside the notified CSMC boundary.
- We are not asking for Maharashtra-wide or district-wide totals as substitutes for CSMC records.
- We are not asking CSMC to create new data, new boundaries, or a new crosswalk if none exists.

## 7. Geographic validation rules

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

1. Ward-level data must identify the ward structure and effective date.
2. Historical ward numbers must not be mapped to current wards without an official crosswalk.
3. Police station jurisdiction is not automatically municipal coverage.
4. District hospital directories must be filtered by actual municipal location.
5. Surrounding industrial and rural areas must be excluded unless confirmed inside CSMC limits.
6. Where a record's location is uncertain, we will exclude it rather than assign it to a ward or boundary.

## 8. Handling of unresolved or partial data

If only part of a layer can be released:

- please release the part that is authoritative and say what is missing;
- do not fill gaps with estimates on our behalf;
- mark unknown fields as unknown rather than blank if the distinction matters;
- identify any layer that is an extract rather than the complete register.

We will record every supplied file with its source, date received, checksum, licence, and any stated limitation.

## 9. Response format requested

A short written response covering:

1. which items (G1–G10) can be supplied;
2. the format and CRS for each;
3. the licence or permission terms;
4. which items do not exist or cannot be released, and why;
5. the name and designation of the coordinating officer;
6. any fee.

If a request must be split between CSMC and ASCDCL, please indicate which authority owns each layer.

## 10. Contact and submission

### Verified official contacts (checked 2026-12-03)

| Authority | Channel    | Detail                                                                                                                                                                            | Verification                                                                                  |
| --------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| CSMC      | Postal     | Main Building, Town Hall, behind Post Office, Chhatrapati Sambhajinagar, Maharashtra 431001                                                                                       | Published on `chhsambhajinagarmc.org/municipal-contact`                                       |
| CSMC      | Telephone  | `02402333536` (as published)                                                                                                                                                      | Same page                                                                                     |
| CSMC      | Email      | `contact@aurangabadmahapalika.org`, `contact@chhsambhajinagarmc.org`                                                                                                              | Same page                                                                                     |
| CSMC      | RTI        | State RTI Online portal: `https://rtionline.maharashtra.gov.in/`; CSMC publishes department-wise RTI details at `https://chhsambhajinagarmc.org/8c8a58fa97c205ff222de3685497742c` | Both verified 2026-12-03                                                                      |
| ASCDCL    | Postal     | Smart City Office, War Room, Dr. Babasaheb Ambedkar Research Center, near Aamkhas Maidan, Chhatrapati Sambhajinagar 431001                                                        | Published on `gis.chhsambhajinagarmc.org/ascdlcitygis/ContactUs` and `aurangabadsmartcity.in` |
| ASCDCL    | Telephone  | `0240-2617101`                                                                                                                                                                    | Same pages                                                                                    |
| ASCDCL    | Email      | `admin@aurangabadsmartcity.in`                                                                                                                                                    | Same pages                                                                                    |
| ASCDCL    | GIS portal | `https://gis.chhsambhajinagarmc.org/ascdlcitygis`                                                                                                                                 | Official CSMC-linked portal                                                                   |

**Not verified:** the name, designation, and direct email of a dedicated GIS nodal officer or Public Information Officer. Any communication should be addressed by designation, not by a guessed name.

### Submission record

| Field                  | Value                                                           |
| ---------------------- | --------------------------------------------------------------- |
| Submission method      | Email to CSMC and ASCDCL, with a paper copy by post if required |
| Submission date        | — (not submitted)                                               |
| Acknowledgement number | —                                                               |
| Follow-up date         | —                                                               |
| Received files         | —                                                               |

## 11. Declaration

This request is made in good faith for non-commercial research. It does not claim government endorsement, institutional approval, or any special access. No data supplied under this request will be used to identify individuals.

**Signature:** ______________________________
**Name:** [TO BE COMPLETED]
**Institution:** [TO BE COMPLETED]
**Date:** ______________________________

---

### Annex A — Public sources already checked

- CSMC contact page: `https://chhsambhajinagarmc.org/municipal-contact`
- CSMC RTI page: `https://chhsambhajinagarmc.org/8c8a58fa97c205ff222de3685497742c`
- CSMC 2025–26 election page: `https://chhsambhajinagarmc.org/corporation-election-2025-26`
- CSMC 2025–26 Annex-2A (English): `https://chhsambhajinagarmc.org/assets/300/2025/10/mediafiles/Annex-2A_English_.pdf` (order dated 01/10/2025)
- ASCDCL GIS portal: `https://gis.chhsambhajinagarmc.org/ascdlcitygis`
- ASCDCL website: `https://aurangabadsmartcity.in/`
- Smart Cities Open Data (Aurangabad catalogues): `https://smartcities.data.gov.in/catalog/city-profile-aurangabad` and the other nine catalogues listed in `AMC_DATA_CLARIFICATION_REQUEST.md`

### Annex B — Evidence base

This request is consistent with `data/DATASET_MANIFEST.md`, `data/DATA_RECONCILIATION_PLAN.md`, `data/WARD_RECONCILIATION.md`, and `data/DATA_QUALITY_REPORT.md`. No raw file has been modified.

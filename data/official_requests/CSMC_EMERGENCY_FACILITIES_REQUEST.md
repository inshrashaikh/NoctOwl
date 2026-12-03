# CSMC — Emergency Facilities Data Request

**Status:** DRAFT — NOT SUBMITTED
**Request type:** General data request + reuse permission request
**Prepared:** 2026-12-03
**Prepared by:** NoctOwl project — independent research prototype
**Researcher / institution:** [TO BE COMPLETED BEFORE SUBMISSION]
**Reference:** NOCTOWL-CSMC-EMERG-2026-005

**To:**

- The Municipal Commissioner, Chhatrapati Sambhajinagar Municipal Corporation (CSMC).
- The Chief Fire Officer, Fire and Emergency Services, CSMC.
- The Medical Officer of Health / Health Department, CSMC.
- The Disaster Management Cell, CSMC.
- The Chief Executive Officer, Chhatrapati Sambhajinagar Smart City Development Corporation Limited (ASCDCL), for the city command-and-control facility data (copy).

**Subject:** Request for a verified inventory of fire, ambulance, emergency-hospital, public-hospital, and emergency-contact facilities inside CSMC limits.

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

No endorsement by CSMC, ASCDCL, or any government body is claimed or implied.

---

## 1. Purpose

NoctOwl is an independent, safety-oriented night-travel companion prototype. Emergency facilities are the anchor for any credible night-travel safety indicator: a route is not “safe” if help is far away or the listed facility is closed, private, or outside the municipal boundary.

We need a **verified, dated inventory** of emergency facilities, distinguished by ownership and operating status, with coordinates or a geocodable address.

We are not asking for patient data, staff personal data, or any operational detail that is not already published.

## 2. Requested datasets

| ID  | Dataset                  | What we need                                                                                                                                               | Priority |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| E1  | Fire stations            | Station name, address, coordinates, operating status, staffed/volunteer status, equipment summary (water tender, ladder, rescue), coverage area if defined | Critical |
| E2  | Ambulance services       | Service name, operator (CSMC, state health, private, NGO), base location, coordinates, vehicle count, 24×7 status, coverage area                           | Critical |
| E3  | Emergency hospitals      | Facility name, address, coordinates, public/private, level, 24×7 emergency department, trauma capability, ambulance intake, bed counts                     | Critical |
| E4  | Public hospitals         | Facility name, address, coordinates, ownership, level, departments, bed counts, emergency services                                                         | High     |
| E5  | Emergency contact points | Police help points, emergency call boxes, disaster shelters, and any designated night help point; name, location, coordinates, operating status            | Medium   |

We understand some of these may be held by different departments. Please indicate which department owns each list.

## 3. Attributes required for every facility

| Attribute                  | Required / preferred | Notes                                                                                  |
| -------------------------- | -------------------- | -------------------------------------------------------------------------------------- |
| Stable facility ID         | Required             | Municipal or departmental ID; not a row number                                         |
| Facility name              | Required             | Exactly as officially named                                                            |
| Facility type              | Required             | Fire station, ambulance base, hospital, UPHC, help point, shelter                      |
| Ownership                  | Required             | CSMC, state government, central government, private, NGO, other                        |
| Public / private           | Required             | See §4                                                                                 |
| Address                    | Required             | Street address or official location description                                        |
| Ward and zone              | Preferred            | With the ward structure and effective date                                             |
| Latitude, longitude        | Preferred            | EPSG:4326 decimal degrees; source CRS if different                                     |
| Geocodable address         | Preferred            | If coordinates are not held                                                            |
| Operating status           | Required             | Operational, temporarily closed, permanently closed, under construction                |
| Status date                | Required             | Date the status was last confirmed                                                     |
| 24×7 status                | Preferred            | Yes/no, with hours if not 24×7                                                         |
| Emergency services offered | Required             | For example: accident emergency, cardiac, stroke, burns, trauma, paediatric, obstetric |
| Ambulance intake           | Preferred            | Yes/no, and type                                                                       |
| Bed counts                 | Preferred            | Total, emergency, ICU, if held                                                         |
| Contact number             | Preferred            | Official public number only                                                            |
| Source date                | Required             | Date of the register or last update                                                    |
| Update frequency           | Preferred            | How often the list is revised                                                          |

## 4. Public versus private classification

We need an explicit field, not an inference. Please classify each facility as one of:

1. **Public — CSMC**: owned and operated by the municipal corporation.
2. **Public — state/central government**: owned and operated by a government department or undertaking.
3. **Private**: owned and operated by a private entity, including trust and charitable hospitals.
4. **Other / mixed**: public-private partnership, contracted operation, or unclear ownership.
5. **Unknown**: ownership not recorded.

If a facility is privately owned but receives public patients or provides emergency services under a government scheme, please record both facts rather than collapsing them into “public”.

We will not present a private facility as a public emergency asset.

## 5. Cross-check with the published health dataset

The Smart Cities resource `Health Infrastucture Data : AURANGABAD : As on Jan 2019` (resource nid `602907813`, file `D08-HealthInfrastructure_11.csv`) lists 33 public facilities: 29 `UPHC / health center` and 4 `Hospital`. It has known gaps:

- `Masnatpur` has a blank ward name and `Ward No. = NA`;
- Zones 5 and 6 both use the label `Beside Income tax office`;
- `Number of Midwives Professional` and `Count of Ambulance` are `NA` on all 33 rows.

The city-level resource `D05-PublicAmenities_3.csv` (resource nid `602909236`) reports `28` dispensaries / primary hospitals and `5` public hospitals, which does not match D08's 29 UPHC and 4 hospitals.

**Questions:**

1. Which list is authoritative for public primary/emergency facilities?
2. Can the 2019 D08 list be reconciled to the current facility register?
3. Which ward contains `Masnatpur`?
4. Are Zones 5 and 6 distinct?
5. Are ambulance counts held centrally, even if absent from D08?

## 6. Coordinates and location quality

We will not geocode by guesswork or by matching facility names to commercial map pins.

Please provide one of:

1. authoritative coordinates from the municipal or departmental GIS;
2. a full street address that can be geocoded against an approved source;
3. a survey or asset ID that links to a municipal map.

If coordinates are supplied, please state the CRS, the capture method (GPS, address geocode, map digitisation), and the precision. If only an address is supplied, please state whether it is a building address or a landmark description.

## 7. Formats

Preferred: CSV or XLSX with one row per facility and explicit latitude/longitude columns; GeoJSON or GeoPackage if coordinates are already in a GIS.

Please include a short data dictionary: field name, description, unit, allowed values, and null meaning. If the register is maintained as a PDF or web page, a machine-readable export is preferred; if that is not possible, the current PDF plus an update date is acceptable.

## 8. Licence and attribution

We request written permission for academic research use and for use in the non-commercial NoctOwl prototype. We will:

- attribute CSMC as the source;
- not publish raw facility records beyond what is already public;
- not use the data for commercial purposes or resale;
- not present the inventory as complete if CSMC states it is partial.

If the data is already published under GODL-India, please confirm the attribution wording.

## 9. Geographic validation rules

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

1. Ward-level data must identify the ward structure and effective date.
2. Historical ward numbers must not be mapped to current wards without an official crosswalk.
3. Police station jurisdiction is not automatically municipal coverage.
4. District hospital directories must be filtered by actual municipal location.
5. Surrounding industrial and rural areas must be excluded unless confirmed inside CSMC limits.
6. A district hospital outside CSMC is not a CSMC emergency asset, even if it serves city residents.

## 10. Sources already checked

The CSMC website already publishes lists that may be relevant. We are asking for machine-readable versions, current status, and coordinates:

- Fire stations list: `https://aurangabadmahapalika.org/01882513d5fa7c329e940dda99b12147`
- Police stations list: `https://aurangabadmahapalika.org/e71e5cd119bbc5797164fb0cd7fd94a4`
- CSMC hospitals list: `https://chhsambhajinagarmc.org/faefec47428cf9a2f0875ba9c2042a81`
- CSMC municipal contact: `https://chhsambhajinagarmc.org/municipal-contact`
- ASCDCL city GIS portal: `https://gis.chhsambhajinagarmc.org/ascdlcitygis`

If a published list is current and complete, please confirm that and supply it in CSV/XLSX with coordinates.

## 11. Contacts and submission

| Authority | Channel       | Detail                                                                         | Verification                                        |
| --------- | ------------- | ------------------------------------------------------------------------------ | --------------------------------------------------- |
| CSMC      | Postal        | Main Building, Town Hall, behind Post Office, Chhatrapati Sambhajinagar 431001 | `chhsambhajinagarmc.org/municipal-contact`          |
| CSMC      | Telephone     | `02402333536` (as published)                                                   | Same page                                           |
| CSMC      | Email         | `contact@aurangabadmahapalika.org`, `contact@chhsambhajinagarmc.org`           | Same page                                           |
| CSMC      | RTI fallback  | `https://rtionline.maharashtra.gov.in/`                                        | Verified 2026-12-03                                 |
| ASCDCL    | Email / phone | `admin@aurangabadsmartcity.in`, `0240-2617101`                                 | `gis.chhsambhajinagarmc.org/ascdlcitygis/ContactUs` |

**Not verified:** the direct email of the Fire Department, Health Department, or Disaster Management Cell. Address by designation through the municipal commissioner's office.

### Submission record

| Field                  | Value                                                               |
| ---------------------- | ------------------------------------------------------------------- |
| Submission method      | Email to CSMC with a copy to ASCDCL; paper copy by post if required |
| Submission date        | — (not submitted)                                                   |
| Acknowledgement number | —                                                                   |
| Follow-up date         | —                                                                   |
| Received files         | —                                                                   |

## 12. Declaration

This request is for non-commercial research and prototype use. It does not claim government endorsement or institutional approval. No patient or staff personal data is requested.

**Signature:** ______________________________
**Name:** [TO BE COMPLETED]
**Institution:** [TO BE COMPLETED]
**Date:** ______________________________

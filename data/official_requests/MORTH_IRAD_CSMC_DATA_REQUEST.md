# MoRTH / iRAD — CSMC-Area Accident Data Request

**Status:** DRAFT — NOT SUBMITTED
**Request type:** Research data request to the iRAD/eDAR programme (RTI is a fallback)
**Prepared:** 2026-12-03
**Prepared by:** NoctOwl project — independent research prototype
**Researcher / institution:** [TO BE COMPLETED BEFORE SUBMISSION]
**Reference:** NOCTOWL-MORTH-IRAD-2026-004

**To:**

- The iRAD / eDAR Project Management Unit, Ministry of Road Transport and Highways (MoRTH) and National Informatics Centre (NIC), `pmu.irad@nic.in`.
- The Transport Research Wing (TRW), MoRTH (copy, for the published road-accident statistics).
- The Maharashtra State iRAD nodal officer (copy). **Name and direct contact are UNKNOWN**; please route if this address is incorrect.

**Subject:** Request for anonymised road-accident records falling inside the Chhatrapati Sambhajinagar Municipal Corporation area, for academic research and the NoctOwl night-travel safety prototype.

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

No endorsement by MoRTH, NIC, iRAD/eDAR, or any government body is claimed or implied.

---

## 1. Background

NoctOwl is an independent, safety-oriented night-travel companion prototype. It needs a documented, incident-level view of road accidents inside CSMC limits to test whether a night-travel safety indicator can be computed responsibly.

The iRAD/eDAR programme is the authoritative national system for police-reported road-accident data. We are therefore asking for an **anonymised extract restricted to CSMC**, not for a statewide or district-wide dump.

**We are not requesting statewide or district-wide extracts as substitutes.** A Maharashtra or Aurangabad-district file would not answer the municipal question and would increase privacy risk.

## 2. Data requested

| Field                          | Required / preferred | Notes                                                                                |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------------ |
| Anonymised incident ID         | Required             | Stable pseudonymous key; no case number that maps to a person                        |
| Latitude, longitude            | Required if recorded | EPSG:4326 decimal degrees; precision may be reduced to the nearest junction or 100 m |
| Road name                      | Preferred            | Road or approach name                                                                |
| Nearest junction or landmark   | Preferred            | Where coordinates are absent or coarsened                                            |
| Date                           | Required             | Exact date, or year-month if necessary                                               |
| Time                           | Preferred            | 24-hour time, or a time band                                                         |
| Accident classification        | Required             | Fatal / grievous / minor / non-injury, using the official iRAD classification        |
| Collision type                 | Preferred            | Vehicle–vehicle, vehicle–pedestrian, single vehicle, other                           |
| Persons killed                 | Required             | Count                                                                                |
| Persons injured                | Required             | Count, with grievous/simple split if recorded                                        |
| Vehicle types involved         | Optional             | Aggregate categories only; no registration identifiers                               |
| Road classification            | Preferred            | National highway, state highway, major district road, urban road, other              |
| Road surface condition         | Preferred            | Dry, wet, damaged, under construction, other                                         |
| Lighting condition             | Preferred            | Daylight, dusk/dawn, dark-lit, dark-unlit, unknown                                   |
| Weather condition              | Optional             | Only if recorded                                                                     |
| Junction type                  | Optional             | Signalised, unsignalised, roundabout, none, as recorded                              |
| Police station                 | Required             | Station name                                                                         |
| District                       | Required             | For filtering and cross-check only                                                   |
| Inside-municipal-boundary flag | Preferred            | If iRAD already computes or records a municipal flag                                 |
| Data source and entry date     | Preferred            | Which agency entered the record and when                                             |

We explicitly **do not** request names, addresses, phone numbers, identity documents, vehicle registration numbers, driving-licence details, or any narrative that identifies a person.

## 3. Spatial filtering to the CSMC boundary

iRAD records are tied to police stations, districts, and road locations, not necessarily to municipal boundaries. Please advise:

1. Are incident coordinates captured in iRAD for the CSMC area? At what precision?
2. Can records be filtered by a supplied municipal boundary polygon?
3. If coordinates are absent, which location fields are precise enough for boundary assignment?
4. Does iRAD hold a municipal or urban-local-body flag that can be used?
5. If record-level filtering is not possible, can an **aggregate table by ward or grid cell and month** be provided?
6. Which agency owns the CSMC-area records: city police, transport department, or the municipal corporation?

We will not infer municipal coverage from a district or station name. Records that cannot be placed inside CSMC will be excluded.

## 4. Historical coverage and update frequency

Please state:

1. the earliest and latest date of available CSMC-area records;
2. whether the records are complete for that period, or only for years after iRAD rollout in Maharashtra;
3. how often records are updated and whether historical records are revised;
4. whether pre-iRAD accident data exist in a compatible format;
5. the roll-out date for Chhatrapati Sambhajinagar in the iRAD system.

This matters because the open-data crime series in `D47-Crimes_12.csv` covers 2014-15 to 2017-18, while the published MoRTH report covers 2023 and 2024. A documented iRAD coverage window is needed before any trend is attempted.

## 5. Data dictionary

For every field supplied, please provide:

- field name and description;
- data type, unit, and allowed values;
- whether the field is mandatory, optional, or not collected;
- the meaning of blank, `NA`, `0`, and `unknown`;
- the version or year in which the definition changed;
- the relationship between iRAD and eDAR terminology.

## 6. Cross-check against the published MoRTH table

If the extract is supplied, we intend to reconcile it with the published city totals. The MoRTH report **`Road Accidents in India 2024`**, Table 6.2 (“Number of road accidents, persons killed and injured in Million-Plus Cities during 2023 and 2024”, printed page 79 / PDF page 120), records the following for **Aurangabad**:

| Measure         | 2023 | 2024 |
| --------------- | ---: | ---: |
| Total accidents |  619 |  582 |
| Persons killed  |  203 |  188 |
| Persons injured |  431 |  447 |

Please confirm whether iRAD incident counts for the CSMC area are expected to match these figures exactly, or whether the report uses a different boundary or extraction rule. A reconciliation note would be valuable even if the record-level extract cannot be released.

## 7. Permitted academic use

We request permission for:

1. academic research use of the anonymised extract;
2. use in the non-commercial NoctOwl prototype, including internal analysis and demonstration;
3. publication of aggregated results that do not identify any person, vehicle, or premises.

We will:

- store the data securely for the documented research period;
- not attempt re-identification;
- not publish record-level data;
- not link the data to any person-level dataset;
- follow any additional conditions specified by MoRTH, NIC, or the state nodal officer.

## 8. Access route and legal basis

We understand that iRAD/eDAR access is role-based for police, transport, highways, and health users, and that public access may require a research agreement, an anonymised extract, or an RTI application. Please indicate the correct route for:

1. an anonymised research extract;
2. an aggregate table;
3. a data dictionary and category list;
4. confirmation of coverage dates.

If RTI is required, we will file through the Government of India RTI Online portal (`https://rtionline.gov.in/`) or the appropriate central public information officer. Please state whether MoRTH is selectable on that portal for this purpose.

## 9. Geographic validation rules

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

1. Ward-level data must identify the ward structure and effective date.
2. Historical ward numbers must not be mapped to current wards without an official crosswalk.
3. Police station jurisdiction is not automatically municipal coverage.
4. District hospital directories must be filtered by actual municipal location.
5. Surrounding industrial and rural areas must be excluded unless confirmed inside CSMC limits.
6. Waluj, Daulatabad, and other surrounding areas are out of scope unless confirmed inside CSMC limits.

## 10. Contacts and submission

### Verified official contacts (checked 2026-12-03)

| Authority                      | Channel       | Detail                                                    | Verification                                                                                                                       |
| ------------------------------ | ------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| iRAD / eDAR (MoRTH + NIC)      | Email         | `pmu.irad@nic.in` (shown as `pmu[dot]irad[at]nic[dot]in`) | Published on `https://irad.parivahan.gov.in/`                                                                                      |
| iRAD / eDAR                    | Portal        | `https://irad.parivahan.gov.in/`                          | Official portal; footer states “Copyright © MoRTH & NIC”                                                                           |
| MoRTH (head office)            | Postal        | Transport Bhawan, 1 Parliament Street, New Delhi 110001   | Address as printed in official MoRTH documents; the ministry contact page could not be fetched from this environment on 2026-12-03 |
| MoRTH (head office)            | Email / phone | **UNKNOWN**                                               | `https://morth.gov.in/en/contact-us` was unreachable on 2026-12-03; no address was guessed                                         |
| Maharashtra iRAD nodal officer | Email / phone | **UNKNOWN**                                               | Not verified; ask the PMU to route                                                                                                 |

**Not verified:** the name and direct contact of the iRAD Maharashtra state nodal officer, and the MoRTH TRW data-sharing contact.

### Submission record

| Field                  | Value                                                                            |
| ---------------------- | -------------------------------------------------------------------------------- |
| Submission method      | Email to `pmu.irad@nic.in`; copy to MoRTH by post if a paper request is required |
| Submission date        | — (not submitted)                                                                |
| Acknowledgement number | —                                                                                |
| Follow-up date         | —                                                                                |
| Received files         | —                                                                                |

## 11. Declaration

This request is for anonymised statistical data for non-commercial research. It does not claim government endorsement or institutional approval. No personal information is requested.

**Signature:** ______________________________
**Name:** [TO BE COMPLETED]
**Institution:** [TO BE COMPLETED]
**Date:** ______________________________

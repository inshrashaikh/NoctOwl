# Chhatrapati Sambhajinagar City Police — Anonymised Incident Data Request

**Status:** DRAFT — NOT SUBMITTED
**Request type:** General data request / research data-sharing request (RTI is a fallback; see §8)
**Prepared:** 2026-12-03
**Prepared by:** NoctOwl project — independent research prototype
**Researcher / institution:** [TO BE COMPLETED BEFORE SUBMISSION]
**Reference:** NOCTOWL-CSNP-2026-003

**To:**

- The Commissioner of Police, Chhatrapati Sambhajinagar City Police, Police Commissionerate, Chhatrapati Sambhaji Nagar 431001.
- The Deputy Commissioner of Police (Headquarters), for routing.
- The Traffic Branch, for the road-accident component.

**Subject:** Request for anonymised, incident-level road-accident and crime records restricted to the Chhatrapati Sambhajinagar Municipal Corporation area, for academic research and the NoctOwl night-travel safety prototype.

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

No endorsement by Chhatrapati Sambhajinagar City Police, Maharashtra Police, or any government body is claimed or implied.

---

## 1. Purpose

NoctOwl is an independent, safety-oriented night-travel companion prototype. It aims to test whether road-accident and crime patterns can be analysed at the municipal-area level without identifying individuals.

We are requesting **anonymised, aggregated or de-identified records**, not case files. The purpose is statistical: to understand the spatial and temporal distribution of incidents inside CSMC limits, and to evaluate whether a safety indicator can be computed responsibly.

We are not requesting:

- names, addresses, phone numbers, or identity documents of any person;
- vehicle registration numbers;
- victim, suspect, witness, or officer identities;
- narrative text, statements, or case diaries;
- any record that would allow re-identification.

## 2. Road-accident records requested

| Field                        | Required / preferred | Notes                                                                                |
| ---------------------------- | -------------------- | ------------------------------------------------------------------------------------ |
| Anonymised incident ID       | Required             | A stable pseudonymous key, not a case number that maps to a person                   |
| Date                         | Required             | Exact date, or year-month if exact date cannot be released                           |
| Time                         | Preferred            | 24-hour time, or a time band if exact time cannot be released                        |
| Latitude, longitude          | Required if recorded | EPSG:4326 decimal degrees; precision may be reduced to the nearest junction or 100 m |
| Road name                    | Preferred            | Name of the road or approach                                                         |
| Nearest junction or landmark | Preferred            | Useful where coordinates are absent or coarsened                                     |
| Accident category            | Required             | Fatal / grievous / minor / non-injury, using the official classification             |
| Collision type               | Preferred            | Vehicle–vehicle, vehicle–pedestrian, single vehicle, other, as recorded              |
| Persons killed               | Required             | Count                                                                                |
| Persons injured              | Required             | Count, with grievous/simple split if recorded                                        |
| Road classification          | Preferred            | National highway, state highway, major district road, urban road, other              |
| Road surface condition       | Preferred            | Dry, wet, damaged, under construction, other, as recorded                            |
| Lighting condition           | Preferred            | Daylight, dusk/dawn, dark-lit, dark-unlit, unknown                                   |
| Weather condition            | Optional             | Only if recorded                                                                     |
| Vehicle types involved       | Optional             | Aggregate categories only, no registration identifiers                               |
| Police station               | Required             | Station name, as the reference unit                                                  |
| Ward or zone                 | Preferred            | Only if the station records it; state the ward vintage                               |
| Hit-and-run flag             | Optional             | Yes/no, if recorded                                                                  |

## 3. Crime records requested

| Field                  | Required / preferred | Notes                                                    |
| ---------------------- | -------------------- | -------------------------------------------------------- |
| Anonymised incident ID | Required             | Stable pseudonymous key                                  |
| Crime category         | Required             | Official category, with the classification list and year |
| Date                   | Required             | Exact date, or year-month if necessary                   |
| Time band              | Optional             | Only if recorded and releasable                          |
| Latitude, longitude    | Preferred            | EPSG:4326; may be coarsened                              |
| Location description   | Preferred            | Road, junction, or beat, without a house-level address   |
| Police station         | Required             | Station name                                             |
| Ward or zone           | Preferred            | Only if recorded; state the ward vintage                 |
| Case status            | Optional             | Aggregate status category, no case identifiers           |

We explicitly **do not** request victim, accused, witness, or complainant data, or any field describing a person.

## 4. Spatial filtering to the CSMC boundary — key question

Police station jurisdictions are administrative police units and do **not** automatically match the municipal boundary. A station may cover areas outside CSMC, and a single CSMC ward may be covered by more than one station.

Please advise how records can be filtered to the municipal boundary:

1. Are incident coordinates recorded for accidents and crimes? If yes, we can clip records to the official CSMC boundary polygon once CSMC supplies it.
2. If coordinates are not recorded, is there a location field (road, junction, beat, locality) precise enough for boundary assignment?
3. Can you supply **police station jurisdiction polygons** so that the portion inside CSMC can be identified? If not, can you state which stations fall wholly or partly inside CSMC?
4. Where a station extends beyond CSMC, can records be flagged as inside/outside CSMC, or can only the inside portion be released?
5. If incident-level spatial filtering is not possible, can you provide **aggregate counts by ward or by station-area, per month or year**, with a note on how much of each station area lies inside CSMC?

We will not infer municipal coverage from a station name. If a record cannot be placed inside CSMC, we will exclude it.

## 5. Historical coverage and update frequency

Please state:

1. the earliest and latest date for which accident records are available in the requested format;
2. the earliest and latest date for crime records;
3. whether the records are complete for the whole period or only for part of it;
4. how often the underlying records are updated (daily, monthly, annually);
5. whether historical records are revised after initial entry;
6. whether a data dictionary and category list exist for each year.

**Context from the public open data:** the Smart Cities resource `Crimes Data : AURANGABAD 2014-18` (resource nid `602908391`, `D47-Crimes_12.csv`) contains only four city-level yearly totals for 2014-15 to 2017-18, and the embedded crime-type range changes from 9 types in 2014-15 to 6 in 2017-18. The definitions behind those ranges are not published. This request is partly to establish a documented, consistent classification.

## 6. Data dictionary

For every field supplied, please provide:

- field name and description;
- data type and unit;
- allowed values or code list;
- whether the field is mandatory, optional, or not collected;
- the meaning of blank, `NA`, `0`, and `unknown`;
- the year or version in which the definition changed.

If a field is not collected, please say so. We will not assume a missing value is zero.

## 7. Reuse conditions and anonymisation

We request permission for:

1. academic research use;
2. use in the non-commercial NoctOwl prototype, including internal analysis and demonstration;
3. publication of aggregated results (for example, counts by ward and month, or model outputs) that do not identify any person, vehicle, or premises.

We will:

- store the data securely and retain it only for the documented research period;
- not attempt re-identification;
- not publish record-level data;
- not link the data to any other person-level dataset;
- follow any additional conditions you specify.

If record-level release is not permitted, please indicate whether a **de-identified or aggregated extract** can be provided instead. An aggregate table by ward and month would still be useful and would reduce privacy risk.

## 8. Legal and procedural route

We understand there are three possible routes:

1. **General data-sharing request** to the Commissioner of Police, as set out in this document.
2. **RTI application** under the Right to Information Act 2005, through the Government of Maharashtra RTI Online portal (`https://rtionline.maharashtra.gov.in/`). Chhatrapati Sambhajinagar City Police publishes its RTI section at `https://csncity.mahapolice.gov.in/en/citizen/rti`, including a link to the online RTI service. We will use RTI only for records that are disclosable and not exempt.
3. **Research agreement or MoU**, if the department requires one.

Please indicate which route is appropriate for the requested fields, and whether any fee applies.

## 9. Geographic validation rules

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

1. Ward-level data must identify the ward structure and effective date.
2. Historical ward numbers must not be mapped to current wards without an official crosswalk.
3. Police station jurisdiction is not automatically municipal coverage.
4. District hospital directories must be filtered by actual municipal location.
5. Surrounding industrial and rural areas must be excluded unless confirmed inside CSMC limits.
6. Waluj, Daulatabad, and other surrounding areas are out of scope unless a record is confirmed inside CSMC limits.

## 10. Contacts and submission

### Verified official contacts (checked 2026-12-03)

| Channel                     | Detail                                                                                                    | Source                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Postal                      | Police Commissionerate, Chhatrapati Sambhaji Nagar 431001                                                 | `https://csncity.mahapolice.gov.in/en/about/contact`                     |
| Emergency helpline          | `+91-240-247-1000` (24×7)                                                                                 | Same page                                                                |
| General email               | `info.aurangabad@mahapolice.gov.in`                                                                       | Same page                                                                |
| Commissioner's office email | `cp.aurangabad@mahapolice.gov.in`                                                                         | Same page                                                                |
| RTI                         | `https://csncity.mahapolice.gov.in/en/citizen/rti`; online portal `https://rtionline.maharashtra.gov.in/` | Both verified                                                            |
| Maharashtra Police (state)  | `https://mahapolice.gov.in`                                                                               | Official state portal; a specific data-sharing cell was **not verified** |

**Not verified:** the name and direct email of a nodal officer for research data requests, and the Traffic Branch's direct email. Address by designation.

### Submission record

| Field                  | Value                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| Submission method      | Email to the Commissioner's office with a copy to the general email; paper copy by post if required |
| Submission date        | — (not submitted)                                                                                   |
| Acknowledgement number | —                                                                                                   |
| Follow-up date         | —                                                                                                   |
| Received files         | —                                                                                                   |

## 11. Declaration

This request is for anonymised statistical data for non-commercial research. It does not claim government endorsement or institutional approval. No personal information is requested.

**Signature:** ______________________________
**Name:** [TO BE COMPLETED]
**Institution:** [TO BE COMPLETED]
**Date:** ______________________________

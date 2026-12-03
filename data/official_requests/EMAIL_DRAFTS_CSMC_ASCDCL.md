# Email Drafts — CSMC and ASCDCL (Priority GIS Acquisition)

**Status:** READY TO SEND — NOT SENT
**Prepared:** 2026-12-03
**Prepared by:** NoctOwl project — independent research prototype
**Researcher / institution:** [TO BE COMPLETED BEFORE SENDING]
**Scope:** Chhatrapati Sambhajinagar Municipal Corporation (CSMC) only

> **Only records spatially falling within the officially notified Chhatrapati Sambhajinagar Municipal Corporation boundary are in scope.**

**Do not send either email without approval.** No email has been sent. The verified contacts used below are recorded in `DATA_REQUEST_TRACKER.md` §1.

**Before sending, complete:** `[Name]`, `[Designation]`, `[Institution]`, `[Email]`, `[Phone]`, `[Date]`. Keep the reference numbers unchanged.

**Attachments:** none required. The email is self-contained. If a formal letter is requested, attach a signed PDF of `CSMC_GIS_DATA_REQUEST.md` or this draft, not both.

---

## A. CSMC — GIS and municipal data request

**To:** `contact@chhsambhajinagarmc.org`
**Cc:** — (no verified individual address; leave blank)
**Subject:** Request for CSMC municipal GIS layers and academic reuse permission — Ref NOCTOWL-CSMC-GIS-2026-001

**Body:**

```text
Dear Sir/Madam,

I am [Name], [Designation] at [Institution]. I am writing on behalf of the
NoctOwl project, an independent, non-commercial research prototype for
night-travel safety. This is an academic data request and does not imply any
government endorsement.

We request the following datasets, covering only the officially notified
Chhatrapati Sambhajinagar Municipal Corporation (CSMC) boundary. We do not seek
district-wide or Maharashtra-wide data, and we will not use surrounding areas
as substitutes.

1. Official CSMC municipal boundary polygon, with notification reference and
   effective date.
2. Current (2025-26) ward polygons and ward master: Ward No. 01-29.
3. Historical 2019 ward master (115 wards), and any official crosswalk between
   the 2011, 2019 and 2025-26 ward systems.
4. Road network with road IDs, names, classification and geometry.
5. Street-light point locations with pole/asset ID, lamp type (LED or
   conventional) and operational status.
6. Fire station, municipal hospital and police station point locations, with
   public/private status where applicable; service coverage where recorded.
7. For every layer: coordinate reference system (EPSG), metadata,
   last-updated date, data dictionary, and reuse licence.

Preferred formats are GeoJSON, Shapefile or GeoPackage; a CSV with latitude and
longitude is acceptable for point registers. If these layers are already
available through the city GIS portal, a bulk export and licence statement
would be preferable to portal access.

We request written permission for academic research and non-commercial
prototype use. We will attribute CSMC as the source, will not publish raw
records, and will not use the data for enforcement, advertising or resale.

If this request belongs with another department or a nodal officer, please let
me know the correct contact and I will resubmit there. Kindly acknowledge
receipt and indicate the expected timeline and any fee.

Yours faithfully,

[Name]
[Designation], [Institution]
[Email] | [Phone]
[Date]
```

---

## B. ASCDCL — City GIS layers and academic reuse permission

**To:** `admin@aurangabadsmartcity.in`
**Cc:** — (no verified individual address; leave blank)
**Subject:** Request for city GIS layer exports and written academic reuse permission — Ref NOCTOWL-ASCDCL-GIS-2026-006

**Body:**

```text
Dear Sir/Madam,

I am [Name], [Designation] at [Institution], writing on behalf of the NoctOwl
project, an independent, non-commercial research prototype for night-travel
safety. This request does not imply any government endorsement.

We understand that Chhatrapati Sambhajinagar Smart City Development Corporation
Limited (ASCDCL) operates the city GIS portal at
https://gis.chhsambhajinagarmc.org/ascdlcitygis. We request machine-readable
exports and written reuse permission for the layers below, for the CSMC area
only. We will not scrape the portal or redistribute raw records.

1. Authoritative CSMC boundary polygon, with version and effective date.
2. Current (2025-26) ward polygons and ward master (Ward No. 01-29).
3. 2019 ward master (115 wards) and any official historical ward crosswalk.
4. Road centreline network with road IDs, names and classification.
5. Street-light asset points with pole/asset ID, lamp type and operational
   status.
6. Fire station, municipal hospital and police station point locations, where
   held.
7. Metadata for each layer: CRS/EPSG, capture method, last-updated date, data
   dictionary and licence/attribution.

Preferred formats: GeoPackage, GeoJSON or Shapefile; CSV for point registers.
Please confirm whether a bulk download is possible and under what licence.

If a layer is owned by CSMC or another department, please identify the
custodian and the correct nodal officer. Kindly acknowledge receipt and
indicate the expected timeline and any fee.

Yours faithfully,

[Name]
[Designation], [Institution]
[Email] | [Phone]
[Date]
```

---

## C. Send checklist

| Step | Check                                                                               |
| ---- | ----------------------------------------------------------------------------------- |
| 1    | Approval to send obtained from the project owner                                    |
| 2    | Name, designation, institution, email, phone, and date filled in                    |
| 3    | Recipient address matches `DATA_REQUEST_TRACKER.md` §1 exactly                      |
| 4    | Reference number unchanged                                                          |
| 5    | Scope sentence still present                                                        |
| 6    | No district-wide, statewide, or neighbouring-area request added                     |
| 7    | Send A to CSMC and B to ASCDCL separately (do not merge recipients)                 |
| 8    | Record the exact send date and time in the tracker                                  |
| 9    | Save the sent message and any acknowledgement number                                |
| 10   | Do not send a follow-up before 5 working days; use `FOLLOW_UP_CALL_SCRIPT_EN_HI.md` |

## D. After sending

1. Change the tracker status from `READY TO SEND` to `Submitted` and fill the submission date.
2. Record the acknowledgement number when issued.
3. Set a follow-up date 5–10 working days later.
4. On receipt, hash the files and run the acceptance tests in `DATA_REQUIREMENTS_SPEC.md` §8.
5. If a recipient says the request belongs elsewhere, record the referred department and prepare a new draft; do not forward the same email without review.

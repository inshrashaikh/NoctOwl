# NoctOwl — Ward Reconciliation

**Status:** Reconciliation register. No ward mapping has been approved. No raw file has been changed.  
**Audit date:** 2026-12-03  
**Evidence base:** `DATA_QUALITY_REPORT.md`, `DATASET_MANIFEST.md`, `DATA_RECONCILIATION_PLAN.md`, and the raw files in `data/raw/chhatrapati-sambhajinagar/`

## 0. Bottom line

NoctOwl currently has **three different ward systems** in its source material, from three different vintages:

| Vintage | Source                                       | Ward structure                                                | Status                                                 |
| ------- | -------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------ |
| 2011    | Census XLSX                                  | 99 AMC wards, numbered `0001`–`0099`                          | Internally consistent; historical only                 |
| 2019    | D08, D24, D35 (and zone-level D07/D11/D23)   | 115 wards referenced; D08 has numeric IDs, D24 has names only | **No official ward master present**                    |
| 2025–26 | AMC/CSMC election documents (not in `data/`) | 29 election wards, Ward No. `01`–`29`, 115 elected members    | Officially published; **no crosswalk to 2019 or 2011** |

These are **not interchangeable**. A 2019 ward number is not a 2011 ward number, and neither is a 2025–26 ward number. The current 2025–26 IDs are listed in §6 only because they are officially supported; they are **not mapped** to any dataset record.

## 1. What each source actually contains

| Source | Ward field                | Ward values                              | Zone field               | Usable as a ward key?                               |
| ------ | ------------------------- | ---------------------------------------- | ------------------------ | --------------------------------------------------- |
| D01    | `Ward No`                 | `NA`                                     | `NA`                     | No                                                  |
| D05    | `Ward No`                 | `NA`                                     | `All Zones`              | No                                                  |
| D06    | `Ward  No `               | `NA` (4/4)                               | `All Zones`              | No                                                  |
| D07    | `Ward No`                 | `NA` (9/9)                               | `A 1` … `I 8`            | No; zone only                                       |
| D08    | `Ward No.`                | Numeric `2`–`115` (32 unique) + `NA` (1) | `1`–`9` + locality names | **Partial**; numeric IDs without an official master |
| D11    | `Ward No`                 | `NA` (9/9)                               | `A`–`I`                  | No; zone only                                       |
| D23    | `Ward No.`                | `NA` (9/9)                               | `A-1` … `D-9`            | No; zone only                                       |
| D24    | **No ward-number column** | 115 names, 114 distinct                  | `NA` (115/115)           | **Names only**; duplicate unresolved                |
| D35    | `Ward No.`                | `All 115 Wards`                          | `All Zones A to I`       | No; count only                                      |
| D47    | None                      | None                                     | None                     | No                                                  |
| XLSX   | `Ward`                    | `0001`–`0099` for AMC                    | `Town/Village`, `Ward`   | **Historical 2011 only**                            |
| PDF    | None                      | None                                     | None                     | No                                                  |

**Do not assume that D08’s numeric IDs and D24’s 115 names are two views of the same 115 wards.** That is plausible, but not proven. There is no number in D24 and no official crosswalk in the dataset.

## 2. D08 numeric ward IDs and recorded ward names

D08 has 33 facility rows. Thirty-two have numeric ward IDs; one (`Masnatpur`) has `NA`. The table below reproduces the ward/zone fields exactly as recorded, with the facility name for traceability.

| CSV line | Zone No | Zone Name (verbatim)              | Ward Name (verbatim) | Ward No. | Facility Name       |
| -------: | ------: | --------------------------------- | -------------------- | -------: | ------------------- |
|        2 |       4 | `Harsul`                          | `Yadav nagar`        |        3 | `Cidco N-11`        |
|        3 |       3 | `Central naka LBT campus`         | `Kaiserncolony`      |       45 | `Kaiser Colony`     |
|        4 |       6 | `Beside Income tax office`        | `Ambikanagar`        |       82 | `Ambikanagar`       |
|        5 |       2 | `old Mondha`                      | `Aurangpura`         |       53 | `Aurangpura`        |
|        6 |       3 | `Central naka LBT campus`         | `Altamash colony`    |       61 | `Baijipura`         |
|        7 |       9 | `Krantichowk opp. Sinchan bhawan` | `Bansilalnagar`      |      104 | `Bansilalanagar`    |
|        8 |       1 | `AMC headoffice townhall `        | `Nandanvan Colony`   |       17 | `Bhavsingpura`      |
|        9 |       2 | `old Mondha`                      | `Bhawaninagar`       |       55 | `Bhawani nagar`     |
|       10 |       1 | `AMC headoffice townhall `        | `Bhimnagar`          |       13 | `Bhim nagar`        |
|       11 |       6 | `Beside Income tax office`        | `Chikalthana`        |       89 | `Chikalthana`       |
|       12 |       5 | `Beside Income tax office`        | `Ganesh nagar`       |       40 | `N-8`               |
|       13 |       1 | `AMC headoffice townhall `        | `Kotwalpura`         |       50 | `Garampani`         |
|       14 |       4 | `Harsul `                         | `Vishwas nagar`      |       11 | `Harsh nagar`       |
|       15 |       4 | `Harsul `                         | `Bhagatsingh nagar`  |        2 | `Harsul`            |
|       16 |       6 | `Beside Income tax office`        | `Vishranti nagar`    |       92 | `Jai bhawani nagar` |
|       17 |       7 | `Jawahar colony police station`   | `Jawahar colony`     |       77 | `Jawahar Colony`    |
|       18 |       3 | `Central naka LBT campus`         | `Shahbazaar`         |       24 | `Shahbazaar`        |
|       19 |       1 | `AMC headoffice townhall `        | `Buddilane`          |       21 | `Juna Bazaar`       |
|       20 |       9 | `Krantichowk opp. Sinchan bhawan` | `Ajab Nagar`         |       66 | `Dada Colony`       |
|       21 |       9 | `Krantichowk opp. Sinchan bhawan` | `Rama nagar`         |       73 | `Krantichowk`       |
|       22 |       6 | `Beside Income tax office`        | `Mukundwadi`         |       83 | `Mukundwadi`        |
|       23 |       8 | `Devlai `                         | `Kanchanwadi`        |      106 | `Nakshatrawadi`     |
|       24 |       5 | `Beside Income tax office`        | `Naregaon`           |       35 | `Naregaon`          |
|       25 |       3 | `Central naka LBT campus`         | `Nehrunagar`         |       26 | `Nehrunagar`        |
|       26 |       9 | `Krantichowk opp. Sinchan bhawan` | `Jyoti nagar`        |      100 | `Peer Bazaar`       |
|       27 |       6 | `Beside Income tax office`        | `Nyaynagar`          |       79 | `Pundlik Nagar`     |
|       28 |       8 | `Devlai `                         | `Mayurban colony`    |      110 | `Raj Nagar`         |
|       29 |       8 | `Devlai `                         | `Hamalwada`          |      108 | `Silk mill Colony`  |
|       30 |       7 | `Jawahar colony police station`   | `Shivneri colony`    |       95 | `Vijaynagar`        |
|       31 |       8 | `Devlai `                         | `Satara`             |      115 | `Satara`            |
|       32 |       2 | `old Mondha`                      | `Nawabpura`          |       46 | `Jinsi`             |
|       33 |       5 | `Beside Income tax office`        | `Misarwadi`          |       33 | `Misarwadi`         |
|       34 |       6 | `Beside Income tax office`        | _(blank)_            |     `NA` | `Masnatpur`         |

**Distinct numeric ward IDs (32):**

```text
2, 3, 11, 13, 17, 21, 24, 26, 33, 35, 40, 45, 46, 50, 53, 55,
61, 66, 73, 77, 79, 82, 83, 89, 92, 95, 100, 104, 106, 108, 110, 115
```

**Important:** these 32 IDs are not a complete 115-ward list. They are only the wards that contain one of the 33 D08 facilities. A missing number does not mean the ward does not exist.

**Zone label conflict:** Zone No `5` and Zone No `6` both have the name `Beside Income tax office`. Whether these are genuinely two zones sharing a landmark label, or a duplicate/typo, is unresolved.

## 3. D24 ward names (115 rows, 114 distinct)

D24 has no ward number. The following is the complete `Ward Name` column in file order. Line numbers are CSV lines, including the header at line 1.

```text
2   Harsul
3   Bhagatsingh nagar
4   Ekta nagar
5   Chetana nagar
6   Wankhede nagar
7   Yadav nagar
8   Mayurpark
9   Surewadi
10  Sudarshan nagar
11  Rojabagh
12  Harsh nagar
13  Begampura
14  Bheem nagar
15  Padegao
16  Mitmita
17  Bhavsingh pura
18  Nandanvan colony
19  Jaysinghpura
20  Aaref colony
21  Jaybheem nagar
22  Budhhilane
23  Lotakaranja
24  Cheli pura
25  Shahabazar
26  Ganesh colony
27  Nahru nagar
28  Shatabdi nagar
29  Swami vivekanand
30  Shrikurshna nagar
31  Pavan nagar
32  Shivneri
33  Ambedkar nagar
34  Aarti nagar
35  Misarwadi
36  Naregav
37  Brijwadi
38  Chaudhari colony
39  N1 CIDCO
40  Ayodhyanagar
41  Ganesh nagar
42  Rehemaniya colony
43  Kiradpura
44  Sharif colony
45  Roshan gate
46  Qaisar colony
47  Navabpura
48  Rajabazar
49  Gulmandi
50  Bhadakal gate
51  Garampani
52  Nageshwarwadi
53  Khadkeshwar
54  Aurangpura
55  Gandhinagar
56  Bhawani nagar
57  Sanjay nagar
58  Sanjay nagar
59  Bari colony
60  Bayjipura
61  Baijipura
62  Altamash
63  N6 cidco
64  Avishkar colony
65  Gulmohar colony
66  Surana nagar
67  Ajabnagar
68  Sillekhana
69  Samarth nagar
70  Samtanagar
71  Padampura
72  Krantinagar
73  Krantichowk
74  Ramanagar
75  Balaji nagar
76  Uttam nagar
77  Vishnu nagar
78  Jawahar colony
79  Vidyanagar
80  Nyay nagar
81  N3 N4
82  Thakenagar
83  Ambikanagar
84  Mukundwadi
85  Dnyaneshwar colony
86  Sanjaynagar
87  Ram nagar
88  Vithhal nagar
89  Kamgar colony
90  Chikalthana
91  Rajnagar
92  Jaybhavani nagar
93  Vishranti nagar
94  Pundliknagar
95  Gajanan nagar
96  Balkrushna
97  Garkheda area
98  Kabra nagar
99  Ulka nagari
100 Jayvishwabharti colony
101 Jyotinagar
102 Eknath nagar
103 Kabir nagar
104 Vedant nagar
105 Bansilal nagar
106 Rahul nagar
107 Kanchanwadi
108 Vitkheda
109 Silkmil colony
110 Devanagari
111 Mayurban colony
112 Pri.indiranagar
113 Shivajinagar
114 Bharat nagar
115 Devlai
116 Satara
```

**Name-level conflicts and variants:**

- `Sanjay nagar` appears twice (lines 57 and 58) with different pole values. There is no ward number to disambiguate.
- `Sanjaynagar` (line 86) is a separate spelling and may or may not be the same place.
- `Bayjipura` (line 60) and `Baijipura` (line 61) are adjacent but differently spelled.
- `Bheem nagar` (line 14) and D08’s `Bhimnagar` are spelling variants.
- `Shahabazar` (D24) and D08’s `Shahbazaar` are spelling variants.
- `Budhhilane` (D24) and D08’s `Buddilane` are spelling variants.
- `Nahru nagar` (D24) and D08’s `Nehrunagar` are spelling variants.
- `Naregav` (D24) and D08’s `Naregaon` are spelling variants.
- `Devlai` (D24) and D08 zone name `Devlai` are the same string, but one is a ward name and one is a zone name; this is not a ward match by itself.

## 4. 2011 Census AMC wards

The XLSX `EB-2719` sheet contains 232 `WARD` rows across all towns. **99** belong to `Aurangabad (M Corp.)` (town code `802765`) and sum to `1,175,116`, matching the town total exactly.

The 99 identifiers are:

```text
0001, 0002, 0003, 0004, 0005, 0006, 0007, 0008, 0009, 0010,
0011, 0012, 0013, 0014, 0015, 0016, 0017, 0018, 0019, 0020,
0021, 0022, 0023, 0024, 0025, 0026, 0027, 0028, 0029, 0030,
0031, 0032, 0033, 0034, 0035, 0036, 0037, 0038, 0039, 0040,
0041, 0042, 0043, 0044, 0045, 0046, 0047, 0048, 0049, 0050,
0051, 0052, 0053, 0054, 0055, 0056, 0057, 0058, 0059, 0060,
0061, 0062, 0063, 0064, 0065, 0066, 0067, 0068, 0069, 0070,
0071, 0072, 0073, 0074, 0075, 0076, 0077, 0078, 0079, 0080,
0081, 0082, 0083, 0084, 0085, 0086, 0087, 0088, 0089, 0090,
0091, 0092, 0093, 0094, 0095, 0096, 0097, 0098, 0099
```

The Census `Name` field is generic, e.g. `Aurangabad (M Corp.) WARD NO.-0001`. It does not supply locality names. These 99 wards are **2011 Census wards**, not the 2019 115 wards and not the 2025–26 29 wards.

## 5. 2019 zone labels across D07, D11, D23, and D08

The four zone-bearing sources use different label styles for what is consistently a 9-zone scheme:

| Letter / number | D07   | D11 | D23   | D08 Zone No | D08 Zone Name (verbatim)          |
| --------------- | ----- | --- | ----- | ----------: | --------------------------------- |
| A / 1           | `A 1` | `A` | `A-1` |           1 | `AMC headoffice townhall `        |
| B / 5           | `B 5` | `B` | `B-5` |           5 | `Beside Income tax office`        |
| C / 3           | `C 3` | `C` | `C-3` |           3 | `Central naka LBT campus`         |
| D / 9           | `D 9` | `D` | `D-9` |           9 | `Krantichowk opp. Sinchan bhawan` |
| E / 6           | `E 6` | `E` | `E-6` |           6 | `Beside Income tax office`        |
| F / 7           | `F 7` | `F` | `F-7` |           7 | `Jawahar colony police station`   |
| G / 2           | `G 2` | `G` | `G-2` |           2 | `old Mondha`                      |
| H / 4           | `H 4` | `H` | `H-4` |           4 | `Harsul `                         |
| I / 8           | `I 8` | `I` | `I-8` |           8 | `Devlai `                         |

**Status: PARTIAL.** The letter↔number pairing is consistent across D07 and D23, and D08 supplies numeric zone names. But no source defines the zone scheme, and D08 assigns the same name to Zones 5 and 6. Treat the table as a working key, not an official crosswalk.

## 6. Current 2025–26 official ward framework

The current framework is **not** the 2019 115-ward system and **not** the 2011 99-ward system.

| Field                  | Value                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authority              | Chhatrapati Sambhajinagar Municipal Corporation (CSMC) / State Election Commission, Maharashtra                                                         |
| Official page          | `https://chhsambhajinagarmc.org/corporation-election-2025-26`                                                                                           |
| Approved by            | Order dated **01/10/2025** from the Hon’ble State Election Commission (final ward composition)                                                          |
| Election wards         | **29** — Ward No. `01`–`29`                                                                                                                             |
| Elected members        | **115** (reported as 28 four-member wards + 1 three-member ward; verify the allocation in the Gazette)                                                  |
| Official ward document | `https://chhsambhajinagarmc.org/assets/300/2025/10/mediafiles/Annex-2A_English_.pdf` — “Annexure-2A: Extent of the Ward Boundaries and its description” |
| Marathi version        | `Annex-2_Marathi_.pdf` on the official election page                                                                                                    |
| Gazette                | `Gazette.pdf` linked from the official election page                                                                                                    |
| Status of IDs          | **Officially supported**: the Annex-2A lists `Ward No.-01` through `Ward No.-29`                                                                        |
| Mapping to 2019/2011   | **UNKNOWN / UNRESOLVED** — no official crosswalk                                                                                                        |

**Current ward IDs (officially supported):**

```text
01, 02, 03, 04, 05, 06, 07, 08, 09, 10,
11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
21, 22, 23, 24, 25, 26, 27, 28, 29
```

**Critical distinction:** the 2019 sources say “All 115 Wards”. The 2025–26 system has **29 wards electing 115 members**. The number 115 is not evidence that the two systems are the same. Do not map a 2019 ward number to a 2025 ward number because both happen to be ≤115 or because the city has 115 elected members.

The complete 2025–26 ward names, boundaries, and member allocation are in the official Annex-2A and Gazette. They are **not reproduced here** because the current task is reconciliation, not transcription, and because no official crosswalk to the datasets exists. If a future task requires the current names, read them from Annex-2A and record them with a `CSMC2025:` key.

## 7. Exact-name candidates between D08 and D24

There are **13 exact string matches** between D08’s `Ward Name` (32 non-blank names) and D24’s 114 distinct names. These are **candidates only**. An exact name does not prove the same ward, because D24 has no number and both sources may reuse locality names.

| Ward Name         | D08 Ward No. | D24 CSV line |
| ----------------- | -----------: | -----------: |
| Ambikanagar       |           82 |           83 |
| Aurangpura        |           53 |           54 |
| Bhagatsingh nagar |            2 |            3 |
| Chikalthana       |           89 |           90 |
| Ganesh nagar      |           40 |           41 |
| Jawahar colony    |           77 |           78 |
| Kanchanwadi       |          106 |          107 |
| Mayurban colony   |          110 |          111 |
| Misarwadi         |           33 |           35 |
| Mukundwadi        |           83 |           84 |
| Satara            |          115 |          116 |
| Vishranti nagar   |           92 |           93 |
| Yadav nagar       |            3 |            7 |

**Nineteen D08 ward names do not appear verbatim in D24:**

```text
Ajab Nagar, Altamash colony, Bansilalnagar, Bhawaninagar, Bhimnagar,
Buddilane, Hamalwada, Jyoti nagar, Kaiserncolony, Kotwalpura,
Nandanvan Colony, Naregaon, Nawabpura, Nehrunagar, Nyaynagar,
Rama nagar, Shahbazaar, Shivneri colony, Vishwas nagar
```

Several have spelling-variant counterparts in D24, but a variant is not a confirmed match.

## 8. Mapping status matrix

| From                        | To                            | Status                          | Reason                                                                                      |
| --------------------------- | ----------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------- |
| D08 `Ward No.`              | D08 `Ward Name`               | **Confirmed within row**        | Same row; 32 numeric pairs + 1 `NA`                                                         |
| D08 `Ward No.`              | D24 `Ward Name`               | **UNRESOLVED**                  | D24 has no number; only 13 exact-name candidates out of 32 D08 names                        |
| D24 `Ward Name`             | D08 `Ward No.`                | **UNRESOLVED**                  | Same as above; reverse direction has the same gap                                           |
| D08 / D24                   | 2019 official 115-ward master | **UNRESOLVED — master missing** | No official 2019 ward master in `data/`                                                     |
| D08 / D24                   | 2011 Census 99 wards          | **UNRESOLVED**                  | Different vintage; no crosswalk; numeric ranges overlap but do not correspond               |
| D08 / D24                   | 2025–26 CSMC 29 wards         | **UNRESOLVED**                  | Different construct; no official crosswalk                                                  |
| D07 / D11 / D23 zone labels | D08 Zone No                   | **PARTIAL**                     | Letter/number labels consistent across D07/D23; no official key; D08 Zones 5/6 share a name |
| D24 `Sanjay nagar` line 57  | D24 `Sanjay nagar` line 58    | **UNRESOLVED**                  | Same name, different values, no ward number                                                 |
| D08 `Masnatpur`             | Any ward                      | **UNRESOLVED**                  | `Ward Name` blank, `Ward No.` = `NA`                                                        |
| 2019 115 wards              | 2025–26 29 wards              | **UNRESOLVED**                  | Different constructs; no official crosswalk; “115” refers to different things               |

## 9. Rules for ward keys in any future staging layer

1. **Namespace every key by source and vintage.** Examples:
   - `D08:ward:82`
   - `D24:name:Sanjay nagar#1`
   - `D24:name:Sanjay nagar#2`
   - `CENSUS2011:ward:0082`
   - `CSMC2025:ward:01`
2. **Never use a bare numeric `ward_id` across sources.** A bare `82` is ambiguous.
3. **Store the source name verbatim** alongside the normalized key, including spelling and spacing.
4. **Record `vintage`, `source_file`, `source_column`, and `mapping_status`** on every ward record.
5. **Do not match by position.** D08 has 32 IDs and D24 has 115 names; row order is not a mapping.
6. **Do not fuzzy-match without review.** Spelling variants may be proposed, but must be reviewed and recorded as candidates.
7. **Do not carry 2019 numbers into 2025–26.** They are different systems.
8. **Do not use `All 115 Wards` as an ID.** It is a count string from D35.
9. **Do not split the duplicate `Sanjay nagar` rows by assumption.** Keep them separate until the official master resolves them.
10. **Do not assign `Masnatpur` to a ward** until AMC confirms it.

## 10. Unresolved register

| ID    | Question                                                              | Blocker                                          | Who can close it                   | Closure evidence                                            |
| ----- | --------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------- | ----------------------------------------------------------- |
| WR-01 | What is the official 2019 AMC 115-ward master (number ↔ name ↔ zone)? | Not in `data/`; not found on the portal          | AMC / Smart Cities Mission         | Official PDF/XLSX with 115 rows and ward numbers            |
| WR-02 | Which D24 name corresponds to each D08 number?                        | D24 has no number; only 13 exact-name candidates | AMC                                | Official crosswalk, or the 2019 master plus D24 source file |
| WR-03 | Are the two `Sanjay nagar` rows the same ward?                        | No ward number; different values                 | AMC                                | 2019 ward master / street-light register                    |
| WR-04 | Which ward contains `Masnatpur`?                                      | Blank ward name and `NA` number                  | AMC health department              | Facility register or geocoded address                       |
| WR-05 | Are D08 Zones 5 and 6 distinct?                                       | Both named `Beside Income tax office`            | AMC                                | Official zone map/key                                       |
| WR-06 | Are `A 1`, `A-1`, and `A` the same zone?                              | Labels differ; no key                            | AMC                                | Official zone/ward master                                   |
| WR-07 | How do 2011 Census 99 wards map to 2019 115 wards?                    | Different vintage; no crosswalk                  | Census/ORGI + AMC                  | Official delimitation/crosswalk                             |
| WR-08 | How do 2019 115 wards map to 2025–26 29 wards?                        | Different construct; no crosswalk                | CSMC / State Election Commission   | Gazette + official crosswalk                                |
| WR-09 | Are the 2025–26 ward names available in machine-readable form?        | Only PDFs/Gazette published                      | CSMC                               | Official CSV/XLSX or transcribed + reviewed Annex-2A        |
| WR-10 | What boundary geometry matches each vintage?                          | No shapefile/GeoJSON in `data/`                  | AMC GIS / licensed boundary source | Licensed boundary file with vintage metadata                |

## 11. What would close the gaps

1. **2019 AMC ward master** — 115 rows: ward number, ward name, zone number, zone name, boundary/geometry, source date. This is the single most important missing artifact.
2. **2019 zone master** — official A–I to 1–9 key, with zone names and boundaries.
3. **2025–26 CSMC election master** — 29 wards from Annex-2A/Gazette, with 115-member allocation and boundaries.
4. **2011 Census ward map** — 99 ward numbers with boundaries, if historical linkage is required.
5. **Official crosswalks** — 2011↔2019 and 2019↔2025–26, each approved by the data owner. Without them, no mapping is permitted.
6. **Facility register** — D08 facility addresses/coordinates and the correct ward for `Masnatpur`.
7. **Street-light register** — D24 row-level identity for the two `Sanjay nagar` entries.

Until items 1–5 are available, NoctOwl may store ward-level data only under namespaced source keys and must not present any cross-vintage ward mapping as fact.

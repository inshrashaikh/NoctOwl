import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as fs from "fs";
import * as path from "path";

export type CityRiskAssessmentStatus = "OK" | "INSUFFICIENT_DATA" | "PARTIAL";

export type ConfidenceLevel = "LOW" | "MEDIUM" | "HIGH" | "NOT_APPLICABLE";

export interface CityRiskSourceRef {
  sourceFile: string;
  usePolicy: string;
  notes?: string;
}

export interface CalculatedRisk {
  available: false;
  status: "INSUFFICIENT_DATA";
  score: null;
  level: null;
  reason: string;
}

export interface ContextualIndicator {
  id: string;
  domain: string;
  label: string;
  status: "CONTEXTUAL" | "EXCLUDED" | "UNAVAILABLE";
  value: string | number | null;
  unit?: string;
  sourceFile: string;
  sourceRows?: number[];
  usePolicy: string;
  confidence: ConfidenceLevel;
  explanation: string;
  limitations: string[];
}

export interface MissingInformationItem {
  id: string;
  description: string;
  impact: string;
  affectedDomains: string[];
}

export interface CityRiskAssessmentResponse {
  engine: {
    name: string;
    version: string;
    scope: "CSMC";
    methodology: "RULE_BASED_EXPLAINABLE_BASELINE";
  };
  requested: {
    lat?: number;
    lon?: number;
    scope: "city" | "location";
  };
  status: CityRiskAssessmentStatus;
  calculatedRisk: CalculatedRisk;
  contextualIndicators: ContextualIndicator[];
  missingInformation: MissingInformationItem[];
  dataConfidence: {
    overall: ConfidenceLevel;
    rationale: string;
    factors: Array<{ factor: string; level: ConfidenceLevel; detail: string }>;
  };
  explanation: string[];
  limitations: string[];
  sources: CityRiskSourceRef[];
  generatedAt: string;
}

interface CsvRow {
  [key: string]: string;
}

@Injectable()
export class CityRiskEngineService {
  private readonly logger = new Logger(CityRiskEngineService.name);
  private readonly dataDir: string;
  private cache: { loadedAt: number; rows: Map<string, CsvRow[]> } | null =
    null;
  private readonly cacheTtlMs = 5 * 60 * 1000;

  private static readonly PROCESSED_FILES = [
    "D01CityProfile_6.processed.csv",
    "D05-PublicAmenities_3.processed.csv",
    "D06-CommunityFacilities_5.processed.csv",
    "D07-CitizenFacilitationCenters_5.processed.csv",
    "D08-HealthInfrastructure_11.processed.csv",
    "D11-WaterandSanitation_10.processed.csv",
    "D23-Roads_4.processed.csv",
    "D24StreetLights_8.processed.csv",
    "D35-Intersections.processed.csv",
    "D47-Crimes_12.processed.csv",
    "DDW_PCA2719_2011_AMC_town.processed.csv",
    "DDW_PCA2719_2011_AMC_wards.processed.csv",
    "morth_road_accidents_2024_table6_2_aurangabad.processed.csv",
  ];

  constructor(private readonly configService: ConfigService) {
    this.dataDir = this.resolveDataDir();
    this.logger.log(`CityRiskEngineService dataDir=${this.dataDir}`);
  }

  assessCityScope(params?: {
    lat?: number;
    lon?: number;
  }): CityRiskAssessmentResponse {
    const hasLocation = params?.lat !== undefined || params?.lon !== undefined;
    const rowsByFile = this.loadProcessedData();

    if (hasLocation) {
      return this.buildLocationInsufficientResponse(
        params?.lat,
        params?.lon,
        rowsByFile,
      );
    }
    return this.buildCityAssessment(rowsByFile);
  }

  private buildLocationInsufficientResponse(
    lat: number | undefined,
    lon: number | undefined,
    rowsByFile: Map<string, CsvRow[]>,
  ): CityRiskAssessmentResponse {
    const base = this.buildCityAssessment(rowsByFile);
    return {
      ...base,
      requested: { lat, lon, scope: "location" },
      status: "INSUFFICIENT_DATA",
      calculatedRisk: {
        available: false,
        status: "INSUFFICIENT_DATA",
        score: null,
        level: null,
        reason:
          "Location-specific risk scoring is not supported: processed datasets contain no verified coordinates, boundaries, or geocoded features for spatial join.",
      },
      explanation: [
        "Location coordinates were provided, but the available processed CSMC datasets do not include verified coordinates or boundary geometry.",
        "Per reconciliation rules, no coordinates may be fabricated and no spatial scores may be generated without verified coordinates.",
        "The response includes city-scope contextual indicators only; they are not a location risk score.",
        ...base.explanation.filter(
          (e) => !e.toLowerCase().includes("location coordinates"),
        ),
      ],
      limitations: [
        "No location-specific calculated risk score is produced.",
        "Spatial joins, geofences, nearest-facility distance, and route-segment risk require verified coordinates/boundaries not present in processed data.",
        ...base.limitations,
      ],
      missingInformation: [
        {
          id: "verified_coordinates",
          description:
            "Verified latitude/longitude or boundary geometry for facilities, wards, zones, and road/streetlight assets.",
          impact:
            "Prevents any location-specific or spatial city-risk calculation.",
          affectedDomains: [
            "roads",
            "streetlights",
            "health",
            "amenities",
            "accidents",
            "crime",
          ],
        },
        ...base.missingInformation.filter(
          (m) => m.id !== "verified_coordinates",
        ),
      ],
    };
  }

  private buildCityAssessment(
    rowsByFile: Map<string, CsvRow[]>,
  ): CityRiskAssessmentResponse {
    const indicators: ContextualIndicator[] = [];
    const missing: MissingInformationItem[] = [];
    const limitations: string[] = [];
    const sources: CityRiskSourceRef[] = [];
    const explanation: string[] = [];

    const availableFiles = CityRiskEngineService.PROCESSED_FILES.filter((f) =>
      rowsByFile.has(f),
    );
    for (const f of availableFiles) {
      const rows = rowsByFile.get(f) ?? [];
      const policy = rows[0]?.use_policy ?? "UNKNOWN";
      sources.push({ sourceFile: f, usePolicy: policy });
    }

    explanation.push(
      "This is an explainable rule-based baseline for Chhatrapati Sambhajinagar (CSMC) using only existing processed datasets.",
      "No calculated spatial/location risk score is produced because verified coordinates and spatial joins are unavailable.",
      "Indicators below are contextual only where policy allows; excluded/unsafe fields are not used for calculation.",
    );

    // D08 - health facility inventory (facility-level, no coords)
    this.addHealthIndicators(rowsByFile, indicators, missing, limitations);
    // D23 - roads (zone aggregate total only)
    this.addRoadIndicators(rowsByFile, indicators, missing, limitations);
    // D24 - streetlights (indicative poles only)
    this.addStreetlightIndicators(rowsByFile, indicators, missing, limitations);
    // D05, D07, D11 - public amenities aggregates
    this.addAmenityIndicators(rowsByFile, indicators, missing, limitations);
    // MoRTH benchmark
    this.addAccidentBenchmark(rowsByFile, indicators, missing, limitations);
    // Explicit excluded datasets
    this.addExcludedIndicators(rowsByFile, indicators, limitations);

    // Global missing info
    missing.push(
      {
        id: "verified_coordinates",
        description:
          "Verified coordinates/boundaries for wards, zones, facilities, and infrastructure assets.",
        impact:
          "Blocks spatial scoring, nearest-facility, route risk, and ward-level risk maps.",
        affectedDomains: ["all"],
      },
      {
        id: "current_population",
        description:
          "Confirmed current CSMC population and ward-level denominators.",
        impact: "Blocks per-capita and density-normalized risk calculations.",
        affectedDomains: ["demographics", "health", "amenities", "crime"],
      },
      {
        id: "ward_crosswalk",
        description:
          "Official 2011/2019/2025-26 ward crosswalk and boundary geometry.",
        impact: "Blocks cross-vintage joins and ward-level aggregation.",
        affectedDomains: ["all"],
      },
      {
        id: "local_accident_locations",
        description:
          "Verified local accident point/segment data with coordinates and timestamps.",
        impact: "Blocks local accident hotspot/road-segment risk scoring.",
        affectedDomains: ["accidents", "roads"],
      },
    );

    limitations.push(
      "CSMC scope only; no other cities are assessed.",
      "Only existing processed datasets were used; no external downloads or requests.",
      "No raw/processed source datasets were modified.",
      "No coordinates were fabricated; no spatial scores were generated.",
      "Historical 2011 Census data is not used as current population.",
      "D47 crime data is excluded from trends/rates/scores due to changing crime-type coverage.",
      "D24 LED share, conventional share, poles-per-km, and adequacy are excluded due to data quality issues.",
      "D23 road-type shares, footpaths, and H-4 component calculations are excluded due to arithmetic anomalies.",
      "MoRTH Table 6.2 is a city-level benchmark, not local road-segment risk.",
    );

    const confidence = this.computeConfidence(indicators, rowsByFile);

    return {
      engine: {
        name: "NoctOwl City Risk Engine",
        version: "1.0.0-baseline",
        scope: "CSMC",
        methodology: "RULE_BASED_EXPLAINABLE_BASELINE",
      },
      requested: { scope: "city" },
      status: availableFiles.length > 0 ? "PARTIAL" : "INSUFFICIENT_DATA",
      calculatedRisk: {
        available: false,
        status: "INSUFFICIENT_DATA",
        score: null,
        level: null,
        reason:
          "No calculated city spatial risk score is produced. Available processed datasets lack verified coordinates/boundaries and contain excluded/aggregate-only fields; producing a numeric location/city risk score would be unsupported.",
      },
      contextualIndicators: indicators,
      missingInformation: this.dedupeMissing(missing),
      dataConfidence: confidence,
      explanation,
      limitations,
      sources,
      generatedAt: new Date().toISOString(),
    };
  }

  private addHealthIndicators(
    rowsByFile: Map<string, CsvRow[]>,
    indicators: ContextualIndicator[],
    missing: MissingInformationItem[],
    limitations: string[],
  ): void {
    const file = "D08-HealthInfrastructure_11.processed.csv";
    const rows = rowsByFile.get(file) ?? [];
    if (rows.length === 0) {
      missing.push({
        id: "d08_missing",
        description: "D08 health infrastructure processed data unavailable.",
        impact: "No health facility inventory context.",
        affectedDomains: ["health"],
      });
      return;
    }
    const hospitals = rows.filter((r) =>
      (r.type_hospital_nursing_home_lab || "")
        .toLowerCase()
        .includes("hospital"),
    ).length;
    const uphc = rows.filter((r) =>
      (r.type_hospital_nursing_home_lab || "").toLowerCase().includes("uphc"),
    ).length;
    const beds = rows.reduce(
      (s, r) => s + this.num(r.number_of_beds_in_facility_type),
      0,
    );
    const doctors = rows.reduce(
      (s, r) => s + this.num(r.number_of_doctors_physicians),
      0,
    );
    const nurses = rows.reduce((s, r) => s + this.num(r.number_of_nurses), 0);
    const unresolvedWard = rows.filter((r) =>
      (r.quality_flag || "").includes("ward_unresolved"),
    ).length;

    indicators.push({
      id: "health_facility_inventory",
      domain: "health",
      label: "Health facility inventory (contextual)",
      status: "CONTEXTUAL",
      value: rows.length,
      unit: "facilities",
      sourceFile: file,
      usePolicy: rows[0]?.use_policy ?? "USE_WITH_CAVEAT",
      confidence: "LOW",
      explanation: `Inventory contains ${rows.length} public facilities (${hospitals} hospitals, ${uphc} UPHC/health centers), ${beds} facility beds, ${doctors} doctors, ${nurses} nurses as published.`,
      limitations: [
        "No coordinates; cannot compute spatial coverage, catchment, or nearest-hospital distance.",
        unresolvedWard > 0
          ? `${unresolvedWard} facility has unresolved ward assignment (Masnatpur).`
          : "Ward assignments require official crosswalk verification.",
        "Midwife and ambulance counts are NA in source and excluded.",
        "Zone 5/6 name collision unresolved; zone joins excluded.",
      ],
    });
    limitations.push(
      "D08 health inventory is contextual only; no spatial health coverage score computed.",
    );
  }

  private addRoadIndicators(
    rowsByFile: Map<string, CsvRow[]>,
    indicators: ContextualIndicator[],
    missing: MissingInformationItem[],
    limitations: string[],
  ): void {
    const file = "D23-Roads_4.processed.csv";
    const rows = rowsByFile.get(file) ?? [];
    if (rows.length === 0) {
      missing.push({
        id: "d23_missing",
        description: "D23 roads processed data unavailable.",
        impact: "No road infrastructure context.",
        affectedDomains: ["roads"],
      });
      return;
    }
    const totalKm = rows.reduce(
      (s, r) => s + this.num(r.length_of_roads_in_km),
      0,
    );
    const h4 = rows.find((r) => r.zone_name === "H-4");
    indicators.push({
      id: "road_total_length",
      domain: "roads",
      label: "Published zone road length total (contextual)",
      status: "CONTEXTUAL",
      value: Number(totalKm.toFixed(2)),
      unit: "km",
      sourceFile: file,
      usePolicy: rows[0]?.use_policy ?? "USE_WITH_CAVEAT",
      confidence: "LOW",
      explanation: `Sum of published zone total road lengths is ${totalKm.toFixed(2)} km across ${rows.length} zones. H-4 component anomaly is flagged and excluded from component use.`,
      limitations: [
        "Zone-level aggregate only; no road geometry or segment data.",
        "Tar/concrete shares, footpath coverage, and H-4 component calculations excluded.",
        h4
          ? `H-4 published total=${h4.length_of_roads_in_km} km has component mismatch diff ${h4.road_component_diff_km} km.`
          : "H-4 anomaly status unknown.",
        "No routing or road-segment risk can be derived.",
      ],
    });
  }

  private addStreetlightIndicators(
    rowsByFile: Map<string, CsvRow[]>,
    indicators: ContextualIndicator[],
    missing: MissingInformationItem[],
    limitations: string[],
  ): void {
    const file = "D24StreetLights_8.processed.csv";
    const rows = rowsByFile.get(file) ?? [];
    if (rows.length === 0) {
      missing.push({
        id: "d24_missing",
        description: "D24 streetlights processed data unavailable.",
        impact: "No streetlight context.",
        affectedDomains: ["streetlights"],
      });
      return;
    }
    const totalPoles = rows.reduce(
      (s, r) => s + this.num(r.number_of_poles),
      0,
    );
    const dupNames = rows.filter((r) =>
      (r.quality_flag || "").includes("duplicate_ward_name_unresolved"),
    ).length;
    indicators.push({
      id: "streetlight_poles_indicative",
      domain: "streetlights",
      label: "Streetlight poles indicative total (contextual)",
      status: "CONTEXTUAL",
      value: totalPoles,
      unit: "poles",
      sourceFile: file,
      usePolicy: rows[0]?.use_policy ?? "USE_WITH_CAVEAT",
      confidence: "LOW",
      explanation: `Published ward-name rows report ${totalPoles} poles across ${rows.length} rows; ${dupNames} rows are part of unresolved duplicate ward-name entries.`,
      limitations: [
        "Indicative only; no ward-number master and duplicate Sanjay nagar unresolved.",
        "LED share, conventional share, poles-per-km, and adequacy excluded.",
        "No coordinates or lighting coverage geometry.",
      ],
    });
  }

  private addAmenityIndicators(
    rowsByFile: Map<string, CsvRow[]>,
    indicators: ContextualIndicator[],
    missing: MissingInformationItem[],
    limitations: string[],
  ): void {
    const d05 = rowsByFile.get("D05-PublicAmenities_3.processed.csv") ?? [];
    if (d05.length > 0) {
      const r = d05[0];
      indicators.push({
        id: "public_amenities_aggregate",
        domain: "amenities",
        label: "Public amenities aggregate (contextual, toilets excluded)",
        status: "CONTEXTUAL",
        value: null,
        sourceFile: "D05-PublicAmenities_3.processed.csv",
        usePolicy: r.use_policy ?? "USE_WITH_CAVEAT",
        confidence: "LOW",
        explanation: `City-level aggregate published: primary schools=${r.no_of_public_primary_schools}, secondary=${r.no_of_public_secondary_schools}, colleges=${r.no_of_graduation_colleges}, parks=${r.no_of_parks_and_gardens}, libraries=${r.no_of_libraries}.`,
        limitations: [
          "City-level aggregate only; no ward/zone join.",
          "Toilet counts excluded from coverage calculation due D05/D11 definition conflict.",
          "Portal size mismatch; local file may be derived extract.",
        ],
      });
    }

    const d07 =
      rowsByFile.get("D07-CitizenFacilitationCenters_5.processed.csv") ?? [];
    if (d07.length > 0) {
      const totalFootfall = d07.reduce(
        (s, r) => s + this.num(r.average_monthly_footfall),
        0,
      );
      indicators.push({
        id: "citizen_facilitation_zone_aggregate",
        domain: "amenities",
        label: "Citizen facilitation zone aggregates (contextual)",
        status: "CONTEXTUAL",
        value: d07.length,
        unit: "zone rows",
        sourceFile: "D07-CitizenFacilitationCenters_5.processed.csv",
        usePolicy: d07[0]?.use_policy ?? "USE_WITH_CAVEAT",
        confidence: "LOW",
        explanation: `9 zone aggregate rows with published average monthly footfall sum=${totalFootfall}.`,
        limitations: [
          "Zone aggregates only; not facility-level; no addresses or coordinates.",
          "Possible extract/portal size mismatch.",
        ],
      });
    }

    const d11 = rowsByFile.get("D11-WaterandSanitation_10.processed.csv") ?? [];
    if (d11.length > 0) {
      const hh = d11.reduce(
        (s, r) => s + this.num(r.total_number_of_households_hh),
        0,
      );
      indicators.push({
        id: "water_sanitation_zone_aggregate",
        domain: "amenities",
        label: "Water/sanitation zone aggregates (contextual)",
        status: "CONTEXTUAL",
        value: hh,
        unit: "households (published sum)",
        sourceFile: "D11-WaterandSanitation_10.processed.csv",
        usePolicy: d11[0]?.use_policy ?? "USE_WITH_CAVEAT",
        confidence: "LOW",
        explanation: `9 zone rows; published household sum=${hh}. Toilet counts retained as source-published but excluded from cross-source coverage calculation.`,
        limitations: [
          "Zone aggregate only.",
          "D05 vs D11 toilet definition conflict unresolved.",
          "Blank/NA toilet values preserved as NA.",
        ],
      });
    }
  }

  private addAccidentBenchmark(
    rowsByFile: Map<string, CsvRow[]>,
    indicators: ContextualIndicator[],
    missing: MissingInformationItem[],
    limitations: string[],
  ): void {
    const file = "morth_road_accidents_2024_table6_2_aurangabad.processed.csv";
    const rows = rowsByFile.get(file) ?? [];
    const aur = rows.find((r) => r.row_label === "Aurangabad");
    if (!aur) {
      missing.push({
        id: "morth_missing",
        description: "MoRTH Table 6.2 benchmark extract unavailable.",
        impact: "No external accident benchmark.",
        affectedDomains: ["accidents"],
      });
      return;
    }
    indicators.push({
      id: "morth_accident_benchmark",
      domain: "accidents",
      label: "MoRTH Table 6.2 accident benchmark (contextual)",
      status: "CONTEXTUAL",
      value: `2023=${aur.accidents_2023}, 2024=${aur.accidents_2024}`,
      unit: "accidents (city benchmark)",
      sourceFile: file,
      sourceRows: [2],
      usePolicy: aur.use_policy ?? "USE",
      confidence: "MEDIUM",
      explanation: `MoRTH Table 6.2 reports Aurangabad (historical name, same city) accidents 2023=${aur.accidents_2023}, 2024=${aur.accidents_2024}; killed 2023=${aur.killed_2023}, 2024=${aur.killed_2024}; injured 2023=${aur.injured_2023}, 2024=${aur.injured_2024}.`,
      limitations: [
        "City-level benchmark only; not local road-segment risk.",
        "No coordinates, no local hotspot data, no street-level attribution.",
        "Cannot be used as a spatial or route risk score.",
      ],
    });
  }

  private addExcludedIndicators(
    rowsByFile: Map<string, CsvRow[]>,
    indicators: ContextualIndicator[],
    limitations: string[],
  ): void {
    const excluded: Array<{
      file: string;
      domain: string;
      label: string;
      reason: string;
    }> = [
      {
        file: "D01CityProfile_6.processed.csv",
        domain: "demographics",
        label: "D01 population profile",
        reason:
          "Excluded from calculations: unit mismatch, gender sum mismatch, 2011 reference unresolved.",
      },
      {
        file: "D06-CommunityFacilities_5.processed.csv",
        domain: "amenities",
        label: "D06 community facilities",
        reason:
          "Excluded: aggregate extract with unconfirmed counts/capacity and portal size mismatch.",
      },
      {
        file: "D35-Intersections.processed.csv",
        domain: "roads",
        label: "D35 intersections",
        reason:
          "Excluded: identifier columns contain counts, not IDs; city context only.",
      },
      {
        file: "D47-Crimes_12.processed.csv",
        domain: "crime",
        label: "D47 crime totals",
        reason:
          "Excluded from trends/rates/scores: crime-type coverage changes by year (1-6..1-9).",
      },
    ];
    for (const e of excluded) {
      const rows = rowsByFile.get(e.file);
      indicators.push({
        id: `excluded_${e.file.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        domain: e.domain,
        label: e.label,
        status: "EXCLUDED",
        value: null,
        sourceFile: e.file,
        usePolicy: rows?.[0]?.use_policy ?? "EXCLUDE",
        confidence: "NOT_APPLICABLE",
        explanation: e.reason,
        limitations: [
          e.reason,
          "Dataset retained as processed copy for traceability only.",
        ],
      });
    }
  }

  private computeConfidence(
    indicators: ContextualIndicator[],
    rowsByFile: Map<string, CsvRow[]>,
  ): CityRiskAssessmentResponse["dataConfidence"] {
    const factors: Array<{
      factor: string;
      level: ConfidenceLevel;
      detail: string;
    }> = [
      {
        factor: "spatial_coverage",
        level: "NOT_APPLICABLE",
        detail:
          "No verified coordinates/boundaries in processed datasets; spatial scoring unavailable.",
      },
      {
        factor: "source_verification",
        level: "LOW",
        detail:
          "Several portal files have size mismatches; byte-identical portal downloads unavailable in audit.",
      },
      {
        factor: "temporal_alignment",
        level: "LOW",
        detail:
          "Sources span 2011 (Census), 2019 (AMC CSVs), 2023-2024 (MoRTH benchmark); not temporally aligned.",
      },
      {
        factor: "completeness",
        level: "LOW",
        detail: `${rowsByFile.size} processed files loaded; key fields excluded by reconciliation policy; no coordinates/ward crosswalk.`,
      },
    ];
    return {
      overall: "LOW",
      rationale:
        "Overall confidence is LOW for risk scoring. Data is useful only as contextual/baseline context; calculated spatial/city risk score is not supported.",
      factors,
    };
  }

  private dedupeMissing(
    items: MissingInformationItem[],
  ): MissingInformationItem[] {
    const seen = new Set<string>();
    return items.filter((i) => {
      if (seen.has(i.id)) return false;
      seen.add(i.id);
      return true;
    });
  }

  private num(v: string | undefined): number {
    if (v === undefined || v === null || v === "" || v === "NA") return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  private loadProcessedData(): Map<string, CsvRow[]> {
    const now = Date.now();
    if (this.cache && now - this.cache.loadedAt < this.cacheTtlMs) {
      return this.cache.rows;
    }
    const rows = new Map<string, CsvRow[]>();
    for (const file of CityRiskEngineService.PROCESSED_FILES) {
      const full = path.join(this.dataDir, file);
      if (!fs.existsSync(full)) {
        this.logger.warn(`Processed file missing: ${full}`);
        continue;
      }
      try {
        const content = fs.readFileSync(full, "utf8");
        rows.set(file, this.parseCsv(content));
      } catch (err) {
        this.logger.error(
          `Failed to read processed file ${full}: ${String(err)}`,
        );
      }
    }
    this.cache = { loadedAt: now, rows };
    return rows;
  }

  private resolveDataDir(): string {
    const envDir = this.configService.get<string>("CITY_RISK_DATA_DIR");
    const candidates = [
      envDir,
      path.resolve(process.cwd(), "data/processed/chhatrapati-sambhajinagar"),
      path.resolve(
        process.cwd(),
        "../../data/processed/chhatrapati-sambhajinagar",
      ),
      path.resolve(
        __dirname,
        "../../../../data/processed/chhatrapati-sambhajinagar",
      ),
      path.resolve(
        __dirname,
        "../../../../../data/processed/chhatrapati-sambhajinagar",
      ),
    ].filter((p): p is string => !!p);

    for (const c of candidates) {
      if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
        return c;
      }
    }
    // fallback to first non-env candidate
    return path.resolve(
      process.cwd(),
      "data/processed/chhatrapati-sambhajinagar",
    );
  }

  // Minimal RFC4180-ish CSV parser for simple processed files
  private parseCsv(content: string): CsvRow[] {
    const rows: string[][] = [];
    let cur = "";
    let row: string[] = [];
    let inQuotes = false;
    for (let i = 0; i < content.length; i++) {
      const ch = content[i];
      const next = content[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(cur);
          cur = "";
        } else if (ch === "\n") {
          row.push(cur);
          rows.push(row);
          row = [];
          cur = "";
        } else if (ch === "\r") {
          // ignore, handle \n
        } else {
          cur += ch;
        }
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur);
      rows.push(row);
    }
    if (rows.length === 0) return [];
    const headers = rows[0].map((h) => h.trim());
    const out: CsvRow[] = [];
    for (let r = 1; r < rows.length; r++) {
      const line = rows[r];
      if (line.length === 1 && line[0].trim() === "") continue;
      const obj: CsvRow = {};
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = line[c] !== undefined ? line[c] : "";
      }
      out.push(obj);
    }
    return out;
  }
}

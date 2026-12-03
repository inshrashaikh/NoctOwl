import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { CityRiskEngineService } from "./city-risk-engine.service";

describe("CityRiskEngineService", () => {
  const repoDataDir = path.resolve(
    __dirname,
    "../../../../data/processed/chhatrapati-sambhajinagar",
  );

  async function createService(
    dataDir: string,
  ): Promise<CityRiskEngineService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        CityRiskEngineService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) =>
              key === "CITY_RISK_DATA_DIR" ? dataDir : undefined,
            ),
          },
        },
      ],
    }).compile();
    return moduleRef.get(CityRiskEngineService);
  }

  it("returns a city-scope explainable assessment with contextual indicators and no calculated score", async () => {
    const service = await createService(repoDataDir);
    const result = service.assessCityScope();

    expect(result.engine.scope).toBe("CSMC");
    expect(result.engine.methodology).toBe("RULE_BASED_EXPLAINABLE_BASELINE");
    expect(result.requested).toEqual({ scope: "city" });
    expect(result.status).toBe("PARTIAL");
    expect(result.calculatedRisk).toEqual({
      available: false,
      status: "INSUFFICIENT_DATA",
      score: null,
      level: null,
      reason: expect.stringContaining("No calculated city spatial risk score"),
    });
    expect(result.contextualIndicators.length).toBeGreaterThan(0);
    expect(result.missingInformation.length).toBeGreaterThan(0);
    expect(result.dataConfidence.overall).toBe("LOW");
    expect(result.explanation.length).toBeGreaterThan(0);
    expect(result.limitations.length).toBeGreaterThan(0);
    expect(result.sources.length).toBeGreaterThan(0);
  });

  it("marks excluded datasets as EXCLUDED and does not calculate from them", async () => {
    const service = await createService(repoDataDir);
    const result = service.assessCityScope();
    const byId = Object.fromEntries(
      result.contextualIndicators.map((i) => [i.id, i]),
    );

    expect(byId["excluded_d01cityprofile_6_processed_csv"].status).toBe(
      "EXCLUDED",
    );
    expect(
      byId["excluded_d06_communityfacilities_5_processed_csv"].status,
    ).toBe("EXCLUDED");
    expect(byId["excluded_d35_intersections_processed_csv"].status).toBe(
      "EXCLUDED",
    );
    expect(byId["excluded_d47_crimes_12_processed_csv"].status).toBe(
      "EXCLUDED",
    );
    for (const id of Object.keys(byId).filter((k) =>
      k.startsWith("excluded_"),
    )) {
      expect(byId[id].value).toBeNull();
      expect(byId[id].confidence).toBe("NOT_APPLICABLE");
    }
  });

  it("returns INSUFFICIENT_DATA for location-specific requests (unsupported spatial scoring)", async () => {
    const service = await createService(repoDataDir);
    const result = service.assessCityScope({ lat: 19.8762, lon: 75.3433 });

    expect(result.requested).toEqual({
      lat: 19.8762,
      lon: 75.3433,
      scope: "location",
    });
    expect(result.status).toBe("INSUFFICIENT_DATA");
    expect(result.calculatedRisk.available).toBe(false);
    expect(result.calculatedRisk.status).toBe("INSUFFICIENT_DATA");
    expect(result.calculatedRisk.score).toBeNull();
    expect(result.calculatedRisk.reason).toMatch(/verified coordinates/i);
    expect(result.limitations.join(" ")).toMatch(
      /No location-specific calculated risk score/,
    );
    expect(
      result.missingInformation.some((m) => m.id === "verified_coordinates"),
    ).toBe(true);
  });

  it("handles missing processed data files gracefully", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "noctowl-city-risk-"));
    try {
      const service = await createService(tmp);
      const result = service.assessCityScope();

      expect(result.status).toBe("INSUFFICIENT_DATA");
      expect(result.sources).toHaveLength(0);
      expect(result.calculatedRisk.status).toBe("INSUFFICIENT_DATA");
      expect(result.dataConfidence.overall).toBe("LOW");
      expect(result.limitations.length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("includes explainability, confidence factors, and source traceability", async () => {
    const service = await createService(repoDataDir);
    const result = service.assessCityScope();

    expect(result.dataConfidence.factors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ factor: "spatial_coverage" }),
        expect.objectContaining({ factor: "source_verification" }),
        expect.objectContaining({ factor: "temporal_alignment" }),
        expect.objectContaining({ factor: "completeness" }),
      ]),
    );
    for (const indicator of result.contextualIndicators) {
      expect(indicator.sourceFile).toBeTruthy();
      expect(indicator.usePolicy).toBeTruthy();
      expect(indicator.explanation).toBeTruthy();
      expect(Array.isArray(indicator.limitations)).toBe(true);
    }
    expect(result.sources.every((s) => s.sourceFile.endsWith(".csv"))).toBe(
      true,
    );
  });

  it("does not compute excluded/unsupported metrics from D24, D23, D47, D01", async () => {
    const service = await createService(repoDataDir);
    const result = service.assessCityScope();
    const text = JSON.stringify(result).toLowerCase();

    expect(text).not.toContain("led_share");
    expect(text).not.toContain("crime_rate");
    expect(text).not.toContain("crime_trend");
    expect(text).not.toContain("per_capita");
    expect(text).not.toContain("poles_per_km_calculated");
    // D23 component shares excluded: should not expose tar/concrete share as indicator value
    expect(
      result.contextualIndicators.some((i) => i.id === "road_type_share"),
    ).toBe(false);
  });

  it("handles boundary coordinates at valid edges as unsupported spatial scoring", async () => {
    const service = await createService(repoDataDir);
    const result = service.assessCityScope({ lat: 90, lon: 180 });
    expect(result.status).toBe("INSUFFICIENT_DATA");
    expect(result.calculatedRisk.status).toBe("INSUFFICIENT_DATA");
    expect(result.requested).toEqual({ lat: 90, lon: 180, scope: "location" });
  });
});

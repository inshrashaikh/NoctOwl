import { BadRequestException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { validate } from "class-validator";
import { plainToInstance } from "class-transformer";
import { CityRiskController } from "./city-risk.controller";
import { CityRiskEngineService } from "./city-risk-engine.service";
import { CityRiskService } from "./city-risk.service";
import { CityRiskAssessmentQueryDto } from "./dto/city-risk-assessment-query.dto";

describe("CityRiskController", () => {
  let controller: CityRiskController;
  let engine: { assessCityScope: jest.Mock };

  beforeEach(async () => {
    engine = { assessCityScope: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [CityRiskController],
      providers: [
        {
          provide: CityRiskService,
          useValue: { lookupByCoordinates: jest.fn() },
        },
        { provide: CityRiskEngineService, useValue: engine },
      ],
    }).compile();
    controller = moduleRef.get(CityRiskController);
  });

  it("returns city-scope assessment when no coordinates provided", () => {
    engine.assessCityScope.mockReturnValue({ status: "PARTIAL" });
    const result = controller.getCityAssessment({});
    expect(engine.assessCityScope).toHaveBeenCalledWith({
      lat: undefined,
      lon: undefined,
    });
    expect(result).toEqual({ status: "PARTIAL" });
  });

  it("returns INSUFFICIENT_DATA assessment for valid location coordinates", () => {
    engine.assessCityScope.mockReturnValue({ status: "INSUFFICIENT_DATA" });
    const result = controller.getCityAssessment({ lat: 19.8762, lon: 75.3433 });
    expect(engine.assessCityScope).toHaveBeenCalledWith({
      lat: 19.8762,
      lon: 75.3433,
    });
    expect(result.status).toBe("INSUFFICIENT_DATA");
  });

  it("rejects when only lat is provided", () => {
    expect(() => controller.getCityAssessment({ lat: 19.8 } as any)).toThrow(
      BadRequestException,
    );
  });

  it("rejects when only lon is provided", () => {
    expect(() => controller.getCityAssessment({ lon: 75.3 } as any)).toThrow(
      BadRequestException,
    );
  });

  it("DTO rejects invalid latitude/longitude values", async () => {
    const invalid = plainToInstance(CityRiskAssessmentQueryDto, {
      lat: "999",
      lon: "-999",
    });
    const errors = await validate(invalid);
    expect(errors.length).toBeGreaterThan(0);
  });

  it("DTO accepts valid edge coordinates", async () => {
    const valid = plainToInstance(CityRiskAssessmentQueryDto, {
      lat: "90",
      lon: "-180",
    });
    const errors = await validate(valid);
    expect(errors).toHaveLength(0);
  });
});

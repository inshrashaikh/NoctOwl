import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import {
  CityRiskEngineService,
  CityRiskAssessmentResponse,
} from "./city-risk-engine.service";
import { CityRiskService, RiskZoneLookupResponse } from "./city-risk.service";
import { CityRiskAssessmentQueryDto } from "./dto/city-risk-assessment-query.dto";
import { LookupRiskZoneQueryDto } from "./dto/lookup-risk-zone-query.dto";

@ApiTags("City Risk")
@ApiBearerAuth()
@Controller("risk")
@UseGuards(JwtAuthGuard)
export class CityRiskController {
  constructor(
    private readonly cityRiskService: CityRiskService,
    private readonly cityRiskEngineService: CityRiskEngineService,
  ) {}

  @Get("zones/lookup")
  @ApiOperation({
    summary: "Look up city and locality risk zone by coordinates",
  })
  @ApiResponse({ status: 200, description: "Spatial risk lookup result" })
  lookupZone(
    @Query() query: LookupRiskZoneQueryDto,
  ): Promise<RiskZoneLookupResponse> {
    return this.cityRiskService.lookupByCoordinates(query);
  }

  @Get("city-assessment")
  @ApiOperation({
    summary:
      "Get explainable CSMC city risk baseline assessment from processed datasets",
  })
  @ApiResponse({
    status: 200,
    description:
      "Explainable city risk assessment. Location queries return INSUFFICIENT_DATA when spatial evidence is unavailable.",
  })
  getCityAssessment(
    @Query() query: CityRiskAssessmentQueryDto,
  ): CityRiskAssessmentResponse {
    const hasLat = query.lat !== undefined;
    const hasLon = query.lon !== undefined;
    if (hasLat !== hasLon) {
      throw new BadRequestException(
        "Both lat and lon must be provided together for location assessment",
      );
    }
    return this.cityRiskEngineService.assessCityScope({
      lat: query.lat,
      lon: query.lon,
    });
  }
}

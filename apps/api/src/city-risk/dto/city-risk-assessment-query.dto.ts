import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsLatitude, IsLongitude, IsOptional } from "class-validator";

export class CityRiskAssessmentQueryDto {
  @ApiPropertyOptional({
    description:
      "Latitude for location-specific assessment. If provided, lon is required. Location scoring returns INSUFFICIENT_DATA because processed datasets lack verified coordinates.",
    example: 19.8762,
  })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional({
    description:
      "Longitude for location-specific assessment. If provided, lat is required.",
    example: 75.3433,
  })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lon?: number;
}

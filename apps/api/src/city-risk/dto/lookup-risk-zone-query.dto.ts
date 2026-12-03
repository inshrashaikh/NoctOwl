import { RiskCategory, RiskDayType, RiskTimeBucket } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsLatitude, IsLongitude, IsOptional } from 'class-validator';

export class LookupRiskZoneQueryDto {
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @Type(() => Number)
  @IsLongitude()
  lon!: number;

  @IsOptional()
  @IsEnum(RiskCategory)
  category?: RiskCategory;

  @IsOptional()
  @IsEnum(RiskTimeBucket)
  timeBucket?: RiskTimeBucket;

  @IsOptional()
  @IsEnum(RiskDayType)
  dayType?: RiskDayType;
}

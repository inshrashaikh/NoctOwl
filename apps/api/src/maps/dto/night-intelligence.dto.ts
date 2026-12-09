import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  FacilityCategory,
  ReportCategory,
  ReportModerationStatus,
  ReportSeverity,
} from '@prisma/client';
import type {
  ActivityLevelFilter,
  IntelligenceLayerKey,
  TimeOfDayFilter,
  TimePresetFilter,
  WorkforceContextFilter,
} from '../night-intelligence.types';

const TIME_PRESETS: TimePresetFilter[] = [
  'LIVE',
  'LAST_24H',
  'LAST_7D',
  'LAST_30D',
  'CUSTOM',
];
const TIME_OF_DAY_VALUES: TimeOfDayFilter[] = [
  'EVENING',
  'LATE_NIGHT',
  'EARLY_MORNING',
];
const ACTIVITY_LEVEL_VALUES: ActivityLevelFilter[] = [
  'HIGH',
  'MEDIUM',
  'LOW',
  'CROWDED',
  'ISOLATED',
];
const WORKFORCE_VALUES: WorkforceContextFilter[] = [
  'DRIVER',
  'DELIVERY_PARTNER',
  'HEALTHCARE',
  'SECURITY_GUARD',
  'NIGHT_SHIFT_WORKER',
];
const LAYER_VALUES: IntelligenceLayerKey[] = [
  'NIGHT_ACTIVITY_HEATMAP',
  'INCIDENT_HEATMAP',
  'LIGHTING_COVERAGE',
  'SAFE_HAVEN_POINTS',
  'EMERGENCY_FACILITIES',
  'ROAD_HAZARD_MARKERS',
  'PUBLIC_TRANSPORT_POINTS',
  'COMMUNITY_REPORTS',
];

function toStringArray({ value }: { value: unknown }): string[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const cleaned = raw.map((item) => String(item).trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

function toOptionalBoolean({ value }: { value: unknown }): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export class QueryIntelligenceLayersDto {
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lon?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(250)
  @Max(15000)
  radiusMeters?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  minLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  maxLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  minLon?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  maxLon?: number;

  @IsOptional()
  @IsIn(TIME_PRESETS)
  timePreset?: TimePresetFilter;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsIn(TIME_OF_DAY_VALUES, { each: true })
  timeOfDay?: TimeOfDayFilter[];

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsIn(ACTIVITY_LEVEL_VALUES, { each: true })
  activityLevels?: ActivityLevelFilter[];

  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  openNowOnly?: boolean;

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(ReportCategory, { each: true })
  incidentCategories?: ReportCategory[];

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(FacilityCategory, { each: true })
  infrastructureCategories?: FacilityCategory[];

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsIn(WORKFORCE_VALUES, { each: true })
  workforceContexts?: WorkforceContextFilter[];

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsIn(LAYER_VALUES, { each: true })
  layers?: IntelligenceLayerKey[];
}

export class QuerySafeHavensDto {
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @Type(() => Number)
  @IsLongitude()
  lon!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(250)
  @Max(15000)
  radiusMeters?: number;

  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  openNowOnly?: boolean;

  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(FacilityCategory, { each: true })
  categories?: FacilityCategory[];
}

export class SearchMapDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  q!: string;

  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lon?: number;
}

export class CreateCommunityReportDto {
  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;

  @IsEnum(ReportCategory)
  category!: ReportCategory;

  @IsOptional()
  @IsEnum(ReportSeverity)
  severity?: ReportSeverity;

  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(400000)
  imageUrl?: string;

  @IsBoolean()
  consentGranted!: boolean;

  @IsOptional()
  @IsDateString()
  occurredAt?: string;
}

export class ModerateReportDto {
  @IsEnum(ReportModerationStatus)
  status!: ReportModerationStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  moderationNotes?: string;
}

export class FlagReportDto {
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  reason!: string;
}

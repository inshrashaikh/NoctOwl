import { ApiPropertyOptional } from '@nestjs/swagger';
import { AppRoleCode, Gender, Profession, ShiftType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class OccupationProfileInputDto {
  @ApiPropertyOptional({ enum: AppRoleCode, example: AppRoleCode.NURSE })
  @IsEnum(AppRoleCode)
  roleCode: AppRoleCode;

  @ApiPropertyOptional({ example: 'MGM Medical College & Hospital' })
  @IsOptional()
  @IsString()
  workplaceName?: string;

  @ApiPropertyOptional({ example: 'Hospital' })
  @IsOptional()
  @IsString()
  workplaceType?: string;

  @ApiPropertyOptional({ example: 'CIDCO N-6, Chhatrapati Sambhajinagar' })
  @IsOptional()
  @IsString()
  workLocation?: string;

  @ApiPropertyOptional({ enum: ShiftType, example: ShiftType.NIGHT })
  @IsOptional()
  @IsEnum(ShiftType)
  shiftType?: ShiftType;

  @ApiPropertyOptional({ example: 'Swiggy' })
  @IsOptional()
  @IsString()
  deliveryPlatform?: string;

  @ApiPropertyOptional({ example: 'Two-wheeler Parcel' })
  @IsOptional()
  @IsString()
  workCategory?: string;

  @ApiPropertyOptional({ example: 'Auto Rickshaw' })
  @IsOptional()
  @IsString()
  driverCategory?: string;

  @ApiPropertyOptional({ example: '3-Wheeler' })
  @IsOptional()
  @IsString()
  vehicleType?: string;

  @ApiPropertyOptional({ example: 'Dr. BAMU' })
  @IsOptional()
  @IsString()
  institution?: string;

  @ApiPropertyOptional({ example: 'Evening library commute' })
  @IsOptional()
  @IsString()
  travelPurpose?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  preferences?: Record<string, unknown>;
}

export class RoutePreferencesDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  preferWellLit?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  preferPublicRoads?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  avoidIsolated?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  womenFocusedSafety?: boolean;
}

export class ConsentInputDto {
  @ApiPropertyOptional({ example: 'TERMS' })
  @IsString()
  consentType: string;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  granted: boolean;

  @ApiPropertyOptional({ example: '1.0' })
  @IsOptional()
  @IsString()
  version?: string;
}

export class OnboardingDto {
  @ApiPropertyOptional({ example: 'Aarti Kulkarni' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ enum: Profession, example: Profession.WOMEN_SAFETY })
  @IsOptional()
  @IsEnum(Profession)
  profession?: Profession;

  @ApiPropertyOptional({ enum: Gender, example: Gender.PREFER_NOT_TO_SAY })
  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @ApiPropertyOptional({ example: 19.8762 })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  homeLat?: number;

  @ApiPropertyOptional({ example: 75.3433 })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  homeLon?: number;

  @ApiPropertyOptional({ example: 'ROLE_SELECTION' })
  @IsOptional()
  @IsString()
  onboardingStep?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  complete?: boolean;

  @ApiPropertyOptional({
    enum: AppRoleCode,
    isArray: true,
    example: [AppRoleCode.NURSE, AppRoleCode.GENERAL_COMMUTER],
  })
  @IsOptional()
  @IsArray()
  @IsEnum(AppRoleCode, { each: true })
  roles?: AppRoleCode[];

  @ApiPropertyOptional({ enum: AppRoleCode, example: AppRoleCode.NURSE })
  @IsOptional()
  @IsEnum(AppRoleCode)
  activeRoleCode?: AppRoleCode;

  @ApiPropertyOptional({ type: [OccupationProfileInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OccupationProfileInputDto)
  occupationProfiles?: OccupationProfileInputDto[];

  @ApiPropertyOptional({ type: RoutePreferencesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RoutePreferencesDto)
  routePreferences?: RoutePreferencesDto;

  @ApiPropertyOptional({ type: [ConsentInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConsentInputDto)
  consents?: ConsentInputDto[];
}

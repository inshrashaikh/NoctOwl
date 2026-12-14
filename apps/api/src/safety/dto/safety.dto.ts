import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DriverSensitivityMode,
  EmergencyEventSource,
  VehicleCategory,
} from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpsertDriverSafetyProfileDto {
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ enum: VehicleCategory })
  @IsEnum(VehicleCategory)
  vehicleCategory!: VehicleCategory;

  @ApiProperty()
  @IsBoolean()
  accidentDetectionConsent!: boolean;

  @ApiProperty()
  @IsBoolean()
  emergencyLocationConsent!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  routeDeviationConsent?: boolean;

  @ApiPropertyOptional({ minimum: 10, maximum: 60, default: 25 })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(60)
  confirmationCountdownSec?: number;

  @ApiPropertyOptional({ enum: DriverSensitivityMode })
  @IsOptional()
  @IsEnum(DriverSensitivityMode)
  sensitivityMode?: DriverSensitivityMode;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  primaryGuardianContactId?: string;
}

export class CreatePairingCodeDto {
  @ApiPropertyOptional({ example: 'Mom / Primary Guardian' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  guardianLabel?: string;

  @ApiPropertyOptional({ minimum: 5, maximum: 30, default: 10 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(30)
  ttlMinutes?: number;
}

export class ClaimPairingCodeDto {
  @ApiProperty({ example: 'NX7K-4P2M' })
  @IsString()
  @MinLength(6)
  @MaxLength(200)
  code!: string;

  @ApiPropertyOptional({ example: 'Mother' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relationship?: string;

  @ApiPropertyOptional({ example: 'Amina Khan' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  guardianLabel?: string;
}

export class StartLocationSharingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tripId?: string;

  @ApiPropertyOptional({ minimum: 15, maximum: 480, default: 180 })
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(480)
  durationMinutes?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsUUID('4', { each: true })
  guardianContactIds?: string[];
}

export class StopLocationSharingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tripId?: string;
}

export class UpdateSharingPreferenceDto {
  @ApiProperty()
  @IsBoolean()
  autoShareTrips!: boolean;
}

export class RespondPairingRequestDto {
  @ApiProperty()
  @IsBoolean()
  approve!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relationship?: string;
}

export class ReportEmergencyEventDto {
  @ApiProperty({ enum: EmergencyEventSource })
  @IsEnum(EmergencyEventSource)
  source!: EmergencyEventSource;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tripId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  clientId?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 1 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidenceScore?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  sensorSummary?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lon?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracyMeters?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  locationCapturedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  immediate?: boolean;

  @ApiPropertyOptional({ minimum: 10, maximum: 90 })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(90)
  countdownSeconds?: number;
}

export class ConfirmSafeEmergencyDto {
  @ApiPropertyOptional({ example: 'IM_OK' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class EscalateEmergencyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lon?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracyMeters?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reason?: string;
}

export class ResolveEmergencyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(240)
  note?: string;
}

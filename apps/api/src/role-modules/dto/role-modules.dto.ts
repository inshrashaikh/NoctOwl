import {
  ConfidentialIncidentCategory,
  ConfidentialIncidentStatus,
  DriverFatigueAction,
  EscortRequestType,
  EvidenceAttachmentType,
  ReportSeverity,
  TransitLegMode,
  TransitLegStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

// ---------- DRIVER: Driver Shift Guardian ----------

export class StartDriverShiftDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vehicleLabel?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(16)
  plannedShiftHours?: number;
}

export class DriverFatigueCheckInDto {
  @IsOptional()
  @IsUUID()
  sessionId?: string;

  @IsEnum(DriverFatigueAction)
  action!: DriverFatigueAction;

  @IsInt()
  @Min(1)
  @Max(5)
  fatigueScore!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  symptoms?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  clientId?: string;
}

export class EvaluatePickupDropDto {
  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;
}

export class TriggerRoadsideRescueDto {
  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  issueSummary!: string;

  @IsBoolean()
  consentGranted!: boolean;

  @IsOptional()
  @IsBoolean()
  notifyGuardians?: boolean;

  @IsOptional()
  @IsEnum(ReportSeverity)
  severity?: ReportSeverity;
}

// ---------- HEALTHCARE: Staff Safety (Silent SOS, Escorts & Buddy, Confidential Reports) ----------

export class CreateBuddyRequestDto {
  @IsOptional()
  @IsEnum(EscortRequestType)
  requestType?: EscortRequestType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  workplaceName?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  originLabel!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  destinationLabel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  meetupNote?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  departureWindowMinutes?: number;
}

export class RespondBuddyRequestDto {
  @IsIn(['ASSIGN', 'ACKNOWLEDGE', 'ACCEPT', 'START', 'COMPLETE', 'CANCEL'])
  action!: 'ASSIGN' | 'ACKNOWLEDGE' | 'ACCEPT' | 'START' | 'COMPLETE' | 'CANCEL';
}

export class TriggerWorkplaceDuressDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  workplaceName?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  locationLabel!: string;

  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lon?: number;

  @IsOptional()
  @IsBoolean()
  silentMode?: boolean;

  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(600)
  ackTimeoutSeconds?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  clientId?: string;
}

export class UpdateDuressLocationDto {
  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;
}

export class RespondDuressAlertDto {
  @IsIn(['ACKNOWLEDGE', 'RESOLVE', 'FALSE_ALARM'])
  action!: 'ACKNOWLEDGE' | 'RESOLVE' | 'FALSE_ALARM';

  @IsOptional()
  @IsString()
  @MaxLength(240)
  resolutionNote?: string;
}

export class StartHealthcareBuddySessionDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  workplaceName?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  shiftLabel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  buddyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  buddyContactPhone?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(180)
  checkInIntervalMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  graceMinutes?: number;
}

export class HealthcareBuddyCheckInDto {
  @IsUUID()
  sessionId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  clientId?: string;
}

export class IncidentAttachmentInputDto {
  @IsEnum(EvidenceAttachmentType)
  attachmentType!: EvidenceAttachmentType;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  label!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(300)
  referenceValue!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  sha256Checksum?: string;
}

export class CreateConfidentialIncidentDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  workplaceName?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  locationArea!: string;

  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lon?: number;

  @IsEnum(ConfidentialIncidentCategory)
  category!: ConfidentialIncidentCategory;

  @IsOptional()
  @IsEnum(ReportSeverity)
  severity?: ReportSeverity;

  @IsString()
  @MinLength(10)
  @MaxLength(1200)
  description!: string;

  @IsOptional()
  @IsBoolean()
  isAnonymous?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => IncidentAttachmentInputDto)
  attachments?: IncidentAttachmentInputDto[];
}

export class EscalateConfidentialIncidentDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  escalatedToTarget?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  note?: string;
}

export class UpdateConfidentialIncidentDto {
  @IsEnum(ConfidentialIncidentStatus)
  status!: ConfidentialIncidentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  escalatedToTarget?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  resolutionNote?: string;
}

// ---------- COMMON BASE: Multi-Modal Journey Chain & Safe Waiting ----------

export class CommuterLegInputDto {
  @IsEnum(TransitLegMode)
  mode!: TransitLegMode;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fromLabel!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  toLabel!: string;

  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lon?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  notes?: string;
}

export class CreateCommuterJourneyDto {
  @IsOptional()
  @IsUUID()
  linkedTripId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  originLabel!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  destinationLabel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  rendezvousPoint?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  expectedArrivalMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(60)
  checkInGraceMinutes?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => CommuterLegInputDto)
  legs!: CommuterLegInputDto[];
}

export class UpdateCommuterLegDto {
  @IsEnum(TransitLegStatus)
  status!: TransitLegStatus;
}

export class QuerySafeWaitingDto {
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @Type(() => Number)
  @IsLongitude()
  lon!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(200)
  @Max(5000)
  radiusMeters?: number;
}

export class ConfirmCommuterArrivalDto {
  @IsIn(['ARRIVED', 'ASSISTANCE_REQUESTED'])
  outcome!: 'ARRIVED' | 'ASSISTANCE_REQUESTED';

  @IsOptional()
  @IsString()
  @MaxLength(240)
  assistanceNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  clientConfirmId?: string;
}

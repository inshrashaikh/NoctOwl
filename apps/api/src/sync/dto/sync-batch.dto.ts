import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsString,
  ValidateNested,
} from 'class-validator';

export enum SyncActionType {
  LOCATION = 'LOCATION',
  TRIP_STATUS = 'TRIP_STATUS',
  GEOFENCE_CHECK = 'GEOFENCE_CHECK',
  EMERGENCY = 'EMERGENCY',
  HARSH_EVENT = 'HARSH_EVENT',
  COMMUNITY_REPORT = 'COMMUNITY_REPORT',
  DRIVER_FATIGUE_CHECKIN = 'DRIVER_FATIGUE_CHECKIN',
  COMMUTER_ARRIVAL_CONFIRM = 'COMMUTER_ARRIVAL_CONFIRM',
  HEALTHCARE_SILENT_SOS = 'HEALTHCARE_SILENT_SOS',
  HEALTHCARE_BUDDY_CHECKIN = 'HEALTHCARE_BUDDY_CHECKIN',
}

export class SyncActionDto {
  @IsString()
  @IsNotEmpty()
  clientId!: string;

  @IsEnum(SyncActionType)
  type!: SyncActionType;

  @IsObject()
  payload!: Record<string, unknown>;

  @IsDateString()
  occurredAt!: string;
}

export class SyncBatchDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SyncActionDto)
  actions!: SyncActionDto[];
}

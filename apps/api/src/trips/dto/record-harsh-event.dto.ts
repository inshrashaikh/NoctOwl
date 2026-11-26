import {
  IsDateString,
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsOptional,
} from 'class-validator';
import { HarshEventType } from '@prisma/client';

export class RecordHarshEventDto {
  @IsEnum(HarshEventType)
  type!: HarshEventType;

  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;

  @IsOptional()
  @IsDateString()
  timestamp?: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AppRoleCode } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class SwitchActiveRoleDto {
  @ApiProperty({ enum: AppRoleCode, example: AppRoleCode.GENERAL_COMMUTER })
  @IsEnum(AppRoleCode)
  roleCode: AppRoleCode;
}

export class RespondGuardianInviteDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  accept: boolean;
}

export class ShareTripDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  guardianContactId: string;

  @ApiPropertyOptional({ example: 180 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(1440)
  expiresInMinutes?: number;
}

export class RegisterDeviceDto {
  @ApiProperty({ example: 'android' })
  @IsString()
  platform: string;

  @ApiPropertyOptional({ example: 'realme P1 Speed 5G' })
  @IsOptional()
  @IsString()
  deviceName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  pushToken?: string;
}

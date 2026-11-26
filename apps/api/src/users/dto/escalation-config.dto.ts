import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

export class EscalationConfigDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  push?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  sms?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  call?: boolean;

  @ApiPropertyOptional({ example: 120, description: 'Delay in seconds before SMS' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3600)
  smsDelay?: number;

  @ApiPropertyOptional({ example: 300, description: 'Delay in seconds before Call' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(7200)
  callDelay?: number;
}

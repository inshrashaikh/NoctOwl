import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Gender, Profession } from '@prisma/client';
import { IsEnum, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class OnboardingDto {
  @ApiProperty({ enum: Profession, example: Profession.WOMEN_SAFETY })
  @IsEnum(Profession)
  profession: Profession;

  @ApiProperty({ enum: Gender, example: Gender.FEMALE })
  @IsEnum(Gender)
  gender: Gender;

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
}

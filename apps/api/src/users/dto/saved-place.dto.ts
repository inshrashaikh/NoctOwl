import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SavedPlaceCategory } from '@prisma/client';
import {
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateSavedPlaceDto {
  @ApiProperty({ example: 'Hostel Gate' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  label!: string;

  @ApiPropertyOptional({ enum: SavedPlaceCategory, example: SavedPlaceCategory.CAMPUS })
  @IsOptional()
  @IsEnum(SavedPlaceCategory)
  category?: SavedPlaceCategory;

  @ApiProperty({ example: 'Dr. BAMU Campus, Chhatrapati Sambhajinagar' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  address!: string;

  @ApiProperty({ example: 19.9005 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: 75.3106 })
  @IsLongitude()
  lon!: number;
}

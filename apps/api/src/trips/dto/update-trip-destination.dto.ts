import { IsLatitude, IsLongitude } from 'class-validator';

export class UpdateTripDestinationDto {
  @IsLatitude()
  endLat!: number;

  @IsLongitude()
  endLon!: number;
}

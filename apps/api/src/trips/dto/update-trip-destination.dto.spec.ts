import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateTripDestinationDto } from './update-trip-destination.dto';

describe('UpdateTripDestinationDto', () => {
  it('accepts valid latitude and longitude', async () => {
    const dto = plainToInstance(UpdateTripDestinationDto, {
      endLat: 17.385,
      endLon: 78.4867,
    });

    expect(await validate(dto)).toEqual([]);
  });

  it('rejects out-of-range coordinates', async () => {
    const dto = plainToInstance(UpdateTripDestinationDto, {
      endLat: 95,
      endLon: -200,
    });

    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['endLat', 'endLon']),
    );
  });

  it('rejects missing coordinates', async () => {
    const dto = plainToInstance(UpdateTripDestinationDto, {});

    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['endLat', 'endLon']),
    );
  });
});

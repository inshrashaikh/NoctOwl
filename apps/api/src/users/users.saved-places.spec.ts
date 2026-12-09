import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SavedPlaceCategory } from '@prisma/client';
import { UsersService } from './users.service';

describe('UsersService Saved Places', () => {
  it('lists, creates, enforces limit/ownership, and deletes saved places', async () => {
    const prismaMock = {
      savedPlace: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'sp-1', label: 'Hostel', category: SavedPlaceCategory.CAMPUS },
        ]),
        count: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(20),
        create: jest.fn().mockResolvedValue({
          id: 'sp-2',
          userId: 'u-1',
          label: 'Hospital Gate',
          category: SavedPlaceCategory.HOSPITAL,
          address: 'MGM Hospital, CIDCO',
          lat: 19.8794,
          lon: 75.3665,
        }),
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ id: 'sp-2', userId: 'other-user' })
          .mockResolvedValueOnce({ id: 'sp-2', userId: 'u-1' }),
        delete: jest.fn().mockResolvedValue({ id: 'sp-2' }),
      },
    };

    const service = new UsersService(prismaMock as never);
    const list = await service.listSavedPlaces('u-1');
    expect(list).toHaveLength(1);

    const created = await service.createSavedPlace('u-1', {
      label: 'Hospital Gate',
      category: SavedPlaceCategory.HOSPITAL,
      address: 'MGM Hospital, CIDCO',
      lat: 19.8794,
      lon: 75.3665,
    });
    expect(created.id).toBe('sp-2');

    await expect(
      service.createSavedPlace('u-1', {
        label: 'Overflow',
        address: 'Somewhere',
        lat: 19.87,
        lon: 75.34,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(service.deleteSavedPlace('u-1', 'sp-2')).rejects.toThrow(
      ForbiddenException,
    );

    const deleted = await service.deleteSavedPlace('u-1', 'sp-2');
    expect(deleted).toEqual({ deleted: true, id: 'sp-2' });
  });
});

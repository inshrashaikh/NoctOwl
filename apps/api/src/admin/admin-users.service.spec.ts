import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService', () => {
  let service: AdminUsersService;
  let redis: { del: jest.Mock };
  let gateway: { terminateUserSockets: jest.Mock };
  let prisma: {
    user: {
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    redis = { del: jest.fn() };
    gateway = { terminateUserSockets: jest.fn() };
    prisma = {
      user: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AdminUsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: TrackingGateway, useValue: gateway },
      ],
    }).compile();

    service = moduleRef.get(AdminUsersService);
  });

  it('lists paginated users with search and role filter', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'u1', role: Role.USER }]);
    prisma.user.count.mockResolvedValue(25);

    const res = await service.listUsers({
      page: 2,
      limit: 10,
      search: '9112',
      role: Role.USER,
      sortOrder: 'asc',
    });

    expect(res).toEqual({
      items: [{ id: 'u1', role: Role.USER }],
      total: 25,
      page: 2,
      limit: 10,
      totalPages: 3,
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 10,
        take: 10,
        orderBy: { createdAt: 'asc' },
      }),
    );
    const resDefault = await service.listUsers({});
    expect(resDefault.page).toBe(1);
    expect(resDefault.limit).toBe(20);
  });

  it('returns user detail or throws NotFoundException if missing', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(service.getUserDetail('missing')).rejects.toThrow(
      NotFoundException,
    );

    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u1',
      contacts: [],
      trips: [],
    });
    expect((await service.getUserDetail('u1')).id).toBe('u1');
  });

  it('bumps tokenVersion and disconnects sockets when a role changes', async () => {
    await expect(
      service.updateUserRole('admin-1', 'admin-1', Role.USER),
    ).rejects.toThrow(BadRequestException);
    expect(gateway.terminateUserSockets).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.updateUserRole('admin-1', 'u-missing', Role.ADMIN),
    ).rejects.toThrow(NotFoundException);
    expect(gateway.terminateUserSockets).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1' });
    prisma.user.update.mockResolvedValue({ id: 'u1', role: Role.ADMIN });

    const updated = await service.updateUserRole('admin-1', 'u1', Role.ADMIN);
    expect(updated.role).toBe(Role.ADMIN);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1' },
        data: { role: Role.ADMIN, tokenVersion: { increment: 1 } },
      }),
    );
    expect(gateway.terminateUserSockets).toHaveBeenCalledWith('u1', {
      status: 401,
      reason: 'Session invalidated by role change',
    });
  });

  it('prevents self-deactivation and revokes tokens when deactivating another user', async () => {
    await expect(service.deactivateUser('admin-1', 'admin-1')).rejects.toThrow(
      BadRequestException,
    );
    expect(redis.del).not.toHaveBeenCalled();
    expect(gateway.terminateUserSockets).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.deactivateUser('admin-1', 'u-missing'),
    ).rejects.toThrow(NotFoundException);
    expect(redis.del).not.toHaveBeenCalled();
    expect(gateway.terminateUserSockets).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1' });
    prisma.user.update.mockResolvedValue({ id: 'u1', active: false });

    const deactivated = await service.deactivateUser('admin-1', 'u1');
    expect(deactivated.active).toBe(false);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1' },
        data: { active: false, tokenVersion: { increment: 1 } },
      }),
    );
    expect(redis.del).toHaveBeenCalledWith('refresh:u1');
    expect(gateway.terminateUserSockets).toHaveBeenCalledTimes(1);
    expect(gateway.terminateUserSockets).toHaveBeenCalledWith('u1', {
      status: 401,
      reason: 'User account is deactivated',
    });
  });

  it('reactivates an existing user or throws NotFoundException when missing', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    await expect(service.activateUser('admin-1', 'u-missing')).rejects.toThrow(
      NotFoundException,
    );

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1' });
    prisma.user.update.mockResolvedValueOnce({ id: 'u1', active: true });

    const activated = await service.activateUser('admin-1', 'u1');
    expect(activated.active).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1' },
        data: { active: true },
      }),
    );
  });
});

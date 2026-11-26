import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    emergencyContact: {
      count: jest.Mock;
      create: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    guardianContact: {
      count: jest.Mock;
      create: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      emergencyContact: {
        count: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      guardianContact: {
        count: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = moduleRef.get(UsersService);
  });

  describe('getProfile', () => {
    it('returns the user and profile when found', async () => {
      const user = {
        id: 'user-1',
        phone: '+911234567890',
        name: 'Asha',
        email: 'asha@noctowl.app',
        role: Role.USER,
        profile: { id: 'prof-1', avatarUrl: null, settings: null },
      };
      prisma.user.findUnique.mockResolvedValue(user);

      const result = await service.getProfile('user-1');
      expect(result).toEqual(user);
    });

    it('throws NotFoundException when user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getProfile('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updateProfile', () => {
    it('updates user and upserts profile fields', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
      prisma.user.update.mockResolvedValue({
        id: 'user-1',
        name: 'Asha R',
        email: 'asha@noctowl.app',
        profile: {
          avatarUrl: 'https://cdn.noctowl.app/a.png',
          settings: { darkMode: true },
        },
      });

      const result = await service.updateProfile('user-1', {
        name: 'Asha R',
        email: 'asha@noctowl.app',
        avatarUrl: 'https://cdn.noctowl.app/a.png',
        settings: { darkMode: true },
      });

      expect(result.name).toBe('Asha R');
      expect(prisma.user.update).toHaveBeenCalledTimes(1);
    });

    it('updates only user fields when no profile fields are provided', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
      prisma.user.update.mockResolvedValue({ id: 'user-1', name: 'Only Name' });

      await service.updateProfile('user-1', { name: 'Only Name' });

      const callArg = prisma.user.update.mock.calls[0][0] as {
        data: Record<string, unknown>;
      };
      expect(callArg.data.profile).toBeUndefined();
      expect(callArg.data.name).toBe('Only Name');
    });

    it('updates only profile fields when user fields are omitted', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
      prisma.user.update.mockResolvedValue({
        id: 'user-1',
        profile: { avatarUrl: 'https://cdn.noctowl.app/b.png' },
      });

      await service.updateProfile('user-1', {
        avatarUrl: 'https://cdn.noctowl.app/b.png',
      });

      const callArg = prisma.user.update.mock.calls[0][0] as {
        data: Record<string, unknown>;
      };
      expect(callArg.data.name).toBeUndefined();
      expect(callArg.data.email).toBeUndefined();
      expect(callArg.data.profile).toBeDefined();
    });
  });

  describe('createContact', () => {
    it('creates a contact when under the 5-contact limit', async () => {
      prisma.emergencyContact.count.mockResolvedValue(4);
      prisma.emergencyContact.create.mockResolvedValue({
        id: 'contact-5',
        userId: 'user-1',
        name: 'Mom',
        phone: '+919999999999',
        relation: 'family',
        priority: 1,
      });

      const result = await service.createContact('user-1', {
        name: 'Mom',
        phone: '+919999999999',
        relation: 'family',
      });

      expect(result.id).toBe('contact-5');
      expect(prisma.emergencyContact.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          name: 'Mom',
          phone: '+919999999999',
          relation: 'family',
          priority: 1,
        },
      });
    });

    it('throws BadRequestException when user already has 5 contacts', async () => {
      prisma.emergencyContact.count.mockResolvedValue(5);

      await expect(
        service.createContact('user-1', {
          name: 'Extra',
          phone: '+918888888888',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.emergencyContact.create).not.toHaveBeenCalled();
    });
  });

  describe('listContacts', () => {
    it('lists contacts ordered by priority ascending', async () => {
      const contacts = [
        { id: 'c1', priority: 1 },
        { id: 'c2', priority: 2 },
      ];
      prisma.emergencyContact.findMany.mockResolvedValue(contacts);

      const result = await service.listContacts('user-1');

      expect(result).toEqual(contacts);
      expect(prisma.emergencyContact.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      });
    });
  });

  describe('updateContact & deleteContact ownership', () => {
    it('throws NotFoundException when contact does not exist', async () => {
      prisma.emergencyContact.findUnique.mockResolvedValue(null);

      await expect(
        service.updateContact('user-1', 'c-missing', { name: 'New' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when updating another user contact', async () => {
      prisma.emergencyContact.findUnique.mockResolvedValue({
        id: 'c1',
        userId: 'user-other',
      });

      await expect(
        service.updateContact('user-1', 'c1', { name: 'Hacked' }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.emergencyContact.update).not.toHaveBeenCalled();
    });

    it('updates contact when owned by user', async () => {
      prisma.emergencyContact.findUnique.mockResolvedValue({
        id: 'c1',
        userId: 'user-1',
      });
      prisma.emergencyContact.update.mockResolvedValue({
        id: 'c1',
        userId: 'user-1',
        name: 'Updated',
        priority: 2,
      });

      const result = await service.updateContact('user-1', 'c1', {
        name: 'Updated',
        phone: '+919111111111',
        relation: 'friend',
        priority: 2,
      });

      expect(result.name).toBe('Updated');
      expect(result.priority).toBe(2);
    });

    it('updates contact with empty partial payload', async () => {
      prisma.emergencyContact.findUnique.mockResolvedValue({
        id: 'c1',
        userId: 'user-1',
      });
      prisma.emergencyContact.update.mockResolvedValue({ id: 'c1' });

      await service.updateContact('user-1', 'c1', {});
      expect(prisma.emergencyContact.update).toHaveBeenCalledWith({
        where: { id: 'c1' },
        data: {},
      });
    });

    it('throws ForbiddenException when deleting another user contact', async () => {
      prisma.emergencyContact.findUnique.mockResolvedValue({
        id: 'c1',
        userId: 'user-other',
      });

      await expect(service.deleteContact('user-1', 'c1')).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.emergencyContact.delete).not.toHaveBeenCalled();
    });

    it('deletes contact when owned by user', async () => {
      prisma.emergencyContact.findUnique.mockResolvedValue({
        id: 'c1',
        userId: 'user-1',
      });
      prisma.emergencyContact.delete.mockResolvedValue({ id: 'c1' });

      const result = await service.deleteContact('user-1', 'c1');
      expect(result).toEqual({ id: 'c1' });
    });
  });

  describe('updateOnboarding', () => {
    it('updates profession, gender, and home location', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
      prisma.user.update.mockResolvedValue({
        id: 'user-1',
        profession: 'WOMEN_SAFETY',
        gender: 'FEMALE',
        homeLat: 19.8762,
        homeLon: 75.3433,
      });

      const res = await service.updateOnboarding('user-1', {
        profession: 'WOMEN_SAFETY' as any,
        gender: 'FEMALE' as any,
        homeLat: 19.8762,
        homeLon: 75.3433,
      });

      expect(res.profession).toBe('WOMEN_SAFETY');
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({
            profession: 'WOMEN_SAFETY',
            gender: 'FEMALE',
            homeLat: 19.8762,
            homeLon: 75.3433,
          }),
        }),
      );
    });
  });

  describe('Guardians', () => {
    it('creates a guardian when under limit of 3', async () => {
      prisma.guardianContact.count.mockResolvedValue(1);
      prisma.guardianContact.findUnique.mockResolvedValue(null);
      prisma.guardianContact.create.mockResolvedValue({
        id: 'g-1',
        name: 'Papa',
        phone: '+919876543210',
        priority: 2,
      });

      const res = await service.createGuardian('user-1', {
        name: 'Papa',
        phone: '+919876543210',
      });

      expect(res.id).toBe('g-1');
      expect(prisma.guardianContact.create).toHaveBeenCalled();
    });

    it('rejects adding more than 3 guardians', async () => {
      prisma.guardianContact.count.mockResolvedValue(3);

      await expect(
        service.createGuardian('user-1', {
          name: 'Fourth',
          phone: '+919876543210',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects adding duplicate guardian phone for user', async () => {
      prisma.guardianContact.count.mockResolvedValue(1);
      prisma.guardianContact.findUnique.mockResolvedValue({ id: 'existing' });

      await expect(
        service.createGuardian('user-1', {
          name: 'Duplicate',
          phone: '+919876543210',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('lists guardians ordered by priority', async () => {
      prisma.guardianContact.findMany.mockResolvedValue([
        { id: 'g-1', priority: 1 },
      ]);

      const res = await service.listGuardians('user-1');
      expect(res).toHaveLength(1);
      expect(prisma.guardianContact.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      });
    });

    it('deletes guardian owned by user', async () => {
      prisma.guardianContact.findUnique.mockResolvedValue({
        id: 'g-1',
        userId: 'user-1',
      });
      prisma.guardianContact.delete.mockResolvedValue({ id: 'g-1' });

      const res = await service.deleteGuardian('user-1', 'g-1');
      expect(res).toEqual({ id: 'g-1' });
    });

    it('throws ForbiddenException when deleting another user guardian', async () => {
      prisma.guardianContact.findUnique.mockResolvedValue({
        id: 'g-1',
        userId: 'other',
      });

      await expect(service.deleteGuardian('user-1', 'g-1')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('updateEscalationConfig', () => {
    it('updates escalation configuration', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        escalationConfig: { push: true, sms: false, call: false },
      });
      prisma.user.update.mockResolvedValue({
        id: 'user-1',
        escalationConfig: {
          push: true,
          sms: true,
          call: true,
          smsDelay: 60,
          callDelay: 180,
        },
      });

      const res = await service.updateEscalationConfig('user-1', {
        sms: true,
        call: true,
        smsDelay: 60,
        callDelay: 180,
      });

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: {
            escalationConfig: {
              push: true,
              sms: true,
              call: true,
              smsDelay: 60,
              callDelay: 180,
            },
          },
        }),
      );
    });
  });
});

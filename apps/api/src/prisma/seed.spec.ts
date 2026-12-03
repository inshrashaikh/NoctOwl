import { User } from '@prisma/client';

type SeedPrisma = {
  user: {
    findUnique: (args: {
      where: { phone: string };
    }) => Promise<Pick<User, 'id'> | null>;
    upsert: (args: {
      where: { phone: string };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }) => Promise<User>;
  };
};

type SeedModule = {
  readSeedOptions: (
    env?: NodeJS.ProcessEnv,
    argv?: string[],
  ) => { phone: string; name?: string };
  seedAdminUser: (
    prisma: SeedPrisma,
    options: { phone: string; name?: string },
  ) => Promise<{ user: User; created: boolean }>;
};

// The seed runner is intentionally plain CommonJS so `prisma db seed` needs no
// extra TypeScript loader.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const seedModule = require('../../prisma/seed.js') as SeedModule;

describe('prisma seed', () => {
  describe('readSeedOptions', () => {
    it('requires an admin phone', () => {
      expect(() => seedModule.readSeedOptions({}, [])).toThrow(
        'ADMIN_PHONE or --phone=... is required',
      );
    });

    it('reads and normalizes the admin phone from env and CLI name', () => {
      expect(
        seedModule.readSeedOptions({ ADMIN_PHONE: '+91 12345-67890' }, [
          '--name=Night Admin',
        ]),
      ).toEqual({
        phone: '+911234567890',
        name: 'Night Admin',
      });
    });
  });

  describe('seedAdminUser', () => {
    const adminUser = { id: 'admin-1' } as User;

    it('creates an active admin without touching tokenVersion', async () => {
      const findUnique = jest.fn().mockResolvedValue(null);
      const upsert = jest.fn().mockResolvedValue(adminUser);
      const prisma = {
        user: { findUnique, upsert },
      } as unknown as SeedPrisma;

      const result = await seedModule.seedAdminUser(prisma, {
        phone: '+911234567890',
        name: 'Night Admin',
      });

      expect(findUnique).toHaveBeenCalledWith({
        where: { phone: '+911234567890' },
      });
      expect(upsert).toHaveBeenCalledWith({
        where: { phone: '+911234567890' },
        create: {
          phone: '+911234567890',
          role: 'ADMIN',
          active: true,
          name: 'Night Admin',
        },
        update: {
          role: 'ADMIN',
          active: true,
          name: 'Night Admin',
        },
      });
      expect(JSON.stringify(upsert.mock.calls[0][0])).not.toContain(
        'tokenVersion',
      );
      expect(result).toEqual({ user: adminUser, created: true });
    });

    it('updates an existing admin without a name override', async () => {
      const findUnique = jest.fn().mockResolvedValue(adminUser);
      const upsert = jest.fn().mockResolvedValue(adminUser);
      const prisma = {
        user: { findUnique, upsert },
      } as unknown as SeedPrisma;

      const result = await seedModule.seedAdminUser(prisma, {
        phone: '+911234567890',
      });

      expect(upsert).toHaveBeenCalledWith({
        where: { phone: '+911234567890' },
        create: {
          phone: '+911234567890',
          role: 'ADMIN',
          active: true,
        },
        update: {
          role: 'ADMIN',
          active: true,
        },
      });
      expect(result).toEqual({ user: adminUser, created: false });
    });
  });
});

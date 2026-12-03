const { existsSync } = require('node:fs');
const path = require('node:path');
const { PrismaClient, PrismaPg, Pool } = {
  ...require('@prisma/client'),
  ...require('@prisma/adapter-pg'),
  ...require('pg'),
};

const ROOT_ENV_PATH = path.resolve(__dirname, '../../../.env');

function loadRootEnv() {
  if (process.env.DATABASE_URL) {
    return;
  }
  if (existsSync(ROOT_ENV_PATH) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(ROOT_ENV_PATH);
  }
}

function readArg(args, name) {
  const prefix = `--${name}=`;
  const arg = args.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : undefined;
}

function normalizePhone(value) {
  return String(value ?? '')
    .trim()
    .replace(/[\s()-]/g, '');
}

function readSeedOptions(env = process.env, argv = process.argv.slice(2)) {
  const rawPhone =
    readArg(argv, 'phone') ?? env.SEED_ADMIN_PHONE ?? env.ADMIN_PHONE ?? '';
  const phone = normalizePhone(rawPhone);

  if (!phone) {
    throw new Error('ADMIN_PHONE or --phone=... is required');
  }
  if (!/^\+?[1-9]\d{6,14}$/.test(phone)) {
    throw new Error('Admin phone must be a valid E.164-like number');
  }

  const name = readArg(argv, 'name') ?? env.SEED_ADMIN_NAME ?? undefined;
  const trimmedName = typeof name === 'string' ? name.trim() : '';

  return {
    phone,
    ...(trimmedName ? { name: trimmedName } : {}),
  };
}

async function seedAdminUser(prisma, options) {
  const { phone, name } = readSeedOptions(
    { ADMIN_PHONE: options.phone, SEED_ADMIN_NAME: options.name },
    [],
  );
  const existing = await prisma.user.findUnique({ where: { phone } });

  const data = {
    role: 'ADMIN',
    active: true,
    ...(name ? { name } : {}),
  };

  const user = await prisma.user.upsert({
    where: { phone },
    create: {
      phone,
      ...data,
    },
    update: data,
  });

  return { user, created: !existing };
}

async function main() {
  loadRootEnv();
  const options = readSeedOptions();
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('DATABASE_URL is required to seed an admin user');
  }

  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const { created } = await seedAdminUser(prisma, options);
    console.log(`Admin seed ${created ? 'created' : 'updated'} one user`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Admin seed failed: ${message}`);
    process.exit(1);
  });
}

module.exports = {
  loadRootEnv,
  main,
  readSeedOptions,
  seedAdminUser,
};

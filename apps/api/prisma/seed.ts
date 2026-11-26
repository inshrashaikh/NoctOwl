import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const connectionString =
  process.env['DATABASE_URL'] ||
  'postgresql://noctowl:changeme@localhost:5432/noctowl?schema=public';
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

interface RiskSegmentSeed {
  name: string;
  geometry: {
    type: string;
    coordinates: number[][] | number[];
  };
  riskLevel: number;
  nightRisk: boolean;
  accidentCount: number;
  lighting: string;
}

interface BlackSpotSeed {
  name: string;
  highway: string;
  riskLevel: number;
  nightRisk: boolean;
  accidentCount?: number;
  coordinates?: [number, number];
}

const HIGHWAY_FALLBACK_COORDINATES: Record<string, [number, number]> = {
  'NH-52': [75.3433, 19.8762],
  'SH-65': [74.9, 19.89],
  'SH-178': [75.48, 20.33],
  'NH-752': [75.36, 19.68],
  'NH-752F': [75.12, 19.81],
  'NH-753F': [75.55, 20.18],
  'NH-752H': [74.7, 19.94],
  'NH-752I': [75.08, 19.855],
};

function resolveSeedPath(): string | null {
  const candidate1 = path.resolve(
    process.cwd(),
    '../../infrastructure/seed/aurangabad-risk-segments.json',
  );
  if (fs.existsSync(candidate1)) return candidate1;

  const candidate2 = path.resolve(
    process.cwd(),
    'infrastructure/seed/aurangabad-risk-segments.json',
  );
  if (fs.existsSync(candidate2)) return candidate2;

  const candidate3 = path.resolve(
    __dirname,
    '../../../infrastructure/seed/aurangabad-risk-segments.json',
  );
  if (fs.existsSync(candidate3)) return candidate3;

  return null;
}

function resolveBlackSpotsPath(): string | null {
  const candidate1 = path.resolve(
    process.cwd(),
    '../../infrastructure/seed/aurangabad-black-spots.json',
  );
  if (fs.existsSync(candidate1)) return candidate1;

  const candidate2 = path.resolve(
    process.cwd(),
    'infrastructure/seed/aurangabad-black-spots.json',
  );
  if (fs.existsSync(candidate2)) return candidate2;

  const candidate3 = path.resolve(
    __dirname,
    '../../../infrastructure/seed/aurangabad-black-spots.json',
  );
  if (fs.existsSync(candidate3)) return candidate3;

  return null;
}

async function geocodeSpot(
  name: string,
  highway: string,
  fallbackCoords: [number, number],
): Promise<[number, number]> {
  try {
    const query = encodeURIComponent(
      `${name}, ${highway}, Chhatrapati Sambhajinagar, Maharashtra, India`,
    );
    const url = `https://nominatim.openstreetmap.org/search?q=${query}&format=json&limit=1`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'NoctOwl-Seeder/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (res.ok) {
      const data = (await res.json()) as Array<{ lat: string; lon: string }>;
      if (data && data[0]) {
        return [parseFloat(data[0].lon), parseFloat(data[0].lat)];
      }
    }
  } catch {
    // Fallback if offline or timeout
  }
  console.warn(
    `Geocoding resolved via fallback for ${name} (${highway}): [${fallbackCoords.join(', ')}]`,
  );
  return fallbackCoords;
}

async function main() {
  // 1. Seed base segments from json if available
  const seedPath = resolveSeedPath();
  if (seedPath && fs.existsSync(seedPath)) {
    console.log(`Loading legacy seed data from ${seedPath}...`);
    const rawData = fs.readFileSync(seedPath, 'utf-8');
    const segments: RiskSegmentSeed[] = JSON.parse(rawData);
    console.log(`Seeding ${segments.length} base risk segments...`);
    for (const seg of segments) {
      const existing = await prisma.aurangabadRiskSegment.findFirst({
        where: { name: seg.name },
      });
      if (existing) {
        await prisma.aurangabadRiskSegment.update({
          where: { id: existing.id },
          data: {
            geometry: seg.geometry,
            riskLevel: seg.riskLevel,
            nightRisk: seg.nightRisk,
            accidentCount: seg.accidentCount,
            lighting: seg.lighting,
          },
        });
      } else {
        await prisma.aurangabadRiskSegment.create({
          data: {
            name: seg.name,
            geometry: seg.geometry,
            riskLevel: seg.riskLevel,
            nightRisk: seg.nightRisk,
            accidentCount: seg.accidentCount,
            lighting: seg.lighting,
          },
        });
      }
    }
  }

  // 2. Seed Lokmat Times 32+ confirmed black spots
  const blackSpotsPath = resolveBlackSpotsPath();
  let blackSpots: BlackSpotSeed[] = [];
  if (blackSpotsPath && fs.existsSync(blackSpotsPath)) {
    const rawSpots = fs.readFileSync(blackSpotsPath, 'utf-8');
    blackSpots = JSON.parse(rawSpots) as BlackSpotSeed[];
  }

  console.log(
    `Seeding ${blackSpots.length} confirmed Chhatrapati Sambhajinagar black spots...`,
  );
  for (const spot of blackSpots) {
    const fallback =
      spot.coordinates ||
      HIGHWAY_FALLBACK_COORDINATES[spot.highway] || [75.3433, 19.8762];
    const coords = await geocodeSpot(spot.name, spot.highway, fallback);
    const geometry = {
      type: 'Point',
      coordinates: coords,
    };

    const existing = await prisma.aurangabadRiskSegment.findFirst({
      where: { name: spot.name },
    });

    if (existing) {
      await prisma.aurangabadRiskSegment.update({
        where: { id: existing.id },
        data: {
          geometry,
          riskLevel: spot.riskLevel,
          nightRisk: spot.nightRisk,
          accidentCount: spot.accidentCount ?? 5,
          lighting: 'poor',
        },
      });
    } else {
      await prisma.aurangabadRiskSegment.create({
        data: {
          name: spot.name,
          geometry,
          riskLevel: spot.riskLevel,
          nightRisk: spot.nightRisk,
          accidentCount: spot.accidentCount ?? 5,
          lighting: 'poor',
        },
      });
    }
  }

  const count = await prisma.aurangabadRiskSegment.count();
  console.log(
    `Aurangabad black spots seeded successfully. Total in database: ${count}`,
  );
}

main()
  .catch((e) => {
    console.error('Failed to seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });

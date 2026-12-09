import { Injectable, Logger } from '@nestjs/common';
import {
  CollectiveTimeWindow,
  ReportModerationStatus,
  TripStatus,
} from '@prisma/client';
import {
  booleanIntersects,
  lineString,
  point,
  pointToLineDistance,
} from '@turf/turf';
import { gridCellBounds, toGridCellId } from '../maps/spatial-grid.util';
import { PrismaService } from '../prisma/prisma.service';

export const COLLECTIVE_PRIVACY_THRESHOLD = 5;
export const COLLECTIVE_EVIDENCE_TTL_DAYS = 90;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export interface CollectiveRouteMemorySummary {
  available: boolean;
  minimumThreshold: number;
  timeWindow: CollectiveTimeWindow;
  distinctUsersBucket: string;
  freshnessWeight: number;
  staleContributorsReduced: number;
  verifiedCommunityReports: number;
  method: 'CONSENTED_COMPLETED_JOURNEYS';
  disclaimer: string;
  note: string;
}

export interface CorridorMemorySegmentView {
  segmentKey: string;
  segmentName: string;
  timeWindow: CollectiveTimeWindow;
  centerLat: number;
  centerLon: number;
  distinctUsersBucket: string;
  weightedEvidenceScore: number;
  freshnessLabel: 'FRESH' | 'AGING' | 'STALE_DECAYED';
  lastContributedAt: string;
  expiresAt: string;
  note: string;
}

export function resolveCollectiveTimeWindow(
  date: Date = new Date(),
): CollectiveTimeWindow {
  const istHour = new Date(date.getTime() + IST_OFFSET_MS).getUTCHours();
  if (istHour >= 18 && istHour < 22) return CollectiveTimeWindow.EVENING;
  if (istHour >= 22 || istHour < 2) return CollectiveTimeWindow.LATE_NIGHT;
  if (istHour >= 2 && istHour < 6) return CollectiveTimeWindow.EARLY_MORNING;
  return CollectiveTimeWindow.DAYTIME;
}

export function computeEvidenceDecayWeight(
  contributedAt: Date,
  now: Date = new Date(),
): number {
  const ageDays = Math.max(
    0,
    (now.getTime() - contributedAt.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (ageDays > COLLECTIVE_EVIDENCE_TTL_DAYS) return 0;
  if (ageDays <= 30) return 1.0;
  if (ageDays <= 60) return 0.6;
  return 0.3;
}

function formatDistinctBucket(count: number): string {
  if (count < COLLECTIVE_PRIVACY_THRESHOLD) return 'SUPPRESSED';
  if (count >= 20) return '20+';
  if (count >= 10) return '10-19';
  return '5-9';
}

@Injectable()
export class CollectiveRouteService {
  private readonly logger = new Logger(CollectiveRouteService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Aggregates a completed, opted-in journey by road segment and time window,
   * deduplicated by distinct contributor (never raw GPS pings).
   */
  async recordCompletedTrip(userId: string, tripId: string): Promise<void> {
    if (
      !this.prisma.collectiveSegmentMemory ||
      !this.prisma.collectiveSegmentContributor ||
      !this.prisma.userConsent
    ) {
      return;
    }

    try {
      const consent = await this.prisma.userConsent.findUnique({
        where: {
          userId_consentType: { userId, consentType: 'PATTERN_ANALYSIS' },
        },
      });
      if (!consent || !consent.granted || consent.revokedAt !== null) {
        return;
      }

      const trip = await this.prisma.trip.findUnique({
        where: { id: tripId },
        include: {
          locations: {
            orderBy: { timestamp: 'asc' },
            take: 500,
            select: { lat: true, lon: true, timestamp: true },
          },
        },
      });
      if (!trip || trip.userId !== userId || trip.status !== TripStatus.COMPLETED) {
        return;
      }

      const points: Array<{ lat: number; lon: number }> =
        trip.locations.length > 0
          ? trip.locations.map((l) => ({ lat: l.lat, lon: l.lon }))
          : [
              ...(trip.startLat != null && trip.startLon != null
                ? [{ lat: trip.startLat, lon: trip.startLon }]
                : []),
              ...(trip.endLat != null && trip.endLon != null
                ? [{ lat: trip.endLat, lon: trip.endLon }]
                : []),
            ];

      if (points.length === 0) {
        return;
      }

      const now = new Date();
      const refTime = trip.endTime ?? trip.startTime ?? now;
      const timeWindow = resolveCollectiveTimeWindow(refTime);
      const expiresAt = new Date(
        now.getTime() + COLLECTIVE_EVIDENCE_TTL_DAYS * 24 * 60 * 60 * 1000,
      );

      // Map coordinates to unique road segments / spatial corridor cells for this trip
      const segmentTargets = new Map<
        string,
        { segmentName: string; centerLat: number; centerLon: number }
      >();

      for (const pt of points) {
        const cellId = toGridCellId(pt.lat, pt.lon);
        const key = `cell:${cellId}`;
        if (!segmentTargets.has(key)) {
          const bounds = gridCellBounds(cellId);
          segmentTargets.set(key, {
            segmentName: `Corridor ${cellId}`,
            centerLat: bounds.centerLat,
            centerLon: bounds.centerLon,
          });
        }
      }

      if (this.prisma.aurangabadRiskSegment?.findMany && points.length >= 2) {
        const routeLine = lineString(points.map((p) => [p.lon, p.lat]));
        const segments = await this.prisma.aurangabadRiskSegment.findMany();
        for (const seg of segments) {
          const geom = seg.geometry as {
            type?: string;
            coordinates?: unknown;
          };
          if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
            const coords = geom.coordinates as [number, number][];
            if (coords.length >= 2 && booleanIntersects(routeLine, lineString(coords))) {
              const mid = coords[Math.floor(coords.length / 2)];
              segmentTargets.set(`seg:${seg.id}`, {
                segmentName: seg.name,
                centerLat: mid[1],
                centerLon: mid[0],
              });
            }
          } else if (geom?.type === 'Point' && Array.isArray(geom.coordinates)) {
            const coords = geom.coordinates as [number, number];
            const d = pointToLineDistance(point(coords), routeLine, {
              units: 'meters',
            });
            if (d <= 250) {
              segmentTargets.set(`seg:${seg.id}`, {
                segmentName: seg.name,
                centerLat: coords[1],
                centerLon: coords[0],
              });
            }
          }
        }
      }

      for (const [segmentKey, target] of segmentTargets.entries()) {
        const mem = await this.prisma.collectiveSegmentMemory.upsert({
          where: {
            segmentKey_timeWindow: { segmentKey, timeWindow },
          },
          create: {
            segmentKey,
            segmentName: target.segmentName,
            timeWindow,
            centerLat: target.centerLat,
            centerLon: target.centerLon,
            distinctContributorsCount: 1,
            weightedEvidenceScore: 1.0,
            lastContributedAt: now,
            expiresAt,
          },
          update: {
            segmentName: target.segmentName,
            lastContributedAt: now,
            expiresAt,
          },
        });

        await this.prisma.collectiveSegmentContributor.upsert({
          where: {
            segmentMemoryId_userId: {
              segmentMemoryId: mem.id,
              userId,
            },
          },
          create: {
            segmentMemoryId: mem.id,
            userId,
            lastContributedAt: now,
            expiresAt,
          },
          update: {
            lastContributedAt: now,
            expiresAt,
          },
        });

        await this.recomputeSegmentCounts(mem.id, now);
      }
    } catch (error: unknown) {
      this.logger.warn(
        `Non-fatal failure recording collective segment memory: ${
          error instanceof Error ? error.message : error
        }`,
      );
    }
  }

  async revokeUserContributions(userId: string): Promise<void> {
    if (
      !this.prisma.collectiveSegmentContributor ||
      !this.prisma.collectiveSegmentMemory
    ) {
      return;
    }

    try {
      const existing = await this.prisma.collectiveSegmentContributor.findMany({
        where: { userId },
        select: { segmentMemoryId: true },
      });
      if (existing.length === 0) return;

      const segmentIds = Array.from(
        new Set(existing.map((e) => e.segmentMemoryId)),
      );
      await this.prisma.collectiveSegmentContributor.deleteMany({
        where: { userId },
      });

      const now = new Date();
      for (const segmentId of segmentIds) {
        await this.recomputeSegmentCounts(segmentId, now);
      }
    } catch (error: unknown) {
      this.logger.warn(
        `Failed to revoke collective contributions for user=${userId}: ${
          error instanceof Error ? error.message : error
        }`,
      );
    }
  }

  async evaluateCorridorMemory(
    coordinates: [number, number][],
    verifiedCommunityReports: number = 0,
    atDate: Date = new Date(),
  ): Promise<CollectiveRouteMemorySummary> {
    const timeWindow = resolveCollectiveTimeWindow(atDate);
    const defaultNote = `Insufficient consented community route evidence for the ${timeWindow.replace('_', ' ')} window (k < ${COLLECTIVE_PRIVACY_THRESHOLD} privacy threshold). Limited evidence is never treated as safety.`;
    const disclaimer =
      'Community usage reflects opted-in completed journeys in this time window only. Route popularity is NOT proof of safety.';

    if (
      coordinates.length < 2 ||
      !this.prisma.collectiveSegmentMemory?.findMany
    ) {
      return {
        available: false,
        minimumThreshold: COLLECTIVE_PRIVACY_THRESHOLD,
        timeWindow,
        distinctUsersBucket: 'SUPPRESSED',
        freshnessWeight: 0,
        staleContributorsReduced: 0,
        verifiedCommunityReports,
        method: 'CONSENTED_COMPLETED_JOURNEYS',
        disclaimer,
        note: defaultNote,
      };
    }

    try {
      const routeLine = lineString(coordinates);
      const lats = coordinates.map((c) => c[1]);
      const lons = coordinates.map((c) => c[0]);
      const minLat = Math.min(...lats) - 0.015;
      const maxLat = Math.max(...lats) + 0.015;
      const minLon = Math.min(...lons) - 0.015;
      const maxLon = Math.max(...lons) + 0.015;

      const segmentRows = await this.prisma.collectiveSegmentMemory.findMany({
        where: {
          timeWindow,
          expiresAt: { gt: atDate },
          centerLat: { gte: minLat, lte: maxLat },
          centerLon: { gte: minLon, lte: maxLon },
        },
        include: {
          contributors: {
            where: { expiresAt: { gt: atDate } },
            select: { userId: true, lastContributedAt: true },
          },
        },
        take: 200,
      });

      const contributorBestWeight = new Map<string, number>();

      for (const seg of segmentRows) {
        const d = pointToLineDistance(
          point([seg.centerLon, seg.centerLat]),
          routeLine,
          { units: 'meters' },
        );
        if (d > 400) continue;

        for (const c of seg.contributors) {
          const w = computeEvidenceDecayWeight(c.lastContributedAt, atDate);
          if (w <= 0) continue;
          const prev = contributorBestWeight.get(c.userId) ?? 0;
          if (w > prev) {
            contributorBestWeight.set(c.userId, w);
          }
        }
      }

      const distinctCount = contributorBestWeight.size;
      if (distinctCount < COLLECTIVE_PRIVACY_THRESHOLD) {
        return {
          available: false,
          minimumThreshold: COLLECTIVE_PRIVACY_THRESHOLD,
          timeWindow,
          distinctUsersBucket: 'SUPPRESSED',
          freshnessWeight: 0,
          staleContributorsReduced: 0,
          verifiedCommunityReports,
          method: 'CONSENTED_COMPLETED_JOURNEYS',
          disclaimer,
          note: defaultNote,
        };
      }

      let totalWeight = 0;
      let staleReduced = 0;
      for (const w of contributorBestWeight.values()) {
        totalWeight += w;
        if (w < 1.0) staleReduced += 1;
      }

      const avgWeight = Number((totalWeight / distinctCount).toFixed(2));
      const bucket = formatDistinctBucket(distinctCount);

      return {
        available: true,
        minimumThreshold: COLLECTIVE_PRIVACY_THRESHOLD,
        timeWindow,
        distinctUsersBucket: bucket,
        freshnessWeight: avgWeight,
        staleContributorsReduced: staleReduced,
        verifiedCommunityReports,
        method: 'CONSENTED_COMPLETED_JOURNEYS',
        disclaimer,
        note: `${bucket} opted-in distinct contributors completed journeys on this corridor in the ${timeWindow.replace('_', ' ')} window (freshness weight ${Math.round(avgWeight * 100)}%). Popularity does NOT guarantee safety.`,
      };
    } catch {
      return {
        available: false,
        minimumThreshold: COLLECTIVE_PRIVACY_THRESHOLD,
        timeWindow,
        distinctUsersBucket: 'SUPPRESSED',
        freshnessWeight: 0,
        staleContributorsReduced: 0,
        verifiedCommunityReports,
        method: 'CONSENTED_COMPLETED_JOURNEYS',
        disclaimer,
        note: defaultNote,
      };
    }
  }

  async listCorridorMemory(params: {
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
    timeWindow?: CollectiveTimeWindow;
  }) {
    const now = new Date();
    const activeWindow = params.timeWindow ?? resolveCollectiveTimeWindow(now);

    if (!this.prisma.collectiveSegmentMemory?.findMany) {
      return {
        timeWindow: activeWindow,
        minimumThreshold: COLLECTIVE_PRIVACY_THRESHOLD,
        available: false,
        suppressedSegmentsCount: 0,
        segments: [] as CorridorMemorySegmentView[],
        verifiedReportsCount: 0,
        disclaimer:
          'Collective Route Intelligence aggregates opted-in completed journeys by road segment & time window (k >= 5). Popularity is never proof of safety.',
        insufficientEvidenceMessage:
          'Insufficient community route evidence available in this area and time window.',
      };
    }

    const [rows, verifiedReportsCount] = await Promise.all([
      this.prisma.collectiveSegmentMemory.findMany({
        where: {
          timeWindow: activeWindow,
          expiresAt: { gt: now },
          centerLat: { gte: params.minLat, lte: params.maxLat },
          centerLon: { gte: params.minLon, lte: params.maxLon },
        },
        orderBy: { weightedEvidenceScore: 'desc' },
        take: 100,
      }),
      this.prisma.communityReport?.count
        ? this.prisma.communityReport.count({
            where: {
              deletedAt: null,
              expiresAt: { gt: now },
              moderationStatus: ReportModerationStatus.VERIFIED,
              lat: { gte: params.minLat, lte: params.maxLat },
              lon: { gte: params.minLon, lte: params.maxLon },
            },
          })
        : Promise.resolve(0),
    ]);

    let suppressedSegmentsCount = 0;
    const segments: CorridorMemorySegmentView[] = [];

    for (const row of rows) {
      if (row.distinctContributorsCount < COLLECTIVE_PRIVACY_THRESHOLD) {
        suppressedSegmentsCount += 1;
        continue;
      }

      const decay = computeEvidenceDecayWeight(row.lastContributedAt, now);
      if (decay <= 0) {
        suppressedSegmentsCount += 1;
        continue;
      }

      segments.push({
        segmentKey: row.segmentKey,
        segmentName: row.segmentName,
        timeWindow: row.timeWindow,
        centerLat: Number(row.centerLat.toFixed(4)),
        centerLon: Number(row.centerLon.toFixed(4)),
        distinctUsersBucket: formatDistinctBucket(row.distinctContributorsCount),
        weightedEvidenceScore: Number(row.weightedEvidenceScore.toFixed(2)),
        freshnessLabel:
          decay >= 1.0 ? 'FRESH' : decay >= 0.6 ? 'AGING' : 'STALE_DECAYED',
        lastContributedAt: row.lastContributedAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        note: 'Aggregated distinct opted-in contributors in this time window. Usage does not imply safety.',
      });
    }

    return {
      timeWindow: activeWindow,
      minimumThreshold: COLLECTIVE_PRIVACY_THRESHOLD,
      available: segments.length > 0,
      suppressedSegmentsCount,
      segments,
      verifiedReportsCount,
      disclaimer:
        'Collective Route Intelligence aggregates opted-in completed journeys by road segment & time window (k >= 5). Popularity is never proof of safety.',
      insufficientEvidenceMessage:
        segments.length === 0
          ? `Insufficient community route evidence in the ${activeWindow.replace('_', ' ')} window (k < ${COLLECTIVE_PRIVACY_THRESHOLD} privacy threshold).`
          : null,
    };
  }

  private async recomputeSegmentCounts(
    segmentMemoryId: string,
    now: Date,
  ): Promise<void> {
    await this.prisma.collectiveSegmentContributor.deleteMany({
      where: {
        segmentMemoryId,
        expiresAt: { lte: now },
      },
    });

    const activeContributors =
      await this.prisma.collectiveSegmentContributor.findMany({
        where: {
          segmentMemoryId,
          expiresAt: { gt: now },
        },
        select: { lastContributedAt: true },
      });

    if (activeContributors.length === 0) {
      await this.prisma.collectiveSegmentMemory.delete({
        where: { id: segmentMemoryId },
      });
      return;
    }

    let weightedScore = 0;
    let latest = activeContributors[0].lastContributedAt;
    for (const c of activeContributors) {
      weightedScore += computeEvidenceDecayWeight(c.lastContributedAt, now);
      if (c.lastContributedAt > latest) {
        latest = c.lastContributedAt;
      }
    }

    await this.prisma.collectiveSegmentMemory.update({
      where: { id: segmentMemoryId },
      data: {
        distinctContributorsCount: activeContributors.length,
        weightedEvidenceScore: Number(weightedScore.toFixed(2)),
        lastContributedAt: latest,
      },
    });
  }
}

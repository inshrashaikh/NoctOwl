import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CommunityReport,
  CoordinatePrecision,
  IntelligenceDataState,
  ReportCategory,
  ReportModerationStatus,
  ReportSeverity,
  Role,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateCommunityReportDto,
  FlagReportDto,
  ModerateReportDto,
} from './dto/night-intelligence.dto';
import { haversineMeters, toGridCellId } from './spatial-grid.util';

const DUPLICATE_RADIUS_METERS = 100;
const DUPLICATE_WINDOW_MS = 6 * 60 * 60 * 1000;
const USER_BURST_TTL_SECONDS = 120;
const USER_HOURLY_TTL_SECONDS = 3600;
const USER_HOURLY_MAX_REPORTS = 5;
const AUTO_DISPUTE_FLAG_THRESHOLD = 3;

const CATEGORY_EXPIRY_HOURS: Record<ReportCategory, number> = {
  VEHICLE_BREAKDOWN: 24,
  ROAD_OBSTRUCTION: 24,
  MEDICAL_EMERGENCY: 24,
  EMERGENCY_FACILITY_UNAVAILABLE: 24 * 14,
  UNSAFE_INFRASTRUCTURE: 24 * 14,
  POOR_LIGHTING: 24 * 30,
  BROKEN_STREETLIGHT: 24 * 30,
  ROAD_HAZARD: 24 * 30,
  NEAR_MISS: 24 * 30,
  ROAD_ACCIDENT: 24 * 30,
  HARASSMENT: 24 * 30,
  THEFT_ROBBERY: 24 * 30,
  OTHER: 24 * 14,
};

export interface CreateReportResult {
  deduplicated: boolean;
  report: CommunityReport;
  notice: string;
}

@Injectable()
export class CommunityReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async createReport(
    userId: string,
    dto: CreateCommunityReportDto,
  ): Promise<CreateReportResult> {
    if (!dto.consentGranted) {
      throw new BadRequestException(
        'Explicit user consent is required before submitting a geotagged report.',
      );
    }

    if (dto.imageUrl) {
      this.validateImageUrl(dto.imageUrl);
    }

    const burstKey = `reports:burst:${userId}`;
    const hourlyKey = `reports:hourly:${userId}`;

    const burstActive = await this.redis.get(burstKey);
    if (burstActive) {
      throw new HttpException(
        'Please wait 2 minutes between community report submissions.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const hourlyRaw = await this.redis.get(hourlyKey);
    const hourlyCount = hourlyRaw ? Number(hourlyRaw) : 0;
    if (Number.isFinite(hourlyCount) && hourlyCount >= USER_HOURLY_MAX_REPORTS) {
      throw new HttpException(
        'Hourly community report limit reached (max 5 reports/hour).',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const now = new Date();
    const occurredAt = dto.occurredAt ? new Date(dto.occurredAt) : now;
    const duplicateSince = new Date(now.getTime() - DUPLICATE_WINDOW_MS);

    const nearbyCandidates = await this.prisma.communityReport.findMany({
      where: {
        category: dto.category,
        deletedAt: null,
        expiresAt: { gt: now },
        moderationStatus: {
          notIn: [ReportModerationStatus.REJECTED, ReportModerationStatus.EXPIRED],
        },
        createdAt: { gte: duplicateSince },
        lat: { gte: dto.lat - 0.002, lte: dto.lat + 0.002 },
        lon: { gte: dto.lon - 0.002, lte: dto.lon + 0.002 },
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const candidate of nearbyCandidates) {
      const dist = haversineMeters(
        dto.lat,
        dto.lon,
        candidate.lat,
        candidate.lon,
      );
      if (dist <= DUPLICATE_RADIUS_METERS) {
        if (candidate.userId === userId) {
          throw new ConflictException(
            'You already submitted a similar report near this location recently.',
          );
        }

        const updated = await this.prisma.communityReport.update({
          where: { id: candidate.id },
          data: {
            confirmationCount: { increment: 1 },
          },
        });
        await this.recordConsentAndRateLimit(userId, hourlyKey, hourlyCount, burstKey);

        return {
          deduplicated: true,
          report: updated,
          notice:
            'Corroborated an existing nearby community report within 100m instead of creating a duplicate pin.',
        };
      }
    }

    const expiryHours = CATEGORY_EXPIRY_HOURS[dto.category] ?? 24 * 14;
    const expiresAt = new Date(now.getTime() + expiryHours * 60 * 60 * 1000);
    const gridCellId = toGridCellId(dto.lat, dto.lon);

    const report = await this.prisma.communityReport.create({
      data: {
        userId,
        category: dto.category,
        severity: dto.severity ?? ReportSeverity.MEDIUM,
        description: dto.description.trim(),
        lat: dto.lat,
        lon: dto.lon,
        gridCellId,
        coordinatePrecision: CoordinatePrecision.EXACT_GPS,
        imageUrl: dto.imageUrl ?? null,
        consentGranted: true,
        consentVersion: '1.0',
        moderationStatus: ReportModerationStatus.UNVERIFIED,
        source: 'COMMUNITY_USER_REPORT',
        dataState: IntelligenceDataState.REPORTED,
        occurredAt,
        expiresAt,
      },
    });

    await this.recordConsentAndRateLimit(userId, hourlyKey, hourlyCount, burstKey);

    return {
      deduplicated: false,
      report,
      notice:
        'Report submitted as UNVERIFIED and scheduled for automatic expiry and moderation review.',
    };
  }

  async listMyReports(userId: string): Promise<CommunityReport[]> {
    return this.prisma.communityReport.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async deleteReport(
    reportId: string,
    actorUserId: string,
    actorRole: Role,
  ): Promise<{ deleted: true; id: string }> {
    const existing = await this.prisma.communityReport.findUnique({
      where: { id: reportId },
    });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Report not found');
    }
    if (existing.userId !== actorUserId && actorRole !== Role.ADMIN) {
      throw new ForbiddenException('You cannot delete another user report');
    }

    await this.prisma.communityReport.update({
      where: { id: reportId },
      data: { deletedAt: new Date() },
    });

    return { deleted: true, id: reportId };
  }

  async moderateReport(
    reportId: string,
    moderatorId: string,
    dto: ModerateReportDto,
  ): Promise<CommunityReport> {
    const existing = await this.prisma.communityReport.findUnique({
      where: { id: reportId },
    });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Report not found');
    }

    return this.prisma.communityReport.update({
      where: { id: reportId },
      data: {
        moderationStatus: dto.status,
        moderatedById: moderatorId,
        moderatedAt: new Date(),
        moderationNotes: dto.moderationNotes?.trim() || null,
      },
    });
  }

  async flagReport(
    reportId: string,
    reporterUserId: string,
    dto: FlagReportDto,
  ): Promise<{ flagged: true; flagCount: number; moderationStatus: ReportModerationStatus }> {
    const existing = await this.prisma.communityReport.findUnique({
      where: { id: reportId },
    });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Report not found');
    }

    const priorFlag = await this.prisma.reportAbuseFlag.findUnique({
      where: {
        reportId_reporterUserId: {
          reportId,
          reporterUserId,
        },
      },
    });
    if (priorFlag) {
      throw new ConflictException('You have already flagged this report.');
    }

    await this.prisma.reportAbuseFlag.create({
      data: {
        reportId,
        reporterUserId,
        reason: dto.reason.trim(),
      },
    });

    const nextFlagCount = existing.flagCount + 1;
    const nextStatus =
      nextFlagCount >= AUTO_DISPUTE_FLAG_THRESHOLD &&
      existing.moderationStatus === ReportModerationStatus.UNVERIFIED
        ? ReportModerationStatus.DISPUTED
        : existing.moderationStatus;

    const updated = await this.prisma.communityReport.update({
      where: { id: reportId },
      data: {
        flagCount: nextFlagCount,
        moderationStatus: nextStatus,
      },
    });

    return {
      flagged: true,
      flagCount: updated.flagCount,
      moderationStatus: updated.moderationStatus,
    };
  }

  private async recordConsentAndRateLimit(
    userId: string,
    hourlyKey: string,
    hourlyCount: number,
    burstKey: string,
  ): Promise<void> {
    await Promise.all([
      this.redis.set(burstKey, '1', USER_BURST_TTL_SECONDS),
      this.redis.set(
        hourlyKey,
        String(hourlyCount + 1),
        USER_HOURLY_TTL_SECONDS,
      ),
      this.prisma.userConsent.upsert({
        where: {
          userId_consentType: {
            userId,
            consentType: 'COMMUNITY_REPORTING',
          },
        },
        update: {
          granted: true,
          version: '1.0',
          grantedAt: new Date(),
          revokedAt: null,
        },
        create: {
          userId,
          consentType: 'COMMUNITY_REPORTING',
          granted: true,
          version: '1.0',
        },
      }),
    ]);
  }

  private validateImageUrl(imageUrl: string): void {
    const trimmed = imageUrl.trim();
    const isHttps = trimmed.startsWith('https://');
    const isSafeDataImage =
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(
        trimmed,
      );
    if (!isHttps && !isSafeDataImage) {
      throw new BadRequestException(
        'imageUrl must be an HTTPS image URL or base64 JPEG/PNG/WebP payload.',
      );
    }
  }
}

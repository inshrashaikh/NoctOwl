import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import {
  DriverFatigueAction,
  DriverShiftStatus,
  FacilityCategory,
  GuardianInviteStatus,
  ReportCategory,
  ReportSeverity,
} from '@prisma/client';
import { CommunityReportsService } from '../maps/community-reports.service';
import { NightIntelligenceService } from '../maps/night-intelligence.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  DriverFatigueCheckInDto,
  EvaluatePickupDropDto,
  StartDriverShiftDto,
  TriggerRoadsideRescueDto,
} from './dto/role-modules.dto';

const SAFE_CONTIGUOUS_DRIVE_MINUTES = 240;

/**
 * Provides voluntary fatigue/break tracking, pickup/drop surrounding briefings,
 * and roadside rescue coordination for Driver & Delivery Partner roles.
 * Never enforces continuous employee location tracking.
 */
@Injectable()
export class DriverGuardianService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nightIntelligence: NightIntelligenceService,
    private readonly communityReports: CommunityReportsService,
    @Optional() private readonly notificationService?: NotificationService,
  ) {}

  async getDashboard(userId: string) {
    const activeSession = await this.prisma.driverShiftSession.findFirst({
      where: { userId, status: { not: DriverShiftStatus.ENDED } },
      orderBy: { startedAt: 'desc' },
      include: {
        checkIns: {
          orderBy: { recordedAt: 'desc' },
          take: 10,
        },
      },
    });

    const recentSessions = await this.prisma.driverShiftSession.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
      take: 5,
    });

    const guardians = await this.prisma.guardianContact.findMany({
      where: { userId, status: GuardianInviteStatus.ACCEPTED },
      orderBy: { priority: 'asc' },
      select: { id: true, name: true, phone: true, relation: true, priority: true },
    });

    const workInterval = activeSession
      ? this.computeWorkInterval(activeSession)
      : null;

    return {
      activeSession,
      workInterval,
      recentSessions,
      trustedContacts: guardians,
    };
  }

  async startShift(userId: string, dto: StartDriverShiftDto) {
    const existing = await this.prisma.driverShiftSession.findFirst({
      where: { userId, status: { not: DriverShiftStatus.ENDED } },
      include: { checkIns: { orderBy: { recordedAt: 'desc' }, take: 5 } },
    });
    if (existing) {
      return {
        session: existing,
        workInterval: this.computeWorkInterval(existing),
      };
    }

    const now = new Date();
    const recommendedHours = Math.min(dto.plannedShiftHours ?? 4, 4);
    const recommendedRestAt = new Date(
      now.getTime() + recommendedHours * 60 * 60 * 1000,
    );

    const session = await this.prisma.driverShiftSession.create({
      data: {
        userId,
        status: DriverShiftStatus.ACTIVE,
        vehicleLabel: dto.vehicleLabel?.trim() || null,
        startedAt: now,
        recommendedRestAt,
      },
      include: { checkIns: true },
    });

    return {
      session,
      workInterval: this.computeWorkInterval(session),
    };
  }

  async recordFatigueCheckIn(userId: string, dto: DriverFatigueCheckInDto) {
    if (dto.clientId) {
      const existingCheck = await this.prisma.driverFatigueCheckIn.findUnique({
        where: { userId_clientId: { userId, clientId: dto.clientId } },
      });
      if (existingCheck) {
        const session = await this.prisma.driverShiftSession.findUnique({
          where: { id: existingCheck.sessionId },
          include: { checkIns: { orderBy: { recordedAt: 'desc' }, take: 10 } },
        });
        return {
          deduplicated: true,
          checkIn: existingCheck,
          session,
          workInterval: session ? this.computeWorkInterval(session) : null,
        };
      }
    }

    let session = dto.sessionId
      ? await this.prisma.driverShiftSession.findFirst({
          where: { id: dto.sessionId, userId },
        })
      : await this.prisma.driverShiftSession.findFirst({
          where: { userId, status: { not: DriverShiftStatus.ENDED } },
          orderBy: { startedAt: 'desc' },
        });

    const now = new Date();
    if (!session) {
      session = await this.prisma.driverShiftSession.create({
        data: {
          userId,
          status: DriverShiftStatus.ACTIVE,
          startedAt: now,
          recommendedRestAt: new Date(
            now.getTime() + SAFE_CONTIGUOUS_DRIVE_MINUTES * 60 * 1000,
          ),
        },
      });
    }

    const sessionUpdate = this.buildSessionTransition(session, dto.action, now);
    const updatedSession = await this.prisma.driverShiftSession.update({
      where: { id: session.id },
      data: sessionUpdate,
    });

    const workInterval = this.computeWorkInterval(updatedSession);
    const advisory = this.buildFatigueAdvisory(
      dto.fatigueScore,
      dto.action,
      workInterval.activeWorkMinutes,
      dto.symptoms ?? [],
    );

    const checkIn = await this.prisma.driverFatigueCheckIn.create({
      data: {
        sessionId: updatedSession.id,
        userId,
        action: dto.action,
        fatigueScore: dto.fatigueScore,
        symptoms: dto.symptoms ?? [],
        advisory,
        notes: dto.notes?.trim() || null,
        recordedAt: now,
        clientId: dto.clientId ?? null,
      },
    });

    const reloaded = await this.prisma.driverShiftSession.findUnique({
      where: { id: updatedSession.id },
      include: { checkIns: { orderBy: { recordedAt: 'desc' }, take: 10 } },
    });

    return {
      deduplicated: false,
      checkIn,
      session: reloaded,
      workInterval,
    };
  }

  async evaluatePickupDrop(userId: string, dto: EvaluatePickupDropDto) {
    void userId;
    const [layers, safeHavens] = await Promise.all([
      this.nightIntelligence.getIntelligenceLayers({
        lat: dto.lat,
        lon: dto.lon,
        radiusMeters: 750,
        timePreset: 'LAST_7D',
      }),
      this.nightIntelligence.getSafeHavens({
        lat: dto.lat,
        lon: dto.lon,
        radiusMeters: 1500,
        categories: [
          FacilityCategory.PETROL_PUMP,
          FacilityCategory.POLICE_STATION,
          FacilityCategory.HOSPITAL,
          FacilityCategory.BUSINESS_24_7,
          FacilityCategory.ASSISTANCE_PARTNER,
        ],
      }),
    ]);

    const roadHazards = layers.markers.filter(
      (m) =>
        m.layerType === 'ROAD_HAZARD_MARKERS' ||
        m.layerType === 'COMMUNITY_REPORTS',
    );
    const transitPoints = layers.markers.filter(
      (m) => m.layerType === 'PUBLIC_TRANSPORT_POINTS',
    );
    const lightingSegments = layers.layers.lightingCoverage.segments;
    const wellLitSegments = lightingSegments.filter(
      (s) => s.lighting === 'good',
    );

    return {
      evaluatedAt: new Date().toISOString(),
      point: {
        lat: dto.lat,
        lon: dto.lon,
        label: dto.label?.trim() || `${dto.lat.toFixed(4)}, ${dto.lon.toFixed(4)}`,
      },
      coverage: layers.coverage,
      epistemicNote:
        'Surroundings use OSM road-lighting tags, cached verified facilities, historical risk segments, and community reports. Live crowd density is unavailable.',
      summary: {
        nearbySafeHavensCount: safeHavens.havens.length,
        nearbyRoadHazardsCount: roadHazards.length,
        nearbyTransitCount: transitPoints.length,
        lightingProxySegmentsCount: lightingSegments.length,
        litSegmentCount: wellLitSegments.length,
      },
      nearestSafeHavens: safeHavens.havens.slice(0, 5),
      nearbyHazards: roadHazards.slice(0, 6),
    };
  }

  async triggerRoadsideRescue(userId: string, dto: TriggerRoadsideRescueDto) {
    if (!dto.consentGranted) {
      throw new BadRequestException(
        'Explicit consent is required to publish a roadside breakdown report.',
      );
    }

    const description =
      dto.issueSummary.trim().length >= 10
        ? dto.issueSummary.trim()
        : `Roadside assistance needed: ${dto.issueSummary.trim()}`;

    const [reportResult, safeHavens, guardians] = await Promise.all([
      this.communityReports.createReport(userId, {
        lat: dto.lat,
        lon: dto.lon,
        category: ReportCategory.VEHICLE_BREAKDOWN,
        severity: dto.severity ?? ReportSeverity.HIGH,
        description,
        consentGranted: true,
      }),
      this.nightIntelligence.getSafeHavens({
        lat: dto.lat,
        lon: dto.lon,
        radiusMeters: 3000,
        categories: [
          FacilityCategory.PETROL_PUMP,
          FacilityCategory.POLICE_STATION,
          FacilityCategory.HOSPITAL,
          FacilityCategory.ASSISTANCE_PARTNER,
        ],
      }),
      this.prisma.guardianContact.findMany({
        where: { userId },
        orderBy: { priority: 'asc' },
        select: { id: true, name: true, phone: true, relation: true },
      }),
    ]);

    let emergencyNotificationId: string | null = null;
    if (dto.notifyGuardians !== false && this.notificationService) {
      const notif = await this.notificationService.triggerEmergency(userId, {
        title: 'Driver Roadside Rescue Request',
        body: `${description} at (${dto.lat.toFixed(4)}, ${dto.lon.toFixed(4)})`,
        metadata: {
          type: 'ROADSIDE_RESCUE',
          lat: dto.lat,
          lon: dto.lon,
          reportId: reportResult.report.id,
        },
      });
      emergencyNotificationId = notif.notificationId;
    }

    return {
      report: reportResult.report,
      reportNotice: reportResult.notice,
      emergencyNotificationId,
      nearbyAssistance: safeHavens.havens.slice(0, 6),
      trustedContacts: guardians,
    };
  }

  private buildSessionTransition(
    session: {
      startedAt: Date;
      lastBreakStartedAt: Date | null;
      totalBreakMinutes: number;
      status: DriverShiftStatus;
    },
    action: DriverFatigueAction,
    now: Date,
  ) {
    if (action === DriverFatigueAction.BREAK_START) {
      return {
        status: DriverShiftStatus.ON_BREAK,
        lastBreakStartedAt: now,
      };
    }

    if (action === DriverFatigueAction.BREAK_END) {
      const extraBreakMins = session.lastBreakStartedAt
        ? Math.max(
            1,
            Math.round(
              (now.getTime() - session.lastBreakStartedAt.getTime()) / 60000,
            ),
          )
        : 0;
      return {
        status: DriverShiftStatus.ACTIVE,
        lastBreakEndedAt: now,
        lastBreakStartedAt: null,
        totalBreakMinutes: session.totalBreakMinutes + extraBreakMins,
        recommendedRestAt: new Date(
          now.getTime() + SAFE_CONTIGUOUS_DRIVE_MINUTES * 60 * 1000,
        ),
      };
    }

    if (action === DriverFatigueAction.SHIFT_END) {
      return {
        status: DriverShiftStatus.ENDED,
        endedAt: now,
      };
    }

    return {};
  }

  private computeWorkInterval(session: {
    startedAt: Date;
    endedAt: Date | null;
    status: DriverShiftStatus;
    lastBreakStartedAt: Date | null;
    totalBreakMinutes: number;
    recommendedRestAt: Date;
  }) {
    const endRef = session.endedAt ? session.endedAt.getTime() : Date.now();
    const totalElapsedMinutes = Math.max(
      0,
      Math.round((endRef - session.startedAt.getTime()) / 60000),
    );
    const activeBreakMinutes =
      session.status === DriverShiftStatus.ON_BREAK && session.lastBreakStartedAt
        ? Math.max(
            0,
            Math.round((Date.now() - session.lastBreakStartedAt.getTime()) / 60000),
          )
        : 0;
    const breakMinutes = session.totalBreakMinutes + activeBreakMinutes;
    const activeWorkMinutes = Math.max(0, totalElapsedMinutes - breakMinutes);
    const restDueNow =
      session.status === DriverShiftStatus.ACTIVE &&
      Date.now() >= session.recommendedRestAt.getTime();

    return {
      totalElapsedMinutes,
      breakMinutes,
      activeWorkMinutes,
      restDueNow,
      recommendedRestAt: session.recommendedRestAt,
    };
  }

  private buildFatigueAdvisory(
    fatigueScore: number,
    action: DriverFatigueAction,
    activeWorkMinutes: number,
    symptoms: string[],
  ): string {
    if (action === DriverFatigueAction.BREAK_START) {
      return 'Break logged. Hydrate and rest for at least 15-20 minutes before resuming.';
    }
    if (action === DriverFatigueAction.SHIFT_END) {
      return 'Shift closed. Review Safe Route home if driving yourself.';
    }
    if (fatigueScore >= 4 || symptoms.length >= 2) {
      return 'High self-reported fatigue. Pull into a verified well-lit Safe Haven and pause driving.';
    }
    if (activeWorkMinutes >= SAFE_CONTIGUOUS_DRIVE_MINUTES) {
      return '4+ hours of active shift time logged. A mandatory 15-minute rest break is strongly advised.';
    }
    if (fatigueScore === 3 || activeWorkMinutes >= 150) {
      return 'Moderate fatigue window. Plan a rest stop near the next safe station or 24/7 hub.';
    }
    return 'Alert check-in recorded. Next fatigue check-in recommended in 90 minutes.';
  }
}

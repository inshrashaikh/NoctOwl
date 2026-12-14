import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CommuterJourneyStatus,
  EscalationTrigger,
  FacilityCategory,
  GuardianInviteStatus,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NightIntelligenceService } from '../maps/night-intelligence.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ConfirmCommuterArrivalDto,
  CreateCommuterJourneyDto,
  QuerySafeWaitingDto,
  UpdateCommuterLegDto,
} from './dto/role-modules.dto';
import {
  ROLE_SAFETY_TIMERS_QUEUE,
  RoleSafetyTimerJobData,
} from './role-safety-timers.processor';

/**
 * Common Last-Mile & Multi-Modal Safety Intelligence available to all NoctOwl users.
 * Coordinates multi-modal legs, verified waiting spots, and arrival/rendezvous protection.
 */
@Injectable()
export class CommuterSafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nightIntelligence: NightIntelligenceService,
    @Optional()
    @InjectQueue(ROLE_SAFETY_TIMERS_QUEUE)
    private readonly timerQueue?: Queue<RoleSafetyTimerJobData>,
    @Optional() private readonly notificationService?: NotificationService,
    @Optional() private readonly escalationService?: GuardianEscalationService,
  ) {}

  async getDashboard(userId: string) {
    const [journeys, guardians] = await Promise.all([
      this.prisma.commuterJourney.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          legs: { orderBy: { orderIndex: 'asc' } },
        },
      }),
      this.prisma.guardianContact.findMany({
        where: { userId, status: GuardianInviteStatus.ACCEPTED },
        orderBy: { priority: 'asc' },
        select: { id: true, name: true, phone: true, relation: true, priority: true },
      }),
    ]);

    const activeJourney =
      journeys.find(
        (j) =>
          j.status === CommuterJourneyStatus.ACTIVE ||
          j.status === CommuterJourneyStatus.OVERDUE ||
          j.status === CommuterJourneyStatus.PLANNED,
      ) ?? null;

    return {
      activeJourney,
      recentJourneys: journeys,
      trustedContacts: guardians,
    };
  }

  async createJourney(userId: string, dto: CreateCommuterJourneyDto) {
    if (dto.linkedTripId) {
      const trip = await this.prisma.trip.findUnique({
        where: { id: dto.linkedTripId },
        select: { userId: true },
      });
      if (!trip) {
        throw new NotFoundException('Linked trip not found');
      }
      if (trip.userId !== userId) {
        throw new ForbiddenException('You do not own the linked trip');
      }
    }

    const etaMinutes = dto.expectedArrivalMinutes ?? 45;
    const graceMinutes = dto.checkInGraceMinutes ?? 10;
    const expectedArrivalAt = new Date(Date.now() + etaMinutes * 60 * 1000);

    const journey = await this.prisma.commuterJourney.create({
      data: {
        userId,
        linkedTripId: dto.linkedTripId ?? null,
        title: dto.title.trim(),
        originLabel: dto.originLabel.trim(),
        destinationLabel: dto.destinationLabel.trim(),
        rendezvousPoint: dto.rendezvousPoint?.trim() || null,
        expectedArrivalAt,
        checkInGraceMinutes: graceMinutes,
        status: CommuterJourneyStatus.ACTIVE,
        legs: {
          create: dto.legs.map((leg, index) => ({
            orderIndex: index,
            mode: leg.mode,
            fromLabel: leg.fromLabel.trim(),
            toLabel: leg.toLabel.trim(),
            lat: leg.lat ?? null,
            lon: leg.lon ?? null,
            notes: leg.notes?.trim() || null,
          })),
        },
      },
      include: {
        legs: { orderBy: { orderIndex: 'asc' } },
      },
    });

    await this.scheduleArrivalCheck(journey.id, userId, etaMinutes);
    return journey;
  }

  async updateLegStatus(
    userId: string,
    journeyId: string,
    legId: string,
    dto: UpdateCommuterLegDto,
  ) {
    const journey = await this.prisma.commuterJourney.findUnique({
      where: { id: journeyId },
    });
    if (!journey) {
      throw new NotFoundException('Commuter journey not found');
    }
    if (journey.userId !== userId) {
      throw new ForbiddenException('You do not own this commuter journey');
    }

    const leg = await this.prisma.commuterJourneyLeg.findFirst({
      where: { id: legId, journeyId },
    });
    if (!leg) {
      throw new NotFoundException('Journey leg not found');
    }

    await this.prisma.commuterJourneyLeg.update({
      where: { id: legId },
      data: {
        status: dto.status,
        ...(dto.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
      },
    });

    return this.prisma.commuterJourney.findUnique({
      where: { id: journeyId },
      include: { legs: { orderBy: { orderIndex: 'asc' } } },
    });
  }

  async evaluateSafeWaiting(userId: string, dto: QuerySafeWaitingDto) {
    void userId;
    const radius = dto.radiusMeters ?? 1500;
    const [havensResp, layers] = await Promise.all([
      this.nightIntelligence.getSafeHavens({
        lat: dto.lat,
        lon: dto.lon,
        radiusMeters: radius,
        categories: [
          FacilityCategory.POLICE_STATION,
          FacilityCategory.HOSPITAL,
          FacilityCategory.PHARMACY,
          FacilityCategory.PETROL_PUMP,
          FacilityCategory.BUSINESS_24_7,
          FacilityCategory.ASSISTANCE_PARTNER,
        ],
      }),
      this.nightIntelligence.getIntelligenceLayers({
        lat: dto.lat,
        lon: dto.lon,
        radiusMeters: Math.min(radius, 2500),
        timePreset: 'LAST_7D',
        layers: [
          'PUBLIC_TRANSPORT_POINTS',
          'ROAD_HAZARD_MARKERS',
          'LIGHTING_COVERAGE',
        ],
      }),
    ]);

    const transitStops = layers.markers.filter(
      (m) => m.layerType === 'PUBLIC_TRANSPORT_POINTS',
    );
    const nearbyHazards = layers.markers.filter(
      (m) => m.layerType === 'ROAD_HAZARD_MARKERS',
    );

    const verifiedOpenHavens = havensResp.havens.filter(
      (h) => h.isOpenNow === true,
    );

    return {
      evaluatedAt: new Date().toISOString(),
      center: { lat: dto.lat, lon: dto.lon, radiusMeters: radius },
      coverage: layers.coverage,
      epistemicNote:
        'Safe waiting spots combine cached verified facilities (with opening hours only where confirmed) and OSM transit points. Unverified business hours are shown as unknown.',
      summary: {
        verifiedOpenCount: verifiedOpenHavens.length,
        totalWaitingOptionsCount: havensResp.havens.length,
        transitStopsCount: transitStops.length,
        nearbyHazardsCount: nearbyHazards.length,
      },
      waitingSpots: havensResp.havens.slice(0, 10),
      transitPoints: transitStops.slice(0, 8),
      nearbyHazards: nearbyHazards.slice(0, 5),
    };
  }

  async confirmArrivalOrAssist(
    userId: string,
    journeyId: string,
    dto: ConfirmCommuterArrivalDto,
  ) {
    if (dto.clientConfirmId) {
      const deduped = await this.prisma.commuterJourney.findUnique({
        where: {
          userId_clientConfirmId: {
            userId,
            clientConfirmId: dto.clientConfirmId,
          },
        },
        include: { legs: { orderBy: { orderIndex: 'asc' } } },
      });
      if (deduped) {
        return { deduplicated: true, journey: deduped };
      }
    }

    const journey = await this.prisma.commuterJourney.findUnique({
      where: { id: journeyId },
    });
    if (!journey) {
      throw new NotFoundException('Commuter journey not found');
    }
    if (journey.userId !== userId) {
      throw new ForbiddenException('You do not own this commuter journey');
    }
    if (journey.status === CommuterJourneyStatus.CANCELLED) {
      throw new BadRequestException('Journey is cancelled');
    }

    await this.cancelArrivalTimers(journey.id);

    if (dto.outcome === 'ARRIVED') {
      const updated = await this.prisma.commuterJourney.update({
        where: { id: journey.id },
        data: {
          status: CommuterJourneyStatus.ARRIVED,
          arrivedAt: new Date(),
          clientConfirmId: dto.clientConfirmId ?? null,
        },
        include: { legs: { orderBy: { orderIndex: 'asc' } } },
      });
      return { deduplicated: false, journey: updated };
    }

    const updated = await this.prisma.commuterJourney.update({
      where: { id: journey.id },
      data: {
        status: CommuterJourneyStatus.ASSISTANCE_REQUESTED,
        assistedAt: new Date(),
        assistanceNote:
          dto.assistanceNote?.trim() || 'Requested trusted-contact pickup or assistance',
        clientConfirmId: dto.clientConfirmId ?? null,
      },
      include: { legs: { orderBy: { orderIndex: 'asc' } } },
    });

    if (this.notificationService) {
      await this.notificationService.triggerEmergency(userId, {
        tripId: journey.linkedTripId ?? undefined,
        title: 'Commuter Last-Mile Assistance Request',
        body: `Requested rendezvous assistance near ${journey.rendezvousPoint || journey.destinationLabel}`,
        metadata: {
          type: 'COMMUTER_RENDEZVOUS_ASSISTANCE',
          journeyId: journey.id,
        },
      });
    }

    if (this.escalationService) {
      await this.escalationService.escalate(
        userId,
        journey.linkedTripId,
        EscalationTrigger.COMMUTER_MISSED_ARRIVAL,
      );
    }

    return { deduplicated: false, journey: updated };
  }

  private async scheduleArrivalCheck(
    journeyId: string,
    userId: string,
    delayMinutes: number,
  ): Promise<void> {
    if (!this.timerQueue) return;
    try {
      await this.timerQueue.add(
        'commuter-arrival-due',
        { journeyId, userId },
        {
          jobId: `cm-due-${journeyId}`,
          delay: delayMinutes * 60 * 1000,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    } catch {
      // Non-fatal if Redis queue unavailable
    }
  }

  private async cancelArrivalTimers(journeyId: string): Promise<void> {
    if (!this.timerQueue) return;
    try {
      const due = await this.timerQueue.getJob(`cm-due-${journeyId}`);
      if (due) await due.remove();
      const esc = await this.timerQueue.getJob(`cm-esc-${journeyId}`);
      if (esc) await esc.remove();
    } catch {
      // Non-fatal cleanup
    }
  }
}

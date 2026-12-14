import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  GuardianInviteStatus,
  HarshEvent,
  Trip,
  TripStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { CollectiveRouteService } from '../routing/collective-route.service';
import { InactivityService } from '../tracking/inactivity.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { UpdateTripDestinationDto } from './dto/update-trip-destination.dto';
import { RecordHarshEventDto } from './dto/record-harsh-event.dto';

const VALID_TRIP_TRANSITIONS: Record<TripStatus, readonly TripStatus[]> = {
  [TripStatus.PLANNED]: [TripStatus.ACTIVE, TripStatus.CANCELLED],
  [TripStatus.ACTIVE]: [TripStatus.COMPLETED, TripStatus.CANCELLED],
  [TripStatus.COMPLETED]: [],
  [TripStatus.CANCELLED]: [],
};

@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inactivityService: InactivityService,
    @Optional() private readonly collectiveRouteService?: CollectiveRouteService,
    @Optional() private readonly trackingGateway?: TrackingGateway,
  ) {}

  async createTrip(userId: string, dto: CreateTripDto): Promise<Trip> {
    return this.prisma.trip.create({
      data: {
        userId,
        title: dto.title,
        status: TripStatus.PLANNED,
        startTime: dto.startTime ? new Date(dto.startTime) : undefined,
        endTime: dto.endTime ? new Date(dto.endTime) : undefined,
        startLat: dto.startLat,
        startLon: dto.startLon,
        endLat: dto.endLat,
        endLon: dto.endLon,
      },
    });
  }

  async getTrip(userId: string, tripId: string): Promise<Trip> {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
    });

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    if (trip.userId !== userId) {
      throw new ForbiddenException('You do not have access to this trip');
    }

    return trip;
  }

  async listTrips(userId: string): Promise<Trip[]> {
    return this.prisma.trip.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateTripStatus(
    userId: string,
    tripId: string,
    nextStatus: TripStatus,
  ): Promise<Trip> {
    const trip = await this.getTrip(userId, tripId);
    const allowed = VALID_TRIP_TRANSITIONS[trip.status];

    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(
        `Invalid trip status transition from ${trip.status} to ${nextStatus}`,
      );
    }

    const now = new Date();
    const updated = await this.prisma.trip.update({
      where: { id: tripId },
      data: {
        status: nextStatus,
        ...(nextStatus === TripStatus.ACTIVE && !trip.startTime
          ? { startTime: now }
          : {}),
        ...((nextStatus === TripStatus.COMPLETED ||
          nextStatus === TripStatus.CANCELLED) &&
        !trip.endTime
          ? { endTime: now }
          : {}),
      },
    });

    if (nextStatus === TripStatus.ACTIVE) {
      await this.inactivityService.scheduleInactivityCheck(tripId, userId);
      await this.syncGuardianSharesOnTripStart(userId, tripId);
    } else if (
      nextStatus === TripStatus.COMPLETED ||
      nextStatus === TripStatus.CANCELLED
    ) {
      await this.inactivityService.cancelInactivity(tripId);
      if (nextStatus === TripStatus.COMPLETED && this.collectiveRouteService) {
        await this.collectiveRouteService.recordCompletedTrip(userId, tripId);
      }
      await this.syncGuardianSharesOnTripEnd(userId, tripId);
    }

    return updated;
  }

  private async syncGuardianSharesOnTripStart(
    userId: string,
    tripId: string,
  ): Promise<void> {
    try {
      const autoConsent = await this.prisma.userConsent?.findUnique({
        where: {
          userId_consentType: {
            userId,
            consentType: 'GUARDIAN_AUTO_SHARE_TRIPS',
          },
        },
        select: { granted: true },
      });

      if (autoConsent?.granted) {
        const acceptedGuardians =
          (await this.prisma.guardianContact?.findMany({
            where: {
              userId,
              status: GuardianInviteStatus.ACCEPTED,
            },
          })) ?? [];

        const expiresAt = new Date(Date.now() + 8 * 60 * 60_000);
        await Promise.all(
          acceptedGuardians.map((g) =>
            this.prisma.tripShare?.upsert({
              where: {
                tripId_guardianContactId: {
                  tripId,
                  guardianContactId: g.id,
                },
              },
              create: {
                tripId,
                ownerUserId: userId,
                guardianContactId: g.id,
                guardianUserId: g.guardianUserId,
                active: true,
                expiresAt,
              },
              update: {
                guardianUserId: g.guardianUserId,
                active: true,
                expiresAt,
              },
            }),
          ),
        );
      }

      const activeShares =
        (await this.prisma.tripShare?.findMany({
          where: {
            tripId,
            active: true,
            guardianUserId: { not: null },
          },
          select: { guardianUserId: true },
        })) ?? [];

      const guardianUserIds = activeShares
        .map((s) => s.guardianUserId)
        .filter((id): id is string => Boolean(id));
      if (guardianUserIds.length > 0) {
        this.trackingGateway?.broadcastGuardianShareUpdated(guardianUserIds, {
          tripId,
          ownerUserId: userId,
          active: true,
        });
      }
    } catch (err) {
      this.logger.warn(`Failed syncing guardian shares on trip start: ${err}`);
    }
  }

  private async syncGuardianSharesOnTripEnd(
    userId: string,
    tripId: string,
  ): Promise<void> {
    try {
      const activeShares =
        (await this.prisma.tripShare?.findMany({
          where: { tripId, active: true },
          select: { id: true, guardianUserId: true },
        })) ?? [];
      if (activeShares.length === 0) return;

      await this.prisma.tripShare?.updateMany({
        where: { tripId, active: true },
        data: { active: false },
      });

      const guardianUserIds = Array.from(
        new Set(
          activeShares
            .map((s) => s.guardianUserId)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      for (const guardianId of guardianUserIds) {
        await this.trackingGateway?.revokeGuardianAccessFromTrip(
          guardianId,
          tripId,
        );
        this.trackingGateway?.broadcastGuardianShareUpdated([guardianId], {
          tripId,
          ownerUserId: userId,
          active: false,
        });
      }
    } catch (err) {
      this.logger.warn(`Failed closing guardian shares on trip end: ${err}`);
    }
  }

  async safeCheck(userId: string, tripId: string) {
    await this.getTrip(userId, tripId);
    return this.inactivityService.markSafe(tripId, userId);
  }

  async recordHarshEvent(
    userId: string,
    tripId: string,
    dto: RecordHarshEventDto,
  ): Promise<HarshEvent> {
    await this.getTrip(userId, tripId);

    const event = await this.prisma.harshEvent.create({
      data: {
        tripId,
        type: dto.type,
        lat: dto.lat,
        lon: dto.lon,
        timestamp: dto.timestamp ? new Date(dto.timestamp) : new Date(),
      },
    });

    this.logger.log(
      `Recorded harsh event [${dto.type}] for trip=${tripId} at (${dto.lat}, ${dto.lon})`,
    );

    return event;
  }

  async updateDestination(
    userId: string,
    tripId: string,
    dto: UpdateTripDestinationDto,
  ): Promise<Trip> {
    const trip = await this.getTrip(userId, tripId);

    if (
      trip.status !== TripStatus.PLANNED &&
      trip.status !== TripStatus.ACTIVE
    ) {
      throw new BadRequestException(
        `Cannot update destination for a ${trip.status} trip`,
      );
    }

    const updatedTrip = await this.prisma.trip.update({
      where: { id: tripId },
      data: {
        endLat: dto.endLat,
        endLon: dto.endLon,
      },
    });

    if (this.prisma.routeCache?.deleteMany) {
      await this.prisma.routeCache.deleteMany({ where: { tripId } });
    }

    return updatedTrip;
  }
}

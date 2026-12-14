import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { HarshEventType, Prisma, Role, TripStatus } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  validate,
} from 'class-validator';
import { GeofencingService } from '../geofencing/geofencing.service';
import { CommunityReportsService } from '../maps/community-reports.service';
import { CreateCommunityReportDto } from '../maps/dto/night-intelligence.dto';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CommuterSafetyService } from '../role-modules/commuter-safety.service';
import { DriverGuardianService } from '../role-modules/driver-guardian.service';
import {
  DriverFatigueCheckInDto,
  HealthcareBuddyCheckInDto,
  TriggerWorkplaceDuressDto,
} from '../role-modules/dto/role-modules.dto';
import { HospitalGuardianService } from '../role-modules/hospital-guardian.service';
import { TrackingService } from '../tracking/tracking.service';
import { TripsService } from '../trips/trips.service';
import {
  SyncActionDto,
  SyncActionType,
  SyncBatchDto,
} from './dto/sync-batch.dto';

const SYNC_DEDUPE_TTL_SECONDS = 7 * 24 * 60 * 60;

class SyncLocationPayload {
  @IsUUID()
  tripId!: string;

  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracy?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  speed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(360)
  heading?: number;
}

class SyncTripStatusPayload {
  @IsUUID()
  tripId!: string;

  @IsEnum(TripStatus)
  status!: TripStatus;
}

class SyncGeofencePayload {
  @IsUUID()
  tripId!: string;

  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;
}

class SyncEmergencyPayload {
  @IsOptional()
  @IsUUID()
  tripId?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

class SyncHarshEventPayload {
  @IsUUID()
  tripId!: string;

  @IsEnum(HarshEventType)
  type!: HarshEventType;

  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lon!: number;
}

class SyncCommuterArrivalPayload {
  @IsUUID()
  journeyId!: string;

  @IsIn(['ARRIVED', 'ASSISTANCE_REQUESTED'])
  outcome!: 'ARRIVED' | 'ASSISTANCE_REQUESTED';

  @IsOptional()
  @IsString()
  @MaxLength(240)
  assistanceNote?: string;
}

export interface SyncBatchError {
  clientId: string;
  reason: string;
}

export interface SyncBatchResult {
  processed: number;
  skipped: number;
  errors: SyncBatchError[];
}

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly trackingService: TrackingService,
    private readonly tripsService: TripsService,
    private readonly geofencingService: GeofencingService,
    @Optional() private readonly notificationService?: NotificationService,
    @Optional()
    private readonly communityReportsService?: CommunityReportsService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly driverGuardianService?: DriverGuardianService,
    @Optional() private readonly commuterSafetyService?: CommuterSafetyService,
    @Optional() private readonly hospitalGuardianService?: HospitalGuardianService,
  ) {}

  async processBatch(
    userId: string,
    dto: SyncBatchDto,
  ): Promise<SyncBatchResult> {
    let processed = 0;
    let skipped = 0;
    const errors: SyncBatchError[] = [];

    for (const action of dto.actions) {
      const dedupeKey = `sync:dedupe:${userId}:${action.clientId}`;
      const existing = await this.redis.get(dedupeKey);

      if (existing !== null) {
        skipped += 1;
        continue;
      }

      try {
        await this.dispatchAction(userId, action);
        await this.redis.set(dedupeKey, '1', SYNC_DEDUPE_TTL_SECONDS);
        processed += 1;
      } catch (error: unknown) {
        const reason =
          error instanceof Error ? error.message : 'Failed to process action';
        this.logger.warn(
          `Sync action failed (user=${userId}, clientId=${action.clientId}, type=${action.type}): ${reason}`,
        );
        errors.push({ clientId: action.clientId, reason });
      }
    }

    return { processed, skipped, errors };
  }

  private async dispatchAction(
    userId: string,
    action: SyncActionDto,
  ): Promise<void> {
    switch (action.type) {
      case SyncActionType.LOCATION: {
        const payload = await this.validatePayload(
          SyncLocationPayload,
          action.payload,
        );
        const isHistoricalOfflineFix =
          Number.isFinite(Date.parse(action.occurredAt)) &&
          Date.now() - Date.parse(action.occurredAt) > 5 * 60 * 1000;
        await this.trackingService.ingestLocation(
          payload.tripId,
          userId,
          {
            lat: payload.lat,
            lon: payload.lon,
            accuracy: payload.accuracy,
            speed: payload.speed,
            heading: payload.heading,
            timestamp: action.occurredAt,
          },
          {
            skipThrottle: true,
            allowStaleTimestamp: true,
            skipLiveDeviation: isHistoricalOfflineFix,
          },
        );
        return;
      }

      case SyncActionType.TRIP_STATUS: {
        const payload = await this.validatePayload(
          SyncTripStatusPayload,
          action.payload,
        );
        await this.tripsService.updateTripStatus(
          userId,
          payload.tripId,
          payload.status,
        );
        return;
      }

      case SyncActionType.GEOFENCE_CHECK: {
        const payload = await this.validatePayload(
          SyncGeofencePayload,
          action.payload,
        );
        await this.geofencingService.checkGeofence(userId, payload.tripId, {
          lat: payload.lat,
          lon: payload.lon,
        });
        return;
      }

      case SyncActionType.EMERGENCY: {
        if (this.notificationService) {
          const payload = await this.validatePayload(
            SyncEmergencyPayload,
            action.payload,
          );
          await this.notificationService.triggerEmergency(userId, {
            tripId: payload.tripId,
            clientId: action.clientId,
            metadata: payload.metadata as Prisma.InputJsonValue,
          });
        }
        return;
      }

      case SyncActionType.HARSH_EVENT: {
        const payload = await this.validatePayload(
          SyncHarshEventPayload,
          action.payload,
        );
        await this.tripsService.recordHarshEvent(userId, payload.tripId, {
          type: payload.type,
          lat: payload.lat,
          lon: payload.lon,
          timestamp: action.occurredAt,
        });
        return;
      }

      case SyncActionType.COMMUNITY_REPORT: {
        if (this.communityReportsService) {
          const payload = await this.validatePayload(
            CreateCommunityReportDto,
            action.payload,
          );
          await this.communityReportsService.createReport(userId, {
            ...payload,
            occurredAt: payload.occurredAt ?? action.occurredAt,
          });
        }
        return;
      }

      case SyncActionType.DRIVER_FATIGUE_CHECKIN: {
        await this.assertRolePermission(userId, 'role:driver');
        if (this.driverGuardianService) {
          const payload = await this.validatePayload(
            DriverFatigueCheckInDto,
            action.payload,
          );
          await this.driverGuardianService.recordFatigueCheckIn(userId, {
            ...payload,
            clientId: payload.clientId ?? action.clientId,
          });
        }
        return;
      }

      case SyncActionType.COMMUTER_ARRIVAL_CONFIRM: {
        await this.assertRolePermission(userId, 'navigation:use');
        if (this.commuterSafetyService) {
          const payload = await this.validatePayload(
            SyncCommuterArrivalPayload,
            action.payload,
          );
          await this.commuterSafetyService.confirmArrivalOrAssist(
            userId,
            payload.journeyId,
            {
              outcome: payload.outcome,
              assistanceNote: payload.assistanceNote,
              clientConfirmId: action.clientId,
            },
          );
        }
        return;
      }

      case SyncActionType.HEALTHCARE_SILENT_SOS: {
        await this.assertRolePermission(userId, 'role:healthcare');
        if (this.hospitalGuardianService) {
          const payload = await this.validatePayload(
            TriggerWorkplaceDuressDto,
            action.payload,
          );
          await this.hospitalGuardianService.triggerDuress(userId, {
            ...payload,
            clientId: payload.clientId ?? action.clientId,
          });
        }
        return;
      }

      case SyncActionType.HEALTHCARE_BUDDY_CHECKIN: {
        await this.assertRolePermission(userId, 'role:healthcare');
        if (this.hospitalGuardianService) {
          const payload = await this.validatePayload(
            HealthcareBuddyCheckInDto,
            action.payload,
          );
          await this.hospitalGuardianService.recordBuddyCheckIn(userId, {
            ...payload,
            clientId: payload.clientId ?? action.clientId,
          });
        }
        return;
      }
    }
  }

  private async assertRolePermission(
    userId: string,
    permissionCode: string,
  ): Promise<void> {
    if (!this.prisma) return;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        userRoles: {
          where: { isActive: true },
          select: {
            role: {
              select: {
                permissions: {
                  select: { permission: { select: { code: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!user) {
      throw new ForbiddenException('User not found');
    }
    if (user.role === Role.ADMIN) return;
    const held = user.userRoles.some((ur) =>
      ur.role.permissions.some((rp) => rp.permission.code === permissionCode),
    );
    if (!held) {
      throw new ForbiddenException(
        `Missing required role permission: ${permissionCode}`,
      );
    }
  }

  private async validatePayload<T extends object>(
    cls: new () => T,
    raw: Record<string, unknown>,
  ): Promise<T> {
    const instance = plainToInstance(cls, raw);
    const validationErrors = await validate(instance, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    if (validationErrors.length > 0) {
      const messages = validationErrors
        .map((err) => Object.values(err.constraints ?? {}).join(', '))
        .filter(Boolean)
        .join('; ');
      throw new BadRequestException(messages || 'Invalid sync action payload');
    }
    return instance;
  }
}

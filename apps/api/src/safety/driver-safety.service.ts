import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  AppRoleCode,
  DriverSensitivityMode,
  GuardianInviteStatus,
  VehicleCategory,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UpsertDriverSafetyProfileDto } from './dto/safety.dto';

export const DRIVER_DETECTION_LIMITATIONS_NOTICE =
  'Smartphone motion sensors (accelerometer, gyroscope, GPS speed) help detect probable impacts, but cannot guarantee 100% accident detection. Severe phone drops, deep potholes, or sensor loss may trigger false prompts or missed events.';

@Injectable()
export class DriverSafetyService {
  constructor(private readonly prisma: PrismaService) {}

  async getDriverSafetyProfile(userId: string) {
    const [profile, guardians, consents] = await Promise.all([
      this.prisma.driverSafetyProfile.findUnique({ where: { userId } }),
      this.prisma.guardianContact.findMany({
        where: { userId, status: GuardianInviteStatus.ACCEPTED },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.userConsent.findMany({
        where: {
          userId,
          consentType: {
            in: [
              'ACCIDENT_DETECTION',
              'EMERGENCY_LOCATION_SHARING',
              'ROUTE_DEVIATION_MONITORING',
            ],
          },
        },
      }),
    ]);

    return {
      profile: profile ?? {
        userId,
        enabled: false,
        vehicleCategory: VehicleCategory.CAR,
        accidentDetectionConsent: false,
        emergencyLocationConsent: false,
        routeDeviationConsent: true,
        confirmationCountdownSec: 25,
        sensitivityMode: DriverSensitivityMode.STANDARD,
        primaryGuardianContactId: null,
        consentGrantedAt: null,
      },
      guardians,
      consents,
      limitationsNotice: DRIVER_DETECTION_LIMITATIONS_NOTICE,
    };
  }

  async upsertDriverSafetyProfile(
    userId: string,
    dto: UpsertDriverSafetyProfileDto,
  ) {
    if (dto.enabled && !dto.accidentDetectionConsent) {
      throw new BadRequestException(
        'Consent for sensor-based accident detection is required to enable Driver Safety Mode.',
      );
    }
    if (dto.enabled && !dto.emergencyLocationConsent) {
      throw new BadRequestException(
        'Consent for emergency live location sharing is required to enable Driver Safety Mode.',
      );
    }

    if (dto.primaryGuardianContactId) {
      const guardian = await this.prisma.guardianContact.findUnique({
        where: { id: dto.primaryGuardianContactId },
        select: { id: true, userId: true },
      });
      if (!guardian || guardian.userId !== userId) {
        throw new ForbiddenException(
          'Primary emergency guardian must belong to your account.',
        );
      }
    }

    const now = new Date();
    const profile = await this.prisma.driverSafetyProfile.upsert({
      where: { userId },
      create: {
        userId,
        enabled: dto.enabled,
        vehicleCategory: dto.vehicleCategory,
        accidentDetectionConsent: dto.accidentDetectionConsent,
        emergencyLocationConsent: dto.emergencyLocationConsent,
        routeDeviationConsent: dto.routeDeviationConsent ?? true,
        confirmationCountdownSec: dto.confirmationCountdownSec ?? 25,
        sensitivityMode:
          dto.sensitivityMode ?? DriverSensitivityMode.STANDARD,
        primaryGuardianContactId: dto.primaryGuardianContactId ?? null,
        consentGrantedAt:
          dto.accidentDetectionConsent && dto.emergencyLocationConsent
            ? now
            : null,
      },
      update: {
        enabled: dto.enabled,
        vehicleCategory: dto.vehicleCategory,
        accidentDetectionConsent: dto.accidentDetectionConsent,
        emergencyLocationConsent: dto.emergencyLocationConsent,
        ...(dto.routeDeviationConsent !== undefined
          ? { routeDeviationConsent: dto.routeDeviationConsent }
          : {}),
        ...(dto.confirmationCountdownSec !== undefined
          ? { confirmationCountdownSec: dto.confirmationCountdownSec }
          : {}),
        ...(dto.sensitivityMode !== undefined
          ? { sensitivityMode: dto.sensitivityMode }
          : {}),
        ...(dto.primaryGuardianContactId !== undefined
          ? {
              primaryGuardianContactId: dto.primaryGuardianContactId || null,
            }
          : {}),
        consentGrantedAt:
          dto.accidentDetectionConsent && dto.emergencyLocationConsent
            ? now
            : null,
      },
    });

    await Promise.all([
      this.syncConsent(
        userId,
        'ACCIDENT_DETECTION',
        dto.accidentDetectionConsent,
        now,
      ),
      this.syncConsent(
        userId,
        'EMERGENCY_LOCATION_SHARING',
        dto.emergencyLocationConsent,
        now,
      ),
      ...(dto.routeDeviationConsent !== undefined
        ? [
            this.syncConsent(
              userId,
              'ROUTE_DEVIATION_MONITORING',
              dto.routeDeviationConsent,
              now,
            ),
          ]
        : []),
    ]);

    if (dto.enabled) {
      await this.prisma.occupationProfile.upsert({
        where: {
          userId_roleCode: { userId, roleCode: AppRoleCode.DRIVER },
        },
        create: {
          userId,
          roleCode: AppRoleCode.DRIVER,
          driverCategory: dto.vehicleCategory,
          vehicleType: dto.vehicleCategory,
        },
        update: {
          driverCategory: dto.vehicleCategory,
          vehicleType: dto.vehicleCategory,
        },
      });

      const driverRole = await this.prisma.roleDefinition.findUnique({
        where: { code: AppRoleCode.DRIVER },
        select: { id: true },
      });
      if (driverRole) {
        await this.prisma.userRole.upsert({
          where: { userId_roleId: { userId, roleId: driverRole.id } },
          create: {
            userId,
            roleId: driverRole.id,
            isActive: true,
            verified: false,
          },
          update: { isActive: true },
        });
      }
    }

    return {
      profile,
      limitationsNotice: DRIVER_DETECTION_LIMITATIONS_NOTICE,
    };
  }

  private async syncConsent(
    userId: string,
    consentType: string,
    granted: boolean,
    now: Date,
  ): Promise<void> {
    await this.prisma.userConsent.upsert({
      where: { userId_consentType: { userId, consentType } },
      create: {
        userId,
        consentType,
        granted,
        grantedAt: now,
        revokedAt: granted ? null : now,
      },
      update: {
        granted,
        revokedAt: granted ? null : now,
      },
    });
  }
}

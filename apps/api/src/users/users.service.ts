import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AppRoleCode,
  EmergencyContact,
  GuardianInviteStatus,
  OnboardingStatus,
  Prisma,
  Profession,
  Role,
  SavedPlaceCategory,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { CollectiveRouteService } from '../routing/collective-route.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { CreateGuardianDto } from './dto/create-guardian.dto';
import { EscalationConfigDto } from './dto/escalation-config.dto';
import {
  RegisterDeviceDto,
  RespondGuardianInviteDto,
  ShareTripDto,
  SwitchActiveRoleDto,
} from './dto/guardian-sharing.dto';
import { OnboardingDto } from './dto/onboarding.dto';
import { CreateSavedPlaceDto } from './dto/saved-place.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

const MAX_EMERGENCY_CONTACTS = 5;
const MAX_GUARDIANS = 3;

const USER_PROFILE_SELECT = {
  id: true,
  phone: true,
  name: true,
  email: true,
  role: true,
  profession: true,
  gender: true,
  homeLat: true,
  homeLon: true,
  escalationConfig: true,
  onboardingStatus: true,
  onboardingStep: true,
  onboardingCompletedAt: true,
  activeRoleCode: true,
  routePreferences: true,
  guardians: true,
  occupationProfiles: true,
  consents: true,
  userRoles: {
    where: { isActive: true },
    select: {
      verified: true,
      role: {
        select: {
          code: true,
          name: true,
          permissions: {
            select: {
              permission: { select: { code: true } },
            },
          },
        },
      },
    },
  },
  createdAt: true,
  updatedAt: true,
  profile: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly collectiveRouteService?: CollectiveRouteService,
    @Optional() private readonly trackingGateway?: TrackingGateway,
  ) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: USER_PROFILE_SELECT,
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!Array.isArray((user as { userRoles?: unknown[] }).userRoles)) {
      return user;
    }

    const roleRecords = (
      user as unknown as {
        userRoles: Array<{
          verified: boolean;
          role: {
            code: AppRoleCode;
            name: string;
            permissions: Array<{ permission: { code: string } }>;
          };
        }>;
      }
    ).userRoles;

    const roles = roleRecords.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(
        roleRecords.flatMap((ur) =>
          (ur.role.permissions ?? []).map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      ...user,
      roles,
      permissions,
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    await this.getProfile(userId);

    const hasProfileFields =
      dto.avatarUrl !== undefined || dto.settings !== undefined;

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.email !== undefined ? { email: dto.email } : {}),
        ...(hasProfileFields
          ? {
              profile: {
                upsert: {
                  create: {
                    ...(dto.avatarUrl !== undefined
                      ? { avatarUrl: dto.avatarUrl }
                      : {}),
                    ...(dto.settings !== undefined
                      ? { settings: dto.settings }
                      : {}),
                  },
                  update: {
                    ...(dto.avatarUrl !== undefined
                      ? { avatarUrl: dto.avatarUrl }
                      : {}),
                    ...(dto.settings !== undefined
                      ? { settings: dto.settings }
                      : {}),
                  },
                },
              },
            }
          : {}),
      },
      select: USER_PROFILE_SELECT,
    });
  }

  async createContact(userId: string, dto: CreateContactDto) {
    const existingCount = await this.prisma.emergencyContact.count({
      where: { userId },
    });

    if (existingCount >= MAX_EMERGENCY_CONTACTS) {
      throw new BadRequestException(
        `Maximum of ${MAX_EMERGENCY_CONTACTS} emergency contacts allowed`,
      );
    }

    return this.prisma.emergencyContact.create({
      data: {
        userId,
        name: dto.name,
        phone: dto.phone,
        relation: dto.relation,
        priority: dto.priority ?? 1,
        ...(dto.fcmToken !== undefined ? { fcmToken: dto.fcmToken } : {}),
      },
    });
  }

  async listContacts(userId: string) {
    return this.prisma.emergencyContact.findMany({
      where: { userId },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async updateContact(
    userId: string,
    contactId: string,
    dto: UpdateContactDto,
  ) {
    await this.findOwnedContact(userId, contactId);

    return this.prisma.emergencyContact.update({
      where: { id: contactId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.relation !== undefined ? { relation: dto.relation } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.fcmToken !== undefined ? { fcmToken: dto.fcmToken } : {}),
      },
    });
  }

  async deleteContact(userId: string, contactId: string) {
    await this.findOwnedContact(userId, contactId);

    return this.prisma.emergencyContact.delete({
      where: { id: contactId },
    });
  }

  async updateOnboarding(userId: string, dto: OnboardingDto) {
    await this.getProfile(userId);

    if ((dto.homeLat !== undefined) !== (dto.homeLon !== undefined)) {
      throw new BadRequestException(
        'homeLat and homeLon must be provided together',
      );
    }

    const requestedRoles = dto.roles ?? [];
    if (
      requestedRoles.includes(AppRoleCode.ADMIN) ||
      dto.activeRoleCode === AppRoleCode.ADMIN
    ) {
      throw new ForbiddenException('Cannot self-assign ADMIN role');
    }

    if (
      dto.activeRoleCode &&
      requestedRoles.length > 0 &&
      !requestedRoles.includes(dto.activeRoleCode)
    ) {
      throw new BadRequestException(
        'activeRoleCode must be one of the selected roles',
      );
    }

    const mappedProfession =
      dto.profession ??
      this.mapRoleToLegacyProfession(dto.activeRoleCode ?? requestedRoles[0]);

    const isCompleting = dto.complete !== false;
    const effectiveRoles: AppRoleCode[] =
      requestedRoles.length > 0
        ? requestedRoles
        : isCompleting && dto.activeRoleCode
          ? [dto.activeRoleCode]
          : isCompleting
            ? [this.mapLegacyProfessionToRole(mappedProfession)]
            : [];

    if (this.prisma.roleDefinition && this.prisma.userRole && effectiveRoles.length > 0) {
      const roleDefs = await this.prisma.roleDefinition.findMany({
        where: { code: { in: effectiveRoles } },
      });
      for (const roleDef of roleDefs) {
        await this.prisma.userRole.upsert({
          where: { userId_roleId: { userId, roleId: roleDef.id } },
          create: { userId, roleId: roleDef.id, isActive: true, verified: false },
          update: { isActive: true },
        });
      }
    }

    if (this.prisma.occupationProfile && dto.occupationProfiles) {
      for (const occ of dto.occupationProfiles) {
        if (occ.roleCode === AppRoleCode.ADMIN) {
          throw new ForbiddenException('Cannot create ADMIN occupation profile');
        }
        await this.prisma.occupationProfile.upsert({
          where: { userId_roleCode: { userId, roleCode: occ.roleCode } },
          create: {
            userId,
            roleCode: occ.roleCode,
            workplaceName: occ.workplaceName,
            workplaceType: occ.workplaceType,
            workLocation: occ.workLocation,
            shiftType: occ.shiftType,
            deliveryPlatform: occ.deliveryPlatform,
            workCategory: occ.workCategory,
            driverCategory: occ.driverCategory,
            vehicleType: occ.vehicleType,
            institution: occ.institution,
            travelPurpose: occ.travelPurpose,
            ...(occ.preferences !== undefined
              ? { preferences: occ.preferences as Prisma.InputJsonValue }
              : {}),
          },
          update: {
            ...(occ.workplaceName !== undefined
              ? { workplaceName: occ.workplaceName }
              : {}),
            ...(occ.workplaceType !== undefined
              ? { workplaceType: occ.workplaceType }
              : {}),
            ...(occ.workLocation !== undefined
              ? { workLocation: occ.workLocation }
              : {}),
            ...(occ.shiftType !== undefined ? { shiftType: occ.shiftType } : {}),
            ...(occ.deliveryPlatform !== undefined
              ? { deliveryPlatform: occ.deliveryPlatform }
              : {}),
            ...(occ.workCategory !== undefined
              ? { workCategory: occ.workCategory }
              : {}),
            ...(occ.driverCategory !== undefined
              ? { driverCategory: occ.driverCategory }
              : {}),
            ...(occ.vehicleType !== undefined
              ? { vehicleType: occ.vehicleType }
              : {}),
            ...(occ.institution !== undefined
              ? { institution: occ.institution }
              : {}),
            ...(occ.travelPurpose !== undefined
              ? { travelPurpose: occ.travelPurpose }
              : {}),
            ...(occ.preferences !== undefined
              ? { preferences: occ.preferences as Prisma.InputJsonValue }
              : {}),
          },
        });
      }
    }

    if (this.prisma.userConsent && dto.consents) {
      for (const consent of dto.consents) {
        await this.prisma.userConsent.upsert({
          where: {
            userId_consentType: { userId, consentType: consent.consentType },
          },
          create: {
            userId,
            consentType: consent.consentType,
            granted: consent.granted,
            version: consent.version ?? '1.0',
            grantedAt: new Date(),
            revokedAt: consent.granted ? null : new Date(),
          },
          update: {
            granted: consent.granted,
            version: consent.version ?? '1.0',
            ...(consent.granted
              ? { grantedAt: new Date(), revokedAt: null }
              : { revokedAt: new Date() }),
          },
        });
        if (
          consent.consentType === 'PATTERN_ANALYSIS' &&
          !consent.granted &&
          this.collectiveRouteService
        ) {
          await this.collectiveRouteService.revokeUserContributions(userId);
        }
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(mappedProfession !== undefined ? { profession: mappedProfession } : {}),
        ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
        ...(dto.homeLat !== undefined ? { homeLat: dto.homeLat } : {}),
        ...(dto.homeLon !== undefined ? { homeLon: dto.homeLon } : {}),
        ...(dto.activeRoleCode !== undefined
          ? { activeRoleCode: dto.activeRoleCode }
          : effectiveRoles[0]
            ? { activeRoleCode: effectiveRoles[0] }
            : {}),
        ...(dto.routePreferences !== undefined
          ? {
              routePreferences:
                dto.routePreferences as unknown as Prisma.InputJsonValue,
            }
          : {}),
        onboardingStatus: isCompleting
          ? OnboardingStatus.COMPLETED
          : OnboardingStatus.IN_PROGRESS,
        onboardingStep: isCompleting
          ? 'COMPLETED'
          : (dto.onboardingStep ?? 'OCCUPATION_DETAILS'),
        ...(isCompleting ? { onboardingCompletedAt: new Date() } : {}),
      },
      select: USER_PROFILE_SELECT,
    });

    // Link any pending guardian invites for this user's phone
    if (updated.phone && this.prisma.guardianContact?.updateMany) {
      await this.prisma.guardianContact.updateMany({
        where: { phone: updated.phone, guardianUserId: null },
        data: { guardianUserId: userId },
      });
    }

    return updated;
  }

  private mapRoleToLegacyProfession(role?: AppRoleCode): Profession | undefined {
    if (!role) return undefined;
    switch (role) {
      case AppRoleCode.DELIVERY_PARTNER:
        return Profession.DELIVERY;
      case AppRoleCode.NURSE:
      case AppRoleCode.DOCTOR:
      case AppRoleCode.HOSPITAL_STAFF:
        return Profession.NURSE;
      case AppRoleCode.STUDENT:
        return Profession.STUDENT;
      default:
        return Profession.GENERAL;
    }
  }

  private mapLegacyProfessionToRole(profession?: Profession): AppRoleCode {
    switch (profession) {
      case Profession.DELIVERY:
        return AppRoleCode.DELIVERY_PARTNER;
      case Profession.NURSE:
        return AppRoleCode.NURSE;
      case Profession.STUDENT:
        return AppRoleCode.STUDENT;
      default:
        return AppRoleCode.GENERAL_COMMUTER;
    }
  }

  async switchActiveRole(userId: string, dto: SwitchActiveRoleDto) {
    if (dto.roleCode === AppRoleCode.ADMIN) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (user?.role !== Role.ADMIN) {
        throw new ForbiddenException('Cannot switch to ADMIN role');
      }
    }

    const assignment = await this.prisma.userRole.findFirst({
      where: {
        userId,
        isActive: true,
        role: { code: dto.roleCode },
      },
    });
    if (!assignment) {
      throw new ForbiddenException(
        `You do not hold active role ${dto.roleCode}`,
      );
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: { activeRoleCode: dto.roleCode },
      select: USER_PROFILE_SELECT,
    });
  }

  async getDriverContext(userId: string) {
    const profile = await this.prisma.occupationProfile.findUnique({
      where: {
        userId_roleCode: { userId, roleCode: AppRoleCode.DRIVER },
      },
    });
    return {
      roleCode: AppRoleCode.DRIVER,
      profile,
      capabilities: ['navigation', 'night_safety_routes', 'sos', 'harsh_events'],
    };
  }

  async getDeliveryContext(userId: string) {
    const profile = await this.prisma.occupationProfile.findUnique({
      where: {
        userId_roleCode: { userId, roleCode: AppRoleCode.DELIVERY_PARTNER },
      },
    });
    return {
      roleCode: AppRoleCode.DELIVERY_PARTNER,
      profile,
      capabilities: ['navigation', 'bicycle_safe_routes', 'sos', 'harsh_events'],
    };
  }

  async registerDevice(userId: string, dto: RegisterDeviceDto) {
    if (!dto.pushToken) {
      return this.prisma.userDevice.create({
        data: {
          userId,
          platform: dto.platform,
          deviceName: dto.deviceName,
        },
      });
    }
    return this.prisma.userDevice.upsert({
      where: { userId_pushToken: { userId, pushToken: dto.pushToken } },
      create: {
        userId,
        platform: dto.platform,
        deviceName: dto.deviceName,
        pushToken: dto.pushToken,
      },
      update: {
        platform: dto.platform,
        deviceName: dto.deviceName,
        lastSeenAt: new Date(),
      },
    });
  }

  async listGuardianInvites(userId: string) {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true },
    });
    return this.prisma.guardianContact.findMany({
      where: {
        OR: [
          { guardianUserId: userId },
          ...(me?.phone ? [{ phone: me.phone }] : []),
        ],
      },
      include: {
        user: { select: { id: true, name: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async respondToGuardianInvite(
    userId: string,
    inviteId: string,
    dto: RespondGuardianInviteDto,
  ) {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true },
    });
    const invite = await this.prisma.guardianContact.findUnique({
      where: { id: inviteId },
    });
    if (!invite) {
      throw new NotFoundException('Guardian invite not found');
    }
    const isTarget =
      invite.guardianUserId === userId ||
      (me?.phone !== undefined && invite.phone === me.phone);
    if (!isTarget) {
      throw new ForbiddenException('This guardian invite is not addressed to you');
    }

    const updated = await this.prisma.guardianContact.update({
      where: { id: inviteId },
      data: {
        guardianUserId: userId,
        status: dto.accept
          ? GuardianInviteStatus.ACCEPTED
          : GuardianInviteStatus.DECLINED,
        acceptedAt: dto.accept ? new Date() : null,
      },
    });

    if (dto.accept && this.prisma.roleDefinition && this.prisma.userRole) {
      const guardianRole = await this.prisma.roleDefinition.findUnique({
        where: { code: AppRoleCode.GUARDIAN },
      });
      if (guardianRole) {
        await this.prisma.userRole.upsert({
          where: { userId_roleId: { userId, roleId: guardianRole.id } },
          create: { userId, roleId: guardianRole.id, isActive: true, verified: true },
          update: { isActive: true },
        });
      }
    }

    return updated;
  }

  async shareTripWithGuardian(
    userId: string,
    tripId: string,
    dto: ShareTripDto,
  ) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) {
      throw new NotFoundException('Trip not found');
    }
    if (trip.userId !== userId) {
      throw new ForbiddenException('You do not own this trip');
    }

    const guardian = await this.prisma.guardianContact.findUnique({
      where: { id: dto.guardianContactId },
    });
    if (!guardian || guardian.userId !== userId) {
      throw new ForbiddenException('Guardian contact not owned by you');
    }
    if (
      guardian.status === GuardianInviteStatus.DECLINED ||
      guardian.status === GuardianInviteStatus.REVOKED
    ) {
      throw new ForbiddenException(
        'Cannot share a trip with a declined or revoked guardian',
      );
    }

    const expiresAt = dto.expiresInMinutes
      ? new Date(Date.now() + dto.expiresInMinutes * 60_000)
      : null;

    const share = await this.prisma.tripShare.upsert({
      where: {
        tripId_guardianContactId: {
          tripId,
          guardianContactId: guardian.id,
        },
      },
      create: {
        tripId,
        ownerUserId: userId,
        guardianContactId: guardian.id,
        guardianUserId: guardian.guardianUserId,
        active: true,
        expiresAt,
      },
      update: {
        guardianUserId: guardian.guardianUserId,
        active: true,
        expiresAt,
      },
    });

    if (
      guardian.guardianUserId &&
      guardian.status === GuardianInviteStatus.ACCEPTED
    ) {
      this.trackingGateway?.broadcastGuardianShareUpdated(
        [guardian.guardianUserId],
        {
          tripId,
          ownerUserId: userId,
          active: true,
        },
      );
    }

    return share;
  }

  async revokeTripShare(
    userId: string,
    tripId: string,
    guardianContactId: string,
  ) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) {
      throw new NotFoundException('Trip not found');
    }
    if (trip.userId !== userId) {
      throw new ForbiddenException('You do not own this trip');
    }

    const share = await this.prisma.tripShare.findUnique({
      where: {
        tripId_guardianContactId: { tripId, guardianContactId },
      },
    });
    if (!share) {
      throw new NotFoundException('Trip share not found');
    }

    const updated = await this.prisma.tripShare.update({
      where: { id: share.id },
      data: { active: false },
    });

    if (share.guardianUserId) {
      await this.trackingGateway?.revokeGuardianAccessFromTrip(
        share.guardianUserId,
        tripId,
      );
      this.trackingGateway?.broadcastGuardianShareUpdated(
        [share.guardianUserId],
        {
          tripId,
          ownerUserId: userId,
          active: false,
        },
      );
    }

    return updated;
  }

  async listSharedTripsForGuardian(guardianUserId: string) {
    const now = new Date();
    return this.prisma.tripShare.findMany({
      where: {
        active: true,
        guardianUserId,
        guardianContact: {
          status: GuardianInviteStatus.ACCEPTED,
        },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        owner: { select: { id: true, name: true, phone: true } },
        trip: {
          select: {
            id: true,
            title: true,
            status: true,
            startLat: true,
            startLon: true,
            endLat: true,
            endLon: true,
            startTime: true,
            updatedAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSharedTripDetailForGuardian(guardianUserId: string, tripId: string) {
    const now = new Date();
    const share = await this.prisma.tripShare.findFirst({
      where: {
        tripId,
        active: true,
        guardianUserId,
        guardianContact: {
          status: GuardianInviteStatus.ACCEPTED,
        },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        owner: { select: { id: true, name: true, phone: true } },
        trip: {
          include: {
            locations: {
              orderBy: { timestamp: 'desc' },
              take: 25,
            },
          },
        },
      },
    });

    if (!share) {
      throw new ForbiddenException(
        'You do not have an accepted active share for this trip',
      );
    }

    return share;
  }

  async createGuardian(userId: string, dto: CreateGuardianDto) {
    const existingCount = await this.prisma.guardianContact.count({
      where: {
        userId,
        status: {
          in: [GuardianInviteStatus.PENDING, GuardianInviteStatus.ACCEPTED],
        },
      },
    });

    if (existingCount >= MAX_GUARDIANS) {
      throw new BadRequestException(
        `Maximum of ${MAX_GUARDIANS} guardians allowed`,
      );
    }

    const existingPhone = await this.prisma.guardianContact.findUnique({
      where: {
        userId_phone: {
          userId,
          phone: dto.phone,
        },
      },
    });

    if (
      existingPhone &&
      existingPhone.status !== GuardianInviteStatus.DECLINED &&
      existingPhone.status !== GuardianInviteStatus.REVOKED
    ) {
      throw new BadRequestException(
        'Guardian with this phone number already exists',
      );
    }

    const matchedGuardianUser = await this.prisma.user.findUnique({
      where: { phone: dto.phone },
      select: { id: true },
    });

    if (existingPhone) {
      return this.prisma.guardianContact.update({
        where: { id: existingPhone.id },
        data: {
          guardianUserId: matchedGuardianUser?.id ?? null,
          name: dto.name,
          relation: dto.relation,
          priority: dto.priority ?? existingCount + 1,
          status: GuardianInviteStatus.PENDING,
          acceptedAt: null,
        },
      });
    }

    return this.prisma.guardianContact.create({
      data: {
        userId,
        guardianUserId: matchedGuardianUser?.id ?? null,
        name: dto.name,
        phone: dto.phone,
        relation: dto.relation,
        priority: dto.priority ?? existingCount + 1,
      },
    });
  }

  async listGuardians(userId: string) {
    return this.prisma.guardianContact.findMany({
      where: { userId },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async deleteGuardian(userId: string, guardianId: string) {
    const guardian = await this.prisma.guardianContact.findUnique({
      where: { id: guardianId },
    });

    if (!guardian) {
      throw new NotFoundException('Guardian contact not found');
    }

    if (guardian.userId !== userId) {
      throw new ForbiddenException('You do not own this guardian contact');
    }

    const deleted = await this.prisma.guardianContact.delete({
      where: { id: guardianId },
    });

    if (guardian.guardianUserId) {
      await this.trackingGateway?.revokeGuardianAccessFromTrip(
        guardian.guardianUserId,
      );
      this.trackingGateway?.broadcastPairingEvent(
        [guardian.guardianUserId],
        'guardian:link_revoked',
        { ownerUserId: userId, guardianContactId: guardianId },
      );
    }

    return deleted;
  }

  async updateEscalationConfig(userId: string, dto: EscalationConfigDto) {
    const user = await this.getProfile(userId);
    const existingConfig =
      (user.escalationConfig as Record<string, unknown>) || {
        push: true,
        sms: true,
        call: true,
        smsDelay: 120,
        callDelay: 300,
      };

    const newConfig = {
      ...existingConfig,
      ...dto,
    };

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        escalationConfig: newConfig as Prisma.InputJsonValue,
      },
      select: USER_PROFILE_SELECT,
    });
  }

  async getJourneyPatterns(userId: string) {
    const consent = this.prisma.userConsent?.findUnique
      ? await this.prisma.userConsent.findUnique({
          where: {
            userId_consentType: { userId, consentType: 'PATTERN_ANALYSIS' },
          },
        })
      : null;

    if (!consent || !consent.granted || consent.revokedAt !== null) {
      return {
        consentRequired: true,
        message:
          'Journey pattern analysis is disabled until you grant PATTERN_ANALYSIS consent.',
        patterns: null,
      };
    }

    const trips = await this.prisma.trip.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        startLat: true,
        startLon: true,
        endLat: true,
        endLon: true,
        startTime: true,
        createdAt: true,
      },
    });

    const harshEvents = this.prisma.harshEvent?.findMany
      ? await this.prisma.harshEvent.findMany({
          where: { trip: { userId } },
          orderBy: { timestamp: 'desc' },
          take: 100,
          select: { type: true, lat: true, lon: true, timestamp: true },
        })
      : [];

    const hourBuckets = new Map<number, number>();
    const destClusters = new Map<
      string,
      { lat: number; lon: number; count: number; sampleTitle?: string | null }
    >();

    for (const t of trips) {
      const refTime = t.startTime ?? t.createdAt;
      const hour = refTime.getHours();
      hourBuckets.set(hour, (hourBuckets.get(hour) ?? 0) + 1);

      if (t.endLat !== null && t.endLon !== null) {
        const key = `${t.endLat.toFixed(2)},${t.endLon.toFixed(2)}`;
        const prev = destClusters.get(key);
        if (prev) {
          prev.count += 1;
        } else {
          destClusters.set(key, {
            lat: Number(t.endLat.toFixed(4)),
            lon: Number(t.endLon.toFixed(4)),
            count: 1,
            sampleTitle: t.title,
          });
        }
      }
    }

    const commonDepartureHours = Array.from(hourBuckets.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([hour, count]) => ({
        window: `${String(hour).padStart(2, '0')}:00-${String((hour + 1) % 24).padStart(2, '0')}:00`,
        tripCount: count,
      }));

    const frequentDestinations = Array.from(destClusters.values())
      .filter((d) => d.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const harshBreakdown: Record<string, number> = {};
    for (const he of harshEvents) {
      harshBreakdown[he.type] = (harshBreakdown[he.type] ?? 0) + 1;
    }

    return {
      consentRequired: false,
      method: 'EXPLAINABLE_DESCRIPTIVE_STATS',
      disclaimer:
        'Descriptive summary of your own recorded trips only; does not predict criminal activity or individual behavior.',
      patterns: {
        totalTripsAnalyzed: trips.length,
        commonDepartureHours,
        frequentDestinations,
        totalHarshEvents: harshEvents.length,
        harshBreakdown,
      },
    };
  }

  async listSavedPlaces(userId: string) {
    if (!this.prisma.savedPlace?.findMany) {
      return [];
    }
    return this.prisma.savedPlace.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }],
      take: 25,
    });
  }

  async createSavedPlace(userId: string, dto: CreateSavedPlaceDto) {
    if (!this.prisma.savedPlace?.create) {
      throw new BadRequestException('Saved places storage is unavailable');
    }
    const existingCount = await this.prisma.savedPlace.count({
      where: { userId },
    });
    if (existingCount >= 20) {
      throw new BadRequestException('Maximum of 20 saved places allowed');
    }
    return this.prisma.savedPlace.create({
      data: {
        userId,
        label: dto.label.trim(),
        category: dto.category ?? SavedPlaceCategory.FAVORITE,
        address: dto.address.trim(),
        lat: dto.lat,
        lon: dto.lon,
      },
    });
  }

  async deleteSavedPlace(userId: string, placeId: string) {
    if (!this.prisma.savedPlace?.findUnique) {
      throw new NotFoundException('Saved place not found');
    }
    const place = await this.prisma.savedPlace.findUnique({
      where: { id: placeId },
    });
    if (!place) {
      throw new NotFoundException('Saved place not found');
    }
    if (place.userId !== userId) {
      throw new ForbiddenException('You do not own this saved place');
    }
    await this.prisma.savedPlace.delete({ where: { id: placeId } });
    return { deleted: true, id: placeId };
  }

  private async findOwnedContact(
    userId: string,
    contactId: string,
  ): Promise<EmergencyContact> {
    const contact = await this.prisma.emergencyContact.findUnique({
      where: { id: contactId },
    });

    if (!contact) {
      throw new NotFoundException('Emergency contact not found');
    }

    if (contact.userId !== userId) {
      throw new ForbiddenException('You do not own this emergency contact');
    }

    return contact;
  }
}

export { UsersService as ProfileService };

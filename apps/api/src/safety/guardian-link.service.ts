import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AppRoleCode,
  DeliveryStatus,
  EmergencyEventState,
  GuardianInviteStatus,
  PairingRequestStatus,
  TripStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import { decodePolyline } from '../routing/polyline.util';
import { TrimmedRouteData } from '../routing/routing.service';
import {
  ClaimPairingCodeDto,
  CreatePairingCodeDto,
  RespondPairingRequestDto,
  StartLocationSharingDto,
  StopLocationSharingDto,
} from './dto/safety.dto';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_GUARDIANS = 3;
const MAX_PAIRING_ATTEMPTS = 6;
const PAIRING_LOCK_TTL_SECONDS = 10 * 60;
export const AUTO_SHARE_TRIPS_CONSENT = 'GUARDIAN_AUTO_SHARE_TRIPS';

export type LocationFreshness = 'LIVE' | 'STALE' | 'OFFLINE' | 'NOT_SHARING';

export function extractPairingCodeInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { code?: unknown };
      if (typeof parsed.code === 'string') {
        return normalizePairingCode(parsed.code);
      }
    } catch {
      // Fall back to plain code normalization
    }
  }
  const urlMatch = /[?&]code=([a-zA-Z0-9-]+)/i.exec(trimmed);
  if (urlMatch?.[1]) {
    return normalizePairingCode(urlMatch[1]);
  }
  return normalizePairingCode(trimmed);
}

export function normalizePairingCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function hashPairingCode(normalizedCode: string): string {
  return createHash('sha256').update(normalizedCode).digest('hex');
}

export function computeFreshness(timestamp?: Date | null): LocationFreshness {
  if (!timestamp) return 'OFFLINE';
  const ageSec = (Date.now() - timestamp.getTime()) / 1000;
  if (ageSec <= 45) return 'LIVE';
  if (ageSec <= 300) return 'STALE';
  return 'OFFLINE';
}

function generateHumanCode(): { raw: string; formatted: string } {
  const bytes = randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return {
    raw: chars,
    formatted: `${chars.slice(0, 4)}-${chars.slice(4)}`,
  };
}

function maskPhone(phone?: string | null): string | null {
  if (!phone) return null;
  if (phone.length <= 4) return '****';
  return `${'*'.repeat(Math.max(2, phone.length - 4))}${phone.slice(-4)}`;
}

@Injectable()
export class GuardianLinkService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly trackingGateway?: TrackingGateway,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async createPairingCode(ownerUserId: string, dto: CreatePairingCodeDto) {
    const activeGuardianCount = await this.prisma.guardianContact.count({
      where: {
        userId: ownerUserId,
        status: GuardianInviteStatus.ACCEPTED,
      },
    });
    if (activeGuardianCount >= MAX_GUARDIANS) {
      throw new BadRequestException(
        `Maximum of ${MAX_GUARDIANS} active linked guardians allowed.`,
      );
    }

    // Expire previous unclaimed codes from this user so only the latest code stays active
    await this.prisma.guardianPairingRequest.updateMany?.({
      where: {
        ownerUserId,
        status: PairingRequestStatus.PENDING_CLAIM,
      },
      data: { status: PairingRequestStatus.EXPIRED },
    });

    const ttlMinutes = dto.ttlMinutes ?? 10;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const { raw, formatted } = generateHumanCode();
    const codeHash = hashPairingCode(raw);

    const request = await this.prisma.guardianPairingRequest.create({
      data: {
        ownerUserId,
        codeHash,
        codePrefix: raw.slice(0, 4),
        guardianLabel: dto.guardianLabel?.trim() || null,
        status: PairingRequestStatus.PENDING_CLAIM,
        expiresAt,
      },
    });

    const qrPayload = JSON.stringify({
      type: 'noctowl-guardian-pair',
      code: formatted,
      expiresAt: request.expiresAt.toISOString(),
    });

    return {
      requestId: request.id,
      pairingCode: formatted,
      qrPayload,
      expiresAt: request.expiresAt,
      ttlMinutes,
      status: request.status,
    };
  }

  private async recordFailedPairingAttempt(guardianUserId: string): Promise<void> {
    if (!this.redis) return;
    try {
      const key = `pairing:attempts:${guardianUserId}`;
      const raw = await this.redis.get(key);
      const next = (raw ? Number(raw) : 0) + 1;
      await this.redis.set(key, String(next), PAIRING_LOCK_TTL_SECONDS);
    } catch {
      // Non-fatal
    }
  }

  async claimPairingCode(guardianUserId: string, dto: ClaimPairingCodeDto) {
    if (this.redis) {
      const attemptsRaw = await this.redis
        .get(`pairing:attempts:${guardianUserId}`)
        .catch(() => null);
      if (attemptsRaw && Number(attemptsRaw) >= MAX_PAIRING_ATTEMPTS) {
        throw new HttpException(
          'Too many invalid pairing attempts. Please wait 10 minutes before trying again.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const normalized = extractPairingCodeInput(dto.code);
    if (normalized.length < 6) {
      await this.recordFailedPairingAttempt(guardianUserId);
      throw new BadRequestException('Invalid pairing code format.');
    }

    const codeHash = hashPairingCode(normalized);
    const request = await this.prisma.guardianPairingRequest.findUnique({
      where: { codeHash },
      include: {
        owner: { select: { id: true, name: true } },
      },
    });

    if (!request) {
      await this.recordFailedPairingAttempt(guardianUserId);
      throw new NotFoundException('Pairing code not found or invalid.');
    }

    if (request.ownerUserId === guardianUserId) {
      throw new BadRequestException(
        'You cannot link your own account as your own guardian.',
      );
    }

    if (request.expiresAt <= new Date()) {
      await this.prisma.guardianPairingRequest.update({
        where: { id: request.id },
        data: { status: PairingRequestStatus.EXPIRED },
      });
      await this.recordFailedPairingAttempt(guardianUserId);
      throw new BadRequestException('Pairing code has expired.');
    }

    if (request.status !== PairingRequestStatus.PENDING_CLAIM) {
      await this.recordFailedPairingAttempt(guardianUserId);
      throw new BadRequestException(
        `Pairing code cannot be claimed in status ${request.status}.`,
      );
    }

    const guardianUser = await this.prisma.user.findUnique({
      where: { id: guardianUserId },
      select: { id: true, name: true },
    });

    const now = new Date();
    const resolvedRelationship =
      dto.relationship?.trim() || request.relationship;
    const resolvedLabel =
      dto.guardianLabel?.trim() || guardianUser?.name || request.guardianLabel;

    // Enforce single-use atomicity when updateMany is available
    const lock = await this.prisma.guardianPairingRequest.updateMany?.({
      where: {
        id: request.id,
        status: PairingRequestStatus.PENDING_CLAIM,
      },
      data: {
        guardianUserId,
        relationship: resolvedRelationship,
        guardianLabel: resolvedLabel,
        status: PairingRequestStatus.PENDING_APPROVAL,
        claimedAt: now,
      },
    });
    if (lock && lock.count === 0) {
      throw new BadRequestException('Pairing code has already been used.');
    }

    const updated =
      lock && lock.count > 0
        ? {
            ...request,
            guardianUserId,
            relationship: resolvedRelationship,
            guardianLabel: resolvedLabel,
            status: PairingRequestStatus.PENDING_APPROVAL,
            claimedAt: now,
          }
        : await this.prisma.guardianPairingRequest.update({
            where: { id: request.id },
            data: {
              guardianUserId,
              relationship: resolvedRelationship,
              guardianLabel: resolvedLabel,
              status: PairingRequestStatus.PENDING_APPROVAL,
              claimedAt: now,
            },
          });

    if (this.redis) {
      await this.redis
        .set(`pairing:attempts:${guardianUserId}`, '0', 60)
        .catch(() => undefined);
    }

    this.trackingGateway?.broadcastPairingEvent(
      [request.ownerUserId],
      'pairing:requested',
      {
        requestId: updated.id,
        guardianLabel: updated.guardianLabel,
        relationship: updated.relationship,
        claimedAt: updated.claimedAt?.toISOString() ?? null,
      },
    );

    return {
      requestId: updated.id,
      status: updated.status,
      ownerName: request.owner?.name ?? 'NoctOwl Member',
      relationship: updated.relationship,
      claimedAt: updated.claimedAt,
      message:
        'Pairing request submitted. Access will stay locked until approved by the member on their NoctOwl app.',
    };
  }

  async listPairingRequests(userId: string) {
    const now = new Date();
    const [ownedRequests, claimedRequests] = await Promise.all([
      this.prisma.guardianPairingRequest.findMany({
        where: {
          ownerUserId: userId,
          status: {
            in: [
              PairingRequestStatus.PENDING_CLAIM,
              PairingRequestStatus.PENDING_APPROVAL,
              PairingRequestStatus.APPROVED,
            ],
          },
          OR: [
            { status: PairingRequestStatus.APPROVED },
            { expiresAt: { gt: now } },
          ],
        },
        include: {
          guardian: { select: { id: true, name: true, phone: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.guardianPairingRequest.findMany({
        where: {
          guardianUserId: userId,
        },
        include: {
          owner: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    return {
      ownedRequests: ownedRequests.map((r) => ({
        id: r.id,
        codePrefix: r.codePrefix,
        status: r.status,
        guardianLabel: r.guardianLabel,
        relationship: r.relationship,
        expiresAt: r.expiresAt,
        claimedAt: r.claimedAt,
        respondedAt: r.respondedAt,
        guardianName: r.guardian?.name ?? null,
        guardianPhoneMasked: maskPhone(r.guardian?.phone),
      })),
      claimedRequests: claimedRequests.map((r) => ({
        id: r.id,
        status: r.status,
        relationship: r.relationship,
        ownerName: r.owner?.name ?? 'NoctOwl Member',
        claimedAt: r.claimedAt,
        respondedAt: r.respondedAt,
      })),
    };
  }

  async respondToPairingRequest(
    ownerUserId: string,
    requestId: string,
    dto: RespondPairingRequestDto,
  ) {
    const request = await this.prisma.guardianPairingRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) {
      throw new NotFoundException('Pairing request not found.');
    }
    if (request.ownerUserId !== ownerUserId) {
      throw new ForbiddenException('Only the code creator can respond.');
    }
    if (request.status !== PairingRequestStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Pairing request cannot be responded to in status ${request.status}.`,
      );
    }
    if (!request.guardianUserId) {
      throw new BadRequestException('No guardian has claimed this request.');
    }

    const guardianUser = await this.prisma.user.findUnique({
      where: { id: request.guardianUserId },
      select: { id: true, name: true, phone: true },
    });
    if (!guardianUser) {
      throw new NotFoundException('Claiming guardian account no longer exists.');
    }

    const now = new Date();
    if (!dto.approve) {
      const rejected = await this.prisma.guardianPairingRequest.update({
        where: { id: request.id },
        data: {
          status: PairingRequestStatus.REJECTED,
          respondedAt: now,
        },
      });
      this.trackingGateway?.broadcastPairingEvent(
        [guardianUser.id],
        'pairing:responded',
        { requestId: rejected.id, approved: false, status: rejected.status },
      );
      return { request: rejected, guardianContact: null };
    }

    const activeCount = await this.prisma.guardianContact.count({
      where: {
        userId: ownerUserId,
        status: GuardianInviteStatus.ACCEPTED,
      },
    });
    if (activeCount >= MAX_GUARDIANS) {
      throw new BadRequestException(
        `Maximum of ${MAX_GUARDIANS} active guardians reached.`,
      );
    }

    const existingContact = await this.prisma.guardianContact.findUnique({
      where: {
        userId_phone: { userId: ownerUserId, phone: guardianUser.phone },
      },
    });

    const contact = existingContact
      ? await this.prisma.guardianContact.update({
          where: { id: existingContact.id },
          data: {
            guardianUserId: guardianUser.id,
            name:
              request.guardianLabel || guardianUser.name || existingContact.name,
            relation:
              dto.relationship?.trim() ||
              request.relationship ||
              existingContact.relation,
            status: GuardianInviteStatus.ACCEPTED,
            acceptedAt: now,
          },
        })
      : await this.prisma.guardianContact.create({
          data: {
            userId: ownerUserId,
            guardianUserId: guardianUser.id,
            name: request.guardianLabel || guardianUser.name || 'Guardian',
            phone: guardianUser.phone,
            relation: dto.relationship?.trim() || request.relationship || null,
            priority: activeCount + 1,
            status: GuardianInviteStatus.ACCEPTED,
            acceptedAt: now,
          },
        });

    const approved = await this.prisma.guardianPairingRequest.update({
      where: { id: request.id },
      data: {
        status: PairingRequestStatus.APPROVED,
        guardianContactId: contact.id,
        respondedAt: now,
      },
    });

    const guardianRole = await this.prisma.roleDefinition.findUnique({
      where: { code: AppRoleCode.GUARDIAN },
      select: { id: true },
    });
    if (guardianRole) {
      await this.prisma.userRole.upsert({
        where: {
          userId_roleId: { userId: guardianUser.id, roleId: guardianRole.id },
        },
        create: {
          userId: guardianUser.id,
          roleId: guardianRole.id,
          isActive: true,
          verified: true,
        },
        update: { isActive: true, verified: true },
      });
    }

    this.trackingGateway?.broadcastPairingEvent(
      [guardianUser.id],
      'pairing:responded',
      {
        requestId: approved.id,
        approved: true,
        status: approved.status,
        guardianContactId: contact.id,
      },
    );

    return { request: approved, guardianContact: contact };
  }

  async revokeGuardianLink(ownerUserId: string, guardianContactId: string) {
    const contact = await this.prisma.guardianContact.findUnique({
      where: { id: guardianContactId },
    });
    if (!contact) {
      throw new NotFoundException('Guardian link not found.');
    }
    if (contact.userId !== ownerUserId) {
      throw new ForbiddenException('You do not own this guardian link.');
    }

    const now = new Date();
    const updatedContact = await this.prisma.guardianContact.update({
      where: { id: guardianContactId },
      data: {
        status: GuardianInviteStatus.REVOKED,
      },
    });

    await this.prisma.tripShare.updateMany({
      where: { guardianContactId, ownerUserId, active: true },
      data: { active: false },
    });

    await this.prisma.guardianPairingRequest.updateMany({
      where: {
        ownerUserId,
        guardianContactId,
        status: PairingRequestStatus.APPROVED,
      },
      data: {
        status: PairingRequestStatus.REVOKED,
        revokedAt: now,
      },
    });

    if (contact.guardianUserId) {
      await this.trackingGateway?.revokeGuardianAccessFromTrip(
        contact.guardianUserId,
      );
      this.trackingGateway?.broadcastPairingEvent(
        [contact.guardianUserId],
        'guardian:link_revoked',
        {
          ownerUserId,
          guardianContactId,
          revokedAt: now.toISOString(),
        },
      );
    }

    return updatedContact;
  }

  async listLinkedMembersForGuardian(guardianUserId: string) {
    const links = await this.prisma.guardianContact.findMany({
      where: {
        guardianUserId,
        status: GuardianInviteStatus.ACCEPTED,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            activeRoleCode: true,
            driverSafetyProfile: {
              select: {
                enabled: true,
                vehicleCategory: true,
                emergencyLocationConsent: true,
              },
            },
            consents: {
              where: { consentType: 'EMERGENCY_LOCATION_SHARING' },
              select: { granted: true },
            },
          },
        },
      },
      orderBy: { acceptedAt: 'desc' },
    });

    const now = new Date();
    const results = await Promise.all(
      links.map(async (link) => {
        const ownerId = link.userId;
        const [activeShare, latestEmergency] = await Promise.all([
          this.prisma.tripShare.findFirst({
            where: {
              guardianContactId: link.id,
              active: true,
              trip: { status: TripStatus.ACTIVE },
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            include: {
              trip: {
                include: {
                  locations: { orderBy: { timestamp: 'desc' }, take: 30 },
                  routeCache: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          }),
          this.prisma.emergencyEvent.findFirst({
            where: {
              userId: ownerId,
              state: {
                in: [
                  EmergencyEventState.ESCALATED,
                  EmergencyEventState.NOTIFIED,
                ],
              },
            },
            include: {
              trip: {
                include: {
                  locations: { orderBy: { timestamp: 'desc' }, take: 30 },
                  routeCache: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          }),
        ]);

        const emergencyConsent = Boolean(
          link.user.driverSafetyProfile?.emergencyLocationConsent ||
            link.user.consents?.[0]?.granted,
        );

        const shareTrip = activeShare?.trip ?? null;
        const emergencyTrip =
          emergencyConsent && latestEmergency?.trip ? latestEmergency.trip : null;
        const visibleTrip = shareTrip ?? emergencyTrip;

        const canViewLocation = Boolean(
          shareTrip || (latestEmergency && emergencyConsent),
        );

        let latestLocation: {
          lat: number;
          lon: number;
          accuracy: number | null;
          speed: number | null;
          heading: number | null;
          timestamp: Date;
        } | null = null;
        let trail: Array<[number, number]> = [];
        let plannedRouteCoords: Array<[number, number]> = [];

        if (canViewLocation) {
          if (visibleTrip?.locations?.length) {
            const top = visibleTrip.locations[0];
            latestLocation = {
              lat: top.lat,
              lon: top.lon,
              accuracy: top.accuracy ?? null,
              speed: top.speed ?? null,
              heading: top.heading ?? null,
              timestamp: top.timestamp,
            };
            trail = [...visibleTrip.locations]
              .reverse()
              .map((l) => [l.lon, l.lat]);
          } else if (
            latestEmergency &&
            latestEmergency.lat != null &&
            latestEmergency.lon != null
          ) {
            latestLocation = {
              lat: latestEmergency.lat,
              lon: latestEmergency.lon,
              accuracy: latestEmergency.accuracyMeters ?? null,
              speed: null,
              heading: null,
              timestamp:
                latestEmergency.locationCapturedAt ?? latestEmergency.createdAt,
            };
          }

          if (visibleTrip?.routeCache?.routeData) {
            const rd = visibleTrip.routeCache
              .routeData as unknown as TrimmedRouteData;
            if (Array.isArray(rd?.trip?.legs)) {
              for (const leg of rd.trip.legs) {
                if (leg.shape) {
                  plannedRouteCoords.push(...decodePolyline(leg.shape));
                }
              }
            }
          }
        }

        const sharingStatus: LocationFreshness = canViewLocation
          ? computeFreshness(latestLocation?.timestamp)
          : 'NOT_SHARING';

        const navigationStatus:
          | 'ACTIVE_NAVIGATION'
          | 'LOCATION_SHARING'
          | 'COMPLETED'
          | 'IDLE' = !canViewLocation || !visibleTrip
          ? 'IDLE'
          : visibleTrip.status === TripStatus.COMPLETED
            ? 'COMPLETED'
            : visibleTrip.status === TripStatus.ACTIVE &&
                visibleTrip.title !== 'Live Location Sharing' &&
                visibleTrip.endLat != null
              ? 'ACTIVE_NAVIGATION'
              : visibleTrip.status === TripStatus.ACTIVE
                ? 'LOCATION_SHARING'
                : 'IDLE';

        return {
          guardianContactId: link.id,
          ownerUserId: ownerId,
          memberName: link.user.name || 'NoctOwl Member',
          relationship: link.relation,
          activeRoleCode: link.user.activeRoleCode,
          driverSafetyEnabled: Boolean(link.user.driverSafetyProfile?.enabled),
          vehicleCategory: link.user.driverSafetyProfile?.vehicleCategory ?? null,
          sharingActive: canViewLocation,
          sharingStatus,
          navigationStatus,
          latestLocation,
          activeTrip:
            canViewLocation && visibleTrip
              ? {
                  id: visibleTrip.id,
                  title: visibleTrip.title,
                  status: visibleTrip.status,
                  startTime: visibleTrip.startTime,
                  startLat: visibleTrip.startLat,
                  startLon: visibleTrip.startLon,
                  endLat: visibleTrip.endLat,
                  endLon: visibleTrip.endLon,
                  plannedRouteCoords,
                  trailCoords: trail,
                }
              : null,
          activeEmergency: latestEmergency
            ? {
                id: latestEmergency.id,
                source: latestEmergency.source,
                state: latestEmergency.state,
                lat: canViewLocation ? latestEmergency.lat : null,
                lon: canViewLocation ? latestEmergency.lon : null,
                accuracyMeters: canViewLocation
                  ? latestEmergency.accuracyMeters
                  : null,
                locationCapturedAt: latestEmergency.locationCapturedAt,
                escalatedAt: latestEmergency.escalatedAt,
                acknowledgedAt: latestEmergency.acknowledgedAt,
                createdAt: latestEmergency.createdAt,
              }
            : null,
          linkedAt: link.acceptedAt ?? link.createdAt,
        };
      }),
    );

    return results;
  }

  async listGuardianEmergencies(guardianUserId: string) {
    const links = await this.prisma.guardianContact.findMany({
      where: {
        guardianUserId,
        status: GuardianInviteStatus.ACCEPTED,
      },
      select: {
        userId: true,
        relation: true,
        user: {
          select: {
            name: true,
            driverSafetyProfile: { select: { emergencyLocationConsent: true } },
            consents: {
              where: { consentType: 'EMERGENCY_LOCATION_SHARING' },
              select: { granted: true },
            },
          },
        },
      },
    });

    if (links.length === 0) {
      return [];
    }

    const linkMap = new Map(links.map((l) => [l.userId, l]));
    const ownerIds = links.map((l) => l.userId);

    const events = await this.prisma.emergencyEvent.findMany({
      where: {
        userId: { in: ownerIds },
        state: {
          in: [
            EmergencyEventState.ESCALATED,
            EmergencyEventState.NOTIFIED,
            EmergencyEventState.RESOLVED,
          ],
        },
      },
      include: {
        deliveries: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return events.map((ev) => {
      const link = linkMap.get(ev.userId);
      const consent = Boolean(
        link?.user.driverSafetyProfile?.emergencyLocationConsent ||
          link?.user.consents?.[0]?.granted,
      );
      return {
        id: ev.id,
        ownerUserId: ev.userId,
        memberName: link?.user.name || 'NoctOwl Member',
        relationship: link?.relation ?? null,
        tripId: ev.tripId,
        source: ev.source,
        state: ev.state,
        confidenceScore: ev.confidenceScore,
        lat: consent ? ev.lat : null,
        lon: consent ? ev.lon : null,
        accuracyMeters: consent ? ev.accuracyMeters : null,
        locationCapturedAt: ev.locationCapturedAt,
        escalatedAt: ev.escalatedAt,
        acknowledgedAt: ev.acknowledgedAt,
        resolvedAt: ev.resolvedAt,
        resolutionReason: ev.resolutionReason,
        createdAt: ev.createdAt,
        deliveries: ev.deliveries.map((d) => ({
          id: d.id,
          channel: d.channel,
          status: d.status,
          recipientName: d.recipientName,
          targetMasked: d.targetMasked,
          failureReason: d.failureReason,
          deliveredAt: d.deliveredAt,
        })),
      };
    });
  }

  async acknowledgeEmergencyAsGuardian(
    guardianUserId: string,
    eventId: string,
  ) {
    const event = await this.prisma.emergencyEvent.findUnique({
      where: { id: eventId },
    });
    if (!event) {
      throw new NotFoundException('Emergency event not found.');
    }

    const link = await this.prisma.guardianContact.findFirst({
      where: {
        userId: event.userId,
        guardianUserId,
        status: GuardianInviteStatus.ACCEPTED,
      },
    });
    if (!link) {
      throw new ForbiddenException(
        'You are not an accepted guardian for this event.',
      );
    }

    const updated = await this.prisma.emergencyEvent.update({
      where: { id: event.id },
      data: {
        acknowledgedAt: event.acknowledgedAt ?? new Date(),
        acknowledgedByUserId: event.acknowledgedByUserId ?? guardianUserId,
      },
    });

    await this.prisma.emergencyNotificationDelivery.updateMany({
      where: {
        emergencyEventId: event.id,
        guardianUserId,
      },
      data: {
        status: DeliveryStatus.ACKNOWLEDGED,
      },
    });

    return updated;
  }

  async getLocationSharingStatus(userId: string) {
    const now = new Date();
    const [activeShares, autoShareConsent, guardians] = await Promise.all([
      this.prisma.tripShare.findMany({
        where: {
          ownerUserId: userId,
          active: true,
          guardianContact: { status: GuardianInviteStatus.ACCEPTED },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        include: {
          trip: { select: { id: true, title: true, status: true } },
          guardianContact: {
            select: { id: true, name: true, relation: true, guardianUserId: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.userConsent.findUnique({
        where: {
          userId_consentType: {
            userId,
            consentType: AUTO_SHARE_TRIPS_CONSENT,
          },
        },
        select: { granted: true },
      }),
      this.prisma.guardianContact.findMany({
        where: { userId, status: GuardianInviteStatus.ACCEPTED },
        orderBy: { priority: 'asc' },
      }),
    ]);

    const activeShareTrip =
      activeShares.find((s) => s.trip?.status === TripStatus.ACTIVE)?.trip ??
      activeShares[0]?.trip ??
      null;

    return {
      sharingActive: activeShares.length > 0 && activeShareTrip !== null,
      activeTripId: activeShareTrip?.id ?? null,
      activeTripTitle: activeShareTrip?.title ?? null,
      activeTripStatus: activeShareTrip?.status ?? null,
      autoShareTrips: Boolean(autoShareConsent?.granted),
      sharedGuardians: activeShares.map((s) => ({
        guardianContactId: s.guardianContact.id,
        name: s.guardianContact.name,
        relation: s.guardianContact.relation,
        expiresAt: s.expiresAt,
      })),
      acceptedGuardianCount: guardians.length,
    };
  }

  async updateAutoSharePreference(userId: string, autoShareTrips: boolean) {
    const now = new Date();
    await this.prisma.userConsent.upsert({
      where: {
        userId_consentType: {
          userId,
          consentType: AUTO_SHARE_TRIPS_CONSENT,
        },
      },
      create: {
        userId,
        consentType: AUTO_SHARE_TRIPS_CONSENT,
        granted: autoShareTrips,
        grantedAt: now,
        revokedAt: autoShareTrips ? null : now,
      },
      update: {
        granted: autoShareTrips,
        revokedAt: autoShareTrips ? null : now,
      },
    });
    return { autoShareTrips };
  }

  async startLocationSharingSession(
    userId: string,
    dto: StartLocationSharingDto,
  ) {
    const guardians = await this.prisma.guardianContact.findMany({
      where: {
        userId,
        status: GuardianInviteStatus.ACCEPTED,
        ...(dto.guardianContactIds?.length
          ? { id: { in: dto.guardianContactIds } }
          : {}),
      },
      orderBy: { priority: 'asc' },
    });

    if (guardians.length === 0) {
      throw new BadRequestException(
        'Link and approve at least one guardian before starting live location sharing.',
      );
    }

    let targetTrip = dto.tripId
      ? await this.prisma.trip.findUnique({ where: { id: dto.tripId } })
      : await this.prisma.trip.findFirst({
          where: { userId, status: TripStatus.ACTIVE },
          orderBy: { updatedAt: 'desc' },
        });

    if (targetTrip && targetTrip.userId !== userId) {
      throw new ForbiddenException('You do not own this trip.');
    }

    if (!targetTrip) {
      targetTrip = await this.prisma.trip.create({
        data: {
          userId,
          title: 'Live Location Sharing',
          status: TripStatus.ACTIVE,
          startTime: new Date(),
        },
      });
    } else if (targetTrip.status === TripStatus.PLANNED) {
      targetTrip = await this.prisma.trip.update({
        where: { id: targetTrip.id },
        data: {
          status: TripStatus.ACTIVE,
          startTime: targetTrip.startTime ?? new Date(),
        },
      });
    } else if (
      targetTrip.status === TripStatus.COMPLETED ||
      targetTrip.status === TripStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'Cannot share a completed or cancelled trip.',
      );
    }

    const durationMinutes = dto.durationMinutes ?? 180;
    const expiresAt = new Date(Date.now() + durationMinutes * 60_000);

    await Promise.all(
      guardians.map((g) =>
        this.prisma.tripShare.upsert({
          where: {
            tripId_guardianContactId: {
              tripId: targetTrip.id,
              guardianContactId: g.id,
            },
          },
          create: {
            tripId: targetTrip.id,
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

    const guardianUserIds = guardians
      .map((g) => g.guardianUserId)
      .filter((id): id is string => Boolean(id));
    if (guardianUserIds.length > 0) {
      this.trackingGateway?.broadcastGuardianShareUpdated(guardianUserIds, {
        tripId: targetTrip.id,
        ownerUserId: userId,
        active: true,
      });
    }

    return {
      tripId: targetTrip.id,
      tripTitle: targetTrip.title,
      expiresAt,
      sharedWithCount: guardians.length,
    };
  }

  async stopLocationSharingSession(
    userId: string,
    dto: StopLocationSharingDto,
  ) {
    const activeShares = await this.prisma.tripShare.findMany({
      where: {
        ownerUserId: userId,
        active: true,
        ...(dto.tripId ? { tripId: dto.tripId } : {}),
      },
      include: {
        trip: { select: { id: true, title: true, status: true } },
      },
    });

    if (activeShares.length === 0) {
      return { stoppedCount: 0 };
    }

    await this.prisma.tripShare.updateMany({
      where: {
        id: { in: activeShares.map((s) => s.id) },
      },
      data: { active: false },
    });

    // If any stopped share was a standalone "Live Location Sharing" session, complete it cleanly
    const standaloneIds = Array.from(
      new Set(
        activeShares
          .filter(
            (s) =>
              s.trip?.title === 'Live Location Sharing' &&
              s.trip?.status === TripStatus.ACTIVE,
          )
          .map((s) => s.tripId),
      ),
    );
    if (standaloneIds.length > 0) {
      await this.prisma.trip.updateMany({
        where: { id: { in: standaloneIds }, userId },
        data: { status: TripStatus.COMPLETED, endTime: new Date() },
      });
    }

    const notifiedPairs = new Set<string>();
    for (const share of activeShares) {
      if (!share.guardianUserId) continue;
      const pairKey = `${share.guardianUserId}:${share.tripId}`;
      if (notifiedPairs.has(pairKey)) continue;
      notifiedPairs.add(pairKey);
      await this.trackingGateway?.revokeGuardianAccessFromTrip(
        share.guardianUserId,
        share.tripId,
      );
      this.trackingGateway?.broadcastGuardianShareUpdated(
        [share.guardianUserId],
        {
          tripId: share.tripId,
          ownerUserId: userId,
          active: false,
        },
      );
    }

    return { stoppedCount: activeShares.length };
  }
}

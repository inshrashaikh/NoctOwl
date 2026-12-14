import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AppRoleCode,
  BuddyRequestStatus,
  ConfidentialIncidentStatus,
  DuressAlertStatus,
  EscortRequestType,
  GuardianInviteStatus,
  HealthcareBuddySessionStatus,
  NotificationType,
  ReportSeverity,
  Role,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { randomBytes } from 'crypto';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateBuddyRequestDto,
  CreateConfidentialIncidentDto,
  EscalateConfidentialIncidentDto,
  HealthcareBuddyCheckInDto,
  IncidentAttachmentInputDto,
  RespondBuddyRequestDto,
  RespondDuressAlertDto,
  StartHealthcareBuddySessionDto,
  TriggerWorkplaceDuressDto,
  UpdateConfidentialIncidentDto,
  UpdateDuressLocationDto,
} from './dto/role-modules.dto';
import {
  ROLE_SAFETY_TIMERS_QUEUE,
  RoleSafetyTimerJobData,
} from './role-safety-timers.processor';

const DEFAULT_ACK_TIMEOUT_SECONDS = 120;

export interface ActiveWorkplaceResponder {
  userId: string;
  roleLabel: string;
}

/**
 * Hospital Night Safety service for Doctor, Nurse, Intern & Hospital Staff roles.
 * Implements:
 * 1. Silent SOS & Rapid Response (peer/admin responder dispatch, live location streaming, ack timer + escalation)
 * 2. Staff Escort & Night-Shift Buddy Check-Ins (request/claim/ack/start/complete + missed check-in escalation)
 * 3. Confidential Incident Reporting (identity masking, evidence refs, strict RBAC, timestamped audit logs)
 */
@Injectable()
export class HospitalGuardianService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @InjectQueue(ROLE_SAFETY_TIMERS_QUEUE)
    private readonly timerQueue?: Queue<RoleSafetyTimerJobData>,
    @Optional() private readonly notificationService?: NotificationService,
    @Optional() private readonly escalationService?: GuardianEscalationService,
  ) {}

  async getDashboard(userId: string) {
    const workplaceName = await this.resolveWorkplaceName(userId);

    const [duressAlerts, escortRequests, activeBuddySession, myReports, guardians] =
      await Promise.all([
        this.prisma.workplaceDuressAlert.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 8,
        }),
        this.prisma.staffBuddyRequest.findMany({
          where: {
            OR: [
              { requesterId: userId },
              { accepterId: userId },
              {
                status: BuddyRequestStatus.OPEN,
                workplaceName,
              },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 15,
          include: {
            requester: { select: { id: true, name: true } },
            accepter: { select: { id: true, name: true } },
          },
        }),
        this.prisma.healthcareBuddySession.findFirst({
          where: {
            userId,
            status: { not: HealthcareBuddySessionStatus.ENDED },
          },
          orderBy: { startedAt: 'desc' },
        }),
        this.prisma.confidentialIncidentReport.findMany({
          where: { reporterId: userId },
          orderBy: { createdAt: 'desc' },
          take: 12,
          include: {
            attachments: true,
            auditLogs: { orderBy: { createdAt: 'asc' } },
          },
        }),
        this.prisma.guardianContact.findMany({
          where: { userId, status: GuardianInviteStatus.ACCEPTED },
          orderBy: { priority: 'asc' },
          select: { id: true, name: true, phone: true, relation: true, priority: true },
        }),
      ]);

    const buddySecondsUntilDue = activeBuddySession
      ? Math.max(
          0,
          Math.floor(
            (activeBuddySession.nextCheckInDueAt.getTime() - Date.now()) / 1000,
          ),
        )
      : null;

    return {
      workplaceName,
      duressAlerts,
      escortRequests,
      activeBuddySession,
      buddySecondsUntilDue,
      myConfidentialReports: myReports.map((r) => this.sanitizeOwnReport(r)),
      trustedContacts: guardians,
    };
  }

  // ---------- 1. SILENT SOS & RAPID RESPONSE ----------

  async triggerDuress(userId: string, dto: TriggerWorkplaceDuressDto) {
    if (dto.clientId) {
      const existing = await this.prisma.workplaceDuressAlert.findUnique({
        where: { userId_clientId: { userId, clientId: dto.clientId } },
      });
      if (existing) {
        return {
          deduplicated: true,
          alert: existing,
          respondersNotifiedCount: existing.notifiedResponderIds.length,
          notifiedResponders: [],
        };
      }
    }

    const workplaceName =
      dto.workplaceName?.trim() || (await this.resolveWorkplaceName(userId));
    const silentMode = dto.silentMode !== false;
    const ackTimeoutSeconds =
      dto.ackTimeoutSeconds ?? DEFAULT_ACK_TIMEOUT_SECONDS;
    const now = new Date();
    const ackDeadlineAt = new Date(now.getTime() + ackTimeoutSeconds * 1000);

    const responders = await this.findWorkplaceSafetyResponders(
      userId,
      workplaceName,
    );
    const notifiedResponderIds = responders.map((r) => r.userId);

    const alert = await this.prisma.workplaceDuressAlert.create({
      data: {
        userId,
        workplaceName,
        locationLabel: dto.locationLabel.trim(),
        lat: dto.lat ?? null,
        lon: dto.lon ?? null,
        locationUpdatedAt:
          dto.lat !== undefined && dto.lon !== undefined ? now : null,
        silentMode,
        ackTimeoutSeconds,
        ackDeadlineAt,
        notifiedResponderIds,
        clientId: dto.clientId ?? null,
        status: DuressAlertStatus.ACTIVE,
      },
    });

    if (this.notificationService) {
      await this.notificationService.triggerEmergency(userId, {
        title: silentMode
          ? 'Discreet Staff Silent SOS'
          : 'Hospital Staff Emergency Alert',
        body: `Location: ${dto.locationLabel.trim()} (${workplaceName}). Responder ack timer: ${ackTimeoutSeconds}s.`,
        metadata: {
          type: 'WORKPLACE_DURESS',
          alertId: alert.id,
          silentMode,
          workplaceName,
          lat: dto.lat,
          lon: dto.lon,
        },
      });

      for (const responder of responders) {
        await this.notificationService.sendSystemAlert(
          responder.userId,
          null,
          NotificationType.EMERGENCY,
          silentMode
            ? 'Silent Hospital SOS Alert'
            : 'Hospital Staff Emergency Alert',
          `${workplaceName} · ${dto.locationLabel.trim()} (${responder.roleLabel}). Acknowledge immediately.`,
          {
            type: 'HOSPITAL_DURESS_DISPATCH',
            alertId: alert.id,
            workplaceName,
            lat: dto.lat,
            lon: dto.lon,
          },
        );
      }
    }

    await this.scheduleDuressAckTimeout(alert.id, userId, ackTimeoutSeconds);

    return {
      deduplicated: false,
      alert,
      respondersNotifiedCount: responders.length,
      notifiedResponders: responders,
      honestFallbackNotice:
        responders.length === 0
          ? 'No active workplace coordinators or peer responders found online; guardians and auto-escalation timer armed.'
          : null,
    };
  }

  async updateDuressLocation(
    userId: string,
    alertId: string,
    dto: UpdateDuressLocationDto,
  ) {
    const alert = await this.prisma.workplaceDuressAlert.findUnique({
      where: { id: alertId },
    });
    if (!alert) {
      throw new NotFoundException('Silent SOS alert not found');
    }
    if (alert.userId !== userId) {
      throw new ForbiddenException(
        'Only the alert originator can stream location updates.',
      );
    }
    if (
      alert.status === DuressAlertStatus.RESOLVED ||
      alert.status === DuressAlertStatus.FALSE_ALARM
    ) {
      throw new BadRequestException(
        'Location sharing stops automatically once an alert is resolved.',
      );
    }

    return this.prisma.workplaceDuressAlert.update({
      where: { id: alertId },
      data: {
        lat: dto.lat,
        lon: dto.lon,
        locationUpdatedAt: new Date(),
      },
    });
  }

  async respondDuress(
    userId: string,
    alertId: string,
    dto: RespondDuressAlertDto,
    isAuthorizedResponder: boolean = false,
    isAdmin: boolean = false,
  ) {
    const alert = await this.prisma.workplaceDuressAlert.findUnique({
      where: { id: alertId },
    });
    if (!alert) {
      throw new NotFoundException('Silent SOS alert not found');
    }

    const isOwner = alert.userId === userId;
    if (!isOwner && !isAdmin && isAuthorizedResponder && alert.workplaceName) {
      const responderWorkplace = await this.resolveWorkplaceName(userId);
      const inNotifiedList =
        Array.isArray(alert.notifiedResponderIds) &&
        alert.notifiedResponderIds.includes(userId);
      const sameWorkplace =
        responderWorkplace.toLowerCase() === alert.workplaceName.toLowerCase();
      if (!inNotifiedList && !sameWorkplace) {
        throw new ForbiddenException(
          'You are not authorized to respond to alerts outside your workplace.',
        );
      }
    }
    if (dto.action === 'FALSE_ALARM' && !isOwner && !isAuthorizedResponder) {
      throw new ForbiddenException(
        'Only the originator or authorized safety responder may close a false alarm.',
      );
    }
    if (
      dto.action === 'ACKNOWLEDGE' &&
      !isAuthorizedResponder &&
      isOwner
    ) {
      throw new ForbiddenException(
        'Alert originator cannot acknowledge their own duress dispatch; cancel as FALSE_ALARM instead.',
      );
    }
    if (!isOwner && !isAuthorizedResponder) {
      throw new ForbiddenException(
        'Only authorized hospital responders, admins, or the alert creator may update this alert.',
      );
    }

    await this.cancelDuressAckTimeout(alertId);

    const responder = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });

    const nextStatus =
      dto.action === 'ACKNOWLEDGE'
        ? DuressAlertStatus.ACKNOWLEDGED
        : dto.action === 'RESOLVE'
          ? DuressAlertStatus.RESOLVED
          : DuressAlertStatus.FALSE_ALARM;

    return this.prisma.workplaceDuressAlert.update({
      where: { id: alertId },
      data: {
        status: nextStatus,
        responderId: userId,
        responderName: responder?.name || 'Authorized Responder',
        ...(dto.action === 'ACKNOWLEDGE'
          ? { acknowledgedAt: new Date() }
          : { resolvedAt: new Date() }),
        resolutionNote: dto.resolutionNote?.trim() || null,
      },
    });
  }

  // ---------- 2. STAFF ESCORT & BUDDY SYSTEM ----------

  async createBuddyOrEscortRequest(userId: string, dto: CreateBuddyRequestDto) {
    const workplaceName =
      dto.workplaceName?.trim() || (await this.resolveWorkplaceName(userId));
    const requestType = dto.requestType ?? EscortRequestType.STAFF_ESCORT;
    const start = new Date();
    const end = new Date(
      start.getTime() + (dto.departureWindowMinutes ?? 20) * 60 * 1000,
    );

    const created = await this.prisma.staffBuddyRequest.create({
      data: {
        requesterId: userId,
        requestType,
        workplaceName,
        originLabel: dto.originLabel.trim(),
        destinationLabel: dto.destinationLabel.trim(),
        meetupNote: dto.meetupNote?.trim() || null,
        departureWindowStart: start,
        departureWindowEnd: end,
        status: BuddyRequestStatus.OPEN,
      },
      include: {
        requester: { select: { id: true, name: true } },
      },
    });

    if (this.notificationService) {
      const responders = await this.findWorkplaceSafetyResponders(
        userId,
        workplaceName,
      );
      for (const responder of responders) {
        await this.notificationService.sendSystemAlert(
          responder.userId,
          null,
          NotificationType.TRIP_UPDATE,
          requestType === EscortRequestType.STAFF_ESCORT
            ? 'Hospital Staff Escort Requested'
            : 'Hospital Buddy Walk Requested',
          `${workplaceName}: ${created.originLabel} to ${created.destinationLabel}`,
          { type: 'HOSPITAL_ESCORT_REQUEST', escortRequestId: created.id },
        );
      }
    }

    return created;
  }

  async respondBuddyOrEscortRequest(
    userId: string,
    requestId: string,
    dto: RespondBuddyRequestDto,
    isAuthorizedResponder: boolean = false,
    isAdmin: boolean = false,
  ) {
    const req = await this.prisma.staffBuddyRequest.findUnique({
      where: { id: requestId },
    });
    if (!req) {
      throw new NotFoundException('Escort / buddy request not found');
    }

    const isParticipant =
      req.requesterId === userId || req.accepterId === userId;
    if (!isParticipant && !isAdmin && req.workplaceName) {
      const responderWorkplace = await this.resolveWorkplaceName(userId);
      if (responderWorkplace.toLowerCase() !== req.workplaceName.toLowerCase()) {
        throw new ForbiddenException(
          'You are not authorized to act on escort requests outside your workplace.',
        );
      }
    }

    const now = new Date();

    if (dto.action === 'ASSIGN' || dto.action === 'ACCEPT') {
      if (req.requesterId === userId) {
        throw new BadRequestException(
          'You cannot claim or accept your own escort request.',
        );
      }
      if (req.status !== BuddyRequestStatus.OPEN) {
        throw new BadRequestException(
          'Escort request is no longer open for claiming.',
        );
      }
      if (dto.action === 'ASSIGN' && !isAuthorizedResponder) {
        throw new ForbiddenException(
          'Only authorized workplace responders or admins may assign an escort.',
        );
      }
      const nextStatus =
        dto.action === 'ASSIGN'
          ? BuddyRequestStatus.ASSIGNED
          : BuddyRequestStatus.ACCEPTED;

      return this.prisma.staffBuddyRequest.update({
        where: { id: requestId },
        data: {
          accepterId: userId,
          status: nextStatus,
          ...(dto.action === 'ASSIGN'
            ? { assignedAt: now }
            : { acceptedAt: now }),
        },
        include: {
          requester: { select: { id: true, name: true } },
          accepter: { select: { id: true, name: true } },
        },
      });
    }

    if (!isParticipant && !isAuthorizedResponder) {
      throw new ForbiddenException(
        'Only assigned participants may update this escort request.',
      );
    }

    if (dto.action === 'ACKNOWLEDGE') {
      return this.prisma.staffBuddyRequest.update({
        where: { id: requestId },
        data: {
          accepterId: req.accepterId ?? userId,
          status: BuddyRequestStatus.ACKNOWLEDGED,
          acknowledgedAt: now,
        },
        include: {
          requester: { select: { id: true, name: true } },
          accepter: { select: { id: true, name: true } },
        },
      });
    }

    if (dto.action === 'CANCEL' && req.requesterId !== userId) {
      throw new ForbiddenException(
        'Only the requester can cancel this escort request.',
      );
    }

    const nextStatus =
      dto.action === 'START'
        ? BuddyRequestStatus.IN_PROGRESS
        : dto.action === 'COMPLETE'
          ? BuddyRequestStatus.COMPLETED
          : BuddyRequestStatus.CANCELLED;

    return this.prisma.staffBuddyRequest.update({
      where: { id: requestId },
      data: {
        status: nextStatus,
        ...(nextStatus === BuddyRequestStatus.IN_PROGRESS
          ? { startedAt: now }
          : {}),
        ...(nextStatus === BuddyRequestStatus.COMPLETED
          ? { completedAt: now }
          : {}),
      },
      include: {
        requester: { select: { id: true, name: true } },
        accepter: { select: { id: true, name: true } },
      },
    });
  }

  async startBuddySession(userId: string, dto: StartHealthcareBuddySessionDto) {
    const existing = await this.prisma.healthcareBuddySession.findFirst({
      where: {
        userId,
        status: { not: HealthcareBuddySessionStatus.ENDED },
      },
    });
    if (existing) {
      return existing;
    }

    const workplaceName =
      dto.workplaceName?.trim() || (await this.resolveWorkplaceName(userId));
    const interval = dto.checkInIntervalMinutes ?? 30;
    const grace = dto.graceMinutes ?? 5;
    const now = new Date();
    const nextDue = new Date(now.getTime() + interval * 60 * 1000);

    const session = await this.prisma.healthcareBuddySession.create({
      data: {
        userId,
        workplaceName,
        shiftLabel: dto.shiftLabel.trim(),
        buddyContactName: dto.buddyContactName?.trim() || null,
        buddyContactPhone: dto.buddyContactPhone?.trim() || null,
        checkInIntervalMinutes: interval,
        graceMinutes: grace,
        status: HealthcareBuddySessionStatus.ACTIVE,
        startedAt: now,
        nextCheckInDueAt: nextDue,
      },
    });

    await this.scheduleBuddyDue(session.id, userId, interval);
    return session;
  }

  async recordBuddyCheckIn(userId: string, dto: HealthcareBuddyCheckInDto) {
    if (dto.clientId) {
      const deduped = await this.prisma.healthcareBuddySession.findUnique({
        where: {
          userId_clientLastCheckInId: { userId, clientLastCheckInId: dto.clientId },
        },
      });
      if (deduped) {
        return { deduplicated: true, session: deduped };
      }
    }

    const session = await this.prisma.healthcareBuddySession.findUnique({
      where: { id: dto.sessionId },
    });
    if (!session) {
      throw new NotFoundException('Night-shift buddy session not found');
    }
    if (session.userId !== userId) {
      throw new ForbiddenException('You do not own this buddy session');
    }
    if (session.status === HealthcareBuddySessionStatus.ENDED) {
      throw new BadRequestException('Buddy session has already ended');
    }

    const now = new Date();
    const nextDue = new Date(
      now.getTime() + session.checkInIntervalMinutes * 60 * 1000,
    );

    const updated = await this.prisma.healthcareBuddySession.update({
      where: { id: session.id },
      data: {
        status: HealthcareBuddySessionStatus.ACTIVE,
        lastCheckInAt: now,
        nextCheckInDueAt: nextDue,
        ...(dto.clientId ? { clientLastCheckInId: dto.clientId } : {}),
      },
    });

    await this.cancelBuddyTimers(session.id);
    await this.scheduleBuddyDue(
      session.id,
      userId,
      session.checkInIntervalMinutes,
    );

    return { deduplicated: false, session: updated };
  }

  async endBuddySession(userId: string, sessionId: string) {
    const session = await this.prisma.healthcareBuddySession.findUnique({
      where: { id: sessionId },
    });
    if (!session) {
      throw new NotFoundException('Night-shift buddy session not found');
    }
    if (session.userId !== userId) {
      throw new ForbiddenException('You do not own this buddy session');
    }

    await this.cancelBuddyTimers(sessionId);

    return this.prisma.healthcareBuddySession.update({
      where: { id: sessionId },
      data: {
        status: HealthcareBuddySessionStatus.ENDED,
        endedAt: new Date(),
      },
    });
  }

  // ---------- 3. CONFIDENTIAL INCIDENT REPORTING ----------

  async createConfidentialIncident(
    userId: string,
    dto: CreateConfidentialIncidentDto,
  ) {
    const workplaceName =
      dto.workplaceName?.trim() || (await this.resolveWorkplaceName(userId));
    const referenceCode = `INC-${randomBytes(4).toString('hex').toUpperCase()}`;

    const created = await this.prisma.confidentialIncidentReport.create({
      data: {
        referenceCode,
        reporterId: userId,
        workplaceName,
        locationArea: dto.locationArea.trim(),
        lat: dto.lat ?? null,
        lon: dto.lon ?? null,
        category: dto.category,
        severity: dto.severity ?? ReportSeverity.HIGH,
        description: dto.description.trim(),
        isAnonymous: dto.isAnonymous !== false,
        status: ConfidentialIncidentStatus.SUBMITTED,
        ...(dto.attachments && dto.attachments.length > 0
          ? {
              attachments: {
                create: dto.attachments.map((att) => ({
                  attachmentType: att.attachmentType,
                  label: att.label.trim(),
                  referenceValue: att.referenceValue.trim(),
                  sha256Checksum: att.sha256Checksum?.trim() || null,
                })),
              },
            }
          : {}),
        auditLogs: {
          create: {
            actorId: userId,
            actorRole: 'REPORTER',
            action: 'SUBMITTED',
            note:
              dto.isAnonymous !== false
                ? 'Confidential anonymous submission recorded'
                : 'Confidential identified submission recorded',
          },
        },
      },
      include: {
        attachments: true,
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });

    return this.sanitizeOwnReport(created);
  }

  async addIncidentAttachment(
    userId: string,
    reportId: string,
    dto: IncidentAttachmentInputDto,
  ) {
    const report = await this.prisma.confidentialIncidentReport.findUnique({
      where: { id: reportId },
    });
    if (!report) {
      throw new NotFoundException('Confidential incident report not found');
    }
    if (report.reporterId !== userId) {
      throw new ForbiddenException(
        'Only the reporter may attach evidence references to this report.',
      );
    }

    await this.prisma.confidentialReportAttachment.create({
      data: {
        reportId,
        attachmentType: dto.attachmentType,
        label: dto.label.trim(),
        referenceValue: dto.referenceValue.trim(),
        sha256Checksum: dto.sha256Checksum?.trim() || null,
      },
    });

    await this.prisma.confidentialReportAuditLog.create({
      data: {
        reportId,
        actorId: userId,
        actorRole: 'REPORTER',
        action: 'ATTACHMENT_ADDED',
        note: `Added ${dto.attachmentType}: ${dto.label.trim()}`,
      },
    });

    const reloaded = await this.prisma.confidentialIncidentReport.findUnique({
      where: { id: reportId },
      include: {
        attachments: true,
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });
    return this.sanitizeOwnReport(reloaded!);
  }

  async escalateMyIncident(
    userId: string,
    reportId: string,
    dto: EscalateConfidentialIncidentDto,
  ) {
    const report = await this.prisma.confidentialIncidentReport.findUnique({
      where: { id: reportId },
    });
    if (!report) {
      throw new NotFoundException('Confidential incident report not found');
    }
    if (report.reporterId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to escalate this report.',
      );
    }

    const updated = await this.prisma.confidentialIncidentReport.update({
      where: { id: reportId },
      data: {
        status: ConfidentialIncidentStatus.ESCALATED,
        escalatedAt: new Date(),
        escalatedToTarget:
          dto.escalatedToTarget?.trim() || 'Hospital Internal Safety Committee',
        auditLogs: {
          create: {
            actorId: userId,
            actorRole: 'REPORTER',
            action: 'ESCALATED',
            note:
              dto.note?.trim() ||
              'Reporter escalated confidential complaint for urgent review',
          },
        },
      },
      include: {
        attachments: true,
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });

    return this.sanitizeOwnReport(updated);
  }

  async listConfidentialReportsForReviewer(reviewerId: string) {
    const reports = await this.prisma.confidentialIncidentReport.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        attachments: true,
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });

    return reports.map((report) => ({
      id: report.id,
      referenceCode: report.referenceCode,
      reporterAlias: report.isAnonymous
        ? 'Protected Anonymous Staff'
        : 'Protected Staff Reporter',
      reporterIdentityHidden: true,
      reviewedByActorId: reviewerId,
      workplaceName: report.workplaceName,
      locationArea: report.locationArea,
      category: report.category,
      severity: report.severity,
      description: report.description,
      status: report.status,
      escalatedToTarget: report.escalatedToTarget,
      acknowledgedAt: report.acknowledgedAt,
      escalatedAt: report.escalatedAt,
      resolvedAt: report.resolvedAt,
      resolutionNote: report.resolutionNote,
      attachments: report.attachments,
      auditLogs: report.auditLogs.map((log) => ({
        ...log,
        actorId: log.actorRole === 'REPORTER' ? 'REDACTED' : log.actorId,
      })),
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
    }));
  }

  async updateConfidentialIncidentByReviewer(
    reviewerId: string,
    reportId: string,
    dto: UpdateConfidentialIncidentDto,
  ) {
    const existing = await this.prisma.confidentialIncidentReport.findUnique({
      where: { id: reportId },
    });
    if (!existing) {
      throw new NotFoundException('Confidential incident report not found');
    }

    const now = new Date();
    const updated = await this.prisma.confidentialIncidentReport.update({
      where: { id: reportId },
      data: {
        status: dto.status,
        assignedReviewerId: existing.assignedReviewerId ?? reviewerId,
        ...(dto.status === ConfidentialIncidentStatus.ACKNOWLEDGED &&
        !existing.acknowledgedAt
          ? { acknowledgedAt: now }
          : {}),
        ...(dto.status === ConfidentialIncidentStatus.ESCALATED
          ? {
              escalatedAt: now,
              escalatedToTarget:
                dto.escalatedToTarget?.trim() ||
                existing.escalatedToTarget ||
                'Ethics & Safety Board',
            }
          : {}),
        ...(dto.status === ConfidentialIncidentStatus.RESOLVED
          ? { resolvedAt: now }
          : {}),
        ...(dto.resolutionNote !== undefined
          ? { resolutionNote: dto.resolutionNote.trim() }
          : {}),
        auditLogs: {
          create: {
            actorId: reviewerId,
            actorRole: Role.ADMIN,
            action: `STATUS_${dto.status}`,
            note: dto.resolutionNote?.trim() || null,
          },
        },
      },
      include: {
        attachments: true,
        auditLogs: { orderBy: { createdAt: 'asc' } },
      },
    });

    return {
      id: updated.id,
      referenceCode: updated.referenceCode,
      reporterAlias: updated.isAnonymous
        ? 'Protected Anonymous Staff'
        : 'Protected Staff Reporter',
      status: updated.status,
      acknowledgedAt: updated.acknowledgedAt,
      escalatedAt: updated.escalatedAt,
      resolvedAt: updated.resolvedAt,
      resolutionNote: updated.resolutionNote,
      attachments: updated.attachments,
      auditLogs: updated.auditLogs.map((log) => ({
        ...log,
        actorId: log.actorRole === 'REPORTER' ? 'REDACTED' : log.actorId,
      })),
    };
  }

  private sanitizeOwnReport(report: {
    id: string;
    referenceCode: string;
    workplaceName: string;
    locationArea: string;
    category: string;
    severity: string;
    description: string;
    isAnonymous: boolean;
    status: string;
    escalatedToTarget: string | null;
    acknowledgedAt: Date | null;
    escalatedAt: Date | null;
    resolvedAt: Date | null;
    resolutionNote: string | null;
    createdAt: Date;
    updatedAt: Date;
    attachments: unknown[];
    auditLogs: Array<{
      id: string;
      actorRole: string;
      action: string;
      note: string | null;
      createdAt: Date;
    }>;
  }) {
    return {
      id: report.id,
      referenceCode: report.referenceCode,
      workplaceName: report.workplaceName,
      locationArea: report.locationArea,
      category: report.category,
      severity: report.severity,
      description: report.description,
      isAnonymous: report.isAnonymous,
      status: report.status,
      escalatedToTarget: report.escalatedToTarget,
      acknowledgedAt: report.acknowledgedAt,
      escalatedAt: report.escalatedAt,
      resolvedAt: report.resolvedAt,
      resolutionNote: report.resolutionNote,
      attachments: report.attachments,
      auditLogs: report.auditLogs.map((l) => ({
        id: l.id,
        actorRole: l.actorRole,
        action: l.action,
        note: l.note,
        createdAt: l.createdAt,
      })),
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
    };
  }

  private async findWorkplaceSafetyResponders(
    excludeUserId: string,
    workplaceName: string,
  ): Promise<ActiveWorkplaceResponder[]> {
    if (!this.prisma.user?.findMany) {
      return [];
    }

    const candidates = await this.prisma.user.findMany({
      where: {
        active: true,
        id: { not: excludeUserId },
        OR: [
          { role: Role.ADMIN },
          {
            occupationProfiles: {
              some: {
                roleCode: {
                  in: [
                    AppRoleCode.NURSE,
                    AppRoleCode.DOCTOR,
                    AppRoleCode.HOSPITAL_STAFF,
                  ],
                },
                workplaceName,
              },
            },
          },
        ],
      },
      select: { id: true, role: true },
      take: 10,
    });

    if (!Array.isArray(candidates)) {
      return [];
    }

    return candidates.map((u) => ({
      userId: u.id,
      roleLabel: u.role === Role.ADMIN ? 'Hospital Safety Admin' : 'Peer Hospital Staff',
    }));
  }

  private async resolveWorkplaceName(userId: string): Promise<string> {
    const profile = await this.prisma.occupationProfile.findFirst({
      where: {
        userId,
        roleCode: {
          in: [
            AppRoleCode.NURSE,
            AppRoleCode.DOCTOR,
            AppRoleCode.HOSPITAL_STAFF,
          ],
        },
        workplaceName: { not: null },
      },
      select: { workplaceName: true },
    });
    return profile?.workplaceName?.trim() || 'Hospital Night Unit';
  }

  private async scheduleDuressAckTimeout(
    alertId: string,
    userId: string,
    timeoutSeconds: number,
  ): Promise<void> {
    if (!this.timerQueue) return;
    try {
      await this.timerQueue.add(
        'healthcare-duress-ack-timeout',
        { alertId, userId },
        {
          jobId: `hc-duress-${alertId}`,
          delay: timeoutSeconds * 1000,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    } catch {
      // Non-fatal queue failure
    }
  }

  private async cancelDuressAckTimeout(alertId: string): Promise<void> {
    if (!this.timerQueue) return;
    try {
      const job = await this.timerQueue.getJob(`hc-duress-${alertId}`);
      if (job) await job.remove();
    } catch {
      // Non-fatal cleanup
    }
  }

  private async scheduleBuddyDue(
    sessionId: string,
    userId: string,
    intervalMinutes: number,
  ): Promise<void> {
    if (!this.timerQueue) return;
    try {
      await this.timerQueue.add(
        'healthcare-buddy-due',
        { sessionId, userId },
        {
          jobId: `hc-buddy-due-${sessionId}`,
          delay: intervalMinutes * 60 * 1000,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    } catch {
      // Non-fatal queue failure
    }
  }

  private async cancelBuddyTimers(sessionId: string): Promise<void> {
    if (!this.timerQueue) return;
    try {
      const due = await this.timerQueue.getJob(`hc-buddy-due-${sessionId}`);
      if (due) await due.remove();
      const esc = await this.timerQueue.getJob(`hc-buddy-esc-${sessionId}`);
      if (esc) await esc.remove();
    } catch {
      // Non-fatal cleanup
    }
  }
}

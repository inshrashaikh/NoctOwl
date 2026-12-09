import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  BuddyRequestStatus,
  CommuterJourneyStatus,
  ConfidentialIncidentCategory,
  ConfidentialIncidentStatus,
  DriverFatigueAction,
  DriverShiftStatus,
  DuressAlertStatus,
  EscalationTrigger,
  EscortRequestType,
  EvidenceAttachmentType,
  HealthcareBuddySessionStatus,
  NotificationType,
  Role,
  TransitLegMode,
  TransitLegStatus,
} from '@prisma/client';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { SyncActionType } from '../sync/dto/sync-batch.dto';
import { SyncService } from '../sync/sync.service';
import { CommuterSafetyService } from './commuter-safety.service';
import { DriverGuardianService } from './driver-guardian.service';
import { HospitalGuardianService } from './hospital-guardian.service';
import { RoleModulesController } from './role-modules.controller';
import { RoleSafetyTimersProcessor } from './role-safety-timers.processor';

function createQueueMock() {
  return {
    add: jest.fn().mockResolvedValue({ id: 'job-1' }),
    getJob: jest.fn().mockResolvedValue(null),
  };
}

describe('RoleModulesController RBAC & Workflows', () => {
  it('enforces Driver & Healthcare permissions while allowing Common Journey Hub (navigation:use) for all roles', () => {
    const reflector = new Reflector();
    const guard = new PermissionsGuard(reflector);

    const makeContext = (
      handler: (...args: never[]) => unknown,
      permissions: string[],
    ) =>
      ({
        getHandler: () => handler,
        getClass: () => RoleModulesController,
        switchToHttp: () => ({
          getRequest: () => ({
            user: {
              userId: 'u-1',
              role: Role.USER,
              permissions,
            },
          }),
        }),
      }) as never;

    expect(
      guard.canActivate(
        makeContext(RoleModulesController.prototype.getDriverDashboard, [
          'role:driver',
        ]),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeContext(RoleModulesController.prototype.getHealthcareDashboard, [
          'role:driver',
        ]),
      ),
    ).toThrow(ForbiddenException);

    // Every role holds navigation:use and can access Multi-Modal Journey Chain, Safe Waiting, Arrival & Rendezvous
    for (const permSet of [
      ['navigation:use', 'role:driver'],
      ['navigation:use', 'role:healthcare'],
      ['navigation:use'],
    ]) {
      expect(
        guard.canActivate(
          makeContext(
            RoleModulesController.prototype.getCommuterDashboard,
            permSet,
          ),
        ),
      ).toBe(true);
      expect(
        guard.canActivate(
          makeContext(
            RoleModulesController.prototype.evaluateSafeWaiting,
            permSet,
          ),
        ),
      ).toBe(true);
    }

    // Security guard endpoints must not exist on RoleModulesController
    expect(
      (RoleModulesController.prototype as unknown as Record<string, unknown>)
        .getSecurityDashboard,
    ).toBeUndefined();
  });

  describe('DriverGuardianService', () => {
    it('tracks fatigue check-in idempotently, break intervals, pickup evaluation, and roadside consent', async () => {
      const now = new Date();
      const prismaMock = {
        driverShiftSession: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: 'shift-1',
            userId: 'driver-1',
            status: DriverShiftStatus.ACTIVE,
            startedAt: new Date(now.getTime() - 60 * 60000),
            lastBreakStartedAt: null,
            totalBreakMinutes: 0,
            recommendedRestAt: new Date(now.getTime() + 180 * 60000),
            endedAt: null,
            checkIns: [],
          }),
          update: jest.fn().mockResolvedValue({
            id: 'shift-1',
            userId: 'driver-1',
            status: DriverShiftStatus.ON_BREAK,
            startedAt: new Date(now.getTime() - 60 * 60000),
            lastBreakStartedAt: now,
            totalBreakMinutes: 0,
            recommendedRestAt: new Date(now.getTime() + 180 * 60000),
            endedAt: null,
          }),
          findUnique: jest.fn().mockResolvedValue({
            id: 'shift-1',
            userId: 'driver-1',
            status: DriverShiftStatus.ON_BREAK,
            startedAt: new Date(now.getTime() - 60 * 60000),
            lastBreakStartedAt: now,
            totalBreakMinutes: 0,
            recommendedRestAt: new Date(now.getTime() + 180 * 60000),
            endedAt: null,
            checkIns: [],
          }),
        },
        driverFatigueCheckIn: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: 'chk-1',
            sessionId: 'shift-1',
            fatigueScore: 4,
            action: DriverFatigueAction.BREAK_START,
          }),
        },
        guardianContact: {
          findMany: jest
            .fn()
            .mockResolvedValue([
              { id: 'g1', name: 'Riya', phone: '+919900011111' },
            ]),
        },
      };

      const nightIntelMock = {
        getIntelligenceLayers: jest.fn().mockResolvedValue({
          coverage: {
            withinPrimaryCityBounds: true,
            cityName: 'Chhatrapati Sambhajinagar',
            insufficientCoverageAreas: [],
          },
          layers: {
            lightingCoverage: {
              segments: [{ id: 's1', lighting: 'good' }],
            },
          },
          markers: [
            { id: 'm1', layerType: 'ROAD_HAZARD_MARKERS', name: 'Pothole' },
          ],
        }),
        getSafeHavens: jest.fn().mockResolvedValue({
          havens: [{ id: 'h1', name: 'City Fuel 24x7', distanceMeters: 310 }],
        }),
      };

      const communityReportsMock = {
        createReport: jest.fn().mockResolvedValue({
          deduplicated: false,
          report: { id: 'rep-1' },
          notice: 'Published unverified report',
        }),
      };

      const notificationMock = {
        triggerEmergency: jest.fn().mockResolvedValue({
          notificationId: 'notif-1',
        }),
      };

      const service = new DriverGuardianService(
        prismaMock as never,
        nightIntelMock as never,
        communityReportsMock as never,
        notificationMock as never,
      );

      const checkInRes = await service.recordFatigueCheckIn('driver-1', {
        action: DriverFatigueAction.BREAK_START,
        fatigueScore: 4,
        symptoms: ['EYESTRAIN'],
        clientId: 'offline-chk-1',
      });
      expect(checkInRes.deduplicated).toBe(false);
      expect(checkInRes.checkIn.fatigueScore).toBe(4);

      const evalRes = await service.evaluatePickupDrop('driver-1', {
        lat: 19.8762,
        lon: 75.3433,
        label: 'Kranti Chowk Pickup',
      });
      expect(evalRes.summary.litSegmentCount).toBe(1);
      expect(evalRes.summary.nearbySafeHavensCount).toBe(1);

      await expect(
        service.triggerRoadsideRescue('driver-1', {
          lat: 19.8762,
          lon: 75.3433,
          issueSummary: 'Flat rear tyre near bypass',
          consentGranted: false,
        }),
      ).rejects.toThrow(BadRequestException);

      const rescue = await service.triggerRoadsideRescue('driver-1', {
        lat: 19.8762,
        lon: 75.3433,
        issueSummary: 'Flat rear tyre near bypass',
        consentGranted: true,
      });
      expect(rescue.emergencyNotificationId).toBe('notif-1');
      expect(communityReportsMock.createReport).toHaveBeenCalledTimes(1);
    });
  });

  describe('HospitalGuardianService (Silent SOS, Staff Escort & Buddy, Confidential Reporting)', () => {
    it('triggers Silent SOS, notifies active peer/admin workplace responders, streams location, and auto-escalates on timeout', async () => {
      const queueMock = createQueueMock();
      const now = new Date();
      const prismaMock = {
        occupationProfile: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ workplaceName: 'MGM Medical Block' }),
        },
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'peer-nurse-1', role: Role.USER },
            { id: 'admin-coord-1', role: Role.ADMIN },
          ]),
          findUnique: jest.fn().mockResolvedValue({ name: 'Dr. Verma' }),
        },
        workplaceDuressAlert: {
          findUnique: jest
            .fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({
              id: 'duress-1',
              userId: 'doctor-1',
              status: DuressAlertStatus.ACTIVE,
              ackTimeoutSeconds: 90,
              ackDeadlineAt: new Date(now.getTime() - 1000),
            })
            .mockResolvedValueOnce({
              id: 'duress-1',
              userId: 'doctor-1',
              status: DuressAlertStatus.ACTIVE,
            })
            .mockResolvedValueOnce({
              id: 'duress-1',
              userId: 'doctor-1',
              status: DuressAlertStatus.RESOLVED,
            }),
          create: jest.fn().mockResolvedValue({
            id: 'duress-1',
            userId: 'doctor-1',
            workplaceName: 'MGM Medical Block',
            locationLabel: 'Seminar Room 3F',
            silentMode: true,
            ackTimeoutSeconds: 90,
            ackDeadlineAt: new Date(now.getTime() + 90 * 1000),
            notifiedResponderIds: ['peer-nurse-1', 'admin-coord-1'],
            status: DuressAlertStatus.ACTIVE,
          }),
          update: jest.fn().mockImplementation(({ data }) => ({
            id: 'duress-1',
            userId: 'doctor-1',
            ...data,
          })),
        },
      };

      const notifMock = {
        triggerEmergency: jest
          .fn()
          .mockResolvedValue({ notificationId: 'n-duress' }),
        sendSystemAlert: jest
          .fn()
          .mockResolvedValue({ notificationId: 'n-resp' }),
      };
      const escMock = {
        escalate: jest.fn().mockResolvedValue(undefined),
      };

      const service = new HospitalGuardianService(
        prismaMock as never,
        queueMock as never,
        notifMock as never,
        escMock as never,
      );

      const triggered = await service.triggerDuress('doctor-1', {
        locationLabel: 'Seminar Room 3F',
        lat: 19.8762,
        lon: 75.3433,
        silentMode: true,
        ackTimeoutSeconds: 90,
        clientId: 'sos-cli-1',
      });

      expect(triggered.alert.silentMode).toBe(true);
      expect(triggered.respondersNotifiedCount).toBe(2);
      expect(notifMock.sendSystemAlert).toHaveBeenCalledWith(
        'peer-nurse-1',
        null,
        NotificationType.EMERGENCY,
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ type: 'HOSPITAL_DURESS_DISPATCH' }),
      );
      expect(queueMock.add).toHaveBeenCalledWith(
        'healthcare-duress-ack-timeout',
        { alertId: 'duress-1', userId: 'doctor-1' },
        expect.objectContaining({ delay: 90000 }),
      );

      const processor = new RoleSafetyTimersProcessor(
        prismaMock as never,
        queueMock as never,
        notifMock as never,
        escMock as never,
      );
      await processor.process({
        name: 'healthcare-duress-ack-timeout',
        data: { alertId: 'duress-1', userId: 'doctor-1' },
      } as never);
      expect(escMock.escalate).toHaveBeenCalledWith(
        'doctor-1',
        null,
        EscalationTrigger.WORKPLACE_DURESS,
      );

      const locUpdated = await service.updateDuressLocation(
        'doctor-1',
        'duress-1',
        { lat: 19.8764, lon: 75.3436 },
      );
      expect(locUpdated.lat).toBe(19.8764);

      await expect(
        service.updateDuressLocation('doctor-1', 'duress-1', {
          lat: 19.8765,
          lon: 75.3437,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('supports STAFF_ESCORT assignment/ack/completion and missed night-shift buddy check-in escalation', async () => {
      const queueMock = createQueueMock();
      const now = new Date();
      const prismaMock = {
        occupationProfile: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ workplaceName: 'City Teaching Hospital' }),
        },
        user: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        staffBuddyRequest: {
          create: jest.fn().mockResolvedValue({
            id: 'esc-1',
            requesterId: 'intern-1',
            requestType: EscortRequestType.STAFF_ESCORT,
            originLabel: 'ICU Ward B',
            destinationLabel: 'Intern Hostel Gate',
            status: BuddyRequestStatus.OPEN,
          }),
          findUnique: jest.fn().mockResolvedValue({
            id: 'esc-1',
            requesterId: 'intern-1',
            accepterId: null,
            requestType: EscortRequestType.STAFF_ESCORT,
            status: BuddyRequestStatus.OPEN,
          }),
          update: jest.fn().mockImplementation(({ data }) => ({
            id: 'esc-1',
            requesterId: 'intern-1',
            ...data,
          })),
        },
        healthcareBuddySession: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: 'hbs-1',
            userId: 'intern-1',
            workplaceName: 'City Teaching Hospital',
            shiftLabel: 'Night Shift B',
            checkInIntervalMinutes: 30,
            graceMinutes: 5,
            status: HealthcareBuddySessionStatus.ACTIVE,
            nextCheckInDueAt: new Date(now.getTime() + 30 * 60000),
          }),
          findUnique: jest.fn().mockResolvedValue({
            id: 'hbs-1',
            userId: 'intern-1',
            workplaceName: 'City Teaching Hospital',
            shiftLabel: 'Night Shift B',
            checkInIntervalMinutes: 30,
            graceMinutes: 5,
            status: HealthcareBuddySessionStatus.OVERDUE,
            nextCheckInDueAt: new Date(now.getTime() - 1000),
          }),
          update: jest.fn().mockImplementation(({ data }) => ({
            id: 'hbs-1',
            userId: 'intern-1',
            ...data,
          })),
        },
      };

      const notifMock = {
        sendSystemAlert: jest.fn().mockResolvedValue(undefined),
      };
      const escMock = {
        escalate: jest.fn().mockResolvedValue(undefined),
      };

      const service = new HospitalGuardianService(
        prismaMock as never,
        queueMock as never,
        notifMock as never,
        escMock as never,
      );

      const escort = await service.createBuddyOrEscortRequest('intern-1', {
        requestType: EscortRequestType.STAFF_ESCORT,
        originLabel: 'ICU Ward B',
        destinationLabel: 'Intern Hostel Gate',
      });
      expect(escort.status).toBe(BuddyRequestStatus.OPEN);

      await expect(
        service.respondBuddyOrEscortRequest(
          'other-1',
          'esc-1',
          { action: 'ASSIGN' },
          false,
        ),
      ).rejects.toThrow(ForbiddenException);

      const assigned = await service.respondBuddyOrEscortRequest(
        'peer-nurse-1',
        'esc-1',
        { action: 'ASSIGN' },
        true,
      );
      expect(assigned.status).toBe(BuddyRequestStatus.ASSIGNED);

      const buddySession = await service.startBuddySession('intern-1', {
        shiftLabel: 'Night Shift B',
        buddyContactName: 'Dr. Roy',
        checkInIntervalMinutes: 30,
        graceMinutes: 5,
      });
      expect(buddySession.id).toBe('hbs-1');

      const processor = new RoleSafetyTimersProcessor(
        prismaMock as never,
        queueMock as never,
        notifMock as never,
        escMock as never,
      );
      await processor.process({
        name: 'healthcare-buddy-escalate',
        data: { sessionId: 'hbs-1', userId: 'intern-1' },
      } as never);
      expect(escMock.escalate).toHaveBeenCalledWith(
        'intern-1',
        null,
        EscalationTrigger.HEALTHCARE_BUDDY_MISSED_CHECKIN,
      );
    });

    it('enforces confidential incident RBAC, masks reporter identity in reviewer queue, attaches evidence, and logs audit events', async () => {
      const reflector = new Reflector();
      const rolesGuard = new RolesGuard(reflector);
      const permsGuard = new PermissionsGuard(reflector);

      const reviewCtx = (role: Role, perms: string[]) =>
        ({
          getHandler: () =>
            RoleModulesController.prototype.listConfidentialIncidentsForReview,
          getClass: () => RoleModulesController,
          switchToHttp: () => ({
            getRequest: () => ({
              user: { userId: 'u-1', role, permissions: perms },
            }),
          }),
        }) as never;

      expect(
        rolesGuard.canActivate(reviewCtx(Role.USER, ['role:healthcare'])),
      ).toBe(false);
      expect(() =>
        permsGuard.canActivate(reviewCtx(Role.USER, ['role:healthcare'])),
      ).toThrow(ForbiddenException);
      expect(
        rolesGuard.canActivate(reviewCtx(Role.ADMIN, ['admin:analytics:read'])),
      ).toBe(true);

      const now = new Date();
      const prismaMock = {
        occupationProfile: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ workplaceName: 'Hospital North' }),
        },
        confidentialIncidentReport: {
          create: jest.fn().mockResolvedValue({
            id: 'rep-conf-1',
            referenceCode: 'INC-ABCDEF01',
            reporterId: 'nurse-secret-id',
            workplaceName: 'Hospital North',
            locationArea: 'Resident On-Call Room 4',
            category: ConfidentialIncidentCategory.HARASSMENT,
            severity: 'HIGH',
            description: 'Repeated intimidation outside night duty room',
            isAnonymous: true,
            status: ConfidentialIncidentStatus.SUBMITTED,
            escalatedToTarget: null,
            acknowledgedAt: null,
            escalatedAt: null,
            resolvedAt: null,
            resolutionNote: null,
            attachments: [
              {
                id: 'att-1',
                attachmentType: EvidenceAttachmentType.DOCUMENT_REF,
                label: 'Roster Shift Log',
                referenceValue: 'sha256:abc123',
              },
            ],
            auditLogs: [
              {
                id: 'log-1',
                actorId: 'nurse-secret-id',
                actorRole: 'REPORTER',
                action: 'SUBMITTED',
                note: 'Confidential anonymous submission recorded',
                createdAt: now,
              },
            ],
            createdAt: now,
            updatedAt: now,
          }),
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'rep-conf-1',
              referenceCode: 'INC-ABCDEF01',
              reporterId: 'nurse-secret-id',
              workplaceName: 'Hospital North',
              locationArea: 'Resident On-Call Room 4',
              category: ConfidentialIncidentCategory.HARASSMENT,
              severity: 'HIGH',
              description: 'Repeated intimidation outside night duty room',
              isAnonymous: true,
              status: ConfidentialIncidentStatus.SUBMITTED,
              escalatedToTarget: null,
              acknowledgedAt: null,
              escalatedAt: null,
              resolvedAt: null,
              resolutionNote: null,
              attachments: [],
              auditLogs: [
                {
                  id: 'log-1',
                  actorId: 'nurse-secret-id',
                  actorRole: 'REPORTER',
                  action: 'SUBMITTED',
                  note: null,
                  createdAt: now,
                },
              ],
              createdAt: now,
              updatedAt: now,
            },
          ]),
          findUnique: jest.fn().mockResolvedValue({
            id: 'rep-conf-1',
            reporterId: 'nurse-secret-id',
            status: ConfidentialIncidentStatus.SUBMITTED,
          }),
        },
      };

      const service = new HospitalGuardianService(prismaMock as never);

      const created = await service.createConfidentialIncident(
        'nurse-secret-id',
        {
          locationArea: 'Resident On-Call Room 4',
          category: ConfidentialIncidentCategory.HARASSMENT,
          description: 'Repeated intimidation outside night duty room',
          isAnonymous: true,
          attachments: [
            {
              attachmentType: EvidenceAttachmentType.DOCUMENT_REF,
              label: 'Roster Shift Log',
              referenceValue: 'sha256:abc123',
            },
          ],
        },
      );
      expect(created.referenceCode).toBe('INC-ABCDEF01');
      expect(created.attachments).toHaveLength(1);
      expect(created.auditLogs[0].action).toBe('SUBMITTED');

      await expect(
        service.escalateMyIncident('other-user', 'rep-conf-1', {}),
      ).rejects.toThrow(ForbiddenException);

      const reviewerList =
        await service.listConfidentialReportsForReviewer('admin-1');
      expect(reviewerList[0].reporterIdentityHidden).toBe(true);
      expect(reviewerList[0].reporterAlias).toBe('Protected Anonymous Staff');
      expect(
        (reviewerList[0] as { reporterId?: string }).reporterId,
      ).toBeUndefined();
      expect(reviewerList[0].auditLogs[0].actorId).toBe('REDACTED');
    });
  });

  describe('CommuterSafetyService (Common Multi-Modal, Safe Waiting & Arrival)', () => {
    it('creates multi-modal journeys, checks safe waiting spots, and confirms arrival idempotently for any user role', async () => {
      const queueMock = createQueueMock();
      const prismaMock = {
        commuterJourney: {
          create: jest.fn().mockResolvedValue({
            id: 'cj-1',
            userId: 'driver-user-1',
            status: CommuterJourneyStatus.ACTIVE,
            legs: [
              {
                id: 'leg-1',
                mode: TransitLegMode.BUS,
                status: TransitLegStatus.PENDING,
              },
            ],
          }),
          findUnique: jest
            .fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({
              id: 'cj-1',
              userId: 'driver-user-1',
              linkedTripId: null,
              status: CommuterJourneyStatus.ACTIVE,
            }),
          update: jest.fn().mockResolvedValue({
            id: 'cj-1',
            status: CommuterJourneyStatus.ARRIVED,
            legs: [],
          }),
        },
        commuterJourneyLeg: {
          findFirst: jest.fn().mockResolvedValue({ id: 'leg-1' }),
          update: jest.fn().mockResolvedValue({ id: 'leg-1' }),
        },
      };

      const nightIntelMock = {
        getSafeHavens: jest.fn().mockResolvedValue({
          havens: [
            { id: 'sh-bus', name: 'Central Bus Stand', isOpenNow: true },
          ],
        }),
        getIntelligenceLayers: jest.fn().mockResolvedValue({
          coverage: {
            withinPrimaryCityBounds: true,
            cityName: 'Chhatrapati Sambhajinagar',
            insufficientCoverageAreas: [],
          },
          markers: [
            { id: 't1', layerType: 'PUBLIC_TRANSPORT_POINTS', name: 'Stop A' },
          ],
        }),
      };

      const service = new CommuterSafetyService(
        prismaMock as never,
        nightIntelMock as never,
        queueMock as never,
      );

      const journey = await service.createJourney('driver-user-1', {
        title: 'Campus Return',
        originLabel: 'Station',
        destinationLabel: 'Hostel Gate',
        rendezvousPoint: 'Main Gate',
        legs: [
          {
            mode: TransitLegMode.BUS,
            fromLabel: 'Station',
            toLabel: 'Kranti Chowk',
          },
        ],
      });
      expect(journey.id).toBe('cj-1');
      expect(queueMock.add).toHaveBeenCalledWith(
        'commuter-arrival-due',
        { journeyId: 'cj-1', userId: 'driver-user-1' },
        expect.any(Object),
      );

      const waiting = await service.evaluateSafeWaiting('driver-user-1', {
        lat: 19.8762,
        lon: 75.3433,
      });
      expect(waiting.summary.verifiedOpenCount).toBe(1);
      expect(waiting.transitPoints).toHaveLength(1);

      const confirmed = await service.confirmArrivalOrAssist(
        'driver-user-1',
        'cj-1',
        {
          outcome: 'ARRIVED',
          clientConfirmId: 'arr-client-1',
        },
      );
      expect(confirmed.deduplicated).toBe(false);
      expect(confirmed.journey.status).toBe(CommuterJourneyStatus.ARRIVED);
    });
  });

  describe('Offline SyncService Role-Module Dispatch & RBAC', () => {
    it('replays DRIVER_FATIGUE_CHECKIN, COMMUTER_ARRIVAL_CONFIRM (with navigation:use), HEALTHCARE_SILENT_SOS, and rejects unauthorized role sync', async () => {
      const redisMock = {
        get: jest.fn().mockResolvedValue(null),
        set: jest.fn().mockResolvedValue(undefined),
      };
      const prismaMock = {
        user: {
          findUnique: jest
            .fn()
            // 1. Authorized driver
            .mockResolvedValueOnce({
              role: Role.USER,
              userRoles: [
                {
                  role: {
                    permissions: [{ permission: { code: 'role:driver' } }],
                  },
                },
              ],
            })
            // 2. Unauthorized user trying healthcare SOS
            .mockResolvedValueOnce({
              role: Role.USER,
              userRoles: [
                {
                  role: {
                    permissions: [{ permission: { code: 'navigation:use' } }],
                  },
                },
              ],
            })
            // 3. Any user with navigation:use confirming arrival
            .mockResolvedValueOnce({
              role: Role.USER,
              userRoles: [
                {
                  role: {
                    permissions: [{ permission: { code: 'navigation:use' } }],
                  },
                },
              ],
            })
            // 4. Authorized healthcare Silent SOS offline replay
            .mockResolvedValueOnce({
              role: Role.USER,
              userRoles: [
                {
                  role: {
                    permissions: [{ permission: { code: 'role:healthcare' } }],
                  },
                },
              ],
            }),
        },
      };

      const driverSvc = {
        recordFatigueCheckIn: jest.fn().mockResolvedValue({ ok: true }),
      };
      const commuterSvc = {
        confirmArrivalOrAssist: jest.fn().mockResolvedValue({ ok: true }),
      };
      const hospitalSvc = {
        triggerDuress: jest.fn().mockResolvedValue({ ok: true }),
        recordBuddyCheckIn: jest.fn().mockResolvedValue({ ok: true }),
      };

      const syncService = new SyncService(
        redisMock as never,
        {} as never,
        {} as never,
        {} as never,
        undefined,
        undefined,
        prismaMock as never,
        driverSvc as never,
        commuterSvc as never,
        hospitalSvc as never,
      );

      const res = await syncService.processBatch('user-1', {
        actions: [
          {
            clientId: 'off-drv-1',
            type: SyncActionType.DRIVER_FATIGUE_CHECKIN,
            payload: {
              action: DriverFatigueAction.CHECK_IN,
              fatigueScore: 3,
            },
            occurredAt: new Date().toISOString(),
          },
          {
            clientId: 'off-hc-unauth',
            type: SyncActionType.HEALTHCARE_SILENT_SOS,
            payload: {
              locationLabel: 'ER Wing B',
              silentMode: true,
            },
            occurredAt: new Date().toISOString(),
          },
          {
            clientId: 'off-cm-1',
            type: SyncActionType.COMMUTER_ARRIVAL_CONFIRM,
            payload: {
              journeyId: '22222222-2222-4222-8222-222222222222',
              outcome: 'ARRIVED',
            },
            occurredAt: new Date().toISOString(),
          },
          {
            clientId: 'off-hc-sos-1',
            type: SyncActionType.HEALTHCARE_SILENT_SOS,
            payload: {
              locationLabel: 'On-Call Wing B',
              silentMode: true,
            },
            occurredAt: new Date().toISOString(),
          },
        ],
      });

      expect(res.processed).toBe(3);
      expect(res.errors).toHaveLength(1);
      expect(res.errors[0].clientId).toBe('off-hc-unauth');
      expect(res.errors[0].reason).toContain('role:healthcare');
      expect(driverSvc.recordFatigueCheckIn).toHaveBeenCalledTimes(1);
      expect(commuterSvc.confirmArrivalOrAssist).toHaveBeenCalledTimes(1);
      expect(hospitalSvc.triggerDuress).toHaveBeenCalledTimes(1);
    });
  });
});

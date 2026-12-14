import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AppRoleCode,
  DeliveryStatus,
  DriverSensitivityMode,
  EmergencyEventSource,
  EmergencyEventState,
  EscalationTrigger,
  GuardianInviteStatus,
  PairingRequestStatus,
  VehicleCategory,
} from '@prisma/client';
import { Job, Queue } from 'bullmq';
import { GuardianEscalationService } from '../escalation/guardian-escalation.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingGateway } from '../realtime/tracking.gateway';
import { RedisService } from '../redis/redis.service';
import { DriverSafetyService } from './driver-safety.service';
import { EmergencyConfirmationProcessor } from './emergency-confirmation.processor';
import {
  EMERGENCY_CONFIRMATION_QUEUE,
  EmergencyConfirmationJobData,
  EmergencyEventService,
} from './emergency-event.service';
import {
  computeFreshness,
  extractPairingCodeInput,
  GuardianLinkService,
  hashPairingCode,
  normalizePairingCode,
} from './guardian-link.service';
import { GuardianLinksController } from './guardian-links.controller';
import { SafetyController } from './safety.controller';

describe('SafetyEcosystem (Driver, Guardian Linking, Unified Emergency)', () => {
  describe('DriverSafetyService', () => {
    let service: DriverSafetyService;
    let prisma: {
      driverSafetyProfile: { findUnique: jest.Mock; upsert: jest.Mock };
      guardianContact: { findMany: jest.Mock; findUnique: jest.Mock };
      userConsent: { findMany: jest.Mock; upsert: jest.Mock };
      occupationProfile: { upsert: jest.Mock };
      roleDefinition: { findUnique: jest.Mock };
      userRole: { upsert: jest.Mock };
    };

    beforeEach(async () => {
      prisma = {
        driverSafetyProfile: {
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn(),
        },
        guardianContact: {
          findMany: jest.fn().mockResolvedValue([]),
          findUnique: jest.fn(),
        },
        userConsent: {
          findMany: jest.fn().mockResolvedValue([]),
          upsert: jest.fn(),
        },
        occupationProfile: { upsert: jest.fn() },
        roleDefinition: { findUnique: jest.fn().mockResolvedValue({ id: 'r-drv' }) },
        userRole: { upsert: jest.fn() },
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          DriverSafetyService,
          { provide: PrismaService, useValue: prisma },
        ],
      }).compile();
      service = moduleRef.get(DriverSafetyService);
    });

    it('returns default disabled profile with transparent limitations notice', async () => {
      const res = await service.getDriverSafetyProfile('u-1');
      expect(res.profile.enabled).toBe(false);
      expect(res.profile.vehicleCategory).toBe(VehicleCategory.CAR);
      expect(res.limitationsNotice).toContain('cannot guarantee');
    });

    it('rejects enabling Driver Safety Mode without accident & location consents', async () => {
      await expect(
        service.upsertDriverSafetyProfile('u-1', {
          enabled: true,
          vehicleCategory: VehicleCategory.MOTORCYCLE,
          accidentDetectionConsent: false,
          emergencyLocationConsent: true,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.upsertDriverSafetyProfile('u-1', {
          enabled: true,
          vehicleCategory: VehicleCategory.AUTO_RICKSHAW,
          accidentDetectionConsent: true,
          emergencyLocationConsent: false,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects non-owned primaryGuardianContactId', async () => {
      prisma.guardianContact.findUnique.mockResolvedValue({
        id: 'g-other',
        userId: 'other-user',
      });
      await expect(
        service.upsertDriverSafetyProfile('u-1', {
          enabled: true,
          vehicleCategory: VehicleCategory.CAR,
          accidentDetectionConsent: true,
          emergencyLocationConsent: true,
          primaryGuardianContactId: 'g-other',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('persists consented driver config, consents, occupation profile & DRIVER role', async () => {
      prisma.guardianContact.findUnique.mockResolvedValue({
        id: 'g-1',
        userId: 'u-1',
      });
      prisma.driverSafetyProfile.upsert.mockResolvedValue({
        id: 'dsp-1',
        userId: 'u-1',
        enabled: true,
        vehicleCategory: VehicleCategory.MOTORCYCLE,
        sensitivityMode: DriverSensitivityMode.CONSERVATIVE,
      });

      const res = await service.upsertDriverSafetyProfile('u-1', {
        enabled: true,
        vehicleCategory: VehicleCategory.MOTORCYCLE,
        accidentDetectionConsent: true,
        emergencyLocationConsent: true,
        routeDeviationConsent: true,
        confirmationCountdownSec: 30,
        sensitivityMode: DriverSensitivityMode.CONSERVATIVE,
        primaryGuardianContactId: 'g-1',
      });

      expect(res.profile.enabled).toBe(true);
      expect(prisma.userConsent.upsert).toHaveBeenCalledTimes(3);
      expect(prisma.occupationProfile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId_roleCode: { userId: 'u-1', roleCode: AppRoleCode.DRIVER } },
        }),
      );
      expect(prisma.userRole.upsert).toHaveBeenCalled();
    });
  });

  describe('GuardianLinkService', () => {
    let service: GuardianLinkService;
    let prisma: {
      guardianContact: {
        count: jest.Mock;
        findUnique: jest.Mock;
        findMany: jest.Mock;
        create: jest.Mock;
        update: jest.Mock;
      };
      guardianPairingRequest: {
        create: jest.Mock;
        findUnique: jest.Mock;
        findMany: jest.Mock;
        update: jest.Mock;
        updateMany: jest.Mock;
      };
      user: { findUnique: jest.Mock };
      roleDefinition: { findUnique: jest.Mock };
      userRole: { upsert: jest.Mock };
      userConsent: { findUnique: jest.Mock; upsert: jest.Mock };
      trip: {
        findUnique: jest.Mock;
        findFirst: jest.Mock;
        create: jest.Mock;
        update: jest.Mock;
        updateMany: jest.Mock;
      };
      tripShare: {
        findFirst: jest.Mock;
        findMany: jest.Mock;
        upsert: jest.Mock;
        updateMany: jest.Mock;
      };
      emergencyEvent: {
        findFirst: jest.Mock;
        findMany: jest.Mock;
        findUnique: jest.Mock;
        update: jest.Mock;
      };
      emergencyNotificationDelivery: { updateMany: jest.Mock };
    };
    let gateway: {
      broadcastPairingEvent: jest.Mock;
      revokeGuardianAccessFromTrip: jest.Mock;
      broadcastGuardianShareUpdated: jest.Mock;
    };
    let redis: {
      get: jest.Mock;
      set: jest.Mock;
      incr: jest.Mock;
    };

    beforeEach(async () => {
      prisma = {
        guardianContact: {
          count: jest.fn().mockResolvedValue(0),
          findUnique: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn(),
          update: jest.fn(),
        },
        guardianPairingRequest: {
          create: jest.fn(),
          findUnique: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
        user: { findUnique: jest.fn() },
        roleDefinition: { findUnique: jest.fn().mockResolvedValue({ id: 'r-guard' }) },
        userRole: { upsert: jest.fn() },
        userConsent: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
        trip: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        tripShare: {
          findFirst: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          upsert: jest.fn(),
          updateMany: jest.fn(),
        },
        emergencyEvent: {
          findFirst: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        emergencyNotificationDelivery: { updateMany: jest.fn() },
      };
      gateway = {
        broadcastPairingEvent: jest.fn(),
        revokeGuardianAccessFromTrip: jest.fn().mockResolvedValue(undefined),
        broadcastGuardianShareUpdated: jest.fn(),
      };
      redis = {
        get: jest.fn().mockResolvedValue(null),
        set: jest.fn().mockResolvedValue('OK'),
        incr: jest.fn().mockResolvedValue(1),
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          GuardianLinkService,
          { provide: PrismaService, useValue: prisma },
          { provide: TrackingGateway, useValue: gateway },
          { provide: RedisService, useValue: redis },
        ],
      }).compile();
      service = moduleRef.get(GuardianLinkService);
    });

    it('creates hashed pairing code without storing raw plaintext', async () => {
      prisma.guardianPairingRequest.create.mockImplementation(
        async ({ data }) => ({
          id: 'req-1',
          ...data,
        }),
      );

      const res = await service.createPairingCode('owner-1', {
        guardianLabel: 'Sister',
        ttlMinutes: 15,
      });

      expect(res.pairingCode).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
      const createdArg = prisma.guardianPairingRequest.create.mock.calls[0][0].data;
      expect(createdArg.codeHash).toBe(
        hashPairingCode(normalizePairingCode(res.pairingCode)),
      );
    });

    it('requires approval when claiming code and blocks self-linking or expired codes', async () => {
      prisma.guardianPairingRequest.findUnique.mockResolvedValue({
        id: 'req-self',
        ownerUserId: 'user-1',
        expiresAt: new Date(Date.now() + 60_000),
        status: PairingRequestStatus.PENDING_CLAIM,
      });
      await expect(
        service.claimPairingCode('user-1', { code: 'ABCD-2345' }),
      ).rejects.toThrow(BadRequestException);

      prisma.guardianPairingRequest.findUnique.mockResolvedValue({
        id: 'req-exp',
        ownerUserId: 'owner-1',
        expiresAt: new Date(Date.now() - 1000),
        status: PairingRequestStatus.PENDING_CLAIM,
      });
      await expect(
        service.claimPairingCode('guard-1', { code: 'ABCD-2345' }),
      ).rejects.toThrow(BadRequestException);

      prisma.guardianPairingRequest.findUnique.mockResolvedValue({
        id: 'req-ok',
        ownerUserId: 'owner-1',
        expiresAt: new Date(Date.now() + 60_000),
        status: PairingRequestStatus.PENDING_CLAIM,
        owner: { id: 'owner-1', name: 'Ayesha' },
      });
      prisma.user.findUnique.mockResolvedValue({ id: 'guard-1', name: 'Mom' });
      prisma.guardianPairingRequest.update.mockResolvedValue({
        id: 'req-ok',
        status: PairingRequestStatus.PENDING_APPROVAL,
        guardianLabel: 'Mom',
        relationship: 'Mother',
        claimedAt: new Date(),
      });

      const claimed = await service.claimPairingCode('guard-1', {
        code: 'ABCD-2345',
        relationship: 'Mother',
      });
      expect(claimed.status).toBe(PairingRequestStatus.PENDING_APPROVAL);
      expect(gateway.broadcastPairingEvent).toHaveBeenCalledWith(
        ['owner-1'],
        'pairing:requested',
        expect.any(Object),
      );
    });

    it('approves pairing and revokes guardian access immediately', async () => {
      prisma.guardianPairingRequest.findUnique.mockResolvedValue({
        id: 'req-1',
        ownerUserId: 'owner-1',
        guardianUserId: 'guard-1',
        guardianLabel: 'Mom',
        relationship: 'Mother',
        status: PairingRequestStatus.PENDING_APPROVAL,
      });
      prisma.user.findUnique.mockResolvedValue({
        id: 'guard-1',
        name: 'Mom',
        phone: '+919900001111',
      });
      prisma.guardianContact.findUnique.mockResolvedValue(null);
      prisma.guardianContact.create.mockResolvedValue({
        id: 'gc-1',
        userId: 'owner-1',
        guardianUserId: 'guard-1',
        status: GuardianInviteStatus.ACCEPTED,
      });
      prisma.guardianPairingRequest.update.mockResolvedValue({
        id: 'req-1',
        status: PairingRequestStatus.APPROVED,
      });

      const approved = await service.respondToPairingRequest('owner-1', 'req-1', {
        approve: true,
      });
      expect(approved.guardianContact?.status).toBe(GuardianInviteStatus.ACCEPTED);
      expect(prisma.userRole.upsert).toHaveBeenCalled();

      prisma.guardianContact.findUnique.mockResolvedValue({
        id: 'gc-1',
        userId: 'owner-1',
        guardianUserId: 'guard-1',
      });
      prisma.guardianContact.update.mockResolvedValue({
        id: 'gc-1',
        status: GuardianInviteStatus.REVOKED,
      });

      await service.revokeGuardianLink('owner-1', 'gc-1');
      expect(prisma.tripShare.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ guardianContactId: 'gc-1', active: true }),
          data: { active: false },
        }),
      );
      expect(gateway.revokeGuardianAccessFromTrip).toHaveBeenCalledWith('guard-1');
    });

    it('enforces privacy boundary for linked members without active share or emergency', async () => {
      prisma.guardianContact.findMany.mockResolvedValue([
        {
          id: 'gc-1',
          userId: 'owner-1',
          relation: 'Mother',
          acceptedAt: new Date(),
          createdAt: new Date(),
          user: {
            id: 'owner-1',
            name: 'Priya',
            activeRoleCode: AppRoleCode.NURSE,
            driverSafetyProfile: null,
            consents: [{ granted: false }],
          },
        },
      ]);
      prisma.tripShare.findFirst.mockResolvedValue(null);
      prisma.emergencyEvent.findFirst.mockResolvedValue(null);

      const members = await service.listLinkedMembersForGuardian('guard-1');
      expect(members).toHaveLength(1);
      expect(members[0].sharingActive).toBe(false);
      expect(members[0].sharingStatus).toBe('NOT_SHARING');
      expect(members[0].latestLocation).toBeNull();
      expect(members[0].activeTrip).toBeNull();
    });

    it('computes LIVE/STALE/OFFLINE freshness accurately', () => {
      expect(computeFreshness(null)).toBe('OFFLINE');
      expect(computeFreshness(new Date(Date.now() - 10_000))).toBe('LIVE');
      expect(computeFreshness(new Date(Date.now() - 120_000))).toBe('STALE');
      expect(computeFreshness(new Date(Date.now() - 600_000))).toBe('OFFLINE');
    });

    it('extracts pairing code from plain codes, QR JSON payloads, and URLs', () => {
      expect(extractPairingCodeInput('nx7k-4p2m')).toBe('NX7K4P2M');
      expect(
        extractPairingCodeInput(
          JSON.stringify({ app: 'NoctOwl', type: 'guardian-pair', code: 'NX7K-4P2M' }),
        ),
      ).toBe('NX7K4P2M');
      expect(
        extractPairingCodeInput('https://noctowl.app/guardian?code=NX7K-4P2M'),
      ).toBe('NX7K4P2M');
    });

    it('enforces Redis brute-force lockout and atomic single-use pairing code claims', async () => {
      redis.get.mockResolvedValueOnce('6');
      await expect(
        service.claimPairingCode('guard-1', { code: 'ABCD-2345' }),
      ).rejects.toMatchObject({ status: 429 });

      redis.get.mockResolvedValueOnce('0');
      prisma.guardianPairingRequest.findUnique.mockResolvedValueOnce({
        id: 'req-race',
        ownerUserId: 'owner-1',
        expiresAt: new Date(Date.now() + 60_000),
        status: PairingRequestStatus.PENDING_CLAIM,
      });
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'guard-1', name: 'Mom' });
      prisma.guardianPairingRequest.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(
        service.claimPairingCode('guard-1', { code: 'ABCD-2345' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('starts standalone location sharing session and revokes WS rooms on stop', async () => {
      prisma.guardianContact.findMany.mockResolvedValueOnce([
        { id: 'gc-1', guardianUserId: 'guard-1', priority: 1 },
      ]);
      prisma.trip.findFirst.mockResolvedValueOnce(null);
      prisma.trip.create.mockResolvedValueOnce({
        id: 'trip-share-1',
        userId: 'owner-1',
        title: 'Live Location Sharing',
        status: 'ACTIVE',
      });
      prisma.tripShare.upsert.mockResolvedValueOnce({ id: 'ts-1' });

      const started = await service.startLocationSharingSession('owner-1', {
        durationMinutes: 60,
      });
      expect(started.tripId).toBe('trip-share-1');
      expect(started.sharedWithCount).toBe(1);
      expect(gateway.broadcastGuardianShareUpdated).toHaveBeenCalledWith(
        ['guard-1'],
        { tripId: 'trip-share-1', ownerUserId: 'owner-1', active: true },
      );

      prisma.tripShare.findMany.mockResolvedValueOnce([
        {
          id: 'ts-1',
          tripId: 'trip-share-1',
          guardianUserId: 'guard-1',
          trip: { id: 'trip-share-1', title: 'Live Location Sharing', status: 'ACTIVE' },
        },
      ]);
      const stopped = await service.stopLocationSharingSession('owner-1', {});
      expect(stopped.stoppedCount).toBe(1);
      expect(prisma.trip.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: ['trip-share-1'] }, userId: 'owner-1' },
        }),
      );
      expect(gateway.revokeGuardianAccessFromTrip).toHaveBeenCalledWith(
        'guard-1',
        'trip-share-1',
      );
      expect(gateway.broadcastGuardianShareUpdated).toHaveBeenCalledWith(
        ['guard-1'],
        { tripId: 'trip-share-1', ownerUserId: 'owner-1', active: false },
      );
    });
  });

  describe('EmergencyEventService & ConfirmationProcessor', () => {
    let service: EmergencyEventService;
    let processor: EmergencyConfirmationProcessor;
    let prisma: {
      trip: { findUnique: jest.Mock };
      tripLocation: { findFirst: jest.Mock; deleteMany: jest.Mock };
      driverSafetyProfile: { findUnique: jest.Mock };
      user: { findUnique: jest.Mock };
      guardianContact: { findMany: jest.Mock };
      emergencyEvent: {
        findUnique: jest.Mock;
        findFirst: jest.Mock;
        findMany: jest.Mock;
        create: jest.Mock;
        update: jest.Mock;
        updateMany: jest.Mock;
      };
      emergencyNotificationDelivery: { create: jest.Mock };
    };
    let queue: { add: jest.Mock; getJob: jest.Mock };
    let escalationService: { escalate: jest.Mock };
    let notificationService: { triggerEmergency: jest.Mock };
    let gateway: { broadcastEmergencyState: jest.Mock };
    let redis: { set: jest.Mock };

    beforeEach(async () => {
      prisma = {
        trip: { findUnique: jest.fn() },
        tripLocation: { findFirst: jest.fn().mockResolvedValue(null), deleteMany: jest.fn().mockResolvedValue({ count: 4 }) },
        driverSafetyProfile: { findUnique: jest.fn().mockResolvedValue({ confirmationCountdownSec: 25 }) },
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u-1',
            name: 'Rohan',
            escalationConfig: null,
            guardians: [
              {
                id: 'gc-1',
                guardianUserId: 'guard-1',
                name: 'Brother',
                phone: '+919988776655',
                status: GuardianInviteStatus.ACCEPTED,
              },
            ],
            contacts: [],
          }),
        },
        guardianContact: { findMany: jest.fn().mockResolvedValue([]) },
        emergencyEvent: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        emergencyNotificationDelivery: { create: jest.fn() },
      };
      queue = { add: jest.fn().mockResolvedValue(undefined), getJob: jest.fn() };
      escalationService = { escalate: jest.fn().mockResolvedValue(undefined) };
      notificationService = {
        triggerEmergency: jest.fn().mockResolvedValue({
          notificationId: 'notif-1',
          status: DeliveryStatus.PENDING,
        }),
      };
      gateway = { broadcastEmergencyState: jest.fn().mockReturnValue(1) };
      redis = { set: jest.fn().mockResolvedValue(undefined) };

      const moduleRef = await Test.createTestingModule({
        providers: [
          EmergencyEventService,
          EmergencyConfirmationProcessor,
          { provide: PrismaService, useValue: prisma },
          { provide: `BullQueue_${EMERGENCY_CONFIRMATION_QUEUE}`, useValue: queue },
          { provide: GuardianEscalationService, useValue: escalationService },
          { provide: NotificationService, useValue: notificationService },
          { provide: TrackingGateway, useValue: gateway },
          { provide: RedisService, useValue: redis },
        ],
      }).compile();

      service = moduleRef.get(EmergencyEventService);
      processor = moduleRef.get(EmergencyConfirmationProcessor);
    });

    it('creates AWAITING_CONFIRMATION event and schedules BullMQ timeout', async () => {
      const created = {
        id: 'ev-1',
        userId: 'u-1',
        tripId: null,
        source: EmergencyEventSource.ACCIDENT_SENSOR,
        state: EmergencyEventState.AWAITING_CONFIRMATION,
        lat: 19.876,
        lon: 75.343,
        accuracyMeters: 12,
        confidenceScore: 0.86,
        createdAt: new Date(),
        escalatedAt: null,
        locationCapturedAt: new Date(),
        deliveries: [],
      };
      prisma.emergencyEvent.create.mockResolvedValue(created);
      prisma.emergencyEvent.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(created);

      const res = await service.reportDetectedEvent('u-1', {
        source: EmergencyEventSource.ACCIDENT_SENSOR,
        clientId: 'sensor-123',
        confidenceScore: 0.86,
        lat: 19.876,
        lon: 75.343,
        accuracyMeters: 12,
      });

      expect(res?.state).toBe(EmergencyEventState.AWAITING_CONFIRMATION);
      expect(queue.add).toHaveBeenCalledWith(
        'confirm-timeout',
        { emergencyEventId: 'ev-1' },
        expect.objectContaining({
          jobId: 'confirm-timeout-ev-1',
          delay: 25_000,
        }),
      );
    });

    it('deduplicates repeated clientId reports without creating duplicate events', async () => {
      const existing = { id: 'ev-1', state: EmergencyEventState.AWAITING_CONFIRMATION };
      prisma.emergencyEvent.findUnique.mockResolvedValue(existing);

      const res = await service.reportDetectedEvent('u-1', {
        source: EmergencyEventSource.ACCIDENT_SENSOR,
        clientId: 'sensor-dup',
      });

      expect(res).toBe(existing);
      expect(prisma.emergencyEvent.create).not.toHaveBeenCalled();
    });

    it('cancels event cleanly when user taps "I\'m OK" before timeout', async () => {
      const awaiting = {
        id: 'ev-1',
        userId: 'u-1',
        tripId: 'trip-1',
        state: EmergencyEventState.AWAITING_CONFIRMATION,
        source: EmergencyEventSource.ACCIDENT_SENSOR,
        createdAt: new Date(),
      };
      const cancelled = { ...awaiting, state: EmergencyEventState.CANCELLED };
      const removeMock = jest.fn();
      queue.getJob.mockResolvedValue({ remove: removeMock });
      prisma.emergencyEvent.findUnique
        .mockResolvedValueOnce(awaiting)
        .mockResolvedValueOnce(cancelled);

      const res = await service.confirmSafe('u-1', 'ev-1', { reason: 'IM_OK' });

      expect(res.state).toBe(EmergencyEventState.CANCELLED);
      expect(removeMock).toHaveBeenCalled();
      expect(redis.set).toHaveBeenCalled();
    });

    it('escalates exactly once on BullMQ confirmation timeout', async () => {
      const awaiting = {
        id: 'ev-1',
        userId: 'u-1',
        tripId: 'trip-1',
        source: EmergencyEventSource.ACCIDENT_SENSOR,
        state: EmergencyEventState.AWAITING_CONFIRMATION,
        lat: 19.876,
        lon: 75.343,
        accuracyMeters: 10,
        confidenceScore: 0.9,
        createdAt: new Date(),
        locationCapturedAt: new Date(),
        user: {
          id: 'u-1',
          name: 'Rohan',
          guardians: [
            {
              id: 'gc-1',
              guardianUserId: 'guard-1',
              name: 'Brother',
              phone: '+919988776655',
              status: GuardianInviteStatus.ACCEPTED,
            },
          ],
          contacts: [],
        },
      };
      prisma.emergencyEvent.findUnique
        .mockResolvedValueOnce(awaiting)
        .mockResolvedValueOnce(awaiting);
      prisma.emergencyEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.emergencyEvent.update.mockResolvedValue({
        ...awaiting,
        state: EmergencyEventState.NOTIFIED,
        deliveries: [],
      });

      await processor.process({
        id: 'job-1',
        data: { emergencyEventId: 'ev-1' },
      } as Job<EmergencyConfirmationJobData>);

      expect(notificationService.triggerEmergency).toHaveBeenCalledTimes(1);
      expect(escalationService.escalate).toHaveBeenCalledWith(
        'u-1',
        'trip-1',
        EscalationTrigger.ACCIDENT_DETECTED,
      );
      expect(prisma.emergencyNotificationDelivery.create).toHaveBeenCalled();
    });

    it('skips timeout escalation if event was already cancelled by user', async () => {
      prisma.emergencyEvent.findUnique.mockResolvedValue({
        id: 'ev-1',
        state: EmergencyEventState.CANCELLED,
      });

      await service.handleConfirmationTimeout('ev-1');
      expect(notificationService.triggerEmergency).not.toHaveBeenCalled();
      expect(escalationService.escalate).not.toHaveBeenCalled();
    });

    it('prunes expired non-active trip locations beyond retention window', async () => {
      const deleted = await service.pruneExpiredTripLocations(7);
      expect(deleted).toBe(4);
      expect(prisma.tripLocation.deleteMany).toHaveBeenCalled();
    });
  });

  describe('Controllers delegation', () => {
    it('routes SafetyController & GuardianLinksController calls accurately', async () => {
      const driverSafety = { getDriverSafetyProfile: jest.fn(), upsertDriverSafetyProfile: jest.fn() };
      const emergency = {
        reportDetectedEvent: jest.fn(),
        confirmSafe: jest.fn(),
        escalateNow: jest.fn(),
        resolveEvent: jest.fn(),
        listMyEvents: jest.fn(),
        getEventDetail: jest.fn(),
      };
      const guardianLinks = {
        createPairingCode: jest.fn(),
        claimPairingCode: jest.fn(),
        listPairingRequests: jest.fn(),
        respondToPairingRequest: jest.fn(),
        revokeGuardianLink: jest.fn(),
        listLinkedMembersForGuardian: jest.fn(),
        listGuardianEmergencies: jest.fn(),
        acknowledgeEmergencyAsGuardian: jest.fn(),
        getLocationSharingStatus: jest.fn(),
        updateAutoSharePreference: jest.fn(),
        startLocationSharingSession: jest.fn(),
        stopLocationSharingSession: jest.fn(),
      };

      const safetyCtrl = new SafetyController(
        driverSafety as unknown as DriverSafetyService,
        emergency as unknown as EmergencyEventService,
      );
      const guardCtrl = new GuardianLinksController(
        guardianLinks as unknown as GuardianLinkService,
      );

      const user = { userId: 'u-1' } as never;
      await safetyCtrl.getDriverProfile(user);
      await safetyCtrl.listMyEmergencies(user);
      await guardCtrl.listLinkedMembers(user);
      await guardCtrl.listGuardianEmergencies(user);
      await guardCtrl.getSharingStatus(user);
      await guardCtrl.updateSharingPreference(user, { autoShareTrips: true });
      await guardCtrl.startSharing(user, { durationMinutes: 90 });
      await guardCtrl.stopSharing(user, {});

      expect(driverSafety.getDriverSafetyProfile).toHaveBeenCalledWith('u-1');
      expect(emergency.listMyEvents).toHaveBeenCalledWith('u-1');
      expect(guardianLinks.listLinkedMembersForGuardian).toHaveBeenCalledWith('u-1');
      expect(guardianLinks.listGuardianEmergencies).toHaveBeenCalledWith('u-1');
      expect(guardianLinks.getLocationSharingStatus).toHaveBeenCalledWith('u-1');
      expect(guardianLinks.updateAutoSharePreference).toHaveBeenCalledWith('u-1', true);
      expect(guardianLinks.startLocationSharingSession).toHaveBeenCalledWith('u-1', {
        durationMinutes: 90,
      });
      expect(guardianLinks.stopLocationSharingSession).toHaveBeenCalledWith('u-1', {});
    });
  });
});

import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ReportCategory, ReportModerationStatus, Role } from '@prisma/client';
import { PERMISSIONS_KEY } from '../common/decorators/permissions.decorator';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CommunityReportsService } from './community-reports.service';
import { NightIntelligenceController } from './night-intelligence.controller';
import { NightIntelligenceService } from './night-intelligence.service';
import { OsmIntelligenceService } from './osm-intelligence.service';

describe('NightIntelligenceController', () => {
  let controller: NightIntelligenceController;
  let intelligenceService: {
    getIntelligenceLayers: jest.Mock;
    getSafeHavens: jest.Mock;
    getInsights: jest.Mock;
    getOrganizationAnalytics: jest.Mock;
  };
  let osmService: { searchPlaces: jest.Mock };
  let reportsService: {
    createReport: jest.Mock;
    listMyReports: jest.Mock;
    deleteReport: jest.Mock;
    flagReport: jest.Mock;
    moderateReport: jest.Mock;
  };

  beforeEach(async () => {
    intelligenceService = {
      getIntelligenceLayers: jest.fn().mockResolvedValue({ markers: [] }),
      getSafeHavens: jest.fn().mockResolvedValue({ havens: [] }),
      getInsights: jest.fn().mockResolvedValue({}),
      getOrganizationAnalytics: jest.fn().mockResolvedValue({}),
    };
    osmService = { searchPlaces: jest.fn().mockResolvedValue([]) };
    reportsService = {
      createReport: jest.fn().mockResolvedValue({}),
      listMyReports: jest.fn().mockResolvedValue([]),
      deleteReport: jest.fn().mockResolvedValue({ deleted: true }),
      flagReport: jest.fn().mockResolvedValue({ flagged: true }),
      moderateReport: jest.fn().mockResolvedValue({}),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [NightIntelligenceController],
      providers: [
        { provide: NightIntelligenceService, useValue: intelligenceService },
        { provide: OsmIntelligenceService, useValue: osmService },
        { provide: CommunityReportsService, useValue: reportsService },
      ],
    }).compile();

    controller = moduleRef.get(NightIntelligenceController);
  });

  it('enforces admin role and analytics permission on moderation and organization endpoints', () => {
    const reflector = new Reflector();
    expect(
      reflector.get<Role[]>(ROLES_KEY, controller.moderateReport),
    ).toEqual([Role.ADMIN]);
    expect(
      reflector.get<string[]>(PERMISSIONS_KEY, controller.moderateReport),
    ).toEqual(['admin:analytics:read']);
    expect(
      reflector.get<Role[]>(ROLES_KEY, controller.getOrganizationAnalytics),
    ).toEqual([Role.ADMIN]);
    expect(
      reflector.get<string[]>(PERMISSIONS_KEY, controller.getLayers),
    ).toEqual(['navigation:use']);

    const rolesGuard = new RolesGuard(reflector);
    const permissionsGuard = new PermissionsGuard(reflector);
    const makeCtx = (
      handler: Function,
      user?: { userId: string; role: Role; permissions?: string[] },
    ): ExecutionContext =>
      ({
        getHandler: () => handler,
        getClass: () => NightIntelligenceController,
        switchToHttp: () => ({
          getRequest: () => ({ user }),
        }),
      }) as unknown as ExecutionContext;

    expect(
      rolesGuard.canActivate(
        makeCtx(controller.moderateReport, { userId: 'u1', role: Role.USER }),
      ),
    ).toBe(false);
    expect(
      rolesGuard.canActivate(
        makeCtx(controller.getOrganizationAnalytics, {
          userId: 'u1',
          role: Role.USER,
        }),
      ),
    ).toBe(false);
    expect(
      rolesGuard.canActivate(
        makeCtx(controller.getOrganizationAnalytics, {
          userId: 'a1',
          role: Role.ADMIN,
        }),
      ),
    ).toBe(true);
    expect(() =>
      permissionsGuard.canActivate(
        makeCtx(controller.getLayers, {
          userId: 'u1',
          role: Role.USER,
          permissions: [],
        }),
      ),
    ).toThrow(ForbiddenException);
    expect(
      permissionsGuard.canActivate(
        makeCtx(controller.getLayers, {
          userId: 'u1',
          role: Role.USER,
          permissions: ['navigation:use'],
        }),
      ),
    ).toBe(true);
  });

  it('delegates layer, safe haven, search, insights, and report endpoints', async () => {
    const user = { userId: 'u1', role: Role.USER };
    await controller.getLayers({ lat: 19.8762, lon: 75.3433 });
    await controller.getSafeHavens({ lat: 19.8762, lon: 75.3433 });
    await controller.searchPlaces({ q: 'Kranti Chowk' });
    await controller.getInsights({ lat: 19.8762, lon: 75.3433 });
    await controller.getOrganizationAnalytics({ lat: 19.8762, lon: 75.3433 });
    await controller.createReport(user, {
      lat: 19.8762,
      lon: 75.3433,
      category: ReportCategory.POOR_LIGHTING,
      description: 'Streetlamp broken on curve',
      consentGranted: true,
    });
    await controller.listMyReports(user);
    await controller.flagReport(user, 'r1', { reason: 'Incorrect pin' });
    await controller.moderateReport(
      { userId: 'admin', role: Role.ADMIN },
      'r1',
      { status: ReportModerationStatus.VERIFIED },
    );
    await controller.deleteReport(user, 'r1');

    expect(intelligenceService.getIntelligenceLayers).toHaveBeenCalled();
    expect(intelligenceService.getSafeHavens).toHaveBeenCalled();
    expect(osmService.searchPlaces).toHaveBeenCalledWith(
      'Kranti Chowk',
      undefined,
      undefined,
    );
    expect(reportsService.createReport).toHaveBeenCalled();
    expect(reportsService.moderateReport).toHaveBeenCalled();
    expect(reportsService.deleteReport).toHaveBeenCalledWith(
      'r1',
      'u1',
      Role.USER,
    );
  });
});

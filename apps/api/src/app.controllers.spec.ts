import {
  ArgumentsHost,
  ExecutionContext,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { AppRoleCode, OnboardingStatus, Prisma, Role } from "@prisma/client";
import { AdminAnalyticsController } from "./admin/admin-analytics.controller";
import { AdminAnalyticsService } from "./admin/admin-analytics.service";
import { AdminTripsController } from "./admin/admin-trips.controller";
import { AdminTripsService } from "./admin/admin-trips.service";
import { AdminUsersController } from "./admin/admin-users.controller";
import { AdminUsersService } from "./admin/admin-users.service";
import { AiController } from "./ai/ai.controller";
import { AiService } from "./ai/ai.service";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { CityRiskController } from "./city-risk/city-risk.controller";
import { CityRiskEngineService } from "./city-risk/city-risk-engine.service";
import { CityRiskService } from "./city-risk/city-risk.service";
import {
  ACCESS_TOKEN_TYPE,
  JwtPayload,
  REFRESH_TOKEN_TYPE,
} from "./auth/auth.tokens";
import { JwtStrategy } from "./auth/strategies/jwt.strategy";
import { PrismaExceptionFilter } from "./common/filters/prisma-exception.filter";
import { RolesGuard } from "./common/guards/roles.guard";
import { GeofencingController } from "./geofencing/geofencing.controller";
import { GeofencingService } from "./geofencing/geofencing.service";
import { HealthController } from "./health/health.controller";
import { MapsController } from "./maps/maps.controller";
import { PrismaService } from "./prisma/prisma.service";
import { MapsService } from "./maps/maps.service";
import { NotificationService } from "./notifications/notification.service";
import { NotificationsController } from "./notifications/notifications.controller";
import { RedisService } from "./redis/redis.service";
import { RoutingController } from "./routing/routing.controller";
import { RoutingService } from "./routing/routing.service";
import { SyncActionType } from "./sync/dto/sync-batch.dto";
import { SyncController } from "./sync/sync.controller";
import { SyncService } from "./sync/sync.service";
import { TrackingController } from "./tracking/tracking.controller";
import { TrackingService } from "./tracking/tracking.service";
import { TripsController } from "./trips/trips.controller";
import { TripsService } from "./trips/trips.service";
import { UsersController } from "./users/users.controller";
import { UsersService } from "./users/users.service";

describe("Controllers, Guards & Strategy Unit Tests", () => {
  describe("HealthController", () => {
    it("returns ok status", () => {
      const controller = new HealthController();
      expect(controller.check()).toEqual({ status: "ok" });
    });

    it("returns ready when postgres and redis respond", async () => {
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ "?column?": 1 }]),
      } as unknown as PrismaService;
      const redis = {
        ping: jest.fn().mockResolvedValue("PONG"),
      } as unknown as RedisService;

      const controller = new HealthController(prisma, redis);
      await expect(controller.ready()).resolves.toEqual({
        status: "ready",
        checks: {
          postgres: { status: "up" },
          redis: { status: "up" },
        },
      });
    });

    it("throws ServiceUnavailableException when a dependency fails", async () => {
      const prisma = {
        $queryRaw: jest.fn().mockRejectedValue(new Error("DB down")),
      } as unknown as PrismaService;
      const redis = {
        ping: jest.fn().mockResolvedValue("PONG"),
      } as unknown as RedisService;

      const controller = new HealthController(prisma, redis);
      await expect(controller.ready()).rejects.toThrow(
        ServiceUnavailableException,
      );

      const missingDepsController = new HealthController();
      await expect(missingDepsController.ready()).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });

  describe("JwtStrategy", () => {
    let userState: {
      active: boolean;
      role: Role;
      tokenVersion: number;
      onboardingStatus?: OnboardingStatus;
      userRoles?: Array<{
        role: {
          code: AppRoleCode;
          permissions: Array<{ permission: { code: string } }>;
        };
      }>;
    };

    const createStrategy = (findUnique?: jest.Mock): JwtStrategy => {
      const configService = {
        getOrThrow: jest.fn().mockReturnValue("secret"),
      } as unknown as ConfigService;
      const prisma = {
        user: {
          findUnique: findUnique ?? jest.fn(async () => ({ ...userState })),
        },
      } as unknown as PrismaService;
      return new JwtStrategy(configService, prisma);
    };

    const accessPayload = (
      overrides: Partial<JwtPayload> = {},
    ): JwtPayload => ({
      sub: "u1",
      role: Role.USER,
      typ: ACCESS_TOKEN_TYPE,
      ver: 2,
      ...overrides,
    });

    beforeEach(() => {
      userState = {
        active: true,
        role: Role.USER,
        tokenVersion: 2,
        onboardingStatus: OnboardingStatus.COMPLETED,
        userRoles: [],
      };
    });

    it("revalidates the user and returns the current role, RBAC roles, and permissions", async () => {
      userState.role = Role.ADMIN;
      userState.userRoles = [
        {
          role: {
            code: AppRoleCode.ADMIN,
            permissions: [
              { permission: { code: "admin:analytics:read" } },
              { permission: { code: "navigation:use" } },
            ],
          },
        },
      ];

      await expect(createStrategy().validate(accessPayload())).resolves.toEqual(
        {
          userId: "u1",
          role: Role.ADMIN,
          roles: [AppRoleCode.ADMIN],
          permissions: ["admin:analytics:read", "navigation:use"],
          onboardingStatus: OnboardingStatus.COMPLETED,
        },
      );
    });

    it("normalizes (trims) JWT_SECRET when constructing JwtStrategy", () => {
      const configService = {
        getOrThrow: jest.fn().mockReturnValue("  trimmed-access-secret  "),
      } as unknown as ConfigService;
      const prisma = {
        user: { findUnique: jest.fn() },
      } as unknown as PrismaService;
      const strategy = new JwtStrategy(configService, prisma) as unknown as {
        _secretOrKeyProvider: (
          req: unknown,
          rawJwt: unknown,
          done: (err: unknown, secret?: string) => void,
        ) => void;
      };
      let resolvedSecret: string | undefined;
      strategy._secretOrKeyProvider({}, "token", (_err, secret) => {
        resolvedSecret = secret;
      });
      expect(resolvedSecret).toBe("trimmed-access-secret");
    });

    it("rejects refresh tokens on protected routes", async () => {
      await expect(
        createStrategy().validate(accessPayload({ typ: REFRESH_TOKEN_TYPE })),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("rejects tokens without a typ claim", async () => {
      await expect(
        createStrategy().validate({
          sub: "u1",
          role: Role.USER,
          ver: 2,
        } as unknown as JwtPayload),
      ).rejects.toThrow(UnauthorizedException);
    });

    it.each([
      ["null payload", null],
      ["string payload", "malformed"],
      ["payload without subject", { typ: ACCESS_TOKEN_TYPE, ver: 2 }],
    ])("rejects %s with 401", async (_label, payload) => {
      await expect(
        createStrategy().validate(payload as unknown as JwtPayload),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("rejects a missing user with 401", async () => {
      await expect(
        createStrategy(jest.fn().mockResolvedValue(null)).validate(
          accessPayload(),
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("rejects a deactivated user with 401", async () => {
      userState.active = false;

      await expect(createStrategy().validate(accessPayload())).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it("rejects a stale token version with 401", async () => {
      await expect(
        createStrategy().validate(accessPayload({ ver: 1 })),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("rejects a demoted admin with 403", async () => {
      await expect(
        createStrategy().validate(accessPayload({ role: Role.ADMIN })),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe("RolesGuard", () => {
    const makeContext = (user?: { userId: string; role: Role }) =>
      ({
        getHandler: jest.fn(),
        getClass: jest.fn(),
        switchToHttp: () => ({
          getRequest: () => ({ user }),
        }),
      }) as unknown as ExecutionContext;

    it("allows access when no roles metadata is defined", () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue(undefined),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(guard.canActivate(makeContext())).toBe(true);
    });

    it("denies access when user is missing on request", () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue([Role.ADMIN]),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(guard.canActivate(makeContext(undefined))).toBe(false);
    });

    it("allows access when user role matches required role", () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue([Role.ADMIN]),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(
        guard.canActivate(makeContext({ userId: "u1", role: Role.ADMIN })),
      ).toBe(true);
      expect(
        guard.canActivate(makeContext({ userId: "u2", role: Role.USER })),
      ).toBe(false);
    });
  });

  describe("AuthController", () => {
    it("delegates auth endpoints to AuthService", async () => {
      const authService = {
        requestOtp: jest.fn().mockResolvedValue({ requestId: "r1" }),
        verifyOtp: jest.fn().mockResolvedValue({
          accessToken: "a",
          refreshToken: "r",
          userId: "u1",
        }),
        refreshToken: jest
          .fn()
          .mockResolvedValue({ accessToken: "a2", refreshToken: "r2" }),
        logout: jest.fn().mockResolvedValue({ success: true }),
      } as unknown as AuthService;

      const controller = new AuthController(authService);
      expect(await controller.requestOtp({ phone: "+911234567890" })).toEqual({
        requestId: "r1",
      });
      expect(
        await controller.verifyOtp({
          phone: "+911234567890",
          otp: "123456",
          requestId: "r1",
        }),
      ).toHaveProperty("accessToken");
      expect(authService.verifyOtp).toHaveBeenCalledWith(
        "+911234567890",
        "123456",
        "r1",
      );
      expect(await controller.refresh({ refreshToken: "r" })).toHaveProperty(
        "accessToken",
      );
      expect(
        await controller.logout({ userId: "u1", role: Role.USER }),
      ).toEqual({ success: true });
    });
  });

  describe("UsersController", () => {
    it("delegates profile and contacts endpoints to UsersService", async () => {
      const usersService = {
        getProfile: jest.fn().mockResolvedValue({ id: "u1" }),
        updateProfile: jest.fn().mockResolvedValue({ id: "u1", name: "New" }),
        listContacts: jest.fn().mockResolvedValue([]),
        createContact: jest.fn().mockResolvedValue({ id: "c1" }),
        updateContact: jest.fn().mockResolvedValue({ id: "c1" }),
        deleteContact: jest.fn().mockResolvedValue({ id: "c1" }),
      } as unknown as UsersService;

      const controller = new UsersController(usersService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.getProfile(user)).toEqual({ id: "u1" });
      expect(await controller.updateProfile(user, { name: "New" })).toEqual({
        id: "u1",
        name: "New",
      });
      expect(await controller.listContacts(user)).toEqual([]);
      expect(
        await controller.createContact(user, {
          name: "Mom",
          phone: "+911234567890",
        }),
      ).toEqual({ id: "c1" });
      expect(
        await controller.updateContact(user, "c1", { name: "Dad" }),
      ).toEqual({ id: "c1" });
      expect(await controller.deleteContact(user, "c1")).toEqual({ id: "c1" });
    });
  });

  describe("TripsController", () => {
    it("delegates trip endpoints to TripsService", async () => {
      const tripsService = {
        createTrip: jest.fn().mockResolvedValue({ id: "t1" }),
        listTrips: jest.fn().mockResolvedValue([]),
        getTrip: jest.fn().mockResolvedValue({ id: "t1" }),
        updateTripStatus: jest
          .fn()
          .mockResolvedValue({ id: "t1", status: "ACTIVE" }),
        updateDestination: jest
          .fn()
          .mockResolvedValue({ id: "t1", endLat: 17.385, endLon: 78.4867 }),
      } as unknown as TripsService;

      const controller = new TripsController(tripsService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.createTrip(user, { title: "Ride" })).toEqual({
        id: "t1",
      });
      expect(await controller.listTrips(user)).toEqual([]);
      expect(await controller.getTrip(user, "t1")).toEqual({ id: "t1" });
      expect(
        await controller.updateTripStatus(user, "t1", {
          status: "ACTIVE" as never,
        }),
      ).toEqual({
        id: "t1",
        status: "ACTIVE",
      });
      expect(
        await controller.updateDestination(user, "t1", {
          endLat: 17.385,
          endLon: 78.4867,
        }),
      ).toEqual({
        id: "t1",
        endLat: 17.385,
        endLon: 78.4867,
      });
      expect(tripsService.updateDestination).toHaveBeenCalledWith("u1", "t1", {
        endLat: 17.385,
        endLon: 78.4867,
      });
    });
  });

  describe("PrismaExceptionFilter", () => {
    const makeHost = () => {
      const json = jest.fn();
      const status = jest.fn().mockReturnValue({ json });
      const host = {
        switchToHttp: () => ({
          getResponse: () => ({ status }),
        }),
      } as unknown as ArgumentsHost;
      return { host, status, json };
    };

    it("maps P2002 to 409 Conflict", () => {
      const filter = new PrismaExceptionFilter();
      const { host, status, json } = makeHost();
      const error = new Prisma.PrismaClientKnownRequestError("Unique", {
        code: "P2002",
        clientVersion: "7.10.1",
        meta: { target: ["userId", "phone"] },
      });

      filter.catch(error, host);
      expect(status).toHaveBeenCalledWith(409);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 409, error: "Conflict" }),
      );
    });

    it("maps P2025 to 404 Not Found", () => {
      const filter = new PrismaExceptionFilter();
      const { host, status } = makeHost();
      const error = new Prisma.PrismaClientKnownRequestError("Missing", {
        code: "P2025",
        clientVersion: "7.10.1",
      });

      filter.catch(error, host);
      expect(status).toHaveBeenCalledWith(404);
    });

    it("maps P2003 to 400 Bad Request", () => {
      const filter = new PrismaExceptionFilter();
      const { host, status } = makeHost();
      const error = new Prisma.PrismaClientKnownRequestError("FK fail", {
        code: "P2003",
        clientVersion: "7.10.1",
      });

      filter.catch(error, host);
      expect(status).toHaveBeenCalledWith(400);
    });

    it("maps other Prisma codes to 500 Internal Server Error", () => {
      const filter = new PrismaExceptionFilter();
      const { host, status } = makeHost();
      const error = new Prisma.PrismaClientKnownRequestError("Other", {
        code: "P2010",
        clientVersion: "7.10.1",
      });

      filter.catch(error, host);
      expect(status).toHaveBeenCalledWith(500);
    });
  });

  describe("TrackingController", () => {
    it("delegates ingestLocation and getRecentLocations to TrackingService", async () => {
      const trackingService = {
        ingestLocation: jest.fn().mockResolvedValue({ locationId: "l1" }),
        getRecentLocations: jest.fn().mockResolvedValue([{ id: "l1" }]),
      } as unknown as TrackingService;

      const controller = new TrackingController(trackingService);
      const user = { userId: "u1", role: Role.USER };
      expect(
        await controller.ingestLocation(user, "trip-1", {
          lat: 12.9,
          lon: 77.5,
        }),
      ).toEqual({ locationId: "l1" });
      expect(
        await controller.getRecentLocations(user, "trip-1", { limit: 10 }),
      ).toEqual([{ id: "l1" }]);
    });
  });

  describe("RoutingController", () => {
    it("delegates calculateRoute and getEta to RoutingService", async () => {
      const routingService = {
        calculateRoute: jest.fn().mockResolvedValue({ tripId: "trip-1" }),
        getEta: jest.fn().mockResolvedValue({ distanceKm: 5, etaMinutes: 10 }),
      } as unknown as RoutingService;

      const controller = new RoutingController(routingService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.calculateRoute(user, "trip-1")).toEqual({
        tripId: "trip-1",
      });
      expect(await controller.getEta(user, "trip-1")).toEqual({
        distanceKm: 5,
        etaMinutes: 10,
      });
    });
  });

  describe("AiController", () => {
    it("delegates assessTripRisk and listTripRiskAssessments to AiService", async () => {
      const aiService = {
        assessTripRisk: jest.fn().mockResolvedValue({ riskScore: 0.4 }),
        listTripRiskAssessments: jest.fn().mockResolvedValue([{ id: "ra1" }]),
      } as unknown as AiService;

      const controller = new AiController(aiService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.assessTripRisk(user, "trip-1", {})).toEqual({
        riskScore: 0.4,
      });
      expect(
        await controller.listTripRiskAssessments(user, "trip-1", { limit: 10 }),
      ).toEqual([{ id: "ra1" }]);
    });
  });

  describe("CityRiskController", () => {
    it("delegates lookupZone to CityRiskService", async () => {
      const cityRiskService = {
        lookupByCoordinates: jest.fn().mockResolvedValue({
          matched: false,
          city: null,
          zone: null,
          scores: [],
        }),
      } as unknown as CityRiskService;

      const controller = new CityRiskController(cityRiskService, {
        assessCityScope: jest.fn(),
      } as unknown as CityRiskEngineService);
      expect(
        await controller.lookupZone({ lat: 12.9716, lon: 77.5946 }),
      ).toEqual({
        matched: false,
        city: null,
        zone: null,
        scores: [],
      });
      expect(cityRiskService.lookupByCoordinates).toHaveBeenCalledWith({
        lat: 12.9716,
        lon: 77.5946,
      });
    });
  });

  describe("NotificationsController", () => {
    it("delegates notification endpoints to NotificationService", async () => {
      const notificationService = {
        listNotifications: jest.fn().mockResolvedValue({ items: [], total: 0 }),
        triggerEmergency: jest.fn().mockResolvedValue({ notificationId: "n1" }),
        getNotificationStatus: jest
          .fn()
          .mockResolvedValue({ notificationId: "n1", status: "DELIVERED" }),
        acknowledgeNotification: jest
          .fn()
          .mockResolvedValue({ notificationId: "n1", status: "ACKNOWLEDGED" }),
      } as unknown as NotificationService;

      const controller = new NotificationsController(notificationService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.listNotifications(user, {})).toEqual({
        items: [],
        total: 0,
      });
      expect(await controller.triggerEmergency(user, {})).toEqual({
        notificationId: "n1",
      });
      expect(await controller.getStatus(user, "n1")).toEqual({
        notificationId: "n1",
        status: "DELIVERED",
      });
      expect(await controller.acknowledge(user, "n1")).toEqual({
        notificationId: "n1",
        status: "ACKNOWLEDGED",
      });
    });
  });

  describe("GeofencingController", () => {
    it("delegates safe-zone and geofence endpoints to GeofencingService", async () => {
      const geofencingService = {
        createSafeZone: jest.fn().mockResolvedValue({ id: "z1" }),
        listSafeZones: jest.fn().mockResolvedValue([{ id: "z1" }]),
        getSafeZone: jest.fn().mockResolvedValue({ id: "z1" }),
        updateSafeZone: jest.fn().mockResolvedValue({ id: "z1", name: "New" }),
        deleteSafeZone: jest.fn().mockResolvedValue({ id: "z1" }),
        checkGeofence: jest.fn().mockResolvedValue([{ inside: true }]),
        listGeofenceEvents: jest.fn().mockResolvedValue([]),
      } as unknown as GeofencingService;

      const controller = new GeofencingController(geofencingService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.createSafeZone(user, { name: "Home" })).toEqual({
        id: "z1",
      });
      expect(await controller.listSafeZones(user)).toEqual([{ id: "z1" }]);
      expect(await controller.getSafeZone(user, "z1")).toEqual({ id: "z1" });
      expect(
        await controller.updateSafeZone(user, "z1", { name: "New" }),
      ).toEqual({ id: "z1", name: "New" });
      expect(await controller.deleteSafeZone(user, "z1")).toEqual({ id: "z1" });
      expect(
        await controller.checkGeofence(user, "t1", { lat: 12.9, lon: 77.5 }),
      ).toEqual([{ inside: true }]);
      expect(await controller.listGeofenceEvents(user, "t1")).toEqual([]);
    });
  });

  describe("MapsController", () => {
    it("delegates trail and markers endpoints to MapsService", async () => {
      const mapsService = {
        getTripTrail: jest.fn().mockResolvedValue({ locations: [] }),
        getTripMarkers: jest.fn().mockResolvedValue({ safeZones: [] }),
      } as unknown as MapsService;

      const controller = new MapsController(mapsService);
      const user = { userId: "u1", role: Role.USER };
      expect(await controller.getTripTrail(user, "t1")).toEqual({
        locations: [],
      });
      expect(await controller.getTripMarkers(user, "t1")).toEqual({
        safeZones: [],
      });
    });
  });

  describe("SyncController", () => {
    it("delegates processBatch to SyncService", async () => {
      const syncService = {
        processBatch: jest
          .fn()
          .mockResolvedValue({ processed: 1, skipped: 0, errors: [] }),
      } as unknown as SyncService;

      const controller = new SyncController(syncService);
      const user = { userId: "u1", role: Role.USER };
      expect(
        await controller.processBatch(user, {
          actions: [
            {
              clientId: "c1",
              type: SyncActionType.LOCATION,
              payload: {},
              occurredAt: new Date().toISOString(),
            },
          ],
        }),
      ).toEqual({ processed: 1, skipped: 0, errors: [] });
    });
  });

  describe("Admin Controllers", () => {
    it("delegates AdminUsersController, AdminTripsController, and AdminAnalyticsController", async () => {
      const usersSvc = {
        listUsers: jest.fn().mockResolvedValue({ items: [] }),
        getUserDetail: jest.fn().mockResolvedValue({ id: "u1" }),
        updateUserRole: jest
          .fn()
          .mockResolvedValue({ id: "u1", role: Role.ADMIN }),
        deactivateUser: jest
          .fn()
          .mockResolvedValue({ id: "u1", active: false }),
        activateUser: jest.fn().mockResolvedValue({ id: "u1", active: true }),
      } as unknown as AdminUsersService;
      const tripsSvc = {
        listTrips: jest.fn().mockResolvedValue({ items: [] }),
        getTripDetail: jest.fn().mockResolvedValue({ id: "t1" }),
        forceEndTrip: jest
          .fn()
          .mockResolvedValue({ id: "t1", status: "CANCELLED" }),
      } as unknown as AdminTripsService;
      const analyticsSvc = {
        getOverview: jest.fn().mockResolvedValue({ totalUsers: 1 }),
        getTripStats: jest.fn().mockResolvedValue({ totalTrips: 1 }),
        getRiskDistribution: jest.fn().mockResolvedValue([]),
        getNotificationDeliveryStats: jest.fn().mockResolvedValue({ total: 0 }),
        exportTripsCsv: jest.fn().mockResolvedValue("userId,phone"),
      } as unknown as AdminAnalyticsService;

      const admin = { userId: "admin-1", role: Role.ADMIN };
      const usersCtrl = new AdminUsersController(usersSvc);
      expect(await usersCtrl.listUsers({})).toEqual({ items: [] });
      expect(await usersCtrl.getUserDetail("u1")).toEqual({ id: "u1" });
      expect(
        await usersCtrl.updateUserRole(admin, "u1", { role: Role.ADMIN }),
      ).toEqual({ id: "u1", role: Role.ADMIN });
      expect(await usersCtrl.deactivateUser(admin, "u1")).toEqual({
        id: "u1",
        active: false,
      });
      expect(await usersCtrl.activateUser(admin, "u1")).toEqual({
        id: "u1",
        active: true,
      });

      const tripsCtrl = new AdminTripsController(tripsSvc);
      expect(await tripsCtrl.listTrips({})).toEqual({ items: [] });
      expect(await tripsCtrl.getTripDetail("t1")).toEqual({ id: "t1" });
      expect(await tripsCtrl.forceEndTrip(admin, "t1")).toEqual({
        id: "t1",
        status: "CANCELLED",
      });

      const analyticsCtrl = new AdminAnalyticsController(analyticsSvc);
      expect(await analyticsCtrl.getOverview({})).toEqual({ totalUsers: 1 });
      expect(await analyticsCtrl.getTripStats({})).toEqual({ totalTrips: 1 });
      expect(await analyticsCtrl.getRiskDistribution({})).toEqual([]);
      expect(await analyticsCtrl.getNotificationDeliveryStats({})).toEqual({
        total: 0,
      });
      expect(await analyticsCtrl.exportTripsCsv({})).toBe("userId,phone");
    });
  });
});

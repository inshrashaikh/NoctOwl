import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CommuterSafetyService } from './commuter-safety.service';
import { DriverGuardianService } from './driver-guardian.service';
import {
  ConfirmCommuterArrivalDto,
  CreateBuddyRequestDto,
  CreateCommuterJourneyDto,
  CreateConfidentialIncidentDto,
  DriverFatigueCheckInDto,
  EscalateConfidentialIncidentDto,
  EvaluatePickupDropDto,
  HealthcareBuddyCheckInDto,
  IncidentAttachmentInputDto,
  QuerySafeWaitingDto,
  RespondBuddyRequestDto,
  RespondDuressAlertDto,
  StartDriverShiftDto,
  StartHealthcareBuddySessionDto,
  TriggerRoadsideRescueDto,
  TriggerWorkplaceDuressDto,
  UpdateCommuterLegDto,
  UpdateConfidentialIncidentDto,
  UpdateDuressLocationDto,
} from './dto/role-modules.dto';
import { HospitalGuardianService } from './hospital-guardian.service';

@Controller('role-modules')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RoleModulesController {
  constructor(
    private readonly driverService: DriverGuardianService,
    private readonly hospitalService: HospitalGuardianService,
    private readonly commuterService: CommuterSafetyService,
  ) {}

  // ---------- DRIVER: Driver Shift Guardian ----------

  @Get('driver/dashboard')
  @RequirePermissions('role:driver')
  getDriverDashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.driverService.getDashboard(user.userId);
  }

  @Post('driver/shift/start')
  @RequirePermissions('role:driver')
  startDriverShift(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartDriverShiftDto,
  ) {
    return this.driverService.startShift(user.userId, dto);
  }

  @Post('driver/fatigue-check-in')
  @RequirePermissions('role:driver')
  recordFatigueCheckIn(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DriverFatigueCheckInDto,
  ) {
    return this.driverService.recordFatigueCheckIn(user.userId, dto);
  }

  @Post('driver/pickup-drop-check')
  @RequirePermissions('role:driver')
  evaluatePickupDrop(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: EvaluatePickupDropDto,
  ) {
    return this.driverService.evaluatePickupDrop(user.userId, dto);
  }

  @Post('driver/roadside-rescue')
  @RequirePermissions('role:driver')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  triggerRoadsideRescue(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TriggerRoadsideRescueDto,
  ) {
    return this.driverService.triggerRoadsideRescue(user.userId, dto);
  }

  // ---------- HEALTHCARE: Staff Safety (Silent SOS, Escorts & Buddy, Confidential Reports) ----------

  @Get('healthcare/dashboard')
  @RequirePermissions('role:healthcare')
  getHealthcareDashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.hospitalService.getDashboard(user.userId);
  }

  @Post('healthcare/duress')
  @RequirePermissions('role:healthcare')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  triggerDuress(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TriggerWorkplaceDuressDto,
  ) {
    return this.hospitalService.triggerDuress(user.userId, dto);
  }

  @Patch('healthcare/duress/:id/location')
  @RequirePermissions('role:healthcare')
  updateDuressLocation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateDuressLocationDto,
  ) {
    return this.hospitalService.updateDuressLocation(user.userId, id, dto);
  }

  @Patch('healthcare/duress/:id')
  @RequirePermissions('role:healthcare')
  respondDuress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RespondDuressAlertDto,
  ) {
    const isAdminOrPeerResponder =
      user.role === Role.ADMIN ||
      Boolean(user.permissions?.includes('role:healthcare'));
    return this.hospitalService.respondDuress(
      user.userId,
      id,
      dto,
      isAdminOrPeerResponder,
      user.role === Role.ADMIN,
    );
  }

  @Post('healthcare/escorts')
  @RequirePermissions('role:healthcare')
  createEscortOrBuddyRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateBuddyRequestDto,
  ) {
    return this.hospitalService.createBuddyOrEscortRequest(user.userId, dto);
  }

  @Patch('healthcare/escorts/:id')
  @RequirePermissions('role:healthcare')
  respondEscortOrBuddyRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RespondBuddyRequestDto,
  ) {
    const isAuthorizedResponder =
      user.role === Role.ADMIN ||
      Boolean(user.permissions?.includes('role:healthcare'));
    return this.hospitalService.respondBuddyOrEscortRequest(
      user.userId,
      id,
      dto,
      isAuthorizedResponder,
      user.role === Role.ADMIN,
    );
  }

  @Post('healthcare/buddy-sessions/start')
  @RequirePermissions('role:healthcare')
  startHealthcareBuddySession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartHealthcareBuddySessionDto,
  ) {
    return this.hospitalService.startBuddySession(user.userId, dto);
  }

  @Post('healthcare/buddy-sessions/check-in')
  @RequirePermissions('role:healthcare')
  recordHealthcareBuddyCheckIn(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: HealthcareBuddyCheckInDto,
  ) {
    return this.hospitalService.recordBuddyCheckIn(user.userId, dto);
  }

  @Post('healthcare/buddy-sessions/:id/end')
  @RequirePermissions('role:healthcare')
  endHealthcareBuddySession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.hospitalService.endBuddySession(user.userId, id);
  }

  @Post('healthcare/incidents')
  @RequirePermissions('role:healthcare')
  createConfidentialIncident(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateConfidentialIncidentDto,
  ) {
    return this.hospitalService.createConfidentialIncident(user.userId, dto);
  }

  @Post('healthcare/incidents/:id/attachments')
  @RequirePermissions('role:healthcare')
  addIncidentAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: IncidentAttachmentInputDto,
  ) {
    return this.hospitalService.addIncidentAttachment(user.userId, id, dto);
  }

  @Post('healthcare/incidents/:id/escalate')
  @RequirePermissions('role:healthcare')
  escalateMyIncident(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: EscalateConfidentialIncidentDto,
  ) {
    return this.hospitalService.escalateMyIncident(user.userId, id, dto);
  }

  @Get('healthcare/incidents/review')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @RequirePermissions('admin:analytics:read')
  listConfidentialIncidentsForReview(
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.hospitalService.listConfidentialReportsForReviewer(user.userId);
  }

  @Patch('healthcare/incidents/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @RequirePermissions('admin:analytics:read')
  updateConfidentialIncidentStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateConfidentialIncidentDto,
  ) {
    return this.hospitalService.updateConfidentialIncidentByReviewer(
      user.userId,
      id,
      dto,
    );
  }

  // ---------- COMMON BASE: Multi-Modal Journey Chain, Safe Waiting & Rendezvous ----------

  @Get('commuter/dashboard')
  @RequirePermissions('navigation:use')
  getCommuterDashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.commuterService.getDashboard(user.userId);
  }

  @Post('commuter/journeys')
  @RequirePermissions('navigation:use')
  createCommuterJourney(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCommuterJourneyDto,
  ) {
    return this.commuterService.createJourney(user.userId, dto);
  }

  @Patch('commuter/journeys/:journeyId/legs/:legId')
  @RequirePermissions('navigation:use')
  updateCommuterLeg(
    @CurrentUser() user: AuthenticatedUser,
    @Param('journeyId') journeyId: string,
    @Param('legId') legId: string,
    @Body() dto: UpdateCommuterLegDto,
  ) {
    return this.commuterService.updateLegStatus(
      user.userId,
      journeyId,
      legId,
      dto,
    );
  }

  @Get('commuter/safe-waiting')
  @RequirePermissions('navigation:use')
  evaluateSafeWaiting(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QuerySafeWaitingDto,
  ) {
    return this.commuterService.evaluateSafeWaiting(user.userId, query);
  }

  @Post('commuter/journeys/:journeyId/confirm')
  @RequirePermissions('navigation:use')
  confirmCommuterArrival(
    @CurrentUser() user: AuthenticatedUser,
    @Param('journeyId') journeyId: string,
    @Body() dto: ConfirmCommuterArrivalDto,
  ) {
    return this.commuterService.confirmArrivalOrAssist(
      user.userId,
      journeyId,
      dto,
    );
  }
}

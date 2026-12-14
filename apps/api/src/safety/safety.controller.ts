import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { DriverSafetyService } from './driver-safety.service';
import {
  ConfirmSafeEmergencyDto,
  EscalateEmergencyDto,
  ReportEmergencyEventDto,
  ResolveEmergencyDto,
  UpsertDriverSafetyProfileDto,
} from './dto/safety.dto';
import { EmergencyEventService } from './emergency-event.service';

@ApiTags('Driver Safety & Unified Emergencies')
@ApiBearerAuth()
@Controller('safety')
@UseGuards(JwtAuthGuard)
export class SafetyController {
  constructor(
    private readonly driverSafetyService: DriverSafetyService,
    private readonly emergencyEventService: EmergencyEventService,
  ) {}

  @Get('driver-profile')
  @ApiOperation({ summary: 'Get driver safety configuration and consents' })
  getDriverProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.driverSafetyService.getDriverSafetyProfile(user.userId);
  }

  @Put('driver-profile')
  @ApiOperation({
    summary: 'Enable or update Driver Safety Mode, vehicle type, and consents',
  })
  upsertDriverProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertDriverSafetyProfileDto,
  ) {
    return this.driverSafetyService.upsertDriverSafetyProfile(user.userId, dto);
  }

  @Get('emergencies')
  @ApiOperation({ summary: 'List emergency events owned by the current user' })
  listMyEmergencies(@CurrentUser() user: AuthenticatedUser) {
    return this.emergencyEventService.listMyEvents(user.userId);
  }

  @Get('emergencies/:id')
  @ApiOperation({ summary: 'Get a single emergency event with delivery logs' })
  getEmergencyDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.emergencyEventService.getEventDetail(user.userId, id);
  }

  @Post('emergencies/report')
  @ApiOperation({
    summary:
      'Report a detected accident, route deviation, or manual SOS event into unified lifecycle',
  })
  @ApiResponse({ status: 201, description: 'Emergency event recorded' })
  reportEmergency(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReportEmergencyEventDto,
  ) {
    return this.emergencyEventService.reportDetectedEvent(user.userId, dto);
  }

  @Post('emergencies/:id/confirm-safe')
  @ApiOperation({ summary: 'Cancel an awaiting emergency event ("I\'m OK / Safe")' })
  confirmSafe(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ConfirmSafeEmergencyDto,
  ) {
    return this.emergencyEventService.confirmSafe(user.userId, id, dto);
  }

  @Post('emergencies/:id/escalate')
  @ApiOperation({
    summary: 'Escalate an emergency event immediately ("Request Help Now")',
  })
  escalateNow(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: EscalateEmergencyDto,
  ) {
    return this.emergencyEventService.escalateNow(user.userId, id, dto);
  }

  @Post('emergencies/:id/resolve')
  @ApiOperation({ summary: 'Mark an active emergency event as RESOLVED' })
  resolveEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ResolveEmergencyDto,
  ) {
    return this.emergencyEventService.resolveEvent(user.userId, id, dto);
  }
}

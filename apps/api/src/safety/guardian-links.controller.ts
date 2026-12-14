import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import {
  ClaimPairingCodeDto,
  CreatePairingCodeDto,
  RespondPairingRequestDto,
  StartLocationSharingDto,
  StopLocationSharingDto,
  UpdateSharingPreferenceDto,
} from './dto/safety.dto';
import { GuardianLinkService } from './guardian-link.service';

@ApiTags('Guardian Pairing & Monitoring')
@ApiBearerAuth()
@Controller('guardians')
@UseGuards(JwtAuthGuard)
export class GuardianLinksController {
  constructor(private readonly guardianLinkService: GuardianLinkService) {}

  @Post('pairing-codes')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Generate a secure time-limited pairing code for a guardian',
  })
  createPairingCode(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePairingCodeDto,
  ) {
    return this.guardianLinkService.createPairingCode(user.userId, dto);
  }

  @Post('pairing-codes/claim')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Guardian submits pairing code to request link (requires owner approval)',
  })
  claimPairingCode(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ClaimPairingCodeDto,
  ) {
    return this.guardianLinkService.claimPairingCode(user.userId, dto);
  }

  @Get('pairing-requests')
  @ApiOperation({
    summary: 'List pairing requests owned by or claimed by the authenticated user',
  })
  listPairingRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.guardianLinkService.listPairingRequests(user.userId);
  }

  @Post('pairing-requests/:id/respond')
  @ApiOperation({ summary: 'Mobile user approves or rejects a guardian link' })
  respondPairingRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RespondPairingRequestDto,
  ) {
    return this.guardianLinkService.respondToPairingRequest(
      user.userId,
      id,
      dto,
    );
  }

  @Delete('links/:guardianContactId')
  @ApiOperation({
    summary: 'Revoke an active guardian link and close live WS access immediately',
  })
  revokeLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param('guardianContactId', new ParseUUIDPipe()) guardianContactId: string,
  ) {
    return this.guardianLinkService.revokeGuardianLink(
      user.userId,
      guardianContactId,
    );
  }

  @Get('linked-members')
  @ApiOperation({
    summary:
      'List linked family members and authorized live location / active trip state',
  })
  listLinkedMembers(@CurrentUser() user: AuthenticatedUser) {
    return this.guardianLinkService.listLinkedMembersForGuardian(user.userId);
  }

  @Get('emergencies')
  @ApiOperation({
    summary: 'List emergency alerts & history for linked family members',
  })
  listGuardianEmergencies(@CurrentUser() user: AuthenticatedUser) {
    return this.guardianLinkService.listGuardianEmergencies(user.userId);
  }

  @Post('emergencies/:id/acknowledge')
  @ApiOperation({ summary: 'Guardian acknowledges an emergency alert' })
  acknowledgeEmergency(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.guardianLinkService.acknowledgeEmergencyAsGuardian(
      user.userId,
      id,
    );
  }

  @Get('sharing/status')
  @ApiOperation({
    summary:
      'Get current live location sharing status & auto-share preference for authenticated user',
  })
  getSharingStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.guardianLinkService.getLocationSharingStatus(user.userId);
  }

  @Patch('sharing/preference')
  @ApiOperation({
    summary: 'Enable or disable automatic trip sharing with accepted guardians',
  })
  updateSharingPreference(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateSharingPreferenceDto,
  ) {
    return this.guardianLinkService.updateAutoSharePreference(
      user.userId,
      dto.autoShareTrips,
    );
  }

  @Post('sharing/start')
  @ApiOperation({
    summary:
      'Start an authorized live location-sharing session with linked accepted guardians',
  })
  startSharing(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartLocationSharingDto,
  ) {
    return this.guardianLinkService.startLocationSharingSession(
      user.userId,
      dto,
    );
  }

  @Post('sharing/stop')
  @ApiOperation({
    summary: 'Stop active live location sharing with linked guardians immediately',
  })
  stopSharing(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StopLocationSharingDto,
  ) {
    return this.guardianLinkService.stopLocationSharingSession(
      user.userId,
      dto,
    );
  }
}

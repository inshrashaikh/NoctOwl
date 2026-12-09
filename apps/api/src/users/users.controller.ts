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
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { CreateContactDto } from './dto/create-contact.dto';
import { CreateGuardianDto } from './dto/create-guardian.dto';
import { EscalationConfigDto } from './dto/escalation-config.dto';
import {
  RegisterDeviceDto,
  RespondGuardianInviteDto,
  SwitchActiveRoleDto,
} from './dto/guardian-sharing.dto';
import { OnboardingDto } from './dto/onboarding.dto';
import { CreateSavedPlaceDto } from './dto/saved-place.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users/me')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Get authenticated user profile' })
  @ApiResponse({ status: 200, description: 'Current user profile returned' })
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getProfile(user.userId);
  }

  @Patch()
  @ApiOperation({ summary: 'Update authenticated user profile' })
  @ApiResponse({ status: 200, description: 'Profile updated' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(user.userId, dto);
  }

  @Patch('onboarding')
  @ApiOperation({
    summary: 'Update progressive onboarding (roles, occupation profiles, consents, home location)',
  })
  @ApiResponse({ status: 200, description: 'User onboarding details updated' })
  updateOnboarding(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OnboardingDto,
  ) {
    return this.usersService.updateOnboarding(user.userId, dto);
  }

  @Patch('active-role')
  @ApiOperation({ summary: 'Switch active journey role among assigned user roles' })
  @ApiResponse({ status: 200, description: 'Active role updated' })
  @ApiResponse({ status: 403, description: 'Role not assigned to user' })
  switchActiveRole(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SwitchActiveRoleDto,
  ) {
    return this.usersService.switchActiveRole(user.userId, dto);
  }

  @Get('driver-context')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('driver:tools')
  @ApiOperation({ summary: 'Get driver-specific context (requires driver:tools permission)' })
  @ApiResponse({ status: 200, description: 'Driver context returned' })
  @ApiResponse({ status: 403, description: 'Missing driver:tools permission' })
  getDriverContext(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getDriverContext(user.userId);
  }

  @Get('delivery-context')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('delivery:tools')
  @ApiOperation({ summary: 'Get delivery partner context (requires delivery:tools permission)' })
  @ApiResponse({ status: 200, description: 'Delivery context returned' })
  @ApiResponse({ status: 403, description: 'Missing delivery:tools permission' })
  getDeliveryContext(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getDeliveryContext(user.userId);
  }

  @Get('patterns')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('patterns:read')
  @ApiOperation({
    summary: 'Get explainable descriptive journey patterns (requires PATTERN_ANALYSIS consent)',
  })
  @ApiResponse({ status: 200, description: 'Descriptive journey patterns returned' })
  getJourneyPatterns(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getJourneyPatterns(user.userId);
  }

  @Post('devices')
  @ApiOperation({ summary: 'Register or update user device' })
  @ApiResponse({ status: 201, description: 'Device registered' })
  registerDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterDeviceDto,
  ) {
    return this.usersService.registerDevice(user.userId, dto);
  }

  @Get('guardian-invites')
  @ApiOperation({ summary: 'List incoming guardian invitations for the authenticated user' })
  @ApiResponse({ status: 200, description: 'Guardian invites returned' })
  listGuardianInvites(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listGuardianInvites(user.userId);
  }

  @Post('guardian-invites/:id/respond')
  @ApiOperation({ summary: 'Accept or decline an incoming guardian invitation' })
  @ApiResponse({ status: 200, description: 'Invitation response saved' })
  respondToGuardianInvite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RespondGuardianInviteDto,
  ) {
    return this.usersService.respondToGuardianInvite(user.userId, id, dto);
  }

  @Get('guardians')
  @ApiOperation({ summary: 'List user guardians' })
  @ApiResponse({ status: 200, description: 'Guardians returned' })
  listGuardians(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listGuardians(user.userId);
  }

  @Post('guardians')
  @ApiOperation({ summary: 'Add a guardian (max 3)' })
  @ApiResponse({ status: 201, description: 'Guardian created' })
  createGuardian(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateGuardianDto,
  ) {
    return this.usersService.createGuardian(user.userId, dto);
  }

  @Delete('guardians/:id')
  @ApiOperation({ summary: 'Delete a guardian' })
  @ApiResponse({ status: 200, description: 'Guardian deleted' })
  deleteGuardian(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.usersService.deleteGuardian(user.userId, id);
  }

  @Patch('escalation-config')
  @ApiOperation({ summary: 'Update user escalation ladder configuration' })
  @ApiResponse({ status: 200, description: 'Escalation configuration updated' })
  updateEscalationConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: EscalationConfigDto,
  ) {
    return this.usersService.updateEscalationConfig(user.userId, dto);
  }

  @Get('contacts')
  @ApiOperation({ summary: 'List user emergency contacts' })
  @ApiResponse({ status: 200, description: 'Emergency contacts returned' })
  listContacts(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listContacts(user.userId);
  }

  @Post('contacts')
  @ApiOperation({ summary: 'Add an emergency contact' })
  @ApiResponse({ status: 201, description: 'Emergency contact created' })
  createContact(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateContactDto,
  ) {
    return this.usersService.createContact(user.userId, dto);
  }

  @Patch('contacts/:id')
  @ApiOperation({ summary: 'Update an emergency contact' })
  @ApiResponse({ status: 200, description: 'Emergency contact updated' })
  updateContact(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateContactDto,
  ) {
    return this.usersService.updateContact(user.userId, id, dto);
  }

  @Delete('contacts/:id')
  @ApiOperation({ summary: 'Delete an emergency contact' })
  @ApiResponse({ status: 200, description: 'Emergency contact deleted' })
  deleteContact(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.usersService.deleteContact(user.userId, id);
  }

  @Get('saved-places')
  @ApiOperation({ summary: 'List user saved places (Home, Work, Campus, Hospital, Favorites)' })
  @ApiResponse({ status: 200, description: 'Saved places returned' })
  listSavedPlaces(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listSavedPlaces(user.userId);
  }

  @Post('saved-places')
  @ApiOperation({ summary: 'Save a place for quick origin/destination selection' })
  @ApiResponse({ status: 201, description: 'Saved place created' })
  createSavedPlace(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSavedPlaceDto,
  ) {
    return this.usersService.createSavedPlace(user.userId, dto);
  }

  @Delete('saved-places/:id')
  @ApiOperation({ summary: 'Delete a saved place' })
  @ApiResponse({ status: 200, description: 'Saved place deleted' })
  deleteSavedPlace(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.usersService.deleteSavedPlace(user.userId, id);
  }
}

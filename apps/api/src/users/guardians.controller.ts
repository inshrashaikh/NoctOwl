import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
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
import { ShareTripDto } from './dto/guardian-sharing.dto';
import { UsersService } from './users.service';

@ApiTags('Guardians & Trip Sharing')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard)
export class GuardiansController {
  constructor(private readonly usersService: UsersService) {}

  @Post('trips/:tripId/share')
  @ApiOperation({ summary: 'Explicitly share a trip with a configured guardian' })
  @ApiResponse({ status: 201, description: 'Trip shared with guardian' })
  shareTrip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Body() dto: ShareTripDto,
  ) {
    return this.usersService.shareTripWithGuardian(user.userId, tripId, dto);
  }

  @Delete('trips/:tripId/share/:guardianContactId')
  @ApiOperation({ summary: 'Revoke trip sharing from a guardian' })
  @ApiResponse({ status: 200, description: 'Trip share revoked' })
  revokeTripShare(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Param('guardianContactId', new ParseUUIDPipe()) guardianContactId: string,
  ) {
    return this.usersService.revokeTripShare(
      user.userId,
      tripId,
      guardianContactId,
    );
  }

  @Get('guardians/shared-trips')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('guardian:view_shared')
  @ApiOperation({
    summary: 'List trips explicitly shared with the authenticated accepted guardian',
  })
  @ApiResponse({ status: 200, description: 'Shared trips returned' })
  @ApiResponse({ status: 403, description: 'Missing guardian:view_shared permission' })
  listSharedTrips(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listSharedTripsForGuardian(user.userId);
  }

  @Get('guardians/shared-trips/:tripId')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('guardian:view_shared')
  @ApiOperation({
    summary: 'View details of an explicitly shared trip (accepted guardians only)',
  })
  @ApiResponse({ status: 200, description: 'Shared trip details returned' })
  @ApiResponse({
    status: 403,
    description: 'Not an accepted guardian or trip is not shared with you',
  })
  getSharedTripDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
  ) {
    return this.usersService.getSharedTripDetailForGuardian(user.userId, tripId);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { CreateTripDto } from './dto/create-trip.dto';
import { UpdateTripDestinationDto } from './dto/update-trip-destination.dto';
import { RecordHarshEventDto } from './dto/record-harsh-event.dto';
import { UpdateTripStatusDto } from './dto/update-trip-status.dto';
import { TripsService } from './trips.service';

@ApiTags('Trips')
@ApiBearerAuth()
@Controller('trips')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a planned trip' })
  @ApiResponse({ status: 201, description: 'Trip created' })
  createTrip(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTripDto,
  ) {
    return this.tripsService.createTrip(user.userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List trips for authenticated user' })
  @ApiResponse({ status: 200, description: 'Trips returned' })
  listTrips(@CurrentUser() user: AuthenticatedUser) {
    return this.tripsService.listTrips(user.userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get details for a specific trip' })
  @ApiResponse({ status: 200, description: 'Trip details returned' })
  @ApiResponse({ status: 404, description: 'Trip not found' })
  getTrip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.tripsService.getTrip(user.userId, id);
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: 'Transition trip status (PLANNED/ACTIVE/COMPLETED/CANCELLED)',
  })
  @ApiResponse({ status: 200, description: 'Trip status updated' })
  updateTripStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTripStatusDto,
  ) {
    return this.tripsService.updateTripStatus(user.userId, id, dto.status);
  }

  @Patch(':id/destination')
  @ApiOperation({ summary: 'Update the destination coordinates of a trip' })
  @ApiResponse({ status: 200, description: 'Trip destination updated' })
  @ApiResponse({
    status: 400,
    description: 'Invalid coordinates or terminal trip status',
  })
  @ApiResponse({ status: 403, description: 'Trip belongs to another user' })
  @ApiResponse({ status: 404, description: 'Trip not found' })
  updateDestination(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTripDestinationDto,
  ) {
    return this.tripsService.updateDestination(user.userId, id, dto);
  }

  @Post(':id/safe-check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Acknowledge safety during inactivity check and cancel escalation' })
  @ApiResponse({ status: 200, description: 'Safe check confirmed' })
  safeCheck(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.tripsService.safeCheck(user.userId, id);
  }

  @Post(':id/harsh-events')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Record a harsh driving/cornering/braking event' })
  @ApiResponse({ status: 201, description: 'Harsh event recorded' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Trip not found' })
  recordHarshEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RecordHarshEventDto,
  ) {
    return this.tripsService.recordHarshEvent(user.userId, id, dto);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { IsNumber, IsOptional, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import {
  EtaResult,
  RouteCalculationResult,
  RoutingService,
  SafeRouteResult,
} from './routing.service';

export class SafeRouteDto {
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  endLat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  endLon?: number;
}

@ApiTags('Routing')
@ApiBearerAuth()
@Controller('trips/:tripId')
@UseGuards(JwtAuthGuard)
export class RoutingController {
  constructor(private readonly routingService: RoutingService) {}

  @Post('route')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Calculate route geometry and duration via Valhalla' })
  @ApiResponse({ status: 200, description: 'Route calculated and cached' })
  calculateRoute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
  ): Promise<RouteCalculationResult> {
    return this.routingService.calculateRoute(tripId, user.userId);
  }

  @Post('safe-route')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Calculate recommended safe route and shortest route with risk scoring',
  })
  @ApiResponse({
    status: 200,
    description: 'Safe route and shortest route returned with risk assessment',
  })
  calculateSafeRoute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Body() dto?: SafeRouteDto,
  ): Promise<SafeRouteResult> {
    return this.routingService.calculateSafeRoute(tripId, user.userId, dto);
  }

  @Get('eta')
  @ApiOperation({ summary: 'Get estimated time of arrival for a trip' })
  @ApiResponse({ status: 200, description: 'ETA returned' })
  getEta(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
  ): Promise<EtaResult> {
    return this.routingService.getEta(tripId, user.userId);
  }
}

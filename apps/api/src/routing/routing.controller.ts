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
import {
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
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
  TrimmedRouteLeg,
} from './routing.service';

export class SafeRouteDto {
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  startLat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  startLon?: number;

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

class SelectRouteSummaryDto {
  @IsNumber()
  @Min(0)
  length!: number;

  @IsNumber()
  @Min(0)
  time!: number;
}

class SelectRouteLegDto {
  @ValidateNested()
  @Type(() => SelectRouteSummaryDto)
  summary!: SelectRouteSummaryDto;

  @IsString()
  shape!: string;

  @IsOptional()
  @IsArray()
  maneuvers?: TrimmedRouteLeg['maneuvers'];
}

export class SelectRouteDto {
  @ValidateNested()
  @Type(() => SelectRouteSummaryDto)
  routeSummary!: SelectRouteSummaryDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SelectRouteLegDto)
  legs!: SelectRouteLegDto[];
}

export class ReplanRouteDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  currentLat!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  currentLon!: number;

  @IsOptional()
  @IsIn(['safety_prioritized', 'balanced', 'shortest'])
  selectedKind?: 'safety_prioritized' | 'balanced' | 'shortest';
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

  @Post('select-route')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Persist user-selected route alternative for live navigation and deviation monitoring' })
  @ApiResponse({ status: 200, description: 'Selected route cached' })
  selectRoute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Body() dto: SelectRouteDto,
  ): Promise<{ cached: true; tripId: string }> {
    return this.routingService.selectRouteAlternative(
      tripId,
      user.userId,
      dto.legs,
      dto.routeSummary,
    );
  }

  @Post('replan')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Recalculate safety-prioritized route from current GPS without overwriting original trip start',
  })
  @ApiResponse({ status: 200, description: 'Replanned route returned and cached' })
  replanRoute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Body() dto: ReplanRouteDto,
  ): Promise<SafeRouteResult> {
    return this.routingService.replanRouteFromPosition(
      tripId,
      user.userId,
      dto.currentLat,
      dto.currentLon,
      dto.selectedKind,
    );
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

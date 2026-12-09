import {
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CommunityReport, CollectiveTimeWindow, ReportModerationStatus, Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CollectiveRouteService } from '../routing/collective-route.service';
import { resolveBoundingBox } from './spatial-grid.util';
import {
  CommunityReportsService,
  CreateReportResult,
} from './community-reports.service';
import {
  CreateCommunityReportDto,
  FlagReportDto,
  ModerateReportDto,
  QueryIntelligenceLayersDto,
  QuerySafeHavensDto,
  SearchMapDto,
} from './dto/night-intelligence.dto';
import { NightIntelligenceService } from './night-intelligence.service';
import type {
  MapSearchResultItem,
  NightIntelligenceInsightsResponse,
  NightIntelligenceResponse,
  SafeHavensResponse,
} from './night-intelligence.types';
import { OsmIntelligenceService } from './osm-intelligence.service';

@ApiTags('Night Intelligence Map')
@ApiBearerAuth()
@Controller('maps/intelligence')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class NightIntelligenceController {
  constructor(
    private readonly intelligenceService: NightIntelligenceService,
    private readonly osmService: OsmIntelligenceService,
    private readonly reportsService: CommunityReportsService,
    @Optional() private readonly collectiveRouteService?: CollectiveRouteService,
  ) {}

  @Get('layers')
  @RequirePermissions('navigation:use')
  @ApiOperation({
    summary:
      'Get Night Intelligence Map layers, aggregated heatmaps, markers, and provenance',
  })
  @ApiResponse({ status: 200, description: 'Night Intelligence layers returned' })
  getLayers(
    @Query() query: QueryIntelligenceLayersDto,
  ): Promise<NightIntelligenceResponse> {
    return this.intelligenceService.getIntelligenceLayers(query);
  }

  @Get('safe-havens')
  @RequirePermissions('navigation:use')
  @ApiOperation({
    summary:
      'Discover nearby Safe Havens (hospitals, police, pharmacies, fuel, verified 24/7 POIs, and partners)',
  })
  @ApiResponse({ status: 200, description: 'Safe Havens returned' })
  getSafeHavens(
    @Query() query: QuerySafeHavensDto,
  ): Promise<SafeHavensResponse> {
    return this.intelligenceService.getSafeHavens(query);
  }

  @Get('search')
  @RequirePermissions('navigation:use')
  @ApiOperation({
    summary: 'Search map by city, locality, address, or coordinates',
  })
  @ApiResponse({ status: 200, description: 'Search results returned' })
  searchPlaces(@Query() query: SearchMapDto): Promise<MapSearchResultItem[]> {
    return this.osmService.searchPlaces(query.q, query.lat, query.lon);
  }

  @Get('collective-routes')
  @RequirePermissions('navigation:use')
  @ApiOperation({
    summary:
      'Get privacy-preserving Collective Route Intelligence aggregated by road segment and time window (k >= 5)',
  })
  getCollectiveRouteMemory(
    @Query('lat') lat?: string,
    @Query('lon') lon?: string,
    @Query('radiusMeters') radiusMeters?: string,
    @Query('timeWindow') timeWindow?: CollectiveTimeWindow,
  ) {
    if (!this.collectiveRouteService) {
      return {
        available: false,
        segments: [],
        insufficientEvidenceMessage: 'Collective route service unavailable.',
      };
    }
    const bbox = resolveBoundingBox({
      lat: lat !== undefined ? Number(lat) : undefined,
      lon: lon !== undefined ? Number(lon) : undefined,
      radiusMeters: radiusMeters !== undefined ? Number(radiusMeters) : undefined,
    });
    return this.collectiveRouteService.listCorridorMemory({
      ...bbox,
      timeWindow,
    });
  }

  @Get('insights')
  @RequirePermissions('navigation:use')
  @ApiOperation({
    summary:
      'Get analytics & insights linked to map filters (never exposes individual users)',
  })
  @ApiResponse({ status: 200, description: 'Aggregated insights returned' })
  getInsights(
    @Query() query: QueryIntelligenceLayersDto,
  ): Promise<NightIntelligenceInsightsResponse> {
    return this.intelligenceService.getInsights(query);
  }

  @Get('analytics/organization')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @RequirePermissions('admin:analytics:read')
  @ApiOperation({
    summary:
      'Organization dashboard aggregated night intelligence (k >= 5 privacy threshold enforced)',
  })
  getOrganizationAnalytics(
    @Query() query: QueryIntelligenceLayersDto,
  ): ReturnType<NightIntelligenceService['getOrganizationAnalytics']> {
    return this.intelligenceService.getOrganizationAnalytics(query);
  }

  @Post('reports')
  @RequirePermissions('navigation:use')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Submit a geotagged community safety report with consent, duplicate detection, and expiry',
  })
  @ApiResponse({ status: 201, description: 'Community report recorded' })
  createReport(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCommunityReportDto,
  ): Promise<CreateReportResult> {
    return this.reportsService.createReport(user.userId, dto);
  }

  @Get('reports/mine')
  @RequirePermissions('navigation:use')
  @ApiOperation({ summary: 'List authenticated user community reports' })
  listMyReports(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CommunityReport[]> {
    return this.reportsService.listMyReports(user.userId);
  }

  @Delete('reports/:id')
  @RequirePermissions('navigation:use')
  @ApiOperation({ summary: 'Delete (soft-delete) own community report' })
  deleteReport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.reportsService.deleteReport(id, user.userId, user.role);
  }

  @Post('reports/:id/flag')
  @RequirePermissions('navigation:use')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Flag a community report for abuse or inaccuracy' })
  flagReport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: FlagReportDto,
  ): Promise<{
    flagged: true;
    flagCount: number;
    moderationStatus: ReportModerationStatus;
  }> {
    return this.reportsService.flagReport(id, user.userId, dto);
  }

  @Patch('reports/:id/moderate')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @RequirePermissions('admin:analytics:read')
  @ApiOperation({ summary: 'Moderate a community report (Admin only)' })
  moderateReport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ModerateReportDto,
  ): Promise<CommunityReport> {
    return this.reportsService.moderateReport(id, user.userId, dto);
  }
}

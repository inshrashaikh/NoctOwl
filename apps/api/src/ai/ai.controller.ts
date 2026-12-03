import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
import { RiskAssessment } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { AiService, TripRiskAssessmentResult } from './ai.service';
import { AssessRiskDto } from './dto/assess-risk.dto';
import { GetRiskAssessmentsQueryDto } from './dto/get-risk-assessments-query.dto';

@ApiTags('AI Risk')
@ApiBearerAuth()
@Controller('trips/:tripId')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('risk-assess')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Evaluate trip risk score via AI Risk Service' })
  @ApiResponse({ status: 200, description: 'Risk score and factors returned' })
  assessTripRisk(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Body() dto: AssessRiskDto,
  ): Promise<TripRiskAssessmentResult> {
    return this.aiService.assessTripRisk(tripId, user.userId, dto);
  }

  @Get('risk-assessments')
  @ApiOperation({ summary: 'List risk assessments recorded for a trip' })
  @ApiResponse({ status: 200, description: 'Risk assessments returned' })
  listTripRiskAssessments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId', new ParseUUIDPipe()) tripId: string,
    @Query() query: GetRiskAssessmentsQueryDto,
  ): Promise<RiskAssessment[]> {
    return this.aiService.listTripRiskAssessments(
      tripId,
      user.userId,
      query.limit,
    );
  }
}

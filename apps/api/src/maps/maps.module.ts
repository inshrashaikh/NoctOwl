import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { RoutingModule } from '../routing/routing.module';
import { CommunityReportsService } from './community-reports.service';
import { MapsController } from './maps.controller';
import { MapsService } from './maps.service';
import { NightIntelligenceController } from './night-intelligence.controller';
import { NightIntelligenceService } from './night-intelligence.service';
import { OsmIntelligenceService } from './osm-intelligence.service';

@Module({
  imports: [HttpModule, RoutingModule],
  controllers: [MapsController, NightIntelligenceController],
  providers: [
    MapsService,
    OsmIntelligenceService,
    CommunityReportsService,
    NightIntelligenceService,
  ],
  exports: [
    MapsService,
    OsmIntelligenceService,
    CommunityReportsService,
    NightIntelligenceService,
  ],
})
export class MapsModule {}

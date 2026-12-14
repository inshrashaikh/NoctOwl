import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { EscalationModule } from '../escalation/escalation.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { SafetyModule } from '../safety/safety.module';
import { DeviationMonitorService } from './deviation-monitor.service';
import { InactivityProcessor, INACTIVITY_QUEUE } from './inactivity.processor';
import { InactivityService } from './inactivity.service';
import { TrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';

@Module({
  imports: [
    RealtimeModule,
    EscalationModule,
    NotificationsModule,
    SafetyModule,
    BullModule.registerQueue({
      name: INACTIVITY_QUEUE,
    }),
  ],
  controllers: [TrackingController],
  providers: [
    TrackingService,
    DeviationMonitorService,
    InactivityService,
    InactivityProcessor,
  ],
  exports: [TrackingService, DeviationMonitorService, InactivityService],
})
export class TrackingModule {}

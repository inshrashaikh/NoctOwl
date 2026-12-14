import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { EscalationModule } from '../escalation/escalation.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { RedisModule } from '../redis/redis.module';
import { DriverSafetyService } from './driver-safety.service';
import { EmergencyConfirmationProcessor } from './emergency-confirmation.processor';
import {
  EMERGENCY_CONFIRMATION_QUEUE,
  EmergencyEventService,
} from './emergency-event.service';
import { GuardianLinkService } from './guardian-link.service';
import { GuardianLinksController } from './guardian-links.controller';
import { SafetyController } from './safety.controller';

@Module({
  imports: [
    BullModule.registerQueue({
      name: EMERGENCY_CONFIRMATION_QUEUE,
    }),
    EscalationModule,
    NotificationsModule,
    RealtimeModule,
    RedisModule,
  ],
  controllers: [SafetyController, GuardianLinksController],
  providers: [
    DriverSafetyService,
    GuardianLinkService,
    EmergencyEventService,
    EmergencyConfirmationProcessor,
  ],
  exports: [DriverSafetyService, GuardianLinkService, EmergencyEventService],
})
export class SafetyModule {}

import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { RedisModule } from '../redis/redis.module';
import {
  EscalationProcessor,
  GUARDIAN_ESCALATION_QUEUE,
} from './escalation.processor';
import { GuardianEscalationService } from './guardian-escalation.service';
import { TwilioWebhookController } from './twilio-webhook.controller';

@Module({
  imports: [
    BullModule.registerQueue({
      name: GUARDIAN_ESCALATION_QUEUE,
    }),
    NotificationsModule,
    RedisModule,
  ],
  controllers: [TwilioWebhookController],
  providers: [GuardianEscalationService, EscalationProcessor],
  exports: [GuardianEscalationService, EscalationProcessor],
})
export class EscalationModule {}

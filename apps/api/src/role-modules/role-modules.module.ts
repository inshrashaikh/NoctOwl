import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { EscalationModule } from '../escalation/escalation.module';
import { MapsModule } from '../maps/maps.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommuterSafetyService } from './commuter-safety.service';
import { DriverGuardianService } from './driver-guardian.service';
import { HospitalGuardianService } from './hospital-guardian.service';
import { RoleModulesController } from './role-modules.controller';
import {
  ROLE_SAFETY_TIMERS_QUEUE,
  RoleSafetyTimersProcessor,
} from './role-safety-timers.processor';

@Module({
  imports: [
    MapsModule,
    NotificationsModule,
    EscalationModule,
    BullModule.registerQueue({ name: ROLE_SAFETY_TIMERS_QUEUE }),
  ],
  controllers: [RoleModulesController],
  providers: [
    DriverGuardianService,
    HospitalGuardianService,
    CommuterSafetyService,
    RoleSafetyTimersProcessor,
  ],
  exports: [
    DriverGuardianService,
    HospitalGuardianService,
    CommuterSafetyService,
  ],
})
export class RoleModulesModule {}

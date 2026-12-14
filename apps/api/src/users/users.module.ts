import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { RoutingModule } from '../routing/routing.module';
import { GuardiansController } from './guardians.controller';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [RoutingModule, RealtimeModule],
  controllers: [UsersController, GuardiansController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

import { Module } from '@nestjs/common';
import { RoutingModule } from '../routing/routing.module';
import { GuardiansController } from './guardians.controller';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [RoutingModule],
  controllers: [UsersController, GuardiansController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

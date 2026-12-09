import { Module } from '@nestjs/common';
import { GuardiansController } from './guardians.controller';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController, GuardiansController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

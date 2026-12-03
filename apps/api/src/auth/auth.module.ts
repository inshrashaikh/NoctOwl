import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JWT_ALGORITHM, resolveJwtSecrets } from './auth.tokens';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { SmsService } from './sms.service';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    PrismaModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const { accessSecret } = resolveJwtSecrets(configService);
        return {
          secret: accessSecret,
          signOptions: {
            algorithm: JWT_ALGORITHM,
            expiresIn: '15m',
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, SmsService, JwtStrategy, JwtAuthGuard],
  exports: [AuthService, SmsService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}

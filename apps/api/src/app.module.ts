import { BullModule } from '@nestjs/bullmq';
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { SentryModule } from '@sentry/nestjs/setup';
import { AdminModule } from './admin/admin.module';
import { AiModule } from './ai/ai.module';
import { AuthModule } from './auth/auth.module';
import { CityRiskModule } from './city-risk/city-risk.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { EscalationModule } from './escalation/escalation.module';
import { GeofencingModule } from './geofencing/geofencing.module';
import { HealthController } from './health/health.controller';
import { MapsModule } from './maps/maps.module';
import { RoleModulesModule } from './role-modules/role-modules.module';
import { MetricsMiddleware } from './metrics/metrics.middleware';
import { MetricsModule } from './metrics/metrics.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { parseRedisConnection } from './redis/redis.config';
import { RedisModule } from './redis/redis.module';
import { RedisService } from './redis/redis.service';
import { RedisThrottlerStorage } from './redis/redis-throttler.storage';
import { RoutingModule } from './routing/routing.module';
import { SafetyModule } from './safety/safety.module';
import { SyncModule } from './sync/sync.module';
import { TrackingModule } from './tracking/tracking.module';
import { TripsModule } from './trips/trips.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    SentryModule.forRoot(),
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, RedisService],
      useFactory: (configService: ConfigService, redis: RedisService) => ({
        throttlers: [
          {
            ttl: 60000,
            limit: Number(configService.get<string>('THROTTLE_LIMIT') || 100),
          },
        ],
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        prefix:
          configService.get<string>('BULLMQ_PREFIX') ||
          (process.env.NODE_ENV === 'test' ? 'noctowl-test' : 'bull'),
        connection: {
          ...parseRedisConnection(configService),
          lazyConnect: true,
        },
      }),
    }),
    MetricsModule,
    PrismaModule,
    RedisModule,
    AuthModule,
    CityRiskModule,
    UsersModule,
    TripsModule,
    RealtimeModule,
    TrackingModule,
    RoutingModule,
    AiModule,
    NotificationsModule,
    EscalationModule,
    GeofencingModule,
    MapsModule,
    RoleModulesModule,
    SafetyModule,
    SyncModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_FILTER,
      useClass: PrismaExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(MetricsMiddleware).forRoutes('*');
  }
}

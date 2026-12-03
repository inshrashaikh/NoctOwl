import {
  Controller,
  Get,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const READINESS_TIMEOUT_MS = 2000;

export interface ReadinessCheckResult {
  status: 'ready' | 'not_ready';
  checks: {
    postgres: { status: 'up' | 'down' };
    redis: { status: 'up' | 'down' };
  };
}

@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Service liveness check' })
  @ApiResponse({ status: 200, description: 'API is alive' })
  check() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Service readiness check (PostgreSQL & Redis)' })
  @ApiResponse({ status: 200, description: 'Dependencies are ready' })
  @ApiResponse({ status: 503, description: 'One or more dependencies are down' })
  async ready(): Promise<ReadinessCheckResult> {
    const [postgres, redis] = await Promise.all([
      this.checkDependency(() =>
        this.prisma
          ? this.prisma.$queryRaw`SELECT 1`
          : Promise.reject(new Error('PrismaService unavailable')),
      ),
      this.checkDependency(() =>
        this.redis
          ? this.redis.ping()
          : Promise.reject(new Error('RedisService unavailable')),
      ),
    ]);

    const checks: ReadinessCheckResult['checks'] = {
      postgres: { status: postgres },
      redis: { status: redis },
    };

    if (postgres !== 'up' || redis !== 'up') {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        checks,
      });
    }

    return {
      status: 'ready',
      checks,
    };
  }

  private async checkDependency(
    probe: () => Promise<unknown>,
  ): Promise<'up' | 'down'> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        probe(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Dependency readiness check timed out')),
            READINESS_TIMEOUT_MS,
          );
        }),
      ]);
      return 'up';
    } catch {
      return 'down';
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}

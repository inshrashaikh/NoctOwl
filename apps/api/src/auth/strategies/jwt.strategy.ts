import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCESS_TOKEN_TYPE,
  JWT_ALGORITHM,
  JwtPayload,
  resolveJwtAccessSecret,
} from '../auth.tokens';
import { assertUserState } from '../auth.user-state';

export type { JwtPayload } from '../auth.tokens';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveJwtAccessSecret(configService),
      algorithms: [JWT_ALGORITHM],
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (
      !payload ||
      typeof payload !== 'object' ||
      payload.typ !== ACCESS_TOKEN_TYPE ||
      typeof payload.sub !== 'string'
    ) {
      throw new UnauthorizedException('Invalid access token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        active: true,
        role: true,
        tokenVersion: true,
        onboardingStatus: true,
        userRoles: {
          where: { isActive: true },
          select: {
            role: {
              select: {
                code: true,
                permissions: {
                  select: {
                    permission: {
                      select: { code: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    assertUserState(payload, user);

    const roleRecords = Array.isArray(user.userRoles) ? user.userRoles : [];
    const roles = roleRecords.map((ur) => ur.role.code);
    const permissionSet = new Set<string>();
    for (const ur of roleRecords) {
      for (const rp of ur.role.permissions ?? []) {
        permissionSet.add(rp.permission.code);
      }
    }

    return {
      userId: payload.sub,
      role: user.role,
      roles,
      permissions: Array.from(permissionSet),
      onboardingStatus: user.onboardingStatus,
    };
  }
}

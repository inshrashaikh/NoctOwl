import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AppRoleCode, OnboardingStatus, Role } from '@prisma/client';

export interface AuthenticatedUser {
  userId: string;
  role: Role;
  roles?: AppRoleCode[];
  permissions?: string[];
  onboardingStatus?: OnboardingStatus;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    return request.user;
  },
);

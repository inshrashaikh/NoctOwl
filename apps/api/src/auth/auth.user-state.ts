import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';

/** Identity claims carried by an access or refresh JWT. */
export interface TokenIdentity {
  role?: Role;
  ver?: number;
}

/** Live account state used to validate those claims. */
export interface CurrentUserState {
  active: boolean;
  role: Role;
  tokenVersion: number;
}

export type UserStateRejection = {
  ok: false;
  status: 401 | 403;
  reason:
    | 'User account is deactivated'
    | 'Token has been revoked'
    | 'Administrator role has been revoked';
};

export type UserStateCheck = { ok: true } | UserStateRejection;

/**
 * Revalidates token claims against the current database state. Deactivation
 * and token-version mismatch are authentication failures; loss of an ADMIN
 * role is an authorization failure. Demotion is checked before the version
 * check so a demoted admin still receives 403 even when the role change bumped
 * `ver`.
 */
export function checkUserState(
  token: TokenIdentity,
  user: CurrentUserState,
): UserStateCheck {
  if (!user.active) {
    return { ok: false, status: 401, reason: 'User account is deactivated' };
  }

  if (token.role === Role.ADMIN && user.role !== Role.ADMIN) {
    return {
      ok: false,
      status: 403,
      reason: 'Administrator role has been revoked',
    };
  }

  if (typeof token.ver !== 'number' || token.ver !== user.tokenVersion) {
    return { ok: false, status: 401, reason: 'Token has been revoked' };
  }

  return { ok: true };
}

/** HTTP form of {@link checkUserState}. */
export function assertUserState(
  token: TokenIdentity,
  user: CurrentUserState,
): void {
  const result = checkUserState(token, user);
  if (result.ok) {
    return;
  }

  if (result.status === 401) {
    throw new UnauthorizedException(result.reason);
  }
  throw new ForbiddenException(result.reason);
}

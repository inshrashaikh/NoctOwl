import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { assertUserState, checkUserState } from './auth.user-state';

describe('auth user state', () => {
  const activeUser = {
    active: true,
    role: Role.USER,
    tokenVersion: 2,
  };

  it('accepts a token matching the current active user state', () => {
    expect(checkUserState({ role: Role.USER, ver: 2 }, activeUser)).toEqual({
      ok: true,
    });
  });

  it('accepts the current role even when the token predates a promotion', () => {
    expect(
      checkUserState(
        { role: Role.USER, ver: 2 },
        { ...activeUser, role: Role.ADMIN },
      ),
    ).toEqual({ ok: true });
  });

  it('rejects deactivated users with 401 before any other check', () => {
    expect(
      checkUserState(
        { role: Role.ADMIN, ver: 99 },
        { ...activeUser, active: false },
      ),
    ).toEqual({
      ok: false,
      status: 401,
      reason: 'User account is deactivated',
    });
  });

  it.each([
    ['mismatched version', { role: Role.USER, ver: 1 }],
    ['missing version', { role: Role.USER }],
  ])('rejects a %s with 401', (_label, token) => {
    expect(checkUserState(token, activeUser)).toEqual({
      ok: false,
      status: 401,
      reason: 'Token has been revoked',
    });
  });

  it('rejects a demoted admin with 403', () => {
    expect(checkUserState({ role: Role.ADMIN, ver: 2 }, activeUser)).toEqual({
      ok: false,
      status: 403,
      reason: 'Administrator role has been revoked',
    });
  });

  it('keeps 403 precedence when a role change also bumps the version', () => {
    expect(checkUserState({ role: Role.ADMIN, ver: 1 }, activeUser)).toEqual({
      ok: false,
      status: 403,
      reason: 'Administrator role has been revoked',
    });
  });

  it('throws HTTP exceptions through assertUserState', () => {
    expect(() =>
      assertUserState(
        { role: Role.USER, ver: 2 },
        {
          ...activeUser,
          active: false,
        },
      ),
    ).toThrow(UnauthorizedException);
    expect(() =>
      assertUserState({ role: Role.ADMIN, ver: 2 }, activeUser),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertUserState({ role: Role.USER, ver: 2 }, activeUser),
    ).not.toThrow();
  });
});

import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  authenticateAdminUser,
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from '../../test/utils/test-app';

describe('AdminUsersController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await getTestApp();
  });

  afterAll(async () => {
    await closeTestApp();
  });

  it('forbids non-admin users with 403 across admin user routes', async () => {
    const regularUser = await authenticateTestUser(app);

    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/admin/users/${regularUser.userId}`)
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/admin/users/${regularUser.userId}/role`)
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .send({ role: Role.ADMIN })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/admin/users/${regularUser.userId}/deactivate`)
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/admin/users/${regularUser.userId}/activate`)
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);
  });

  it('lists users, gets detail, promotes a user to ADMIN (who can then access admin routes), and deactivates user', async () => {
    const admin = await authenticateAdminUser(app);
    const targetUser = await authenticateTestUser(app);

    const listRes = await request(app.getHttpServer())
      .get(`/admin/users?search=${encodeURIComponent(targetUser.phone)}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    expect(listRes.body.items.length).toBeGreaterThanOrEqual(1);
    expect(listRes.body.items[0].phone).toBe(targetUser.phone);
    expect(listRes.body.items[0].passwordHash).toBeUndefined();

    const detailRes = await request(app.getHttpServer())
      .get(`/admin/users/${targetUser.userId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(detailRes.body.id).toBe(targetUser.userId);

    // Promote targetUser -> ADMIN
    await request(app.getHttpServer())
      .patch(`/admin/users/${targetUser.userId}/role`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ role: Role.ADMIN })
      .expect(200);

    // Newly promoted user re-authenticates and can access admin endpoints
    const promotedAuth = await authenticateTestUser(app, targetUser.phone);
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${promotedAuth.accessToken}`)
      .expect(200);

    // Self-demotion prevented
    await request(app.getHttpServer())
      .patch(`/admin/users/${admin.userId}/role`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ role: Role.USER })
      .expect(400);

    // Deactivate target user
    const deactivateRes = await request(app.getHttpServer())
      .patch(`/admin/users/${targetUser.userId}/deactivate`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(deactivateRes.body.active).toBe(false);

    // Deactivation immediately invalidates existing access and refresh tokens.
    await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${targetUser.accessToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${promotedAuth.accessToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: promotedAuth.refreshToken })
      .expect(401);

    const storedUser = await app
      .get(PrismaService)
      .user.findUniqueOrThrow({ where: { id: targetUser.userId } });
    // One bump for the role change and one for the deactivation.
    expect(storedUser.tokenVersion).toBe(2);

    // Reactivate user and confirm they can authenticate again
    const activateRes = await request(app.getHttpServer())
      .patch(`/admin/users/${targetUser.userId}/activate`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(activateRes.body.active).toBe(true);

    const reactivatedAuth = await authenticateTestUser(app, targetUser.phone);
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${reactivatedAuth.accessToken}`)
      .expect(200);
  });

  it('returns 403 to an admin whose role was demoted', async () => {
    const adminA = await authenticateAdminUser(app);
    const target = await authenticateTestUser(app);

    await request(app.getHttpServer())
      .patch(`/admin/users/${target.userId}/role`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ role: Role.ADMIN })
      .expect(200);
    expect(
      (
        await app
          .get(PrismaService)
          .user.findUniqueOrThrow({ where: { id: target.userId } })
      ).tokenVersion,
    ).toBe(1);

    const demotedAdmin = await authenticateTestUser(app, target.phone);
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${demotedAdmin.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/admin/users/${target.userId}/role`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ role: Role.USER })
      .expect(200);
    expect(
      (
        await app
          .get(PrismaService)
          .user.findUniqueOrThrow({ where: { id: target.userId } })
      ).tokenVersion,
    ).toBe(2);

    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${demotedAdmin.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${demotedAdmin.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: demotedAdmin.refreshToken })
      .expect(403);
  });
});

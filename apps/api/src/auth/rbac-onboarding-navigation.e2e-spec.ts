import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  authenticateTestUser,
  closeTestApp,
  getTestApp,
  getValhallaMock,
  uniquePhone,
} from '../../test/utils/test-app';

describe('RBAC, Onboarding & Common Navigation (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await getTestApp();
  });

  afterAll(async () => {
    await closeTestApp();
  });

  it('supports progressive multi-role onboarding, blocks self-admin, and enforces role permissions', async () => {
    const user = await authenticateTestUser(app);

    // Step 1: Cannot self-assign ADMIN
    await request(app.getHttpServer())
      .patch('/users/me/onboarding')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ roles: ['ADMIN'], complete: true })
      .expect(403);

    // Step 2: Save partial progress (IN_PROGRESS)
    const partialRes = await request(app.getHttpServer())
      .patch('/users/me/onboarding')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        name: 'Aarti',
        roles: ['NURSE', 'GENERAL_COMMUTER'],
        activeRoleCode: 'NURSE',
        onboardingStep: 'OCCUPATION_DETAILS',
        complete: false,
      })
      .expect(200);
    expect(partialRes.body.onboardingStatus).toBe('IN_PROGRESS');

    // Step 3: Complete onboarding with occupation profile + consents
    const completeRes = await request(app.getHttpServer())
      .patch('/users/me/onboarding')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        roles: ['NURSE', 'GENERAL_COMMUTER'],
        activeRoleCode: 'NURSE',
        occupationProfiles: [
          {
            roleCode: 'NURSE',
            workplaceName: 'MGM Hospital',
            shiftType: 'NIGHT',
          },
        ],
        routePreferences: {
          preferWellLit: true,
          preferPublicRoads: true,
          womenFocusedSafety: true,
        },
        consents: [
          { consentType: 'TERMS', granted: true },
          { consentType: 'PATTERN_ANALYSIS', granted: false },
        ],
        complete: true,
      })
      .expect(200);
    expect(completeRes.body.onboardingStatus).toBe('COMPLETED');
    expect(completeRes.body.activeRoleCode).toBe('NURSE');

    // Step 4: Unauthorized role access (NURSE cannot access driver-context or admin)
    await request(app.getHttpServer())
      .get('/users/me/driver-context')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(403);

    // Step 5: Pattern analysis respects missing PATTERN_ANALYSIS consent
    const patRes = await request(app.getHttpServer())
      .get('/users/me/patterns')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(patRes.body.consentRequired).toBe(true);
    expect(patRes.body.patterns).toBeNull();
  });

  it('enforces guardian acceptance & explicit trip sharing before allowing access', async () => {
    const owner = await authenticateTestUser(app);
    const guardianPhone = uniquePhone();
    const guardian = await authenticateTestUser(app, guardianPhone);
    const stranger = await authenticateTestUser(app);

    // Owner creates trip
    const tripRes = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        title: 'Night Commute',
        startLat: 19.8606,
        startLon: 75.3112,
        endLat: 19.8794,
        endLon: 75.3665,
      })
      .expect(201);
    const tripId = (tripRes.body as { id: string }).id;

    // Stranger cannot access owner's trip
    await request(app.getHttpServer())
      .get(`/trips/${tripId}`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(403);

    // Guardian without accepted invite cannot access shared trips
    await request(app.getHttpServer())
      .get(`/guardians/shared-trips/${tripId}`)
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(403);

    // Owner adds guardian
    const gRes = await request(app.getHttpServer())
      .post('/users/me/guardians')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Parent', phone: guardianPhone, relation: 'parent' })
      .expect(201);
    const guardianContactId = (gRes.body as { id: string }).id;

    // Owner shares trip, but guardian has NOT accepted yet -> still 403
    await request(app.getHttpServer())
      .post(`/trips/${tripId}/share`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ guardianContactId })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/guardians/shared-trips/${tripId}`)
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(403);

    // Guardian accepts invite -> now 200 OK
    await request(app.getHttpServer())
      .post(`/users/me/guardian-invites/${guardianContactId}/respond`)
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .send({ accept: true })
      .expect(201);

    const sharedRes = await request(app.getHttpServer())
      .get(`/guardians/shared-trips/${tripId}`)
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(sharedRes.body.tripId).toBe(tripId);
  });

  it('returns route alternatives + coverage status for Chhatrapati Sambhajinagar and out-of-coverage limitation', async () => {
    const valhalla = getValhallaMock();
    valhalla.route.mockImplementation(async (query) => {
      const opts = JSON.stringify(query.costing_options ?? {});
      if (opts.includes('only_consider_quasi_shortest')) {
        return {
          summary: { length: 4.1, time: 600 },
          legs: [
            {
              summary: { length: 4.1, time: 600 },
              shape: 'o~fwB}nwkMc@}@',
              maneuvers: [
                {
                  instruction: 'Head east on Station Road.',
                  length: 4.1,
                  time: 600,
                  type: 1,
                  street_names: ['Station Road'],
                },
              ],
            },
          ],
        };
      }
      if (opts.includes('0.5')) {
        return {
          summary: { length: 4.6, time: 640 },
          legs: [
            {
              summary: { length: 4.6, time: 640 },
              shape: 'o~fwB}nwkMaAkA',
              maneuvers: [
                {
                  instruction: 'Take Jalna Road.',
                  length: 4.6,
                  time: 640,
                  type: 1,
                  street_names: ['Jalna Road'],
                },
              ],
            },
          ],
        };
      }
      return {
        summary: { length: 5.0, time: 680 },
        legs: [
          {
            summary: { length: 5.0, time: 680 },
            shape: 'o~fwB}nwkMcBcB',
            maneuvers: [
              {
                instruction: 'Follow lit NH-52 corridor.',
                length: 5.0,
                time: 680,
                type: 1,
                street_names: ['NH-52'],
              },
            ],
          },
        ],
      };
    });

    const user = await authenticateTestUser(app);

    const tripRes = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        title: 'CIDCO Route',
        startLat: 19.8606,
        startLon: 75.3112,
        endLat: 19.8794,
        endLon: 75.3665,
      })
      .expect(201);
    const tripId = (tripRes.body as { id: string }).id;

    const routeRes = await request(app.getHttpServer())
      .post(`/trips/${tripId}/safe-route`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(routeRes.body.coverage.supported).toBe(true);
    expect(routeRes.body.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(routeRes.body.publicPresence.method).toBe('INFRASTRUCTURE_PROXY');

    // Out-of-coverage trip (outside Chhatrapati Sambhajinagar)
    const outsideTrip = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        title: 'Outside Coverage',
        startLat: 12.9716,
        startLon: 77.5946,
        endLat: 12.9816,
        endLon: 77.6046,
      })
      .expect(201);

    const outsideRes = await request(app.getHttpServer())
      .post(`/trips/${(outsideTrip.body as { id: string }).id}/safe-route`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(outsideRes.body.coverage.supported).toBe(false);
    expect(outsideRes.body.recommended.riskScore).toBeNull();
    expect(outsideRes.body.dataConfidence).toBe(0);
  });
});

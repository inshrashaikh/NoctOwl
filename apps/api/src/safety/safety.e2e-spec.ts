import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from '../../test/utils/test-app';

describe('Safety Ecosystem (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await getTestApp();
  });

  afterAll(async () => {
    await closeTestApp();
  });

  it('enforces driver consents and runs pairing -> trip sharing -> revocation end-to-end', async () => {
    const owner = await authenticateTestUser(app);
    const guardian = await authenticateTestUser(app);
    const stranger = await authenticateTestUser(app);

    // 1. Driver onboarding requires consents before enabling
    await request(app.getHttpServer())
      .put('/safety/driver-profile')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        enabled: true,
        vehicleCategory: 'MOTORCYCLE',
        accidentDetectionConsent: false,
        emergencyLocationConsent: true,
      })
      .expect(400);

    const drvRes = await request(app.getHttpServer())
      .put('/safety/driver-profile')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        enabled: true,
        vehicleCategory: 'MOTORCYCLE',
        accidentDetectionConsent: true,
        emergencyLocationConsent: true,
        confirmationCountdownSec: 20,
      })
      .expect(200);
    expect(drvRes.body.profile.enabled).toBe(true);

    // 2. Owner generates pairing code -> Guardian claims -> still no access before approval
    const codeRes = await request(app.getHttpServer())
      .post('/guardians/pairing-codes')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ guardianLabel: 'Mother', ttlMinutes: 10 })
      .expect(201);

    const claimRes = await request(app.getHttpServer())
      .post('/guardians/pairing-codes/claim')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .send({
        code: codeRes.body.pairingCode,
        relationship: 'Mother',
      })
      .expect(201);
    expect(claimRes.body.status).toBe('PENDING_APPROVAL');

    // Before approval: linked-members returns empty array
    const preApproveMembers = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(preApproveMembers.body).toHaveLength(0);

    // 3. Owner approves pairing
    const approveRes = await request(app.getHttpServer())
      .post(`/guardians/pairing-requests/${claimRes.body.requestId}/respond`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ approve: true })
      .expect(201);
    const guardianContactId = approveRes.body.guardianContact.id as string;

    // 4. Create active trip + ingest location -> before sharing, coordinates must NOT leak
    const tripRes = await request(app.getHttpServer())
      .post('/trips')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Night Shift Drive' })
      .expect(201);
    const tripId = tripRes.body.id as string;

    await request(app.getHttpServer())
      .patch(`/trips/${tripId}/status`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: 'ACTIVE' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trips/${tripId}/locations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ lat: 19.8762, lon: 75.3433, accuracy: 8, speed: 6, heading: 90 })
      .expect(201);

    const unsharedMembers = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(unsharedMembers.body[0].sharingActive).toBe(false);
    expect(unsharedMembers.body[0].latestLocation).toBeNull();

    // 5. Owner shares trip -> Guardian sees live coordinates; Stranger sees nothing
    await request(app.getHttpServer())
      .post(`/trips/${tripId}/share`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ guardianContactId, expiresInMinutes: 60 })
      .expect(201);

    const sharedMembers = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(sharedMembers.body[0].sharingActive).toBe(true);
    expect(sharedMembers.body[0].latestLocation.lat).toBeCloseTo(19.8762, 4);

    const strangerMembers = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(200);
    expect(strangerMembers.body).toHaveLength(0);

    // 6. Accident detected -> "I'm OK" cancels; second event -> Escalate notifies guardian
    const acc1 = await request(app.getHttpServer())
      .post('/safety/emergencies/report')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        source: 'ACCIDENT_SENSOR',
        tripId,
        clientId: `e2e-safe-${Date.now()}`,
        confidenceScore: 0.88,
        lat: 19.8762,
        lon: 75.3433,
        accuracyMeters: 8,
      })
      .expect(201);
    expect(acc1.body.state).toBe('AWAITING_CONFIRMATION');

    const safeRes = await request(app.getHttpServer())
      .post(`/safety/emergencies/${acc1.body.id}/confirm-safe`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'IM_OK' })
      .expect(201);
    expect(safeRes.body.state).toBe('CANCELLED');

    const acc2 = await request(app.getHttpServer())
      .post('/safety/emergencies/report')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        source: 'ACCIDENT_SENSOR',
        tripId,
        clientId: `e2e-esc-${Date.now()}`,
        confidenceScore: 0.92,
        lat: 19.8765,
        lon: 75.344,
        accuracyMeters: 7,
      })
      .expect(201);

    const escRes = await request(app.getHttpServer())
      .post(`/safety/emergencies/${acc2.body.id}/escalate`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'USER_REQUESTED_HELP' })
      .expect(201);
    expect(escRes.body.state).toBe('NOTIFIED');

    // Stranger cannot acknowledge
    await request(app.getHttpServer())
      .post(`/guardians/emergencies/${acc2.body.id}/acknowledge`)
      .set('Authorization', `Bearer ${stranger.accessToken}`)
      .expect(403);

    // Guardian can see emergency & acknowledge
    const guardEmergencies = await request(app.getHttpServer())
      .get('/guardians/emergencies')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(guardEmergencies.body.some((e: { id: string }) => e.id === acc2.body.id)).toBe(
      true,
    );

    await request(app.getHttpServer())
      .post(`/guardians/emergencies/${acc2.body.id}/acknowledge`)
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(201);

    // 7. Revoke guardian link -> guardian immediately loses access
    await request(app.getHttpServer())
      .delete(`/guardians/links/${guardianContactId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const postRevokeMembers = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(postRevokeMembers.body).toHaveLength(0);
  });

  it('supports QR payload claiming, standalone sharing start/stop, auto-share preference, and single-use rejection', async () => {
    const owner = await authenticateTestUser(app);
    const guardian = await authenticateTestUser(app);

    // Generate pairing code + qrPayload
    const codeRes = await request(app.getHttpServer())
      .post('/guardians/pairing-codes')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ guardianLabel: 'Father', ttlMinutes: 10 })
      .expect(201);
    expect(codeRes.body.qrPayload).toBeTruthy();

    // Claim via QR JSON payload
    const claimRes = await request(app.getHttpServer())
      .post('/guardians/pairing-codes/claim')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .send({
        code: codeRes.body.qrPayload,
        relationship: 'Father',
      })
      .expect(201);
    expect(claimRes.body.status).toBe('PENDING_APPROVAL');

    // Reusing claimed pairing code must fail
    await request(app.getHttpServer())
      .post('/guardians/pairing-codes/claim')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .send({ code: codeRes.body.pairingCode })
      .expect(400);

    // Owner approves pairing
    await request(app.getHttpServer())
      .post(`/guardians/pairing-requests/${claimRes.body.requestId}/respond`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ approve: true })
      .expect(201);

    // Toggle auto-share preference
    const prefRes = await request(app.getHttpServer())
      .patch('/guardians/sharing/preference')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ autoShareTrips: true })
      .expect(200);
    expect(prefRes.body.autoShareTrips).toBe(true);

    // Start standalone live location sharing session
    const startRes = await request(app.getHttpServer())
      .post('/guardians/sharing/start')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ durationMinutes: 60 })
      .expect(201);
    expect(startRes.body.tripId).toBeTruthy();
    expect(startRes.body.sharedWithCount).toBe(1);

    await request(app.getHttpServer())
      .post(`/trips/${startRes.body.tripId}/locations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ lat: 19.8811, lon: 75.3499, accuracy: 6 })
      .expect(201);

    const statusRes = await request(app.getHttpServer())
      .get('/guardians/sharing/status')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(statusRes.body.sharingActive).toBe(true);
    expect(statusRes.body.autoShareTrips).toBe(true);

    const guardianView = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(guardianView.body[0].sharingActive).toBe(true);
    expect(guardianView.body[0].navigationStatus).toBe('LOCATION_SHARING');
    expect(guardianView.body[0].latestLocation.lat).toBeCloseTo(19.8811, 4);

    // Stop standalone sharing -> immediately stops guardian visibility
    await request(app.getHttpServer())
      .post('/guardians/sharing/stop')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({})
      .expect(201);

    const stoppedGuardianView = await request(app.getHttpServer())
      .get('/guardians/linked-members')
      .set('Authorization', `Bearer ${guardian.accessToken}`)
      .expect(200);
    expect(stoppedGuardianView.body[0].sharingActive).toBe(false);
    expect(stoppedGuardianView.body[0].latestLocation).toBeNull();
  });
});

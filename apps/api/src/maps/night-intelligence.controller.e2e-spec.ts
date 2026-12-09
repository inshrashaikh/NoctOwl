import { INestApplication } from '@nestjs/common';
import { ReportCategory, ReportModerationStatus } from '@prisma/client';
import request from 'supertest';
import { RedisService } from '../redis/redis.service';
import {
  authenticateAdminUser,
  authenticateTestUser,
  closeTestApp,
  getTestApp,
} from '../../test/utils/test-app';

describe('NightIntelligenceController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await getTestApp();
  });

  afterAll(async () => {
    await closeTestApp();
  });

  async function onboardUser(accessToken: string): Promise<void> {
    await request(app.getHttpServer())
      .patch('/users/me/onboarding')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        roles: ['GENERAL_COMMUTER'],
        activeRoleCode: 'GENERAL_COMMUTER',
        consents: [{ consentType: 'TERMS', granted: true }],
        complete: true,
      })
      .expect(200);
  }

  it('enforces JWT auth (401) and RBAC navigation:use permission (403 before onboarding)', async () => {
    await request(app.getHttpServer())
      .get('/maps/intelligence/layers?lat=19.8762&lon=75.3433')
      .expect(401);

    const freshUser = await authenticateTestUser(app);
    await request(app.getHttpServer())
      .get('/maps/intelligence/layers?lat=19.8762&lon=75.3433')
      .set('Authorization', `Bearer ${freshUser.accessToken}`)
      .expect(403);
  });

  it('returns Night Intelligence layers, provenance, safe havens, coordinate search, and insights', async () => {
    const user = await authenticateTestUser(app);
    await onboardUser(user.accessToken);

    const layersRes = await request(app.getHttpServer())
      .get('/maps/intelligence/layers')
      .query({
        lat: 19.8762,
        lon: 75.3433,
        timePreset: 'LAST_7D',
        workforceContexts: 'DELIVERY_PARTNER',
      })
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(layersRes.body.epistemicBanner.densitySafetyNotice).toContain(
      'High activity density does not automatically mean safe',
    );
    expect(layersRes.body.layers.nightActivityHeatmap.liveFootfallAvailable).toBe(
      false,
    );
    expect(
      layersRes.body.layers.nightActivityHeatmap.minimumAggregationThreshold,
    ).toBe(5);
    expect(Array.isArray(layersRes.body.provenance)).toBe(true);
    expect(layersRes.body.provenance.length).toBeGreaterThanOrEqual(5);

    const searchRes = await request(app.getHttpServer())
      .get('/maps/intelligence/search')
      .query({ q: '19.8762, 75.3433' })
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(searchRes.body[0].kind).toBe('COORDINATE');
    expect(searchRes.body[0].lat).toBe(19.8762);

    const havensRes = await request(app.getHttpServer())
      .get('/maps/intelligence/safe-havens')
      .query({ lat: 19.8762, lon: 75.3433, radiusMeters: 3500 })
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(havensRes.body.partnerDisclaimer).toContain(
      'not emergency assistance partners',
    );

    const insightsRes = await request(app.getHttpServer())
      .get('/maps/intelligence/insights')
      .query({ lat: 19.8762, lon: 75.3433 })
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(insightsRes.body.minimumAggregationThreshold).toBe(5);
    expect(insightsRes.body.insufficientDataAreas.length).toBeGreaterThanOrEqual(
      3,
    );
  });

  it('supports consent-gated community reporting, duplicate corroboration, admin moderation, flagging, and ownership deletion', async () => {
    const reporter = await authenticateTestUser(app);
    const secondUser = await authenticateTestUser(app);
    const admin = await authenticateAdminUser(app);
    await onboardUser(reporter.accessToken);
    await onboardUser(secondUser.accessToken);

    const uniqueLat = Number((19.87 + Math.random() * 0.01).toFixed(6));
    const uniqueLon = Number((75.34 + Math.random() * 0.01).toFixed(6));

    // Reject missing consent
    await request(app.getHttpServer())
      .post('/maps/intelligence/reports')
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .send({
        lat: uniqueLat,
        lon: uniqueLon,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Streetlights out along junction approach.',
        consentGranted: false,
      })
      .expect(400);

    // Create report with consent
    const createRes = await request(app.getHttpServer())
      .post('/maps/intelligence/reports')
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .send({
        lat: uniqueLat,
        lon: uniqueLon,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Streetlights out along junction approach.',
        consentGranted: true,
      })
      .expect(201);
    expect(createRes.body.deduplicated).toBe(false);
    expect(createRes.body.report.moderationStatus).toBe(
      ReportModerationStatus.UNVERIFIED,
    );
    const reportId = createRes.body.report.id as string;

    // Immediate repeat by same user hits 2-minute burst rate limit (429)
    await request(app.getHttpServer())
      .post('/maps/intelligence/reports')
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .send({
        lat: uniqueLat,
        lon: uniqueLon,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Immediate repeat submission.',
        consentGranted: true,
      })
      .expect(429);

    // After burst window expires, duplicate from same user within 100m/6h returns 409
    const redis = app.get(RedisService);
    await redis.del(`reports:burst:${reporter.userId}`);

    await request(app.getHttpServer())
      .post('/maps/intelligence/reports')
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .send({
        lat: uniqueLat,
        lon: uniqueLon,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Duplicate submission by same user.',
        consentGranted: true,
      })
      .expect(409);

    // Nearby corroboration by second user increments confirmationCount
    const corrRes = await request(app.getHttpServer())
      .post('/maps/intelligence/reports')
      .set('Authorization', `Bearer ${secondUser.accessToken}`)
      .send({
        lat: uniqueLat + 0.0001,
        lon: uniqueLon + 0.0001,
        category: ReportCategory.POOR_LIGHTING,
        description: 'Confirmed dark junction stretch.',
        consentGranted: true,
      })
      .expect(201);
    expect(corrRes.body.deduplicated).toBe(true);
    expect(corrRes.body.report.confirmationCount).toBe(2);

    // Regular user cannot access org analytics or moderate report
    await request(app.getHttpServer())
      .get('/maps/intelligence/analytics/organization?lat=19.8762&lon=75.3433')
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/maps/intelligence/reports/${reportId}/moderate`)
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .send({ status: ReportModerationStatus.VERIFIED })
      .expect(403);

    // Admin can moderate and view org analytics
    const modRes = await request(app.getHttpServer())
      .patch(`/maps/intelligence/reports/${reportId}/moderate`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        status: ReportModerationStatus.VERIFIED,
        moderationNotes: 'Verified in E2E test',
      })
      .expect(200);
    expect(modRes.body.moderationStatus).toBe(ReportModerationStatus.VERIFIED);

    await request(app.getHttpServer())
      .get('/maps/intelligence/analytics/organization?lat=19.8762&lon=75.3433')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);

    // Second user can flag report once, cannot delete another user's report
    await request(app.getHttpServer())
      .post(`/maps/intelligence/reports/${reportId}/flag`)
      .set('Authorization', `Bearer ${secondUser.accessToken}`)
      .send({ reason: 'Test accuracy check' })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/maps/intelligence/reports/${reportId}`)
      .set('Authorization', `Bearer ${secondUser.accessToken}`)
      .expect(403);

    // Owner deletes report cleanly
    await request(app.getHttpServer())
      .delete(`/maps/intelligence/reports/${reportId}`)
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .expect(200);

    // Offline COMMUNITY_REPORT batch sync via POST /sync/batch
    const offlineReporter = await authenticateTestUser(app);
    await onboardUser(offlineReporter.accessToken);
    const syncRes = await request(app.getHttpServer())
      .post('/sync/batch')
      .set('Authorization', `Bearer ${offlineReporter.accessToken}`)
      .send({
        actions: [
          {
            clientId: `offline-rpt-${Date.now()}`,
            type: 'COMMUNITY_REPORT',
            payload: {
              lat: Number((19.86 + Math.random() * 0.01).toFixed(6)),
              lon: Number((75.33 + Math.random() * 0.01).toFixed(6)),
              category: ReportCategory.ROAD_HAZARD,
              description: 'Offline queued hazard near main junction.',
              consentGranted: true,
            },
            occurredAt: new Date().toISOString(),
          },
        ],
      })
      .expect(200);
    expect(syncRes.body.processed).toBe(1);
    expect(syncRes.body.errors).toEqual([]);
  });
});

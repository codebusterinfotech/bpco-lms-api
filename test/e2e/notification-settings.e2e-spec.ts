// test/e2e/notification-settings.e2e-spec.ts
//
// LF15 (user 2026-11-05, option a): admins switch each notice type the app really sends on or off
// for the whole workspace. Off means nobody in the workspace gets it; mandatory types stay on.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantDataSourceService } from '../../src/database/tenant-data-source.factory';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { NotificationService } from '../../src/modules/notifications/notification.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Workspace notification settings (LF15)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'notifsettings';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@notifsettings.test', password: 'Admin@12345' };
  let adminId: string;

  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    patch: (url: string, body: object) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    post: (url: string, body: object) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    as(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof as>;
  /** Writes a notice through the real service; null means it was not sent. */
  const send = (eventKey: string) =>
    app.get(TenantDataSourceService).runInSchema(SCHEMA, (m) =>
      app.get(NotificationService).create(m, { userId: adminId, eventKey, title: 'T', body: 'B' }),
    );

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Notif Settings Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('S-01 the list has exactly the notice types the app sends, each with a description, who gets it and whether it is mandatory', async () => {
    const res = (await admin.get('/api/v1/admin/notification-settings').expect(200)).body;
    const keys = res.items.map((i: { event_key: string }) => i.event_key).sort();
    expect(keys).toEqual([
      'auto_reenrol_skipped', 'certificate_issued', 'certificate_reissued', 'completion_expired', 'course_completed',
      'enrolment_created', 'enrolment_reminder', 'learner_completion_expired', 'quiz_extra_attempt', 'quiz_passed', 're_enrolled', 'report_export_failed', 'report_export_ready',
    ]);
    const cert = res.items.find((i: { event_key: string }) => i.event_key === 'certificate_issued');
    expect(cert).toMatchObject({ in_app_enabled: true, mandatory: true, audience: 'learner' });
    expect(cert.description.length).toBeGreaterThan(10);
  });

  it('S-02 a type switched off is not sent to anyone; switched on again it is', async () => {
    await admin.patch('/api/v1/admin/notification-settings/course_completed', { in_app_enabled: false }).expect(200);
    expect(await send('course_completed')).toBeNull();
    await admin.patch('/api/v1/admin/notification-settings/course_completed', { in_app_enabled: true }).expect(200);
    expect(await send('course_completed')).not.toBeNull();
  });

  it('S-03 a mandatory type cannot be switched off and is still sent', async () => {
    await admin.patch('/api/v1/admin/notification-settings/certificate_issued', { in_app_enabled: false }).expect(409);
    expect(await send('certificate_issued')).not.toBeNull();
  });

  it('S-04 a type with no saved setting yet counts as on, and unknown types are refused', async () => {
    await ds.query(`DELETE FROM "${SCHEMA}".tenant_notification_settings WHERE event_key = 're_enrolled'`);
    expect(await send('re_enrolled')).not.toBeNull();
    await admin.patch('/api/v1/admin/notification-settings/re_enrolled', { in_app_enabled: false }).expect(200);
    expect(await send('re_enrolled')).toBeNull();
    await admin.patch('/api/v1/admin/notification-settings/not_a_type', { in_app_enabled: false }).expect(404);
  });

  it('S-05 only workspace admins can see or change the settings', async () => {
    const email = 'learner@notifsettings.test';
    await admin.post('/api/v1/users', { email, name: 'L', roles: ['learner'], password: 'Learner@12345', mustChangePassword: false }).expect(201);
    const learner = await signIn(email, 'Learner@12345');
    await learner.get('/api/v1/admin/notification-settings').expect(403);
    await learner.patch('/api/v1/admin/notification-settings/course_completed', { in_app_enabled: false }).expect(403);
  });
});

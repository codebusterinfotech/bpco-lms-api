// test/e2e/workspace-limits.e2e-spec.ts
//
// BP-1.8 / DEC-6, DEC-7, DEC-16, GL-12: user and storage limits per workspace,
// 90% email, feature flags. Covers docs/design/BP-1.8-limits-and-flags.md §9.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { existsSync, readdirSync, unlinkSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor } from './helpers';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';

const SUB = 'limco';
const ADMIN = { email: 'admin@limco.test', password: 'Admin@12345' };
const GB = 1024 ** 3;

describe('Workspace limits (BP-1.8)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let tenantId = '';
  let cookie = '';
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const api = {
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  };
  const setLimits = (body: object) =>
    http()
      .post(`/api/v1/superadmin/tenants/${tenantId}/limits`)
      .set('Host', 'localhost')
      .set('X-Superadmin-Token', 'test-superadmin-token')
      .send(body);
  const addPerson = (email: string) => api.post('/api/v1/users', { email, name: email.split('@')[0], roles: ['learner'] });
  const warnings = () => sentMail.filter((m) => m.to === ADMIN.email && /close to your plan limit/.test(m.subject));

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Lim Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    [{ id: tenantId }] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]);
    const res = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('users', () => {
    it('no limit set = no limit', async () => {
      await addPerson('one@limco.test').expect(201);
      const status = await api.get('/api/v1/workspace-status').expect(200);
      expect(status.body.usage.users).toEqual({ used: 2, max: null });
      expect(status.body.features).toEqual({});
    });

    it('the person who reaches the limit is added (and the admins get one 90% email); the next one is refused', async () => {
      await setLimits({ maxUsers: 3 }).expect(200);
      await addPerson('two@limco.test').expect(201); // invited people count: 3 of 3
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0].text).toContain('3 of 3 users');

      const res = await addPerson('three@limco.test').expect(409);
      expect(code(res)).toBe('USER_LIMIT_REACHED');
      expect(res.body.message).toBe('Your plan allows 3 users. Upgrade your plan, or deactivate someone you no longer need.');
      expect(warnings()).toHaveLength(1); // not again
    });

    it('deactivating someone frees a place; reactivating needs one; bulk activate skips at the limit', async () => {
      const [one] = await ds.query(`SELECT id FROM "tenant_${SUB}".users WHERE name = 'one'`);
      await api.post(`/api/v1/users/${one.id}/deactivate`).expect((r) => expect(r.status).toBeLessThan(300));
      await addPerson('three@limco.test').expect(201); // back to 3 of 3, warned again after dropping below 90%
      expect(warnings()).toHaveLength(2);

      expect(code(await api.post(`/api/v1/users/${one.id}/reactivate`).expect(409))).toBe('USER_LIMIT_REACHED');
      const bulk = await api.post('/api/v1/users/bulk-action', { user_ids: [one.id], action: 'activate' });
      expect(bulk.status).toBeLessThan(300);
      expect(JSON.stringify(bulk.body)).toContain('user_limit_reached');
    });

    it('import: rows beyond the limit are marked in the preview and refused in the import', async () => {
      await setLimits({ maxUsers: 5 }).expect(200); // 3 used → room for 2
      const rows = [1, 2, 3].map((i) => ({ name: `Imp ${i}`, email: `imp${i}@limco.test` }));
      const preview = await api.post('/api/v1/users/import', { rows, dryRun: true }).expect(200);
      expect(preview.body.rows.map((r: { result: string }) => r.result)).toEqual(['invite_sent', 'invite_sent', 'error']);
      expect(preview.body.rows[2].message).toMatch(/Your plan allows 5 users/);

      const done = await api.post('/api/v1/users/import', { rows }).expect(200);
      expect(done.body.counts).toMatchObject({ invite_sent: 2, error: 1 });
      expect(done.body.rows[2].message).toMatch(/Your plan allows 5 users/);
    });
  });

  // ---------------------------------------------------------------------------
  describe('storage', () => {
    let lessonId = '';
    let courseId = '';
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    const upload = () =>
      http()
        .post(`/api/v1/admin/lessons/${lessonId}/pdf`)
        .set('Host', hostFor(SUB))
        .set('Cookie', cookie)
        .attach('file', pdf, { filename: 'notes.pdf', contentType: 'application/pdf' });

    // Uploads land in <cwd>/uploads/pdf in tests (no Bunny); remove the ones this test makes.
    const pdfDir = join(process.cwd(), 'uploads', 'pdf');
    const listPdfs = () => (existsSync(pdfDir) ? readdirSync(pdfDir) : []);
    let before: string[] = [];
    afterAll(() => {
      for (const f of listPdfs()) if (!before.includes(f)) unlinkSync(join(pdfDir, f));
    });

    beforeAll(async () => {
      before = listPdfs();
      const course = await api.post('/api/v1/admin/courses', { title: 'Storage course', short_description: 'For limits' }).expect(201);
      courseId = course.body.id;
      const mod = await api.post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'Module' }).expect(201);
      const lesson = await api.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Notes', content_type: 'pdf' }).expect(201);
      lessonId = lesson.body.id;
    });

    it('an upload that would go over the limit is refused before it is saved', async () => {
      await setLimits({ storageGb: 1 }).expect(200);
      await ds.query(`UPDATE "tenant_${SUB}".courses SET storage_bytes = $2 WHERE id = $1`, [courseId, GB - 10]);
      const res = await upload().expect(409);
      expect(code(res)).toBe('STORAGE_FULL');
      expect(res.body.message).toMatch(/^Storage is full: 1 GB of 1 GB used\. Upgrade your plan or delete old content\.$/);
      const [lesson] = await ds.query(`SELECT storage_bytes FROM "tenant_${SUB}".lessons WHERE id = $1`, [lessonId]);
      expect(Number(lesson.storage_bytes)).toBe(0);
    });

    it('with room, the upload goes through', async () => {
      await ds.query(`UPDATE "tenant_${SUB}".courses SET storage_bytes = 0 WHERE id = $1`, [courseId]);
      await upload().expect((r) => expect(r.status).toBeLessThan(300));
      const status = await api.get('/api/v1/workspace-status').expect(200);
      expect(status.body.usage.storage.maxBytes).toBe(GB);
      expect(status.body.usage.storage.usedBytes).toBeGreaterThan(0);
    });

    it('a direct (Bunny) video upload is checked on its declared size', async () => {
      const [video] = await ds.query(`SELECT 1`); // keep the lesson; use a fresh video lesson
      expect(video).toBeDefined();
      const [mod] = await ds.query(`SELECT module_id FROM "tenant_${SUB}".lessons WHERE id = $1`, [lessonId]);
      const vid = await api.post(`/api/v1/admin/modules/${mod.module_id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201);
      const res = await api.post(`/api/v1/admin/lessons/${vid.body.id}/video/tus-ticket`, { size_bytes: 2 * GB }).expect(409);
      expect(code(res)).toBe('STORAGE_FULL');
    });
  });

  // ---------------------------------------------------------------------------
  it('the super admin change is audited and flags are stored (missing = on)', async () => {
    const res = await setLimits({ features: { advanced_reports: false } }).expect(200);
    expect(res.body).toMatchObject({ maxUsers: 5, storageGb: 1, features: { advanced_reports: false } });
    const [row] = await ds.query(
      `SELECT details FROM public.platform_audit_logs WHERE action = 'tenant.limits_changed' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [tenantId],
    );
    expect(row.details.after.features).toEqual({ advanced_reports: false });
    expect((await api.get('/api/v1/workspace-status').expect(200)).body.features).toEqual({ advanced_reports: false });

    await setLimits({ maxUsers: null, storageGb: null }).expect(200);
    await addPerson('free@limco.test').expect(201);
  });

  it('a workspace created on a plan gets the plan limits', async () => {
    const [plan] = await ds.query(`SELECT id, max_users, storage_gb FROM public.plans WHERE max_users > 0 ORDER BY sort_order LIMIT 1`);
    await app.get(TenantProvisioningService).provision({
      subdomain: 'limplan',
      name: 'Lim Plan',
      kind: 'paid',
      authMode: 'both',
      planId: plan.id,
      firstAdminEmail: 'admin@limplan.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
    const [t] = await ds.query(`SELECT max_users, storage_gb FROM public.tenants WHERE subdomain = 'limplan'`);
    expect(t).toEqual({ max_users: plan.max_users, storage_gb: plan.storage_gb });
  });
});

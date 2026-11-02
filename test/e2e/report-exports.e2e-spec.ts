// test/e2e/report-exports.e2e-spec.ts
//
// SEC42: an export holds other people's data, so only the person who asked for it may open
// it, an expired one is never served, and the daily cleanup deletes its file.
// SEC48: a learner's name that a spreadsheet would run as a formula arrives as plain text.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { existsSync } from 'fs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { ReportExportCleanupService } from '../../src/modules/reports/report-export-cleanup.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Report exports (SEC42, SEC48)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'exportco';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@exportco.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    as(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof as>;
  let other: ReturnType<typeof as>;

  const newExport = async () => {
    const res = await admin.post('/api/v1/admin/reports/learner-progress/exports', {}).expect((r) => expect(r.status).toBeLessThan(300));
    const id = (res.body.export_id ?? res.body.id) as string;
    const [row] = await ds.query(`SELECT status, file_path FROM "${SCHEMA}".report_exports WHERE id = $1`, [id]);
    expect(row.status).toBe('ready');
    return { id, path: row.file_path as string };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Export Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    await admin.post('/api/v1/users', { email: 'other@exportco.test', name: 'Other Admin', roles: ['tenant_admin', 'learner'], password: PW, mustChangePassword: false }).expect(201);
    other = await signIn('other@exportco.test', PW);

    // A learner whose name a spreadsheet would run, enrolled on a published course.
    const made = await admin.post('/api/v1/users', { email: 'evil@exportco.test', name: '=1+1', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201);
    const adminId = (await ds.query(`SELECT id FROM "${SCHEMA}".users WHERE name = 'Admin'`))[0].id;
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ('Safety', 'safety', 'Short', $1, $1, 'published') RETURNING id`,
      [adminId],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active')`,
      [made.body.id, c.id],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('E-01 only the person who asked for an export can open it', async () => {
    const { id } = await newExport();
    for (const url of [`/api/v1/admin/reports/exports/${id}`, `/api/v1/admin/reports/exports/${id}/download`, `/api/v1/admin/reports/exports/${id}/file`]) {
      await other.get(url).expect(404);
      await admin.get(url).expect(200);
    }
  });

  it('E-02 a name that a spreadsheet would run arrives as plain text', async () => {
    const { id } = await newExport();
    const file = await admin.get(`/api/v1/admin/reports/exports/${id}/file`).expect(200);
    const csv = Buffer.isBuffer(file.body) && file.body.length ? file.body.toString('utf8') : file.text;
    expect(csv).toContain("'=1+1");
    expect(csv).not.toMatch(/(^|,)=1\+1/m);
  });

  it('E-03 an expired export is never served, and the daily cleanup deletes its file', async () => {
    const { id, path } = await newExport();
    await ds.query(`UPDATE "${SCHEMA}".report_exports SET expires_at = now() - interval '1 minute' WHERE id = $1`, [id]);
    await admin.get(`/api/v1/admin/reports/exports/${id}/file`).expect(404);
    expect(existsSync(path)).toBe(true);

    await app.get(ReportExportCleanupService).run();
    expect(existsSync(path)).toBe(false);
    const [row] = await ds.query(`SELECT status, file_path FROM "${SCHEMA}".report_exports WHERE id = $1`, [id]);
    expect(row).toEqual({ status: 'expired', file_path: null });
  });
});

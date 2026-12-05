// test/e2e/link-button-default-op184.e2e-spec.ts
//
// OP184 (batch 9, user 2026-12-06): a Link lesson's button label defaults to "Open resource", the
// same in the database, the API and the admin editor (it was "Open Resource" in the database and
// the API, "Open resource" in the editor hint and the guide). A blank label also gets the default.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Link button default label (OP184)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'linklabel';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@linklabel.test', password: 'Admin@12345' };

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    put: (url: string, body: object = {}) => http().put(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  let admin: ReturnType<typeof client>;
  let moduleId = '';

  /** A new Link lesson saved with this body; returns the label the API gives back. */
  const savedLabel = async (body: object) => {
    const lesson = (await admin.post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: `Link ${Date.now()}`, content_type: 'external_link' }).expect(201)).body;
    await admin.put(`/api/v1/admin/lessons/${lesson.id}/external-link`, { external_url: 'https://example.com/policy', ...body }).expect(200);
    return (await admin.get(`/api/v1/admin/lessons/${lesson.id}/external-link`).expect(200)).body.button_label as string;
  };
  const columnDefault = async () =>
    (await ds.query(
      `SELECT column_default FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'lesson_external_link' AND column_name = 'button_label'`,
      [SCHEMA],
    ))[0].column_default as string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Link Label Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    admin = client(cookiesFrom(login.headers['set-cookie'] as unknown as string[]));
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Link label course', short_description: 'Short' }).expect(201)).body;
    moduleId = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body.id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('LB-01 a Link saved without a label, or with a blank one, gets "Open resource"', async () => {
    expect(await savedLabel({})).toBe('Open resource');
    expect(await savedLabel({ button_label: '   ' })).toBe('Open resource');
  });

  it('LB-02 a label the admin typed is saved exactly', async () => {
    expect(await savedLabel({ button_label: 'Read the fire policy' })).toBe('Read the fire policy');
  });

  it('LB-03 the column default is "Open resource" in a new workspace and after the migration on an old one', async () => {
    expect(await columnDefault()).toContain("'Open resource'");
    await ds.query(`ALTER TABLE "${SCHEMA}".lesson_external_link ALTER COLUMN button_label SET DEFAULT 'Open Resource'`);
    await applyTenantMigrations(ds, SCHEMA);
    expect(await columnDefault()).toContain("'Open resource'");
  });
});

// test/e2e/course-roles-op188.e2e-spec.ts
//
// OP188 (DEC-218 Q4, batch 5 answers 2026-12-05): a collaborator edits content only.
// - Collaborators may edit the course details (title, descriptions, cover, thumbnail), modules,
//   lessons and quizzes, including adding and deleting them.
// - Settings fields, publish and archive are for the owner and workspace admins only; the server
//   refuses a collaborator with course_owner_only.
// - The certificate's custom title, subtitle and signatory are for workspace admins only, also
//   when the owner is an instructor (certificate_override_admin_only).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

describe('Collaborators edit content only (OP188)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'roles188';
  const ADMIN = { email: 'admin@roles188.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;

  let admin: ReturnType<typeof client>;
  let owner: ReturnType<typeof client>;
  let collab: ReturnType<typeof client>;
  let collabId = '';

  /** A publishable course owned by the instructor owner, with the collaborator added. */
  const makeCourse = async (title: string) => {
    const course = (await owner.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    const mod = (await owner.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await owner.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    await owner.patch(`/api/v1/admin/lessons/${lesson.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);
    await owner.patch(`/api/v1/admin/courses/${course.id}`, { cover_image_url: GIF }).expect(200);
    await admin.post(`/api/v1/admin/courses/${course.id}/collaborators`, { user_id: collabId }).expect(201);
    return { courseId: course.id as string, moduleId: mod.id as string };
  };
  const status = async (courseId: string) =>
    (await ds.query(`SELECT status FROM "tenant_${SUB}".courses WHERE id = $1`, [courseId]))[0].status as string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Roles Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    await admin.post('/api/v1/users', { email: 'owner@roles188.test', name: 'Olivia Owner', roles: ['learner', 'instructor'], password: PW, mustChangePassword: false }).expect(201);
    owner = await signIn('owner@roles188.test', PW);
    collabId = (await admin.post('/api/v1/users', { email: 'collab@roles188.test', name: 'Colin Collab', roles: ['learner', 'instructor'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    collab = await signIn('collab@roles188.test', PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('R-01 a collaborator cannot change a setting, publish or archive', async () => {
    const { courseId } = await makeCourse('R01 course');
    for (const body of [{ default_due_date_offset_days: 7 }, { drip_mode: 'sequential_lesson' }, { issues_certificate: false }, { title: 'New', validity_period_days: 30 }]) {
      const res = await collab.patch(`/api/v1/admin/courses/${courseId}`, body).expect(403);
      expect(code(res)).toBe('course_owner_only');
    }
    const pub = await collab.post(`/api/v1/admin/courses/${courseId}/publish`).expect(403);
    expect(code(pub)).toBe('course_owner_only');
    expect(await status(courseId)).toBe('draft');
    await owner.post(`/api/v1/admin/courses/${courseId}/publish`).expect(200);
    const arc = await collab.post(`/api/v1/admin/courses/${courseId}/archive`).expect(403);
    expect(code(arc)).toBe('course_owner_only');
    expect(await status(courseId)).toBe('published');
    const detail = (await collab.get(`/api/v1/admin/courses/${courseId}`).expect(200)).body;
    expect(detail.title).toBe('R01 course'); // the mixed patch above changed nothing
    expect(detail.default_due_date_offset_days).toBeNull();
  });

  it('R-02 a collaborator still edits the course details, modules and lessons, including add and delete', async () => {
    const { courseId, moduleId } = await makeCourse('R02 course');
    await collab.patch(`/api/v1/admin/courses/${courseId}`, { title: 'R02 renamed', short_description: 'short', full_description: '<p>full</p>', cover_image_url: GIF, thumbnail_url: GIF }).expect(200);
    const mod = (await collab.post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'M2' }).expect(201)).body;
    const lesson = (await collab.post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: 'Extra', content_type: 'text' }).expect(201)).body;
    await collab.delete(`/api/v1/admin/lessons/${lesson.id}`).expect((r) => expect([200, 204]).toContain(r.status));
    await collab.delete(`/api/v1/admin/modules/${mod.id}`).expect((r) => expect([200, 204]).toContain(r.status));
    expect((await collab.get(`/api/v1/admin/courses/${courseId}`).expect(200)).body.title).toBe('R02 renamed');
  });

  it('R-03 an instructor owner changes settings, publishes and archives, but cannot set certificate overrides', async () => {
    const { courseId } = await makeCourse('R03 course');
    await owner.patch(`/api/v1/admin/courses/${courseId}`, { default_due_date_offset_days: 14, issues_certificate: true }).expect(200);
    for (const body of [
      { certificate_template_override_title: 'Custom' },
      { certificate_template_override_subtitle: 'Sub' },
      { certificate_signatory_override_id: null },
      { signatory_name_override: 'Someone' },
    ]) {
      const res = await owner.patch(`/api/v1/admin/courses/${courseId}`, body).expect(403);
      expect(code(res)).toBe('certificate_override_admin_only');
    }
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { certificate_template_override_title: 'Admin title' }).expect(200);
    await owner.post(`/api/v1/admin/courses/${courseId}/publish`).expect(200);
    await owner.post(`/api/v1/admin/courses/${courseId}/archive`).expect(200);
    expect(await status(courseId)).toBe('archived');
  });
});

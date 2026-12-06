// test/e2e/lesson-auto-complete-settings.e2e-spec.ts
//
// LF29 (user 2026-11-07, A): the admin's "auto-complete" settings reach the learner app, so a
// text lesson can complete at the end of the article and a PDF at its last page. The learner
// lesson content carries pdf.auto_complete_on_last_page. OP166 (batch 2): Text's own flag is
// replaced by the lesson's Completion switch, sent as complete_on_open (Off = done on opening).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Auto-complete settings reach the learner (LF29)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'autocomplete';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@autocomplete.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Auto Complete Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('A-01 the learner text and PDF content carry the admin auto-complete settings', async () => {
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Auto', short_description: 'x' }).expect(201)).body;
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const textOn = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read on', content_type: 'text' }).expect(201)).body.id;
    const textOff = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read off', content_type: 'text' }).expect(201)).body.id;
    const pdf = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Handbook', content_type: 'pdf' }).expect(201)).body.id;
    await admin.patch(`/api/v1/admin/lessons/${textOn}/text`, { content_html: '<p>On</p>' }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${textOff}/text`, { content_html: '<p>Off</p>' }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${textOff}/text`, { auto_complete_on_scroll: false }).expect(400); // OP166: removed
    await admin.patch(`/api/v1/admin/lessons/${textOff}`, { complete_on_open: true }).expect(200);
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_pdf (lesson_id, storage_key, file_name, file_size_bytes, page_count, auto_complete_on_last_page)
       VALUES ($1, 'p.pdf', 'p.pdf', 1, 3, true)`,
      [pdf],
    );

    const email = 'learner@autocomplete.test';
    const learnerId = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.id],
    );
    const learner = await signIn(email, PW);
    const open = async (lessonId: string) => (await learner.get(`/api/v1/learner/courses/${e.id}/lessons/${lessonId}`).expect(200)).body;

    const on = await open(textOn);
    expect(on.complete_on_open).toBe(false);
    expect(on.content.text).not.toHaveProperty('auto_complete_on_scroll');
    expect((await open(textOff)).complete_on_open).toBe(true);
    expect((await open(pdf)).content.pdf.auto_complete_on_last_page).toBe(true);
  });
});

// test/e2e/publish-optional-description.e2e-spec.ts
//
// LF25 (user 2026-11-07, B): the course Full description is optional. The admin screen showed it
// as optional, but publishing was blocked without it. Now a course without one publishes, and the
// publish checklist no longer lists it.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Full description is optional for publishing (LF25)', () => {
  let app: NestExpressApplication;
  const SUB = 'optionaldesc';
  const ADMIN = { email: 'admin@optionaldesc.test', password: 'Admin@12345' };
  let cookie: string;

  const http = () => request(app.getHttpServer());
  const as = () => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Optional Desc Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('CT-01 OP155 a certificate is given on completion or not at all: the unused quiz options are refused', async () => {
    const api = as();
    const course = (await api.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Cert trigger', short_description: 'Short' }).expect(201)).body;
    await api.patch(`/api/v1/admin/courses/${course.id}`, { certificate_trigger: 'on_quiz_pass' }).expect(400);
    await api.patch(`/api/v1/admin/courses/${course.id}`, { certificate_trigger: 'both' }).expect(400);
    await api.patch(`/api/v1/admin/courses/${course.id}`, { certificate_quiz_id: '00000000-0000-4000-8000-000000000000' }).expect(400);
    expect((await api.patch(`/api/v1/admin/courses/${course.id}`, { certificate_trigger: 'none' }).expect(200)).body.certificate_trigger).toBe('none');
    const back = (await api.patch(`/api/v1/admin/courses/${course.id}`, { certificate_trigger: 'on_completion' }).expect(200)).body;
    expect(back.certificate_trigger).toBe('on_completion');
    expect(back).not.toHaveProperty('certificate_quiz_id');
  });

  it('D-01 a course with everything except a full description is ready, has no description gate, and publishes', async () => {
    const api = as();
    const course = (await api.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'No description', short_description: 'Short' }).expect(201)).body;
    const mod = (await api.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await api.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    await api.patch(`/api/v1/admin/lessons/${lesson.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);
    await api.patch(`/api/v1/admin/courses/${course.id}`, { cover_image_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==' }).expect(200);

    const ready = (await api.get(`/api/v1/admin/courses/${course.id}/publish-readiness`).expect(200)).body;
    const codes = (ready.blocking_issues as { code: string }[]).map((b) => b.code);
    expect(codes).not.toContain('description_required');
    expect(ready.ready).toBe(true);
    const gates = (ready.checklist as { gates: { label: string }[] }[]).flatMap((s) => s.gates.map((g) => g.label));
    expect(gates).not.toContain('Full description set');

    const published = await api.post(`/api/v1/admin/courses/${course.id}/publish`);
    expect([200, 201]).toContain(published.status);
    expect((await api.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.status).toBe('published');
  });
});

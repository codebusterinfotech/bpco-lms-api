// test/e2e/course-category-required.e2e-spec.ts
//
// LF82 (user 2026-11-22, A): category is mandatory for every course. The New course dialog asked
// for it, but the API and course Settings let a course have none, and the publish drawer then showed
// "Category set" in red without counting it or stopping the publish. Now create and save refuse a
// missing category, and publishing counts it as a blocking issue (for courses saved before the rule).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course category is mandatory (LF82)', () => {
  let app: NestExpressApplication;
  const SUB = 'categoryreq';
  const ADMIN = { email: 'admin@categoryreq.test', password: 'Admin@12345' };
  let cookie: string;
  let categoryId: string;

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
      name: 'Category Req Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
    categoryId = await testCategoryId(app, SUB);
  });

  afterAll(async () => {
    await app.close();
  });

  it('C-01 create refuses a course without a category and accepts one with it', async () => {
    const api = as();
    const refused = await api.post('/api/v1/admin/courses', { title: 'No category', short_description: 'Short' }).expect(400);
    expect(JSON.stringify(refused.body)).toContain('Choose a category for the course.');
    const created = (await api.post('/api/v1/admin/courses', { title: 'With category', short_description: 'Short', category_id: categoryId }).expect(201)).body;
    expect(created.category?.id).toBe(categoryId);
  });

  it('C-02 save cannot clear the category, but can change it', async () => {
    const api = as();
    const course = (await api.post('/api/v1/admin/courses', { title: 'Keep category', short_description: 'Short', category_id: categoryId }).expect(201)).body;
    await api.patch(`/api/v1/admin/courses/${course.id}`, { category_id: null }).expect(400);
    expect((await api.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.category?.id).toBe(categoryId);

    const other = (await api.post('/api/v1/admin/categories', { name: 'LF82 other' }).expect(201)).body;
    await api.patch(`/api/v1/admin/courses/${course.id}`, { category_id: other.id }).expect(200);
    expect((await api.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.category?.id).toBe(other.id);
  });

  it('C-03 a course with no category (saved before the rule) is blocked, and the red row is counted', async () => {
    const api = as();
    const course = (await api.post('/api/v1/admin/courses', { title: 'Old course', short_description: 'Short', category_id: categoryId }).expect(201)).body;
    const mod = (await api.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await api.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    await api.patch(`/api/v1/admin/lessons/${lesson.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);
    await api.patch(`/api/v1/admin/courses/${course.id}`, { cover_image_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==' }).expect(200);
    await app.get(DataSource).query(`UPDATE "tenant_${SUB}".courses SET category_id = NULL WHERE id = $1`, [course.id]);

    const ready = (await api.get(`/api/v1/admin/courses/${course.id}/publish-readiness`).expect(200)).body;
    const blocking = ready.blocking_issues as { code: string; details?: { field?: string } }[];
    expect(blocking.map((b) => b.code)).toEqual(['category_required']);
    expect(blocking[0].details?.field).toBe('category_id');
    const failed = (ready.checklist as { gates: { label: string; status: string }[] }[])
      .flatMap((s) => s.gates)
      .filter((g) => g.status === 'fail')
      .map((g) => g.label);
    expect(failed).toEqual(['Category set']);
    expect(ready.ready).toBe(false);

    const published = await api.post(`/api/v1/admin/courses/${course.id}/publish`);
    expect(published.status).toBeGreaterThanOrEqual(400);
    expect((await api.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.status).toBe('draft');
  });
});

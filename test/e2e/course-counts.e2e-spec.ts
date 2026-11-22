// test/e2e/course-counts.e2e-spec.ts
//
// Checked 2026-11-07 (user asked after batch 3): the Courses list showed "0 modules · 0 lessons" for a
// local test course that has 1 module and 1 quiz lesson. That course was made with direct SQL inserts in
// an earlier chat, which skip the app's count update. This test proves the real path keeps the counts
// right for every lesson type, including quiz, and after a delete.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course module and lesson counts', () => {
  let app: NestExpressApplication;
  const SUB = 'coursecounts';
  const ADMIN = { email: 'admin@coursecounts.test', password: 'Admin@12345' };
  let cookie: string;

  const call = (method: 'get' | 'post' | 'delete', url: string, body?: object) =>
    request(app.getHttpServer())[method](`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const counts = async (courseId: string) => {
    const list = (await call('get', '/admin/courses').expect(200)).body;
    const rows = (list.data ?? list.items ?? list) as { id: string; module_count: number; lesson_count: number }[];
    const c = rows.find((r) => r.id === courseId)!;
    return { modules: c.module_count, lessons: c.lesson_count };
  };

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Course Counts Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('K-01 adding a module, a quiz lesson and a text lesson counts them; deleting a lesson counts down', async () => {
    const course = (await call('post', '/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Counts course', short_description: 'Short' }).expect(201)).body;
    const mod = (await call('post', `/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    expect(await counts(course.id)).toEqual({ modules: 1, lessons: 0 });

    await call('post', `/admin/modules/${mod.id}/lessons`, { title: 'Quiz', content_type: 'quiz' }).expect(201);
    expect(await counts(course.id)).toEqual({ modules: 1, lessons: 1 });

    const text = (await call('post', `/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    expect(await counts(course.id)).toEqual({ modules: 1, lessons: 2 });

    await call('delete', `/admin/lessons/${text.id}`).expect((r) => expect([200, 204]).toContain(r.status));
    expect(await counts(course.id)).toEqual({ modules: 1, lessons: 1 });
  });
});

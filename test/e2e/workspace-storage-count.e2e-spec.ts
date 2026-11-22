// test/e2e/workspace-storage-count.e2e-spec.ts
//
// LF22 (user 2026-11-06, 1a + 2b): a workspace's storage counts everything we store for its courses,
// in every status: lesson files, text lesson content, the full description and images kept in our DB.
// A deleted course stops counting the moment it is deleted (and counts again when restored).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TENANT_MIGRATIONS } from '../../src/database/tenant-migrations';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { requestContext } from '../../src/common/context/async-context';
import { CoursesService } from '../../src/modules/courses/services/courses.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Workspace storage counts everything (LF22)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'storagecount';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@storagecount.test', password: 'Admin@12345' };
  let cookie: string;

  const http = () => request(app.getHttpServer());
  const call = (method: 'get' | 'post' | 'patch' | 'delete', url: string, body?: object) =>
    http()[method](`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const used = async () => Number((await call('get', '/workspace-status').expect(200)).body.usage.storage.usedBytes);
  const courseBytes = async (id: string) =>
    Number((await ds.query(`SELECT storage_bytes FROM "${SCHEMA}".courses WHERE id = $1`, [id]))[0].storage_bytes);
  const bytes = (s: string) => Buffer.byteLength(s, 'utf8');

  /** A course with one module and one text lesson; returns ids. */
  const textCourse = async (title: string) => {
    const course = (await call('post', '/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'Short' }).expect(201)).body;
    const mod = (await call('post', `/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await call('post', `/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    return { courseId: course.id as string, lessonId: lesson.id as string };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Storage Count Corp',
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

  it('C-01 text lesson content counts, and shrinks when the text gets shorter', async () => {
    const before = await used();
    const { courseId, lessonId } = await textCourse('Text course');
    const long = `<p>${'Fire safety '.repeat(200)}</p>`;
    await call('patch', `/admin/lessons/${lessonId}/text`, { content_html: long }).expect(200);
    const saved = (await ds.query(`SELECT content_html FROM "${SCHEMA}".lesson_text WHERE lesson_id = $1`, [lessonId]))[0].content_html;
    expect(await courseBytes(courseId)).toBe(bytes(saved));
    expect(await used()).toBe(before + bytes(saved));

    await call('patch', `/admin/lessons/${lessonId}/text`, { content_html: '<p>Short.</p>' }).expect(200);
    expect(await courseBytes(courseId)).toBe(bytes('<p>Short.</p>'));
  });

  it('C-02 the full description and a cover image kept in our DB count too', async () => {
    const { courseId } = await textCourse('Description course');
    const cover = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='; // a real picture: saved as WebP (LF67)
    await call('patch', `/admin/courses/${courseId}`, { full_description: '<p>About this course.</p>', cover_image_url: cover }).expect(200);
    const [c] = await ds.query(`SELECT full_description, cover_image_url FROM "${SCHEMA}".courses WHERE id = $1`, [courseId]);
    expect(await courseBytes(courseId)).toBe(bytes(c.full_description) + bytes(c.cover_image_url));
  });

  it('C-03 archived courses still count; a deleted course stops counting at once and counts again when restored', async () => {
    const { courseId, lessonId } = await textCourse('Lifecycle course');
    await call('patch', `/admin/lessons/${lessonId}/text`, { content_html: `<p>${'x'.repeat(5000)}</p>` }).expect(200);
    const mine = await courseBytes(courseId);
    expect(mine).toBeGreaterThan(5000);
    const withIt = await used();

    await ds.query(`UPDATE "${SCHEMA}".courses SET status = 'archived' WHERE id = $1`, [courseId]);
    expect(await used()).toBe(withIt);

    await ds.query(`UPDATE "${SCHEMA}".courses SET status = 'draft' WHERE id = $1`, [courseId]);
    await call('delete', `/admin/courses/${courseId}?confirm=delete`).expect((r) => expect([200, 204]).toContain(r.status));
    expect(await used()).toBe(withIt - mine);

    // LF35: admins cannot restore; the restore code (kept for OP80) is called directly.
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [SCHEMA]);
    await requestContext.run({ tenantId: t.id, tenantSchema: SCHEMA, subdomain: SUB, requestId: 'test' }, () => app.get(CoursesService).restore(courseId));
    expect(await used()).toBe(withIt);
  });

  it('C-04 the one-time recount gives existing courses the same totals', async () => {
    const { courseId, lessonId } = await textCourse('Recount course');
    await call('patch', `/admin/lessons/${lessonId}/text`, { content_html: '<p>Recount me.</p>' }).expect(200);
    await call('patch', `/admin/courses/${courseId}`, { full_description: '<p>About.</p>' }).expect(200);
    const expected = await courseBytes(courseId);
    // As stored before LF22: text and description not counted.
    await ds.query(`UPDATE "${SCHEMA}".lessons SET storage_bytes = 0 WHERE id = $1`, [lessonId]);
    await ds.query(`UPDATE "${SCHEMA}".modules SET storage_bytes = 0 WHERE course_id = $1`, [courseId]);
    await ds.query(`UPDATE "${SCHEMA}".courses SET storage_bytes = 0 WHERE id = $1`, [courseId]);

    const recount = TENANT_MIGRATIONS.find((t) => t.name === 'storage_count_everything');
    expect(recount).toBeDefined();
    await ds.query(recount!.ddl(SCHEMA));
    expect(await courseBytes(courseId)).toBe(expected);
  });
});

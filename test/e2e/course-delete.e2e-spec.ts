// test/e2e/course-delete.e2e-spec.ts
//
// LF35 (user 2026-11-09): admins delete a course from the course list.
// - The admin must type "delete": the API refuses without ?confirm=delete (UI checks it too).
// - Enrolled learners still need force=true; instructors cannot delete.
// - Admins cannot restore (the storage loophole); restore stays in code for OP80 and refuses
//   when the course does not fit in the free storage.
// - The Deleted list shows who deleted it, when, and when its files are removed.
// - Learners no longer see a deleted course on Home or My courses.
// - The nightly retention job removes a deleted course's Storage files after the retention
//   days, never a file a live course still uses, and retries failures.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { BunnyStorageService } from '../../src/common/services/bunny-storage.service';
import { BunnyStreamService } from '../../src/common/services/bunny-stream.service';
import { BunnyRetentionService } from '../../src/modules/courses/services/bunny-retention.service';
import { CoursesService } from '../../src/modules/courses/services/courses.service';
import { requestContext } from '../../src/common/context/async-context';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Admin deletes a course (LF35)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'coursedel';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@coursedel.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';
  let learnerId = '';
  let adminId = '';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let learner: ReturnType<typeof client>;
  let instructor: ReturnType<typeof client>;

  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  /** A course with one module and one text lesson; returns ids. */
  const makeCourse = async (title: string) => {
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    return { courseId: course.id as string, lessonId: lesson.id as string };
  };
  const enrol = async (courseId: string) =>
    (await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, courseId],
    ))[0].id as string;
  const isDeleted = async (courseId: string) =>
    (await ds.query(`SELECT deleted_at FROM "${SCHEMA}".courses WHERE id = $1`, [courseId]))[0].deleted_at !== null;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Course Delete Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    adminId = (await ds.query(`SELECT id FROM "${SCHEMA}".users WHERE name = $1`, [ADMIN.name]))[0].id;
    learnerId = (await admin.post('/api/v1/users', { email: 'learner@coursedel.test', name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn('learner@coursedel.test', PW);
    await admin.post('/api/v1/users', { email: 'instructor@coursedel.test', name: 'Ian', roles: ['learner', 'instructor'], password: PW, mustChangePassword: false }).expect(201);
    instructor = await signIn('instructor@coursedel.test', PW);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await app.close();
  });

  it('CD-01 delete without the typed confirm is refused and the course stays', async () => {
    const { courseId } = await makeCourse('No confirm');
    const res = await admin.delete(`/api/v1/admin/courses/${courseId}`).expect(400);
    expect(code(res)).toBe('delete_not_confirmed');
    const wrong = await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=yes`).expect(400);
    expect(code(wrong)).toBe('delete_not_confirmed');
    expect(await isDeleted(courseId)).toBe(false);
    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(204);
    expect(await isDeleted(courseId)).toBe(true);
  });

  it('CD-02 enrolled learners still need force; with confirm and force it is deleted', async () => {
    const { courseId } = await makeCourse('Enrolled course');
    await enrol(courseId);
    const res = await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(409);
    expect(code(res)).toBe('course_has_enrolments');
    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete&force=true`).expect(204);
    expect(await isDeleted(courseId)).toBe(true);
  });

  it('CD-03 an instructor cannot delete a course', async () => {
    const { courseId } = await makeCourse('Instructor try');
    await instructor.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(403);
    expect(await isDeleted(courseId)).toBe(false);
  });

  it('CD-04 admins cannot restore a deleted course', async () => {
    const { courseId } = await makeCourse('No restore');
    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(204);
    await admin.post(`/api/v1/admin/courses/${courseId}/restore`).expect(404);
    expect(await isDeleted(courseId)).toBe(true);
  });

  it('CD-05 restore (kept for OP80) is refused when the course does not fit in the free storage', async () => {
    const { courseId } = await makeCourse('Too big to restore');
    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(204);
    await ds.query(`UPDATE "${SCHEMA}".courses SET storage_bytes = $2 WHERE id = $1`, [courseId, 2 * 1024 ** 3]);
    await ds.query(`UPDATE public.tenants SET storage_gb = 1 WHERE schema_name = $1`, [SCHEMA]);
    try {
      const [t] = await ds.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [SCHEMA]);
      const restore = () =>
        requestContext.run({ tenantId: t.id, tenantSchema: SCHEMA, subdomain: SUB, requestId: 'test' }, () => app.get(CoursesService).restore(courseId));
      await expect(restore()).rejects.toMatchObject({ response: { code: 'STORAGE_FULL' } });
      expect(await isDeleted(courseId)).toBe(true);
      // With room, it comes back.
      await ds.query(`UPDATE public.tenants SET storage_gb = 5 WHERE schema_name = $1`, [SCHEMA]);
      await restore();
      expect(await isDeleted(courseId)).toBe(false);
    } finally {
      await ds.query(`UPDATE public.tenants SET storage_gb = NULL WHERE schema_name = $1`, [SCHEMA]);
    }
  });

  it('CD-05b SEC68 lesson and module restore are refused when their files do not fit in the free storage', async () => {
    const { lessonId } = await makeCourse('Lesson too big to restore');
    const [{ module_id: moduleId }] = await ds.query(`SELECT module_id FROM "${SCHEMA}".lessons WHERE id = $1`, [lessonId]);
    await ds.query(`UPDATE public.tenants SET storage_gb = 1 WHERE schema_name = $1`, [SCHEMA]);
    try {
      await admin.delete(`/api/v1/admin/lessons/${lessonId}`).expect((r) => expect(r.status).toBeLessThan(300));
      await ds.query(`UPDATE "${SCHEMA}".lessons SET storage_bytes = $2 WHERE id = $1`, [lessonId, 2 * 1024 ** 3]);
      expect(code(await admin.post(`/api/v1/admin/lessons/${lessonId}/restore`).expect(409))).toBe('STORAGE_FULL');

      // The same lesson coming back with its module.
      await ds.query(`UPDATE "${SCHEMA}".lessons SET deleted_at = NULL WHERE id = $1`, [lessonId]);
      await admin.delete(`/api/v1/admin/modules/${moduleId}`).expect((r) => expect(r.status).toBeLessThan(300));
      expect(code(await admin.post(`/api/v1/admin/modules/${moduleId}/restore`).expect(409))).toBe('STORAGE_FULL');

      // With room, it comes back.
      await ds.query(`UPDATE public.tenants SET storage_gb = 5 WHERE schema_name = $1`, [SCHEMA]);
      await admin.post(`/api/v1/admin/modules/${moduleId}/restore`).expect((r) => expect(r.status).toBeLessThan(300));
      const [row] = await ds.query(`SELECT deleted_at FROM "${SCHEMA}".lessons WHERE id = $1`, [lessonId]);
      expect(row.deleted_at).toBeNull();
    } finally {
      await ds.query(`UPDATE public.tenants SET storage_gb = NULL WHERE schema_name = $1`, [SCHEMA]);
    }
  });

  it('CD-06 the deleted list shows who deleted it, when, and when its files are removed', async () => {
    const { courseId } = await makeCourse('Listed when deleted');
    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(204);
    const res = await admin.get('/api/v1/admin/courses/deleted').expect(200);
    const row = (res.body.courses ?? res.body).find((c: { id: string }) => c.id === courseId);
    expect(row).toMatchObject({ title: 'Listed when deleted', lesson_count: 1, deleted_by_name: ADMIN.name, files_removed_at: null });
    const days = (new Date(row.files_remove_on).getTime() - new Date(row.deleted_at).getTime()) / 86_400_000;
    expect(days).toBe(30);
    expect(res.body.retention_days).toBe(30);
    // Instructors cannot read it.
    await instructor.get('/api/v1/admin/courses/deleted').expect(403);
  });

  it('CD-07 a learner no longer sees a deleted course on Home or My courses', async () => {
    const { courseId } = await makeCourse('Learner sees it go');
    const enrolmentId = await enrol(courseId);
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET last_accessed_at = now(), started_at = now() WHERE id = $1`, [enrolmentId]);
    expect(JSON.stringify((await learner.get('/api/v1/learner/my-courses').expect(200)).body)).toContain(enrolmentId);
    expect(JSON.stringify((await learner.get('/api/v1/learner/home').expect(200)).body)).toContain(enrolmentId);

    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete&force=true`).expect(204);
    const mine = (await learner.get('/api/v1/learner/my-courses').expect(200)).body;
    expect(JSON.stringify(mine)).not.toContain(enrolmentId);
    const home = (await learner.get('/api/v1/learner/home').expect(200)).body;
    expect(JSON.stringify(home)).not.toContain(enrolmentId);
    expect(JSON.stringify(home)).not.toContain('"course":null');
  });

  describe('CD-08 file cleanup after the retention days', () => {
    let tenantId = '';
    const key = (n: string) => `t/${tenantId}/lf35/${n}`;
    let deletedCourse = '';

    beforeAll(async () => {
      tenantId = (await ds.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [SCHEMA]))[0].id;
      // A live course that shares one file with the course we delete: that file must stay.
      const live = await makeCourse('Live sharer');
      const gallery = (lessonId: string) => ds.query(`INSERT INTO "${SCHEMA}".lesson_image_gallery (lesson_id) VALUES ($1)`, [lessonId]);
      await gallery(live.lessonId);
      await ds.query(`INSERT INTO "${SCHEMA}".lesson_gallery_images (lesson_id, storage_key, file_name, file_size_bytes) VALUES ($1, $2, 'g.png', 1)`, [live.lessonId, key('shared.png')]);

      const { courseId, lessonId } = await makeCourse('Files to clean');
      deletedCourse = courseId;
      await ds.query(`UPDATE "${SCHEMA}".courses SET cover_image_url = $2 WHERE id = $1`, [courseId, key('cover.png')]);
      await gallery(lessonId);
      await ds.query(`INSERT INTO "${SCHEMA}".lesson_text_images (lesson_id, storage_key, file_size_bytes) VALUES ($1, $2, 1), ($1, $3, 1)`, [lessonId, `/api/v1/media/${key('text.png')}`, 't/00000000-0000-0000-0000-000000000000/lf35/other-workspace.png']);
      await ds.query(`INSERT INTO "${SCHEMA}".lesson_gallery_images (lesson_id, storage_key, file_name, file_size_bytes) VALUES ($1, $2, 'g.png', 1), ($1, $3, 'g.png', 1)`, [lessonId, key('gallery.png'), key('shared.png')]);
      await ds.query(
        `INSERT INTO "${SCHEMA}".file_uploads (storage_key, file_type, file_name, content_type, file_size_bytes, course_id, lesson_id, uploaded_by)
         VALUES ($1, 'pdf', 'old.pdf', 'application/pdf', 1, $2, $3, $4)`,
        [key('old.pdf'), courseId, lessonId, adminId],
      );
      await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(204);
    });

    const purgedAt = async () => (await ds.query(`SELECT files_purged_at FROM "${SCHEMA}".courses WHERE id = $1`, [deletedCourse]))[0].files_purged_at;
    const run = () => app.get(BunnyRetentionService).purgeTenant(SCHEMA);

    it('before the retention days nothing is removed', async () => {
      const spy = jest.spyOn(BunnyStorageService.prototype, 'removeChecked').mockResolvedValue(true);
      await run();
      expect(spy.mock.calls.map((c) => c[0]).filter((k) => k.includes('/lf35/'))).toEqual([]);
      expect(await purgedAt()).toBeNull();
    });

    it('a failed file keeps the course waiting; the next run finishes it', async () => {
      await ds.query(`UPDATE "${SCHEMA}".courses SET deleted_at = deleted_at - interval '31 days' WHERE id = $1`, [deletedCourse]);
      await ds.query(`UPDATE "${SCHEMA}".modules SET deleted_at = deleted_at - interval '31 days' WHERE course_id = $1`, [deletedCourse]);
      await ds.query(`UPDATE "${SCHEMA}".lessons SET deleted_at = deleted_at - interval '31 days' WHERE course_id = $1`, [deletedCourse]);
      jest.spyOn(BunnyStreamService.prototype, 'deleteVideo').mockResolvedValue(true);
      const spy = jest.spyOn(BunnyStorageService.prototype, 'removeChecked').mockImplementation(async (k: string) => !k.endsWith('text.png'));
      await run();
      expect(await purgedAt()).toBeNull();

      spy.mockClear();
      spy.mockResolvedValue(true);
      await run();
      const removed = spy.mock.calls.map((c) => c[0]).filter((k) => k.includes('/lf35/')).sort();
      // Stored as a served /api/v1/media/ link or a bare key; another workspace's file is never touched.
      expect(removed).toEqual([key('cover.png'), key('gallery.png'), key('old.pdf'), key('text.png')].sort());
      expect(spy.mock.calls.map((c) => c[0])).not.toContain('t/00000000-0000-0000-0000-000000000000/lf35/other-workspace.png');
      expect(await purgedAt()).not.toBeNull();

      const row = (await admin.get('/api/v1/admin/courses/deleted').expect(200)).body.courses.find((c: { id: string }) => c.id === deletedCourse);
      expect(row.files_removed_at).not.toBeNull();
    });

    it('a cleaned course is not touched again, and the shared file is never removed', async () => {
      const spy = jest.spyOn(BunnyStorageService.prototype, 'removeChecked').mockResolvedValue(true);
      await run();
      expect(spy.mock.calls.map((c) => c[0]).filter((k) => k.includes('/lf35/'))).toEqual([]);
    });
  });
});

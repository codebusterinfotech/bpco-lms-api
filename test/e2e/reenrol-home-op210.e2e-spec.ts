// test/e2e/reenrol-home-op210.e2e-spec.ts
//
// OP210 (batch 5 answers 2026-12-05):
// - Re-enrol that keeps progress copies the old enrolment's start time and last-opened time when at
//   least one lesson was copied, so Home shows the course under "Continue learning", not "Not started yet".
//   Start fresh stays not started.
// - An enrolment is hidden from My Courses and every Home list when the learner has a newer enrolment
//   of the same course that is not cancelled. If the newer one is cancelled, the old one shows again.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

describe('Re-enrolment on learner Home and My Courses (OP210)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'home210';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@home210.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';
  let learnerId = '';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));

  let admin: ReturnType<typeof client>;
  let learner: ReturnType<typeof client>;

  /** A published course with two text lessons; the learner is enrolled and has done `done` of them (both by default). */
  const finishedCourse = async (title: string, done = 2) => {
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lessons: string[] = [];
    for (const t of ['One', 'Two']) {
      const l = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: t, content_type: 'text' }).expect(201)).body;
      await admin.patch(`/api/v1/admin/lessons/${l.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);
      lessons.push(l.id);
    }
    await admin.patch(`/api/v1/admin/courses/${course.id}`, { cover_image_url: GIF }).expect(200);
    await admin.post(`/api/v1/admin/courses/${course.id}/publish`).expect(200);
    const assigned = (await admin.post('/api/v1/admin/enrolments', { course_id: course.id, targets: { user_ids: [learnerId] }, notify_in_app: false }).expect(201)).body;
    const enrolmentId = assigned.created_enrolment_ids[0] as string;
    for (const l of lessons.slice(0, done)) {
      await learner.patch(`/api/v1/learner/courses/${enrolmentId}/lessons/${l}/position`, { scrolled_to_bottom: true }).expect(200);
      await learner.post(`/api/v1/learner/courses/${enrolmentId}/lessons/${l}/complete`).expect(200);
    }
    return { courseId: course.id as string, enrolmentId };
  };
  const row = async (id: string) =>
    (await ds.query(`SELECT status, started_at, last_accessed_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [id]))[0];
  const home = async () => (await learner.get('/api/v1/learner/home').expect(200)).body;
  const myCourseIds = async (courseId: string) =>
    ((await learner.get('/api/v1/learner/my-courses?page_size=100').expect(200)).body.data as { enrolment_id: string; course: { id: string } }[])
      .filter((r) => r.course.id === courseId)
      .map((r) => r.enrolment_id);
  const ids = (list: { enrolment_id: string }[]) => list.map((x) => x.enrolment_id);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Home Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    learnerId = (await admin.post('/api/v1/users', { email: 'learner@home210.test', name: 'Lena Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn('learner@home210.test', PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('H-01 re-enrol keeping progress: started, under Continue learning, and only the new enrolment shows', async () => {
    // Half done, then cancelled: the case the audit saw (kept progress shown as "Not started yet").
    const { courseId, enrolmentId: oldId } = await finishedCourse('H01 course', 1);
    await admin.post(`/api/v1/admin/enrolments/${oldId}/cancel`, { reason: 'H01 check' }).expect((r) => expect([200, 201]).toContain(r.status));
    const old = await row(oldId);
    expect(old.status).toBe('cancelled');
    const res = await admin.post(`/api/v1/admin/enrolments/${oldId}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: true }).expect(201);
    const newId = res.body.new_enrolment.id as string;
    const fresh = await row(newId);
    expect(fresh.started_at?.toISOString()).toBe(old.started_at.toISOString());
    expect(fresh.last_accessed_at?.toISOString()).toBe(old.last_accessed_at.toISOString());

    const h = await home();
    expect(ids(h.not_started)).not.toContain(newId);
    expect(ids(h.continue_learning)).toContain(newId);
    expect(ids(h.completed)).not.toContain(oldId);
    expect(await myCourseIds(courseId)).toEqual([newId]);
  });

  it('H-02 re-enrol starting fresh: not started, and the old completed copy is hidden', async () => {
    const { courseId, enrolmentId: oldId } = await finishedCourse('H02 course');
    const res = await admin.post(`/api/v1/admin/enrolments/${oldId}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: false }).expect(201);
    const newId = res.body.new_enrolment.id as string;
    expect((await row(newId)).started_at).toBeNull();
    const h = await home();
    expect(ids(h.not_started)).toContain(newId);
    expect(ids(h.completed)).not.toContain(oldId);
    expect(await myCourseIds(courseId)).toEqual([newId]);
  });

  it('H-04 the Completed tile number still counts an earlier completion that is hidden from the lists', async () => {
    const before = (await home()).completed_total as number;
    const { enrolmentId: oldId } = await finishedCourse('H04 course');
    expect((await home()).completed_total).toBe(before + 1);
    await admin.post(`/api/v1/admin/enrolments/${oldId}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: false }).expect(201);
    const h = await home();
    expect(ids(h.completed)).not.toContain(oldId); // hidden from the list
    expect(h.completed_total).toBe(before + 1); // still counted on the tile
  });

  it('H-03 when the newer enrolment is cancelled, the old completed one shows again', async () => {
    const { courseId, enrolmentId: oldId } = await finishedCourse('H03 course');
    const res = await admin.post(`/api/v1/admin/enrolments/${oldId}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: false }).expect(201);
    const newId = res.body.new_enrolment.id as string;
    await admin.post(`/api/v1/admin/enrolments/${newId}/cancel`, { reason: 'H03 check' }).expect((r) => expect([200, 201]).toContain(r.status));
    const h = await home();
    expect(ids(h.completed)).toContain(oldId);
    expect(await myCourseIds(courseId)).toEqual([oldId]);
    // The old enrolment still opens by its own link.
    await learner.get(`/api/v1/learner/courses/${oldId}`).expect(200);
  });
});

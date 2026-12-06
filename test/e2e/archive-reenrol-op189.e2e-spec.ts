// test/e2e/archive-reenrol-op189.e2e-spec.ts
//
// OP189 (DEC-218 Q9, batch 5 answers 2026-12-05):
// - Unarchive (owner or admin): a course that was published before goes back to Published,
//   one archived while still a draft goes back to Draft. Only an archived course can be unarchived.
// - Re-enrol is refused on an archived course ("No new enrolments" is true); it stays allowed for
//   cancelled, expired and completed enrolments.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

describe('Archive, unarchive and re-enrol (OP189)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'arch189';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@arch189.test', password: 'Admin@12345', name: 'Asha Admin' };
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
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;

  let admin: ReturnType<typeof client>;
  let owner: ReturnType<typeof client>;
  let collab: ReturnType<typeof client>;
  let collabId = '';

  /** A course owned by the instructor owner (collaborator added); published unless asked not to. */
  const makeCourse = async (title: string, publish = true) => {
    const course = (await owner.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    const mod = (await owner.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await owner.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    await owner.patch(`/api/v1/admin/lessons/${lesson.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);
    await owner.patch(`/api/v1/admin/courses/${course.id}`, { cover_image_url: GIF }).expect(200);
    await admin.post(`/api/v1/admin/courses/${course.id}/collaborators`, { user_id: collabId }).expect(201);
    if (publish) await owner.post(`/api/v1/admin/courses/${course.id}/publish`).expect(200);
    return course.id as string;
  };
  const row = async (courseId: string) =>
    (await ds.query(`SELECT status, archived_at, published_at FROM "${SCHEMA}".courses WHERE id = $1`, [courseId]))[0];
  const enrolment = async (courseId: string, status: string) =>
    (await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', $3) RETURNING id`,
      [learnerId, courseId, status],
    ))[0].id as string;
  const enrolmentCount = async (courseId: string) =>
    Number((await ds.query(`SELECT count(*)::int n FROM "${SCHEMA}".enrolments WHERE course_id = $1`, [courseId]))[0].n);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Archive Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    learnerId = (await admin.post('/api/v1/users', { email: 'learner@arch189.test', name: 'Lena Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    await admin.post('/api/v1/users', { email: 'owner@arch189.test', name: 'Olivia Owner', roles: ['learner', 'instructor'], password: PW, mustChangePassword: false }).expect(201);
    owner = await signIn('owner@arch189.test', PW);
    collabId = (await admin.post('/api/v1/users', { email: 'collab@arch189.test', name: 'Colin Collab', roles: ['learner', 'instructor'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    collab = await signIn('collab@arch189.test', PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('AR-01 the owner unarchives a course that was published: it is Published again', async () => {
    const courseId = await makeCourse('AR01 course');
    await owner.post(`/api/v1/admin/courses/${courseId}/archive`).expect(200);
    const res = await owner.post(`/api/v1/admin/courses/${courseId}/unarchive`).expect(200);
    expect(res.body.status).toBe('published');
    const r = await row(courseId);
    expect(r.status).toBe('published');
    expect(r.archived_at).toBeNull();
    expect(r.published_at).not.toBeNull();
    // Editing works again, as does enrolling.
    await owner.patch(`/api/v1/admin/courses/${courseId}`, { estimated_duration_minutes: 30 }).expect(200);
  });

  it('AR-02 a course archived while still a draft goes back to Draft', async () => {
    const courseId = await makeCourse('AR02 course', false);
    await admin.post(`/api/v1/admin/courses/${courseId}/archive`).expect(200);
    const res = await admin.post(`/api/v1/admin/courses/${courseId}/unarchive`).expect(200);
    expect(res.body.status).toBe('draft');
    expect((await row(courseId)).status).toBe('draft');
  });

  it('AR-03 only an archived course can be unarchived, and not by a collaborator', async () => {
    const courseId = await makeCourse('AR03 course');
    const notArchived = await owner.post(`/api/v1/admin/courses/${courseId}/unarchive`).expect(409);
    expect(code(notArchived)).toBe('course_not_archived');
    await owner.post(`/api/v1/admin/courses/${courseId}/archive`).expect(200);
    const byCollab = await collab.post(`/api/v1/admin/courses/${courseId}/unarchive`).expect(403);
    expect(code(byCollab)).toBe('course_owner_only');
    expect((await row(courseId)).status).toBe('archived');
  });

  it('AR-04 re-enrol on an archived course is refused and makes no enrolment', async () => {
    const courseId = await makeCourse('AR04 course');
    const done = await enrolment(courseId, 'completed');
    await admin.post(`/api/v1/admin/courses/${courseId}/archive`).expect(200);
    const res = await admin.post(`/api/v1/admin/enrolments/${done}/re-enrol`, { due_date_mode: 'none' }).expect(409);
    expect(code(res)).toBe('course_archived');
    expect(await enrolmentCount(courseId)).toBe(1);
  });

  it('AR-05 re-enrol still works for a completed enrolment on a live course', async () => {
    const courseId = await makeCourse('AR05 course');
    const done = await enrolment(courseId, 'completed');
    await admin.post(`/api/v1/admin/enrolments/${done}/re-enrol`, { due_date_mode: 'none' }).expect(201);
    expect(await enrolmentCount(courseId)).toBe(2);
  });

  it('AR-06 a completed enrolment is re-enrolled fresh: keeping progress is refused', async () => {
    const courseId = await makeCourse('AR06 course');
    const done = await enrolment(courseId, 'completed');
    const res = await admin.post(`/api/v1/admin/enrolments/${done}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: true }).expect(422);
    expect(code(res)).toBe('reenrol_completed_starts_fresh');
    expect(await enrolmentCount(courseId)).toBe(1);
    await admin.post(`/api/v1/admin/enrolments/${done}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: false }).expect(201);
  });
});

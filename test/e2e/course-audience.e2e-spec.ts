// test/e2e/course-audience.e2e-spec.ts
//
// SW24 (user 2026-12-26): a course says who it is for. In the admin's course settings the owner or
// an admin ticks the designations (the company's list, SW20) and the genders the course is meant
// for. No tick means everyone. The two lists are stored with the course and given back with it.
// They do not limit who can be enrolled: people have no designation link and no gender yet.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course audience: designations and genders (SW24)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'audience24';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@audience24.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';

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
  let manager: ReturnType<typeof client>;
  let learner: ReturnType<typeof client>;
  let collabId = '';

  /** A draft course owned by the instructor owner, with the collaborator added. */
  const makeCourse = async (title: string): Promise<string> => {
    const course = (await owner.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    await admin.post(`/api/v1/admin/courses/${course.id}/collaborators`, { user_id: collabId }).expect(201);
    return course.id as string;
  };
  const audience = async (who: ReturnType<typeof client>, courseId: string) => {
    const c = (await who.get(`/api/v1/admin/courses/${courseId}`).expect(200)).body;
    return { designations: c.audience_designation_ids, genders: c.audience_genders };
  };
  const stored = async (courseId: string) => ({
    designations: (await ds.query(`SELECT designation_id FROM "${SCHEMA}".course_designations WHERE course_id = $1 ORDER BY designation_id`, [courseId]))
      .map((r: { designation_id: number }) => r.designation_id),
    genders: (await ds.query(`SELECT audience_genders FROM "${SCHEMA}".courses WHERE id = $1`, [courseId]))[0].audience_genders,
  });

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Audience Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    const add = async (email: string, name: string, roles: string[]) =>
      (await admin.post('/api/v1/users', { email, name, roles, password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    await add('owner@audience24.test', 'Olivia Owner', ['learner', 'instructor']);
    collabId = await add('collab@audience24.test', 'Colin Collab', ['learner', 'instructor']);
    await add('manager@audience24.test', 'Mona Manager', ['learner', 'manager']);
    await add('learner@audience24.test', 'Lalit Learner', ['learner']);
    owner = await signIn('owner@audience24.test', PW);
    collab = await signIn('collab@audience24.test', PW);
    manager = await signIn('manager@audience24.test', PW);
    learner = await signIn('learner@audience24.test', PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('CAU-01 SW24 the designations list is given in the order of hierarchy to the people of the admin app only', async () => {
    for (const who of [admin, owner, manager]) {
      const body = (await who.get('/api/v1/designations').expect(200)).body;
      expect(body.items).toHaveLength(27);
      expect(body.items.map((d: { id: number }) => d.id).slice(0, 6)).toEqual([14, 12, 2, 32, 13, 34]);
      expect(body.items[0]).toEqual({ id: 14, name: 'Pujya Sant', g_shortcode: 'પી.એસ.', dg_name: 'પૂજ્ય સંત', hierarchy: 1.2 });
      expect(body.items.find((d: { id: number }) => d.id === 2)).toEqual({ id: 2, name: 'Department Admin', g_shortcode: null, dg_name: 'Aheval Admin', hierarchy: 2.2 });
    }
    await learner.get('/api/v1/designations').expect(403);
    await http().get('/api/v1/designations').set('Host', hostFor(SUB)).expect(401);
  });

  it('CAU-02 SW24 a new course is for everyone: no designation and no gender is ticked', async () => {
    const courseId = await makeCourse('CAU02 course');
    expect(await audience(owner, courseId)).toEqual({ designations: [], genders: [] });
  });

  it('CAU-03 SW24 the owner ticks designations and genders; they are stored and given back with the course', async () => {
    const courseId = await makeCourse('CAU03 course');
    const res = await owner.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [25, 3, 14], audience_genders: ['female'] }).expect(200);
    expect(res.body.audience_designation_ids).toEqual([3, 14, 25]);
    expect(res.body.audience_genders).toEqual(['female']);
    expect(await audience(admin, courseId)).toEqual({ designations: [3, 14, 25], genders: ['female'] });
    expect(await stored(courseId)).toEqual({ designations: [3, 14, 25], genders: ['female'] });
    // The collaborator sees it too (the page is read-only for them).
    expect(await audience(collab, courseId)).toEqual({ designations: [3, 14, 25], genders: ['female'] });
  });

  it('CAU-04 SW24 a new list takes the place of the old one, and an empty list means everyone again', async () => {
    const courseId = await makeCourse('CAU04 course');
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [3, 4, 5], audience_genders: ['male', 'female'] }).expect(200);
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [5, 33] }).expect(200);
    expect(await audience(admin, courseId)).toEqual({ designations: [5, 33], genders: ['male', 'female'] }); // genders not sent: unchanged
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { audience_genders: ['male'] }).expect(200);
    expect(await audience(admin, courseId)).toEqual({ designations: [5, 33], genders: ['male'] }); // designations not sent: unchanged
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [], audience_genders: [] }).expect(200);
    expect(await stored(courseId)).toEqual({ designations: [], genders: [] });
  });

  it('CAU-05 SW24 genders are given back in one fixed order, whatever order they were sent in', async () => {
    const courseId = await makeCourse('CAU05 course');
    const res = await admin.patch(`/api/v1/admin/courses/${courseId}`, { audience_genders: ['female', 'male'] }).expect(200);
    expect(res.body.audience_genders).toEqual(['male', 'female']);
  });

  it('CAU-06 SW24 a designation that is not in the list is refused and nothing of the request is saved', async () => {
    const courseId = await makeCourse('CAU06 course');
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [3], audience_genders: ['male'] }).expect(200);
    const res = await admin.patch(`/api/v1/admin/courses/${courseId}`, { title: 'Changed', audience_designation_ids: [3, 999], audience_genders: ['female'] }).expect(400);
    expect(code(res)).toBe('unknown_designation');
    const c = (await admin.get(`/api/v1/admin/courses/${courseId}`).expect(200)).body;
    expect(c.title).toBe('CAU06 course');
    expect({ designations: c.audience_designation_ids, genders: c.audience_genders }).toEqual({ designations: [3], genders: ['male'] });
  });

  it('CAU-07 SW24 values of the wrong kind are refused', async () => {
    const courseId = await makeCourse('CAU07 course');
    for (const body of [
      { audience_genders: ['other'] },
      { audience_genders: 'male' },
      { audience_genders: ['male', 'male'] },
      { audience_designation_ids: ['3'] },
      { audience_designation_ids: [3.5] },
      { audience_designation_ids: [3, 3] },
      { audience_designation_ids: 3 },
      { audience_designation_ids: null },
    ]) {
      await admin.patch(`/api/v1/admin/courses/${courseId}`, body).expect(400);
    }
    expect(await stored(courseId)).toEqual({ designations: [], genders: [] });
  });

  it('CAU-08 SW24 a collaborator cannot change who the course is for; an archived course is read-only', async () => {
    const courseId = await makeCourse('CAU08 course');
    for (const body of [{ audience_designation_ids: [3] }, { audience_genders: ['male'] }]) {
      const res = await collab.patch(`/api/v1/admin/courses/${courseId}`, body).expect(403);
      expect(code(res)).toBe('course_owner_only');
    }
    await owner.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [3] }).expect(200);
    await owner.post(`/api/v1/admin/courses/${courseId}/archive`).expect(200);
    const res = await owner.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [] });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(code(res)).toBe('course_archived');
    expect(await stored(courseId)).toEqual({ designations: [3], genders: [] });
  });

  it('CAU-09 SW24 a change of another setting leaves the audience as it is', async () => {
    const courseId = await makeCourse('CAU09 course');
    await owner.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [6, 7], audience_genders: ['female'] }).expect(200);
    const res = await owner.patch(`/api/v1/admin/courses/${courseId}`, { default_due_date_offset_days: 7 }).expect(200);
    expect(res.body.audience_designation_ids).toEqual([6, 7]);
    expect(res.body.audience_genders).toEqual(['female']);
  });

  it('CAU-10 SW24 the next deploys keep what was ticked', async () => {
    const courseId = await makeCourse('CAU10 course');
    await owner.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [8, 9], audience_genders: ['male'] }).expect(200);
    await applyTenantMigrations(ds, SCHEMA);
    await applyTenantMigrations(ds, SCHEMA);
    expect(await stored(courseId)).toEqual({ designations: [8, 9], genders: ['male'] });
  });

  it('CAU-11 SW24 a designation taken out of the list leaves the courses that named it', async () => {
    const courseId = await makeCourse('CAU11 course');
    await owner.patch(`/api/v1/admin/courses/${courseId}`, { audience_designation_ids: [30, 31] }).expect(200);
    await ds.query(`DELETE FROM "${SCHEMA}".designations WHERE id = 31`);
    expect(await audience(owner, courseId)).toEqual({ designations: [30], genders: [] });
    expect((await owner.get('/api/v1/designations').expect(200)).body.items).toHaveLength(26);
  });

  it('CAU-12 SW24 the database itself refuses a gender that is not male or female', async () => {
    const courseId = await makeCourse('CAU12 course');
    await expect(ds.query(`UPDATE "${SCHEMA}".courses SET audience_genders = '{other}' WHERE id = $1`, [courseId])).rejects.toThrow(/courses_audience_genders_check/);
  });
});

// test/e2e/course-reorder.e2e-spec.ts
//
// SEC62 / DEC-78: the workspace's "Custom order" of courses. An admin orders every course;
// an instructor orders only the courses they own or collaborate on, inside the positions
// those courses already hold, so everyone else's courses keep their places.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course order (SEC62)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'reorderco';
  const ADMIN = { email: 'admin@reorderco.test', password: 'Admin@12345' };
  const INS1 = { email: 'ins1@reorderco.test', password: 'Instr@12345' };
  const INS2 = { email: 'ins2@reorderco.test', password: 'Instr@12345' };
  const ids: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };
  const cookies: Record<string, string> = {};

  const api = () => request(app.getHttpServer());
  const signIn = async (u: { email: string; password: string }) =>
    cookiesFrom((await api().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(u).expect(200)).headers['set-cookie'] as unknown as string[]);
  const course = async (cookie: string, title: string) =>
    (await api().post('/api/v1/admin/courses').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body.id as string;
  const reorder = (cookie: string, order: string[]) =>
    api().patch('/api/v1/admin/courses/reorder').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ order });
  const positions = async () => {
    const rows: Array<{ id: string; sort_order: number }> = await ds.query(`SELECT id, sort_order FROM "tenant_${SUB}".courses`);
    const at = new Map(rows.map((r) => [r.id, r.sort_order]));
    return { A: at.get(ids.A), B: at.get(ids.B), C: at.get(ids.C), D: at.get(ids.D) };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Reorder Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookies.admin = await signIn(ADMIN);
    for (const [u, name] of [[INS1, 'Instructor One'], [INS2, 'Instructor Two']] as const) {
      await api().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', cookies.admin)
        .send({ email: u.email, name, roles: ['instructor'], password: u.password, mustChangePassword: false }).expect(201);
    }
    cookies.ins1 = await signIn(INS1);
    cookies.ins2 = await signIn(INS2);
    ids.A = await course(cookies.admin, 'Admin course');
    ids.B = await course(cookies.ins1, 'Instructor one: B');
    ids.C = await course(cookies.ins1, 'Instructor one: C');
    ids.D = await course(cookies.ins2, 'Instructor two: D');
    await reorder(cookies.admin, [ids.A, ids.B, ids.C, ids.D]).expect(200);
  });

  afterAll(async () => {
    await app.close();
  });

  it('an admin sets the order of every course', async () => {
    expect(await positions()).toEqual({ A: 0, B: 1, C: 2, D: 3 });
  });

  it("an instructor's reorder moves only their own courses, inside their own places", async () => {
    // The instructor also names the admin's and the other instructor's courses: ignored.
    await reorder(cookies.ins1, [ids.D, ids.C, ids.A, ids.B]).expect(200);
    expect(await positions()).toEqual({ A: 0, B: 2, C: 1, D: 3 });
  });

  it("an instructor cannot move a course that is not theirs at all", async () => {
    await reorder(cookies.ins2, [ids.A, ids.B, ids.C]).expect(200);
    expect(await positions()).toEqual({ A: 0, B: 2, C: 1, D: 3 });
  });

  // OP142: a reorder changes only the position. It must not move the "updated" time,
  // or every course shows Updated "Just now" and the "Recently updated" sort loses its meaning.
  describe('a reorder keeps the "updated" time (OP142)', () => {
    const OLD = '2026-01-01T00:00:00.000Z';
    const admin = (method: 'post' | 'patch' | 'get', path: string, body?: object) => {
      const r = api()[method](`/api/v1${path}`).set('Host', hostFor(SUB)).set('Cookie', cookies.admin);
      return body ? r.send(body) : r;
    };
    const setOld = (table: string, ids: string[]) =>
      ds.query(`UPDATE "tenant_${SUB}".${table} SET updated_at = $1 WHERE id = ANY($2::uuid[])`, [OLD, ids]);
    const updatedTimes = async (table: string, ids: string[]) => {
      const rows: Array<{ updated_at: Date }> = await ds.query(`SELECT updated_at FROM "tenant_${SUB}".${table} WHERE id = ANY($1::uuid[])`, [ids]);
      expect(rows).toHaveLength(ids.length);
      return rows.map((r) => new Date(r.updated_at).toISOString());
    };
    let courseId = '';
    const moduleIds: string[] = [];
    const lessonIds: string[] = [];
    let quizId = '';
    let questionIds: string[] = [];

    beforeAll(async () => {
      courseId = ids.A;
      for (const t of ['M1', 'M2']) moduleIds.push((await admin('post', `/admin/courses/${courseId}/modules`, { title: t }).expect(201)).body.id);
      for (const t of ['L1', 'L2']) lessonIds.push((await admin('post', `/admin/modules/${moduleIds[0]}/lessons`, { title: t, content_type: 'text' }).expect(201)).body.id);
      const quizLesson = (await admin('post', `/admin/modules/${moduleIds[1]}/lessons`, { title: 'Q', content_type: 'quiz' }).expect(201)).body;
      quizId = (await admin('get', `/admin/lessons/${quizLesson.id}/quiz`).expect(200)).body.id;
      const q = (text: string) => ({ question_type: 'single_choice', question_text: text, points: 1, options: [{ option_text: 'A', is_correct: true }, { option_text: 'B', is_correct: false }] });
      await admin('post', `/admin/quizzes/${quizId}/questions`, q('First?')).expect(201);
      const added = await admin('post', `/admin/quizzes/${quizId}/questions`, q('Second?')).expect(201);
      questionIds = (added.body.questions ?? []).map((x: { id: string }) => x.id);
      expect(questionIds).toHaveLength(2);
    });

    it('OP142-01 an admin course reorder keeps every course updated time', async () => {
      const all = [ids.A, ids.B, ids.C, ids.D];
      await setOld('courses', all);
      await reorder(cookies.admin, [ids.D, ids.C, ids.B, ids.A]).expect(200);
      expect(await updatedTimes('courses', all)).toEqual([OLD, OLD, OLD, OLD]);
    });

    it("OP142-02 an instructor's course reorder keeps the updated time", async () => {
      await setOld('courses', [ids.B, ids.C]);
      await reorder(cookies.ins1, [ids.B, ids.C]).expect(200);
      expect(await updatedTimes('courses', [ids.B, ids.C])).toEqual([OLD, OLD]);
    });

    it('OP142-03 a module reorder keeps the module updated time', async () => {
      await setOld('modules', moduleIds);
      await admin('patch', `/admin/courses/${courseId}/modules/reorder`, { module_ids: [moduleIds[1], moduleIds[0]] }).expect(200);
      expect(await updatedTimes('modules', moduleIds)).toEqual([OLD, OLD]);
    });

    it('OP142-04 a lesson reorder keeps the lesson updated time', async () => {
      await setOld('lessons', lessonIds);
      await admin('patch', `/admin/modules/${moduleIds[0]}/lessons/reorder`, { lesson_ids: [lessonIds[1], lessonIds[0]] }).expect(200);
      expect(await updatedTimes('lessons', lessonIds)).toEqual([OLD, OLD]);
    });

    it('OP142-05 a quiz question reorder keeps the question updated time', async () => {
      await setOld('quiz_questions', questionIds);
      await admin('patch', `/admin/quizzes/${quizId}/questions/reorder`, { order: [questionIds[1], questionIds[0]] }).expect(200);
      expect(await updatedTimes('quiz_questions', questionIds)).toEqual([OLD, OLD]);
    });
  });
});

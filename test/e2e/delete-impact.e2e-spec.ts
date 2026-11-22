// test/e2e/delete-impact.e2e-spec.ts
//
// OP96 (user 1a, 2a, 3a): the builder's delete check gives real numbers before the admin
// confirms, and every lesson or module delete re-rolls the course's enrolments. Example
// from the decision: a 5-lesson course; Ravi finished lessons 1 to 4, Priya only lesson 1.
// Deleting lesson 5 completes Ravi (certificate) and moves Priya to 25%. A lesson with
// learner progress is deleted only when the workspace allows it; a module with progress never.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const SUB = 'delimpact';
const SCHEMA = `tenant_${SUB}`;
const ADMIN = { email: 'admin@delimpact.test', password: 'Admin@12345' };

describe('Delete impact and recalculation (OP96)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let cookie = '';
  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const del = (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie);

  /** A course with one module per entry, each with that many lessons (all required). */
  const course = async (...moduleSizes: number[]) => {
    const c = (await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Impact ${randomUUID()}`, short_description: 'x' }).expect(201)).body;
    const modules: Array<{ id: string; lessons: string[] }> = [];
    for (const size of moduleSizes) {
      const id = (await post(`/api/v1/admin/courses/${c.id}/modules`, { title: 'M' }).expect(201)).body.id as string;
      const lessons: string[] = [];
      for (let i = 0; i < size; i++) lessons.push((await post(`/api/v1/admin/modules/${id}/lessons`, { title: `L${i + 1}`, content_type: 'text' }).expect(201)).body.id);
      modules.push({ id, lessons });
    }
    return { id: c.id as string, modules };
  };
  /** A learner enrolled on the course with these lessons completed and these only started. */
  const learner = async (courseId: string, done: string[], started: string[] = []) => {
    const email = `l${randomUUID().slice(0, 8)}@delimpact.test`;
    const userId = (await post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: 'Known@12345', mustChangePassword: false }).expect(201)).body.id as string;
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [userId, courseId],
    );
    for (const [ids, status] of [[done, 'completed'], [started, 'in_progress']] as const) {
      for (const lessonId of ids) {
        await ds.query(
          `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, completed_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [e.id, lessonId, userId, courseId, status, status === 'completed' ? new Date() : null],
        );
      }
    }
    return e.id as string;
  };
  const enrolment = async (id: string) =>
    (await ds.query(`SELECT status, progress_percent::float AS pct FROM "${SCHEMA}".enrolments WHERE id = $1`, [id]))[0];
  const impact = async (courseId: string, action: string, targetId: string) =>
    (await post(`/api/v1/admin/courses/${courseId}/destructive-impact`, { action, target_id: targetId }).expect(200)).body;
  const allowDeleteWithProgress = (on: boolean) => ds.query(`UPDATE "${SCHEMA}".tenant_settings SET allow_lesson_delete_with_progress = $1`, [on]);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Delete Impact Co',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[]);
  });

  beforeEach(() => allowDeleteWithProgress(false));

  afterAll(async () => {
    await app.close();
  });

  it('DI-01 lesson nobody started: allowed; Ravi (done 1-4) completes on delete, Priya (done 1) moves to 25%', async () => {
    const c = await course(5);
    const [l1, l2, l3, l4, l5] = c.modules[0].lessons;
    const ravi = await learner(c.id, [l1, l2, l3, l4]);
    const priya = await learner(c.id, [l1]);
    expect(await impact(c.id, 'delete_lesson', l5)).toMatchObject({
      can_delete: true, blocked_reason: null, learners_with_progress: 0, would_complete: 1, affected_enrolments: 2,
    });
    await del(`/api/v1/admin/lessons/${l5}`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await enrolment(ravi)).toMatchObject({ status: 'completed', pct: 100 }); // before OP96: stuck at 80
    expect(await enrolment(priya)).toMatchObject({ status: 'active', pct: 25 });
  });

  it('DI-02 lesson a learner started, workspace switch off: blocked before the click, and the delete is refused', async () => {
    const c = await course(5);
    const [l1, l2, l3, l4, l5] = c.modules[0].lessons;
    await learner(c.id, [l1, l2, l3, l4], [l5]);
    expect(await impact(c.id, 'delete_lesson', l5)).toMatchObject({
      can_delete: false, blocked_reason: 'lesson_has_learner_progress', learners_with_progress: 1, would_complete: 0,
    });
    const r = await del(`/api/v1/admin/lessons/${l5}?force=true`);
    expect(r.status).toBe(409);
  });

  it('DI-03 same lesson, switch on: allowed with a warning; Priya (done 1-4, started 5) completes on delete', async () => {
    await allowDeleteWithProgress(true);
    const c = await course(5);
    const [l1, l2, l3, l4, l5] = c.modules[0].lessons;
    const priya = await learner(c.id, [l1, l2, l3, l4], [l5]);
    expect(await impact(c.id, 'delete_lesson', l5)).toMatchObject({
      can_delete: true, blocked_reason: null, learners_with_progress: 1, would_complete: 1,
    });
    await del(`/api/v1/admin/lessons/${l5}?force=true`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await enrolment(priya)).toMatchObject({ status: 'completed', pct: 100 });
  });

  it('DI-04 module with learner progress: blocked even with the switch on, and the delete is refused', async () => {
    await allowDeleteWithProgress(true);
    const c = await course(2, 2);
    const [, m2] = c.modules;
    await learner(c.id, [], [m2.lessons[0]]);
    expect(await impact(c.id, 'delete_module', m2.id)).toMatchObject({
      can_delete: false, blocked_reason: 'module_has_learner_progress', learners_with_progress: 1,
    });
    expect((await del(`/api/v1/admin/modules/${m2.id}`)).status).toBe(409);
  });

  it('DI-05 module nobody started: a learner who finished the other module completes on delete', async () => {
    const c = await course(2, 2);
    const [m1, m2] = c.modules;
    const done = await learner(c.id, m1.lessons);
    expect(await impact(c.id, 'delete_module', m2.id)).toMatchObject({ can_delete: true, would_complete: 1 });
    await del(`/api/v1/admin/modules/${m2.id}`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await enrolment(done)).toMatchObject({ status: 'completed', pct: 100 });
  });

  it('DI-06 restoring a lesson re-rolls percentages; a completed learner stays completed', async () => {
    const c = await course(5);
    const [l1, l2, l3, l4, l5] = c.modules[0].lessons;
    const ravi = await learner(c.id, [l1, l2, l3, l4]);
    const priya = await learner(c.id, [l1]);
    await del(`/api/v1/admin/lessons/${l5}`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await enrolment(priya)).toMatchObject({ pct: 25 });
    await post(`/api/v1/admin/lessons/${l5}/restore`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await enrolment(priya)).toMatchObject({ status: 'active', pct: 20 });
    expect(await enrolment(ravi)).toMatchObject({ status: 'completed' });
  });

  it("DI-07 a lesson of another course is not found", async () => {
    const a = await course(1);
    const b = await course(1);
    const r = await post(`/api/v1/admin/courses/${a.id}/destructive-impact`, { action: 'delete_lesson', target_id: b.modules[0].lessons[0] });
    expect(r.status).toBe(404);
  });
});

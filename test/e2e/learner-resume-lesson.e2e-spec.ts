// test/e2e/learner-resume-lesson.e2e-spec.ts
//
// LF80 (user 2026-11-13, A): Home "Up next" / "Pick up where you left off" and the course
// page "Resume lesson" name the lesson to resume, not simply the last one opened. The last
// lesson opened while it is not done; once done, the next lesson after it that is neither done
// nor locked (else the first such from the start); when none is left, the last one opened.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Resume lesson on Home and the course page (LF80)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'resumelesson';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@resumelesson.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let enrolmentId = '';
  const L: string[] = []; // L[0]..L[4] = L1..L5; L4 is locked by date

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let learner: ReturnType<typeof client>;
  const lessonUrl = (id: string) => `/api/v1/learner/courses/${enrolmentId}/lessons/${id}`;
  const open = (id: string) => learner.get(lessonUrl(id)).expect(200);
  const complete = async (id: string) => {
    await open(id);
    await learner.patch(`${lessonUrl(id)}/position`, { scrolled_to_bottom: true }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_progress SET first_accessed_at = now() - interval '1 hour' WHERE lesson_id = $1`, [id]); // OP182: real time to read it
    await learner.post(`${lessonUrl(id)}/complete`, {}).expect(200);
  };
  /** The lesson Home names on the "Continue learning" card, and where the course page resumes. */
  const resume = async () => {
    const home = (await learner.get('/api/v1/learner/home').expect(200)).body;
    const card = home.continue_learning.find((c: { enrolment_id: string }) => c.enrolment_id === enrolmentId);
    const detail = (await learner.get(`/api/v1/learner/courses/${enrolmentId}`).expect(200)).body;
    return { home: card?.current_lesson?.id as string | undefined, page: detail.enrolment.resume_lesson_id as string | null };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Resume Lesson Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const learnerId = (await admin.post('/api/v1/users', { email: 'learner@resumelesson.test', name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn('learner@resumelesson.test', PW);

    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Resume course', short_description: 'x' }).expect(201)).body;
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    for (const t of ['L1', 'L2', 'L3', 'L4', 'L5']) {
      L.push((await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: t, content_type: 'text' }).expect(201)).body.id);
    }
    // L4 opens only 30 days after enrolment (scheduled course, lesson level: LF4, DEC-105).
    await ds.query(
      `UPDATE "${SCHEMA}".courses SET drip_mode = 'scheduled', schedule_granularity = 'lesson', schedule_date_mode = 'relative_enrolment' WHERE id = $1`,
      [course.id],
    );
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_offset_days = 30 WHERE id = $1`, [L[3]]);
    [{ id: enrolmentId }] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.id],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('RL-01 the last lesson opened is named while it is not done', async () => {
    await open(L[0]);
    expect(await resume()).toEqual({ home: L[0], page: L[0] });
  });

  it('RL-02 once it is done: the next lesson after it that is not done, skipping a locked one', async () => {
    await complete(L[0]);
    await complete(L[2]); // last opened: L3, done; L4 is locked
    expect(await resume()).toEqual({ home: L[4], page: L[4] });
  });

  it('RL-03 nothing open after it: the first lesson from the start that is not done', async () => {
    await complete(L[4]); // last opened: L5, done
    expect(await resume()).toEqual({ home: L[1], page: L[1] });
  });

  it('RL-04 nothing open is left (only a locked lesson): the last lesson opened', async () => {
    await complete(L[1]); // last opened: L2, done; only the locked L4 is not done
    expect(await resume()).toEqual({ home: L[1], page: L[1] });
  });
});

// test/e2e/closed-access.e2e-spec.ts
//
// SEC69 (batch 33): a cancelled or expired enrolment never writes progress, and each course
// decides what such a learner can still open ("After access ends", user 2026-11-26, option d per
// course, default "completed lessons only"):
//   completed_only: lessons they completed open read-only; the rest answer locked "access_ended"
//   all:            every lesson opens read-only
//   none:           no lesson opens; the outline still shows
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

type Mode = 'completed_only' | 'all' | 'none';

describe('After access ends (SEC69)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'closedaccess';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@closedaccess.test', password: 'Admin@12345' };
  let userId: string;
  let cookie: string;
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
  const patch = (url: string, body: object) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);

  /**
   * A published course with two text lessons ("Done" completed, "Open" not) and an enrolment
   * for the admin in `status`. `mode` is set straight in the database (undefined = the default).
   */
  const setup = async (status: 'cancelled' | 'expired' | 'active' | 'completed', mode?: Mode) => {
    courseNo += 1;
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ($1, $2, 'Short', $3, $3, 'published') RETURNING id`,
      [`Course ${courseNo}`, `course-${courseNo}`, userId],
    );
    if (mode) await ds.query(`UPDATE "${SCHEMA}".courses SET closed_access = $2 WHERE id = $1`, [c.id, mode]);
    const [mod] = await ds.query(`INSERT INTO "${SCHEMA}".modules (course_id, title, sort_order) VALUES ($1, 'M1', 0) RETURNING id`, [c.id]);
    const lesson = async (title: string, i: number) => {
      const [l] = await ds.query(
        `INSERT INTO "${SCHEMA}".lessons (course_id, module_id, title, content_type, sort_order, is_required) VALUES ($1, $2, $3, 'text', $4, true) RETURNING id`,
        [c.id, mod.id, title, i],
      );
      await ds.query(`INSERT INTO "${SCHEMA}".lesson_text (lesson_id, content_html) VALUES ($1, $2)`, [l.id, `<p>Body of ${title}</p>`]);
      return l.id as string;
    };
    const done = await lesson('Done', 0);
    const open = await lesson('Open', 1);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, total_required_lessons)
       VALUES ($1, $2, 'individual', $3, 2) RETURNING id`,
      [userId, c.id, status],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, completed_at, completion_method)
       VALUES ($1, $2, $3, $4, 'completed', now() - interval '3 days', 'manual')`,
      [e.id, done, userId, c.id],
    );
    return { courseId: c.id as string, enrolmentId: e.id as string, done, open };
  };
  const lesson = (enrolmentId: string, lessonId: string) => get(`/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}`).expect(200);
  /** Opened = the lesson's text came back; locked = the access-ended answer with no content at all. */
  const expectOpen = (body: Record<string, unknown>, title: string) => {
    expect(body.locked).toBe(false);
    expect(JSON.stringify(body.content)).toContain(`Body of ${title}`);
  };
  const expectEnded = (body: Record<string, unknown>) => {
    expect(body).toMatchObject({ locked: true, lock_reason: 'access_ended' });
    expect(body).not.toHaveProperty('content');
    expect(JSON.stringify(body)).not.toContain('Body of');
  };
  const outlineLocks = async (enrolmentId: string) => {
    const res = await get(`/api/v1/learner/courses/${enrolmentId}`).expect(200);
    const lessons = (res.body.modules as { lessons: { title: string; locked: boolean; lock_reason: string | null }[] }[]).flatMap((m) => m.lessons);
    return { body: res.body, locks: Object.fromEntries(lessons.map((l) => [l.title, l.locked ? l.lock_reason : 'open'])) };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Closed Access Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    userId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('C-01 opening lessons of a cancelled or expired course writes no progress at all', async () => {
    for (const status of ['cancelled', 'expired'] as const) {
      const { enrolmentId, done, open } = await setup(status, 'all');
      const before = await ds.query(`SELECT current_lesson_id, last_accessed_at, started_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId]);
      const lpBefore = await ds.query(`SELECT lesson_id, status, last_accessed_at FROM "${SCHEMA}".lesson_progress WHERE enrolment_id = $1 ORDER BY lesson_id`, [enrolmentId]);
      await lesson(enrolmentId, done);
      await lesson(enrolmentId, open);
      expect(await ds.query(`SELECT current_lesson_id, last_accessed_at, started_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId])).toEqual(before);
      expect(await ds.query(`SELECT lesson_id, status, last_accessed_at FROM "${SCHEMA}".lesson_progress WHERE enrolment_id = $1 ORDER BY lesson_id`, [enrolmentId])).toEqual(lpBefore);
    }
  });

  it('C-02 default (completed lessons only): the completed lesson opens, the other says access ended, in the lesson and the outline', async () => {
    const { enrolmentId, done, open } = await setup('cancelled');
    expectOpen((await lesson(enrolmentId, done)).body, 'Done');
    expectEnded((await lesson(enrolmentId, open)).body);
    const { body, locks } = await outlineLocks(enrolmentId);
    expect(locks).toEqual({ Done: 'open', Open: 'access_ended' });
    expect(body.course.closed_access).toBe('completed_only');
  });

  it('C-03 "all lessons": every lesson opens read-only on an expired course', async () => {
    const { enrolmentId, done, open } = await setup('expired', 'all');
    expectOpen((await lesson(enrolmentId, done)).body, 'Done');
    expectOpen((await lesson(enrolmentId, open)).body, 'Open');
    expect((await outlineLocks(enrolmentId)).locks).toEqual({ Done: 'open', Open: 'open' });
  });

  it('C-04 "no lessons": nothing opens, not even a completed lesson; the outline still loads', async () => {
    const { enrolmentId, done, open } = await setup('cancelled', 'none');
    expectEnded((await lesson(enrolmentId, done)).body);
    expectEnded((await lesson(enrolmentId, open)).body);
    expect((await outlineLocks(enrolmentId)).locks).toEqual({ Done: 'access_ended', Open: 'access_ended' });
  });

  it('C-05 an active enrolment is not touched by the setting: lessons open and progress is written', async () => {
    const { enrolmentId, open } = await setup('active', 'none');
    expectOpen((await lesson(enrolmentId, open)).body, 'Open');
    const [e] = await ds.query(`SELECT current_lesson_id FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId]);
    expect(e.current_lesson_id).toBe(open);
  });

  it('C-06 admins set it per course; only the three values are accepted; the course answer shows it', async () => {
    const { courseId } = await setup('active');
    expect((await get(`/api/v1/admin/courses/${courseId}`).expect(200)).body.closed_access).toBe('completed_only');
    for (const v of ['all', 'none', 'completed_only']) {
      await patch(`/api/v1/admin/courses/${courseId}`, { closed_access: v }).expect(200);
      expect((await get(`/api/v1/admin/courses/${courseId}`).expect(200)).body.closed_access).toBe(v);
    }
    await patch(`/api/v1/admin/courses/${courseId}`, { closed_access: 'everything' }).expect(400);
  });

  it('SEC93 (L14) a completed course past its end date, before the hourly job closes it: opens as before, writes no time', async () => {
    const s = await setup('completed');
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET expires_at = now() - interval '5 minutes', last_accessed_at = NULL, started_at = NULL, current_lesson_id = NULL WHERE id = $1`, [s.enrolmentId]);
    expectOpen((await lesson(s.enrolmentId, s.open)).body, 'Open'); // same answer as before the end date
    await patch(`/api/v1/learner/courses/${s.enrolmentId}/lessons/${s.open}/position`, { position_seconds: 12 }).expect((r) => expect(r.status).toBeLessThan(300));
    const [e] = await ds.query(`SELECT last_accessed_at, started_at, current_lesson_id FROM "${SCHEMA}".enrolments WHERE id = $1`, [s.enrolmentId]);
    expect(e).toEqual({ last_accessed_at: null, started_at: null, current_lesson_id: null });
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".lesson_progress WHERE enrolment_id = $1 AND lesson_id = $2`, [s.enrolmentId, s.open])).toHaveLength(0);
  });
});

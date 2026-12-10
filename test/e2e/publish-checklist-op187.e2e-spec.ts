// test/e2e/publish-checklist-op187.e2e-spec.ts
//
// OP187 (batch 5 answers 2026-12-05), publish readiness for the Publish drawer:
// - the failing "Every lesson has its content" row names each lesson (id and title), so the drawer
//   can list and link them;
// - the "Owner assigned" row is gone (a course always has an owner, it could never fail);
// - a warning (does not block) when the course gives certificates but has no signatory: no active
//   course signatory and no active workspace default.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
const NO_SIGNATORY =
  'Certificates are on, but no signatory is set. Learners who complete will get their certificate only after a workspace admin sets a default signatory in Settings › Certificates.';

interface Gate { label: string; status: string; items?: { id: string; title: string }[] }

describe('Publish checklist (OP187)', () => {
  let app: NestExpressApplication;
  const SUB = 'check187';
  const ADMIN = { email: 'admin@check187.test', password: 'Admin@12345', name: 'Asha Admin' };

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

  const readiness = async (courseId: string) => (await admin.get(`/api/v1/admin/courses/${courseId}/publish-readiness`).expect(200)).body;
  const gates = (r: { checklist: { gates: Gate[] }[] }) => r.checklist.flatMap((s) => s.gates);
  /** A course with a cover and one module of text lessons; `filled` of them get their text. */
  const makeCourse = async (title: string, lessons: string[], filled: number) => {
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body;
    await admin.patch(`/api/v1/admin/courses/${course.id}`, { cover_image_url: GIF }).expect(200);
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const ids: string[] = [];
    for (const [i, t] of lessons.entries()) {
      const l = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: t, content_type: 'text' }).expect(201)).body;
      if (i < filled) await admin.patch(`/api/v1/admin/lessons/${l.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);
      ids.push(l.id);
    }
    return { courseId: course.id as string, lessonIds: ids };
  };

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Checklist Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('PC-01 the content row names each lesson missing its content; no Owner row', async () => {
    const { courseId, lessonIds } = await makeCourse('PC01 course', ['Done', 'L2 Gallery', 'L3 Slides'], 1);
    const r = await readiness(courseId);
    const row = gates(r).find((g) => g.label === 'Every lesson has its content')!;
    expect(row.status).toBe('fail');
    expect(row.items).toEqual([
      { id: lessonIds[1], title: 'L2 Gallery' },
      { id: lessonIds[2], title: 'L3 Slides' },
    ]);
    expect(gates(r).some((g) => g.label === 'Owner assigned')).toBe(false);
    // Filled in, the row passes and carries no names.
    for (const id of lessonIds.slice(1)) await admin.patch(`/api/v1/admin/lessons/${id}/text`, { content_html: '<p>x</p>' }).expect(200);
    const ok = gates(await readiness(courseId)).find((g) => g.label === 'Every lesson has its content')!;
    expect(ok.status).toBe('pass');
    expect(ok.items).toBeUndefined();
  });

  it('PC-02 certificates on with no signatory give a warning that does not block; it goes once a default is set', async () => {
    const { courseId } = await makeCourse('PC02 course', ['Read'], 1);
    let r = await readiness(courseId);
    expect(r.ready).toBe(true);
    expect(r.warnings).toContainEqual({ code: 'certificate_no_signatory', message: NO_SIGNATORY });

    await admin.patch(`/api/v1/admin/courses/${courseId}`, { issues_certificate: false }).expect(200);
    r = await readiness(courseId);
    expect(r.warnings.map((w: { code: string }) => w.code)).not.toContain('certificate_no_signatory');
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { issues_certificate: true }).expect(200);

    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201);
    r = await readiness(courseId);
    expect(r.warnings.map((w: { code: string }) => w.code)).not.toContain('certificate_no_signatory');
  });

  it('OP220-E1 a deleted quiz lesson does not block publishing (empty quiz, question with no correct option); a live empty quiz still does', async () => {
    const ds = app.get(DataSource);
    const schema = `tenant_${SUB}`;
    const { courseId } = await makeCourse('OP220 course', ['Read'], 1);
    const [{ id: modId }] = await ds.query(`SELECT id FROM "${schema}".modules WHERE course_id = $1`, [courseId]);
    const codes = async () => ((await readiness(courseId)).blocking_issues as { code: string }[]).map((b) => b.code);
    const addQuiz = async (title: string) =>
      (await admin.post(`/api/v1/admin/modules/${modId}/lessons`, { title, content_type: 'quiz', is_required: false }).expect(201)).body.id as string;

    const empty = await addQuiz('Empty quiz');
    expect(await codes()).toContain('quiz_empty');
    await admin.delete(`/api/v1/admin/lessons/${empty}`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await codes()).not.toContain('quiz_empty');

    const noRight = await addQuiz('No right answer');
    const [{ id: quizId }] = await ds.query(`SELECT id FROM "${schema}".quizzes WHERE lesson_id = $1`, [noRight]);
    await ds.query(`INSERT INTO "${schema}".quiz_questions (quiz_id, question_type, question_text) VALUES ($1, 'single_choice', 'Pick')`, [quizId]);
    expect(await codes()).toContain('quiz_question_no_correct');
    await admin.delete(`/api/v1/admin/lessons/${noRight}`).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await codes()).not.toContain('quiz_question_no_correct');
    expect((await readiness(courseId)).ready).toBe(true);

    await addQuiz('Live empty quiz');
    expect(await codes()).toContain('quiz_empty');
  });
});
